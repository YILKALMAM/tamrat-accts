import type Database from 'better-sqlite3';
import { createId } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';

export interface UsageIngestionInput {
  idempotencyKey: string;
  customerId: string;
  apiKeyId?: string | null;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  latencyMs?: number;
  statusCode?: number;
  sourceIp?: string;
  countryCode?: string;
}

export interface UsageIngestionResult {
  duplicate: boolean;
  eventId: string;
  wholesaleCostUsd: number;
  billedAmountUsd: number;
  marginUsd: number;
  walletBalanceAfterUsd: number;
}

export function calculateTokenCharges(params: {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  wholesaleInPer1M: number;
  wholesaleOutPer1M: number;
  wholesaleCachedPer1M: number;
  retailInPer1M: number;
  retailOutPer1M: number;
  retailCachedPer1M: number;
  contractDiscountPct?: number;
}): { wholesaleCostUsd: number; billedAmountUsd: number; marginUsd: number } {
  const safeCached = Math.min(Math.max(0, params.cachedTokens), Math.max(0, params.inputTokens));
  const uncachedInput = Math.max(0, params.inputTokens - safeCached);
  const safeOutput = Math.max(0, params.outputTokens);

  const wholesaleCostUsd = Number(
    (
      (uncachedInput / 1_000_000) * params.wholesaleInPer1M +
      (safeCached / 1_000_000) * params.wholesaleCachedPer1M +
      (safeOutput / 1_000_000) * params.wholesaleOutPer1M
    ).toFixed(6)
  );

  const grossRetail =
    (uncachedInput / 1_000_000) * params.retailInPer1M +
    (safeCached / 1_000_000) * params.retailCachedPer1M +
    (safeOutput / 1_000_000) * params.retailOutPer1M;

  const discountMult = 1 - Math.min(50, Math.max(0, params.contractDiscountPct ?? 0)) / 100;
  const billedAmountUsd = Number((grossRetail * discountMult).toFixed(6));
  const marginUsd = Number((billedAmountUsd - wholesaleCostUsd).toFixed(6));

  return { wholesaleCostUsd, billedAmountUsd, marginUsd };
}

/**
 * Deterministic, idempotent usage ingestion & wallet credit deduction.
 */
