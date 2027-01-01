import type Database from 'better-sqlite3';
import { createId } from '../security/crypto';

export interface ChurnAnalysisItem {
  id: string;
  customerId: string;
  organizationName: string;
  category: string;
  segment: string;
  monthlySpendUsd: number;
  healthScore: number;
  riskLevel: 'Healthy' | 'Low risk' | 'Medium risk' | 'High risk' | 'Critical risk';
  churnProbability: number;
  predictedWindowDays: number;
  revenueAtRiskUsd: number;
  riskFactors: string[];
  dataSufficiency: 'sufficient' | 'limited';
  dataSufficiencyReasons: string[];
  liveUsageDays: number;
  lifetimeValue: {
    realizedPaidUsd: number;
    realizedPaidEtb: number;
    paidInvoiceCount: number;
    dataSufficiency: 'sufficient' | 'limited';
  };
  recommendedIntervention: string;
  retentionDraftEmail: string | null;
  retentionStatus: string;
}

export function recomputeAllChurnAndHealth(db: Database.Database): ChurnAnalysisItem[] {
  const customers = db.prepare('SELECT * FROM customers').all() as Array<{
    id: string;
    organization_name: string;
    category: string;
    contract_value_usd: number;
    product_adoption_pct: number;
    csat_score: number;
    status: string;
  }>;

  const upsertPred = db.prepare(`
    INSERT INTO churn_predictions (
      id, customer_id, risk_level, churn_probability, predicted_window_days,
      revenue_at_risk_usd, risk_factors_json, recommended_intervention, retention_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const results: ChurnAnalysisItem[] = [];

  for (const c of customers) {
    const recentUsage = db
      .prepare(
        `SELECT COALESCE(SUM(input_tokens + output_tokens), 0) as tok,
                COALESCE(SUM(billed_amount_usd), 0) as spend,
                SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as failures,
                COUNT(*) as calls
         FROM api_usage_events
         WHERE customer_id = ? AND source_kind = 'live'
           AND datetime(created_at) >= datetime('now', '-14 days')`
      )
      .get(c.id) as { tok: number; spend: number; failures: number; calls: number };

    const priorUsage = db
      .prepare(
        `SELECT COALESCE(SUM(input_tokens + output_tokens), 0) as tok
         FROM api_usage_events
         WHERE customer_id = ? AND source_kind = 'live'
           AND datetime(created_at) >= datetime('now', '-28 days')
           AND datetime(created_at) < datetime('now', '-14 days')`
      )
      .get(c.id) as { tok: number };

    const liveUsageDays = (
      db.prepare(
        `SELECT COUNT(DISTINCT usage_day) AS count FROM (
           SELECT date(created_at) AS usage_day FROM api_usage_events
           WHERE customer_id = ? AND source_kind = 'live'
             AND date(created_at) >= date('now', '-28 days')
           UNION
           SELECT usage_date AS usage_day FROM subscription_resource_usage_daily
           WHERE customer_id = ? AND source_kind = 'live'
             AND usage_date >= date('now', '-28 days')
         )`
      ).get(c.id, c.id) as { count: number }
    ).count;
    const lifetimeUsd = db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN amount_paid_usd > 0 THEN amount_paid_usd ELSE total_usd END), 0) AS amount,
              COUNT(*) AS count
       FROM invoices WHERE customer_id = ? AND status = 'paid'`
    ).get(c.id) as { amount: number; count: number };
    const lifetimeEtb = db.prepare(
      `SELECT COALESCE(SUM(total_etb), 0) AS amount, COUNT(*) AS count
       FROM customer_final_invoices WHERE customer_id = ? AND status = 'paid'`
    ).get(c.id) as { amount: number; count: number };
    const paidInvoiceCount = Number(lifetimeUsd.count) + Number(lifetimeEtb.count);
    const dataSufficiencyReasons: string[] = [];
    if (liveUsageDays < 14) {
      dataSufficiencyReasons.push(`Only ${liveUsageDays} of 14 minimum live usage days are available.`);
    }
    if (paidInvoiceCount === 0) {
      dataSufficiencyReasons.push('No paid invoice history is available for realized lifetime value.');
    }
    const dataSufficiency = liveUsageDays >= 14 ? 'sufficient' : 'limited';

    const overdueInvoices = (
      db.prepare("SELECT COUNT(*) as cnt FROM invoices WHERE customer_id = ? AND status = 'overdue'").get(c.id) as {
        cnt: number;
      }
    ).cnt;

    const openTickets = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM support_tickets WHERE customer_id = ? AND status IN ('open','escalated')")
        .get(c.id) as { cnt: number }
    ).cnt;

    const activeKeys = (
      db.prepare("SELECT COUNT(*) as cnt FROM api_keys WHERE customer_id = ? AND status = 'active'").get(c.id) as {
        cnt: number;
      }
    ).cnt;

    const sub = db
      .prepare('SELECT monthly_recurring_usd, status, renews_at FROM subscriptions WHERE customer_id = ? LIMIT 1')
      .get(c.id) as { monthly_recurring_usd: number; status: string; renews_at: string } | undefined;

    let usageDeltaPct =
      priorUsage.tok > 0 ? ((recentUsage.tok - priorUsage.tok) / priorUsage.tok) * 100 : 0;
    let resourceUsageBased = false;
    if (recentUsage.calls === 0 && priorUsage.tok === 0) {
      const dailyResourceUsage = db.prepare(`
        SELECT usage_date, AVG(utilization_pct) as utilization_pct
        FROM subscription_resource_usage_daily
        WHERE customer_id = ?
          AND resource_type IN ('cpu', 'ram', 'storage', 'connectivity')
          AND source_kind = 'live'
          AND usage_date >= date('now', '-28 days')
        GROUP BY usage_date
        ORDER BY usage_date
      `).all(c.id) as Array<{ usage_date: string; utilization_pct: number }>;
      const recentResourceUsage = dailyResourceUsage.filter(
        (row) => row.usage_date >= new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10)
      );
      const priorResourceUsage = dailyResourceUsage.filter((row) => {
        const ageDays =
          (Date.now() - Date.parse(`${row.usage_date}T00:00:00Z`)) / 86400_000;
        return ageDays >= 14 && ageDays <= 28;
      });
      if (recentResourceUsage.length > 0 && priorResourceUsage.length > 0) {
        const recentAverage =
          recentResourceUsage.reduce((sum, row) => sum + Number(row.utilization_pct), 0) / recentResourceUsage.length;
        const priorAverage =
          priorResourceUsage.reduce((sum, row) => sum + Number(row.utilization_pct), 0) / priorResourceUsage.length;
        usageDeltaPct = priorAverage > 0 ? ((recentAverage - priorAverage) / priorAverage) * 100 : 0;
        resourceUsageBased = true;
      }
    }
    const failureRate = recentUsage.calls > 0 ? recentUsage.failures / recentUsage.calls : 0;

    // Deterministic weighted health score (0-100)
    let health = 78;
    if (usageDeltaPct < -15) health -= 22;
    else if (usageDeltaPct < -5) health -= 10;
    else if (usageDeltaPct > 10) health += 10;

    if (overdueInvoices > 0) health -= 18 * overdueInvoices;
    if (openTickets > 0) health -= 7 * openTickets;
    if (failureRate > 0.15) health -= 12;
    if (activeKeys === 0) health -= 14;
    if (sub?.status === 'past_due') health -= 14;
    if (c.product_adoption_pct >= 80) health += 8;
    else if (c.product_adoption_pct < 55) health -= 12;
    if (c.csat_score < 3.5) health -= 10;
    else if (c.csat_score >= 4.5) health += 5;

    health = Math.max(12, Math.min(98, Math.round(health)));

    const riskFactors: string[] = [];
    if (usageDeltaPct < -10) {
      riskFactors.push(
        `${resourceUsageBased ? 'Resource utilization' : 'Token consumption'} fell ${Math.abs(usageDeltaPct).toFixed(1)}% over last 14 days`
      );
    }
    if (overdueInvoices > 0) riskFactors.push(`${overdueInvoices} overdue invoice(s) / payment failure`);
    if (sub?.status === 'past_due') riskFactors.push('Subscription status is Past Due');
    if (openTickets > 0) riskFactors.push(`${openTickets} unresolved support / escalation ticket(s)`);
    if (failureRate > 0.15) riskFactors.push(`Elevated API error / 429 rate (${(failureRate * 100).toFixed(1)}%)`);
    if (c.product_adoption_pct < 60) riskFactors.push(`Low multi-model adoption (${c.product_adoption_pct}%)`);
    if (riskFactors.length === 0) riskFactors.push('Steady multi-model adoption and timely invoice settlement');
    if (dataSufficiency === 'limited') {
      riskFactors.push(`Limited evidence: ${dataSufficiencyReasons[0]}`);
    }

    const prob = Number(Math.max(0.02, Math.min(0.92, (100 - health) / 105)).toFixed(2));
    let riskLevel: ChurnAnalysisItem['riskLevel'] = 'Healthy';
    if (prob >= 0.7) riskLevel = 'Critical risk';
    else if (prob >= 0.48) riskLevel = 'High risk';
    else if (prob >= 0.25) riskLevel = 'Medium risk';
    else if (prob >= 0.12) riskLevel = 'Low risk';

    const windowDays = prob >= 0.7 ? 21 : prob >= 0.48 ? 35 : prob >= 0.25 ? 60 : 120;
    const monthlySpend = Number(((sub?.monthly_recurring_usd ?? 0) + recentUsage.spend * 2).toFixed(2));
    const revenueAtRisk = Number((c.contract_value_usd * prob).toFixed(2));

    let intervention = 'Maintain quarterly executive business review (QBR) cadence.';
    if (riskLevel === 'Critical risk' || riskLevel === 'High risk') {
      intervention =
        overdueInvoices > 0
          ? 'Offer 14-day payment grace window, assign TAM to resolve 429 limits, and propose 15% annual lock-in bundle.'
          : 'Schedule executive sponsor outreach and propose workload migration to Gemini 4 Hydrogen (-38% unit cost).';
    } else if (riskLevel === 'Medium risk') {
      intervention = 'Enable prompt caching optimization workshop and send developer onboarding kit.';
    }

    db.prepare(
      'UPDATE customers SET health_score = ?, churn_risk_level = ?, churn_probability = ? WHERE id = ?'
    ).run(health, riskLevel, prob, c.id);

    const existing = db
      .prepare('SELECT id, retention_draft_email, retention_status FROM churn_predictions WHERE customer_id = ? ORDER BY computed_at DESC LIMIT 1')
      .get(c.id) as { id: string; retention_draft_email: string | null; retention_status: string } | undefined;

    let predId = existing?.id;
    let draftEmail = existing?.retention_draft_email ?? null;
    let retentionStatus = existing?.retention_status ?? 'open';

    if (existing) {
      db.prepare(
        `UPDATE churn_predictions
         SET risk_level = ?, churn_probability = ?, predicted_window_days = ?,
             revenue_at_risk_usd = ?, risk_factors_json = ?, recommended_intervention = ?, computed_at = datetime('now')
         WHERE id = ?`
      ).run(riskLevel, prob, windowDays, revenueAtRisk, JSON.stringify(riskFactors), intervention, existing.id);
    } else {
      predId = createId('chp');
      upsertPred.run(
        predId,
        c.id,
        riskLevel,
        prob,
        windowDays,
        revenueAtRisk,
        JSON.stringify(riskFactors),
        intervention,
        'open'
      );
    }

    results.push({
      id: predId!,
      customerId: c.id,
      organizationName: c.organization_name,
      category: c.category,
      segment: c.category || 'Unclassified',
      monthlySpendUsd: monthlySpend,
      healthScore: health,
      riskLevel,
      churnProbability: prob,
      predictedWindowDays: windowDays,
      revenueAtRiskUsd: revenueAtRisk,
      riskFactors,
      dataSufficiency,
      dataSufficiencyReasons,
      liveUsageDays,
      lifetimeValue: {
        realizedPaidUsd: Number(lifetimeUsd.amount || 0),
        realizedPaidEtb: Number(lifetimeEtb.amount || 0),
        paidInvoiceCount,
        dataSufficiency: paidInvoiceCount > 0 ? 'sufficient' : 'limited',
      },
      recommendedIntervention: intervention,
      retentionDraftEmail: draftEmail,
      retentionStatus,
    });
  }

  return results.sort((a, b) => b.churnProbability - a.churnProbability);
}