export function ingestApiUsageEvent(
  db: Database.Database,
  input: UsageIngestionInput
): UsageIngestionResult {
  const existing = db
    .prepare(
      'SELECT id, wholesale_cost_usd, billed_amount_usd, margin_usd FROM api_usage_events WHERE idempotency_key = ?'
    )
    .get(input.idempotencyKey) as
    | { id: string; wholesale_cost_usd: number; billed_amount_usd: number; margin_usd: number }
    | undefined;

  if (existing) {
    const wallet = db
      .prepare('SELECT prepaid_balance_usd FROM customer_wallets WHERE customer_id = ?')
      .get(input.customerId) as { prepaid_balance_usd: number } | undefined;
    return {
      duplicate: true,
      eventId: existing.id,
      wholesaleCostUsd: existing.wholesale_cost_usd,
      billedAmountUsd: existing.billed_amount_usd,
      marginUsd: existing.margin_usd,
      walletBalanceAfterUsd: wallet?.prepaid_balance_usd ?? 0,
    };
  }

  const model = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(input.modelId) as
    | {
        id: string;
        wholesale_input_per_1m: number;
        wholesale_output_per_1m: number;
        wholesale_cached_per_1m: number;
        retail_input_per_1m: number;
        retail_output_per_1m: number;
        retail_cached_per_1m: number;
      }
    | undefined;

  if (!model) {
    throw new Error(`Unknown AI model: ${input.modelId}`);
  }

  const contract = db
    .prepare("SELECT discount_pct FROM contracts WHERE customer_id = ? AND status = 'active' LIMIT 1")
    .get(input.customerId) as { discount_pct: number } | undefined;

  const charges = calculateTokenCharges({
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    cachedTokens: input.cachedTokens ?? 0,
    wholesaleInPer1M: model.wholesale_input_per_1m,
    wholesaleOutPer1M: model.wholesale_output_per_1m,
    wholesaleCachedPer1M: model.wholesale_cached_per_1m,
    retailInPer1M: model.retail_input_per_1m,
    retailOutPer1M: model.retail_output_per_1m,
    retailCachedPer1M: model.retail_cached_per_1m,
    contractDiscountPct: contract?.discount_pct ?? 0,
  });

  const eventId = createId('usg');

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO api_usage_events (
        id, idempotency_key, customer_id, api_key_id, model_id,
        input_tokens, output_tokens, cached_tokens, latency_ms, status_code,
        source_ip, country_code, wholesale_cost_usd, billed_amount_usd, margin_usd, source_kind
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live')`
    ).run(
      eventId,
      input.idempotencyKey,
      input.customerId,
      input.apiKeyId ?? null,
      input.modelId,
      Math.max(0, Math.round(input.inputTokens)),
      Math.max(0, Math.round(input.outputTokens)),
      Math.max(0, Math.round(input.cachedTokens ?? 0)),
      Math.max(10, Math.round(input.latencyMs ?? 240)),
      input.statusCode ?? 200,
      input.sourceIp ?? '198.51.100.12',
      input.countryCode ?? 'US',
      charges.wholesaleCostUsd,
      charges.billedAmountUsd,
      charges.marginUsd
    );

    if (input.apiKeyId) {
      db.prepare("UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?").run(input.apiKeyId);
    }

    const wallet = db
      .prepare('SELECT prepaid_balance_usd FROM customer_wallets WHERE customer_id = ?')
      .get(input.customerId) as { prepaid_balance_usd: number } | undefined;

    let balanceAfter = wallet?.prepaid_balance_usd ?? 0;
    if (wallet && charges.billedAmountUsd > 0) {
      const deduct = Math.min(wallet.prepaid_balance_usd, charges.billedAmountUsd);
      if (deduct > 0) {
        balanceAfter = Number((wallet.prepaid_balance_usd - deduct).toFixed(4));
        db.prepare(
          "UPDATE customer_wallets SET prepaid_balance_usd = ?, updated_at = datetime('now') WHERE customer_id = ?"
        ).run(balanceAfter, input.customerId);

        db.prepare(
          `INSERT INTO credit_transactions (id, customer_id, tx_type, amount_usd, balance_after_usd, reference_id, description)
           VALUES (?, ?, 'usage_deduction', ?, ?, ?, ?)`
        ).run(
          createId('ctx'),
          input.customerId,
          -Number(deduct.toFixed(4)),
          balanceAfter,
          eventId,
          `Metered token usage for ${input.modelId}`
        );

        if (balanceAfter < 250) {
          createNotification(db, {
            customerId: input.customerId,
            alertType: 'low_credit_balance',
            severity: balanceAfter < 50 ? 'critical' : 'warning',
            title: 'Low Prepaid Credit Balance',
            message: `Customer ${input.customerId} prepaid balance dropped to ETB ${balanceAfter.toFixed(2)}.`,
          });
        }
      }
    }

    return balanceAfter;
  });

  const walletBalanceAfterUsd = tx();
  return {
    duplicate: false,
    eventId,
    wholesaleCostUsd: charges.wholesaleCostUsd,
    billedAmountUsd: charges.billedAmountUsd,
    marginUsd: charges.marginUsd,
    walletBalanceAfterUsd,
  };
}

/**
 * Deterministic invoice generation aggregating unbilled subscription & token usage.
 */
export function generateCustomerInvoice(
  db: Database.Database,
  params: {
    customerId: string;
    periodStart: string;
    periodEnd: string;
    applyAvailableCredits?: boolean;
    actorEmail: string;
    actorRole: string;
  }
) {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(params.customerId) as
    | { id: string; organization_name: string; currency: string; tax_rate_pct: number }
    | undefined;
  if (!customer) throw new Error('Customer not found');

  const sub = db
    .prepare(
      "SELECT s.*, p.name as product_name FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE s.customer_id = ? AND s.status IN ('active','past_due') LIMIT 1"
    )
    .get(params.customerId) as { monthly_recurring_usd: number; product_name: string } | undefined;

  const usageAgg = db
    .prepare(
      `SELECT COALESCE(SUM(billed_amount_usd), 0) as usage_total,
              COALESCE(SUM(input_tokens + output_tokens), 0) as total_tokens
       FROM api_usage_events
       WHERE customer_id = ? AND date(created_at) BETWEEN date(?) AND date(?)`
    )
    .get(params.customerId, params.periodStart, params.periodEnd) as {
    usage_total: number;
    total_tokens: number;
  };

  const contract = db
    .prepare("SELECT discount_pct FROM contracts WHERE customer_id = ? AND status = 'active' LIMIT 1")
    .get(params.customerId) as { discount_pct: number } | undefined;

  const wallet = db
    .prepare('SELECT prepaid_balance_usd FROM customer_wallets WHERE customer_id = ?')
    .get(params.customerId) as { prepaid_balance_usd: number } | undefined;

  const subAmount = Number((sub?.monthly_recurring_usd ?? 0).toFixed(2));
  const usageAmount = Number(usageAgg.usage_total.toFixed(2));
  const subtotal = Number((subAmount + usageAmount).toFixed(2));
  const discountRate = (contract?.discount_pct ?? 0) / 100;
  const discountUsd = Number((subAmount * discountRate).toFixed(2));
  const taxableBase = Math.max(0, subtotal - discountUsd);
  const taxUsd = Number(((taxableBase * (customer.tax_rate_pct || 0)) / 100).toFixed(2));
  const preCreditTotal = Number((taxableBase + taxUsd).toFixed(2));

  let creditsApplied = 0;
  if (params.applyAvailableCredits && wallet && wallet.prepaid_balance_usd > 0) {
    creditsApplied = Number(Math.min(wallet.prepaid_balance_usd, preCreditTotal).toFixed(2));
  }

  const totalUsd = Number(Math.max(0, preCreditTotal - creditsApplied).toFixed(2));
  const invoiceId = createId('inv');
  const invoiceNumber = `INV-2026-${Math.floor(1000 + Math.random() * 9000)}`;
  const status = totalUsd === 0 ? 'paid' : 'issued';

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO invoices (
        id, invoice_number, customer_id, billing_period_start, billing_period_end,
        currency, subtotal_usd, discount_usd, tax_usd, credits_applied_usd, total_usd,
        amount_paid_usd, status, due_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, date('now', '+15 days'))`
    ).run(
      invoiceId,
      invoiceNumber,
      params.customerId,
      params.periodStart,
      params.periodEnd,
      customer.currency,
      subtotal,
      discountUsd,
      taxUsd,
      creditsApplied,
      totalUsd,
      totalUsd === 0 ? 0 : 0,
      status
    );

    if (subAmount > 0) {
      db.prepare(
        `INSERT INTO invoice_items (id, invoice_id, description, category, quantity, unit_price_usd, amount_usd)
         VALUES (?, ?, ?, 'Subscription', 1, ?, ?)`
      ).run(createId('iit'), invoiceId, sub?.product_name ?? 'Platform Subscription', subAmount, subAmount);
    }
    if (usageAmount > 0) {
      db.prepare(
        `INSERT INTO invoice_items (id, invoice_id, description, category, quantity, unit_price_usd, amount_usd)
         VALUES (?, ?, ?, 'Token Consumption', ?, ?, ?)`
      ).run(
        createId('iit'),
        invoiceId,
        `API Token Consumption (${(usageAgg.total_tokens / 1_000_000).toFixed(2)}M tokens)`,
        Number((usageAgg.total_tokens / 1_000_000).toFixed(2)),
        usageAgg.total_tokens > 0 ? Number((usageAmount / (usageAgg.total_tokens / 1_000_000)).toFixed(4)) : 0,
        usageAmount
      );
    }

    if (creditsApplied > 0 && wallet) {
      const nextBal = Number((wallet.prepaid_balance_usd - creditsApplied).toFixed(2));
      db.prepare("UPDATE customer_wallets SET prepaid_balance_usd = ?, updated_at = datetime('now') WHERE customer_id = ?").run(
        nextBal,
        params.customerId
      );
      db.prepare(
        `INSERT INTO credit_transactions (id, customer_id, tx_type, amount_usd, balance_after_usd, reference_id, description)
         VALUES (?, ?, 'usage_deduction', ?, ?, ?, ?)`
      ).run(createId('ctx'), params.customerId, -creditsApplied, nextBal, invoiceId, `Credits applied to ${invoiceNumber}`);
    }

    recordAuditEvent(db, {
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'INVOICE_GENERATED',
      resourceType: 'invoice',
      resourceId: invoiceId,
      details: { invoiceNumber, customerId: params.customerId, totalUsd, creditsApplied },
    });
  });

  tx();
  return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value: number, currency = 'ETB'): string {
  const num = Number(value || 0);
  const code = currency && currency !== 'USD' && currency !== 'EUR' && currency !== 'GBP' ? currency : 'ETB';
  return `${code} ${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface InvoiceReceiptData {
  invoice: any;
  customer: {
    id: string;
    organization_name: string;
    category: string;
    country: string;
    contact_name: string;
    contact_email: string;
    tax_rate_pct: number;
    currency: string;
  } | null;
  items: any[];
  payments: any[];
  emailLogs: any[];
  emailDeliveryConfigured: boolean;
}

export function getInvoiceReceipt(db: Database.Database, invoiceId: string): InvoiceReceiptData | null {
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
  if (!invoice) return null;

  const customer = (db
    .prepare(
      `SELECT id, organization_name, category, country, contact_name, contact_email, tax_rate_pct, currency
       FROM customers WHERE id = ?`
    )
    .get(invoice.customer_id) as InvoiceReceiptData['customer']) || null;

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY rowid ASC')
    .all(invoiceId) as any[];

  const payments = db
    .prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY paid_at DESC')
    .all(invoiceId) as any[];

  const emailLogs = db
    .prepare('SELECT * FROM invoice_email_logs WHERE invoice_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(invoiceId) as any[];

  return {
    invoice,
    customer,
    items,
    payments,
    emailLogs,
    emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
  };
}

export function buildInvoiceReceiptText(receipt: InvoiceReceiptData, customMessage?: string): string {
  const inv = receipt.invoice;
  const cust = receipt.customer;
  const balanceDue = Math.max(0, Number((inv.total_usd - inv.amount_paid_usd).toFixed(2)));
  const lines: string[] = [];

  if (customMessage && customMessage.trim()) {
    lines.push(customMessage.trim(), '', '----------------------------------------');
  }

  lines.push(
    `ACCTS — INVOICE RECEIPT`,
    `Invoice #: ${inv.invoice_number}`,
    `Status: ${String(inv.status || '').toUpperCase()}`,
    `Customer: ${cust?.organization_name || inv.customer_id}`,
    `Billing Period: ${inv.billing_period_start} to ${inv.billing_period_end}`,
    `Issued: ${inv.issued_at}`,
    `Due Date: ${inv.due_at}`,
    '',
    'LINE ITEMS:'
  );

  if (receipt.items.length === 0) {
    lines.push('  No itemized usage or subscription charges recorded for this period.');
  } else {
    for (const item of receipt.items) {
      lines.push(
        `  - ${item.description} (${item.category}): ${item.quantity} x ${formatMoney(item.unit_price_usd, inv.currency)} = ${formatMoney(item.amount_usd, inv.currency)}`
      );
    }
  }

  lines.push(
    '',
    `Subtotal:        ${formatMoney(inv.subtotal_usd, inv.currency)}`,
    `Discount:       -${formatMoney(inv.discount_usd, inv.currency)}`,
    `Tax (${cust?.tax_rate_pct ?? 0}%):       +${formatMoney(inv.tax_usd, inv.currency)}`,
    `Credits Applied: -${formatMoney(inv.credits_applied_usd, inv.currency)}`,
    `Total:           ${formatMoney(inv.total_usd, inv.currency)}`,
    `Amount Paid:     ${formatMoney(inv.amount_paid_usd, inv.currency)}`,
    `Balance Due:     ${formatMoney(balanceDue, inv.currency)}`
  );

  if (receipt.payments.length > 0) {
    lines.push('', 'PAYMENTS:');
    for (const p of receipt.payments) {
      lines.push(`  - ${p.reference_code} (${p.method}): ${formatMoney(p.amount_usd, inv.currency)} on ${p.paid_at}`);
    }
  }

  return lines.join('\n');
}

export function buildInvoiceReceiptHtml(receipt: InvoiceReceiptData, customMessage?: string): string {
  const inv = receipt.invoice;
  const cust = receipt.customer;
  const balanceDue = Math.max(0, Number((inv.total_usd - inv.amount_paid_usd).toFixed(2)));

  const itemRows =
    receipt.items.length === 0
      ? `<tr><td colspan="4" style="padding:10px 12px;color:#64748b;border-bottom:1px solid #e2e8f0;">No itemized charges recorded for this billing period.</td></tr>`
      : receipt.items
          .map(
            (item) => `
          <tr>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#0f172a;">
              <strong>${escapeHtml(item.description)}</strong><br/>
              <span style="font-size:12px;color:#64748b;">${escapeHtml(item.category)}</span>
            </td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${escapeHtml(item.quantity)}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${escapeHtml(formatMoney(item.unit_price_usd, inv.currency))}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(formatMoney(item.amount_usd, inv.currency))}</td>
          </tr>`
          )
          .join('');

  const noteBlock =
    customMessage && customMessage.trim()
      ? `<div style="margin:0 0 20px;padding:12px 14px;background:#f1f5f9;border-left:3px solid #2563eb;color:#1e293b;font-size:13px;white-space:pre-line;">${escapeHtml(customMessage.trim())}</div>`
      : '';

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0a1929;">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #d4d8e0;border-radius:10px;padding:28px;">
    ${noteBlock}
    <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0b2545;padding-bottom:16px;margin-bottom:20px;">
      <div>
        <div style="font-size:18px;font-weight:700;color:#0b2545;">ACCTS</div>
        <div style="font-size:12px;color:#64748b;">Enterprise AI Services &amp; Token Commerce</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">Invoice Receipt</div>
        <div style="font-size:18px;font-weight:700;font-family:monospace;color:#0f172a;">${escapeHtml(inv.invoice_number)}</div>
        <div style="font-size:12px;font-weight:600;color:#2563eb;text-transform:uppercase;">${escapeHtml(inv.status)}</div>
      </div>
    </div>
    <table style="width:100%;font-size:13px;margin-bottom:20px;border-collapse:collapse;">
      <tr>
        <td style="vertical-align:top;width:50%;">
          <div style="font-size:11px;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Billed To</div>
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(cust?.organization_name || inv.customer_id)}</div>
          ${cust?.contact_name ? `<div>${escapeHtml(cust.contact_name)}</div>` : ''}
          ${cust?.contact_email ? `<div style="color:#475569;">${escapeHtml(cust.contact_email)}</div>` : ''}
          ${cust?.country ? `<div style="color:#475569;">${escapeHtml(cust.country)}</div>` : ''}
        </td>
        <td style="vertical-align:top;width:50%;text-align:right;">
          <div><span style="color:#64748b;">Issued:</span> <strong style="font-family:monospace;">${escapeHtml(inv.issued_at)}</strong></div>
          <div><span style="color:#64748b;">Due Date:</span> <strong style="font-family:monospace;">${escapeHtml(inv.due_at)}</strong></div>
          <div><span style="color:#64748b;">Period:</span> <strong style="font-family:monospace;">${escapeHtml(inv.billing_period_start)} – ${escapeHtml(inv.billing_period_end)}</strong></div>
        </td>
      </tr>
    </table>
    <table style="width:100%;font-size:13px;border-collapse:collapse;margin-bottom:20px;">
      <thead>
        <tr style="background:#f8fafc;color:#475569;text-align:left;">
          <th style="padding:10px 12px;border-bottom:1px solid #cbd5e1;">Description</th>
          <th style="padding:10px 12px;border-bottom:1px solid #cbd5e1;text-align:right;">Qty</th>
          <th style="padding:10px 12px;border-bottom:1px solid #cbd5e1;text-align:right;">Unit Price</th>
          <th style="padding:10px 12px;border-bottom:1px solid #cbd5e1;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <table style="width:280px;margin-left:auto;font-size:13px;border-collapse:collapse;">
      <tr><td style="padding:4px 0;color:#475569;">Subtotal</td><td style="padding:4px 0;text-align:right;font-family:monospace;">${escapeHtml(formatMoney(inv.subtotal_usd, inv.currency))}</td></tr>
      <tr><td style="padding:4px 0;color:#475569;">Contract Discount</td><td style="padding:4px 0;text-align:right;font-family:monospace;">-${escapeHtml(formatMoney(inv.discount_usd, inv.currency))}</td></tr>
      <tr><td style="padding:4px 0;color:#475569;">Tax (${escapeHtml(cust?.tax_rate_pct ?? 0)}%)</td><td style="padding:4px 0;text-align:right;font-family:monospace;">+${escapeHtml(formatMoney(inv.tax_usd, inv.currency))}</td></tr>
      <tr><td style="padding:4px 0;color:#475569;">Prepaid Credits Applied</td><td style="padding:4px 0;text-align:right;font-family:monospace;color:#2563eb;">-${escapeHtml(formatMoney(inv.credits_applied_usd, inv.currency))}</td></tr>
      <tr><td style="padding:8px 0;border-top:2px solid #0b2545;font-weight:700;">Total</td><td style="padding:8px 0;border-top:2px solid #0b2545;text-align:right;font-family:monospace;font-weight:700;">${escapeHtml(formatMoney(inv.total_usd, inv.currency))}</td></tr>
      <tr><td style="padding:3px 0;color:#475569;">Amount Paid</td><td style="padding:3px 0;text-align:right;font-family:monospace;">${escapeHtml(formatMoney(inv.amount_paid_usd, inv.currency))}</td></tr>
      <tr><td style="padding:3px 0;font-weight:600;color:#0b2545;">Balance Due</td><td style="padding:3px 0;text-align:right;font-family:monospace;font-weight:700;color:#2563eb;">${escapeHtml(formatMoney(balanceDue, inv.currency))}</td></tr>
    </table>
    <div style="margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">
      Generated deterministically from metered API usage, active contracts, tax rules, and wallet ledger entries.
    </div>
  </div>
</body>
</html>`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseEmailList(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/[;,]/)
    .map((e) => e.trim())
    .filter(Boolean);
}

export async function emailInvoiceReceipt(
  db: Database.Database,
  params: {
    invoiceId: string;
    to: string;
    cc?: string;
    subject?: string;
    message?: string;
    actorUserId?: string;
    actorEmail: string;
    actorRole: string;
  }
) {
  const receipt = getInvoiceReceipt(db, params.invoiceId);
  if (!receipt) {
    throw new Error('Invoice not found.');
  }

  const recipients = parseEmailList(params.to);
  if (recipients.length === 0 || recipients.some((addr) => !EMAIL_RE.test(addr))) {
    const err = new Error('Please enter one or more valid recipient email addresses.');
    (err as any).statusCode = 400;
    throw err;
  }

  const ccList = parseEmailList(params.cc);
  if (ccList.some((addr) => !EMAIL_RE.test(addr))) {
    const err = new Error('One or more CC email addresses are invalid.');
    (err as any).statusCode = 400;
    throw err;
  }

  const subject =
    params.subject?.trim() ||
    `Invoice Receipt ${receipt.invoice.invoice_number} — ${receipt.customer?.organization_name || 'ACCTS'}`;
  const message = params.message?.trim() || '';
  const plainText = buildInvoiceReceiptText(receipt, message);
  const html = buildInvoiceReceiptHtml(receipt, message);

  const mailtoQuery: string[] = [];
  if (ccList.length > 0) mailtoQuery.push(`cc=${encodeURIComponent(ccList.join(','))}`);
  mailtoQuery.push(`subject=${encodeURIComponent(subject)}`);
  mailtoQuery.push(`body=${encodeURIComponent(plainText)}`);
  const mailtoUrl = `mailto:${recipients.map(encodeURIComponent).join(',')}?${mailtoQuery.join('&')}`;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.EMAIL_FROM?.trim() || 'billing@stratum.cloud';
  const logId = createId('iem');

  let deliveryMode: 'resend' | 'mailto_handoff' = 'mailto_handoff';
  let status: 'sent' | 'logged' | 'failed' = 'logged';
  let providerMessageId: string | null = null;
  let errorMessage: string | null = null;

  if (resendKey) {
    deliveryMode = 'resend';
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: emailFrom,
          to: recipients,
          ...(ccList.length > 0 ? { cc: ccList } : {}),
          subject,
          html,
          text: plainText,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as any;
      if (!response.ok) {
        status = 'failed';
        errorMessage = body?.message || `Email provider returned HTTP ${response.status}`;
      } else {
        status = 'sent';
        providerMessageId = body?.id || null;
      }
    } catch (err: any) {
      status = 'failed';
      errorMessage = err?.message || 'Failed to reach email delivery provider.';
    }
  }

  db.prepare(
    `INSERT INTO invoice_email_logs (
      id, invoice_id, recipient_email, cc_email, subject, message,
      delivery_mode, status, provider_message_id, error_message, sent_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    logId,
    params.invoiceId,
    recipients.join(', '),
    ccList.length > 0 ? ccList.join(', ') : null,
    subject,
    message || null,
    deliveryMode,
    status,
    providerMessageId,
    errorMessage,
    params.actorEmail
  );

  recordAuditEvent(db, {
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: status === 'sent' ? 'INVOICE_EMAILED' : 'INVOICE_EMAIL_LOGGED',
    resourceType: 'invoice',
    resourceId: params.invoiceId,
    details: {
      invoiceNumber: receipt.invoice.invoice_number,
      to: recipients,
      cc: ccList,
      deliveryMode,
      status,
      providerMessageId,
      errorMessage,
    },
  });

  const updatedReceipt = getInvoiceReceipt(db, params.invoiceId)!;
  const log = updatedReceipt.emailLogs.find((l) => l.id === logId) || null;

  return {
    ok: status !== 'failed',
    status,
    deliveryMode,
    emailDeliveryConfigured: Boolean(resendKey),
    mailtoUrl,
    plainText,
    errorMessage,
    log,
    receipt: updatedReceipt,
  };
}
