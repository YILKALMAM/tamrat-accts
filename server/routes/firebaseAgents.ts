import { Router, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { requireInternal } from '../middleware/auth';
import { createFirebaseAuthMiddleware, type VerifiedFirebaseToken } from '../middleware/firebaseAuth';
import { AgentSecurityError, executeSecuredAgent } from '../services/agentSecurityLayer';
import { classifyTaskOwnership } from '../services/agentGovernance';
import {
  getMultiAgentOverview,
  invokeSpecializedAgent,
  reviewAuthorityApproval,
  runCentralOrchestrator,
  updateAgentRuntimeControl,
  type SpecializedAgentKey,
} from '../services/multiAgentOrchestrator';
import { STANDARDIZED_REPORT_INSTRUCTION } from '../services/agentReportingFramework';

const PLAIN_LABELS: Record<string, { name: string; whatItDoes: string; focus: string }> = {
  orchestrator: {
    name: 'Task Coordinator',
    whatItDoes: 'Receives requests, picks the right helper assistant, and brings answers together.',
    focus: 'Coordination',
  },
  hardware_orchestration: {
    name: 'Server Resource Helper',
    whatItDoes: 'Checks CPU, RAM, storage, and network health and flags servers that need attention.',
    focus: 'CPU, RAM, Storage & Network',
  },
  business_intelligence: {
    name: 'Business Reports Helper',
    whatItDoes: 'Summarizes revenue in ETB, orders, growth, and business trends in plain reports.',
    focus: 'Reports & Revenue',
  },
  customer_intelligence: {
    name: 'Customer Care Helper',
    whatItDoes: 'Spots customers who may need help or are at risk of leaving.',
    focus: 'Customer Health',
  },
  commercial_optimization: {
    name: 'Package Pricing Helper',
    whatItDoes: 'Reviews package pricing, margins, and demand to suggest fair ETB plans.',
    focus: 'Pricing & Demand',
  },
  ai_infrastructure: {
    name: 'Backup Compute Monitor',
    whatItDoes: 'Tracks specialized compute nodes separately from standard CPU, RAM, and storage.',
    focus: 'Specialized Compute',
  },
  security_fraud: {
    name: 'Account Safety Helper',
    whatItDoes: 'Watches for unusual sign-ins, suspicious activity, and policy issues.',
    focus: 'Safety & Access',
  },
  customer_support_rag: {
    name: 'Help Desk Chat Helper',
    whatItDoes: 'Answers customer questions directly from ACCTS help articles and runbooks.',
    focus: 'Help Articles & Chat',
  },
};

const ALLOWED_AGENT_KEYS = new Set<string>(Object.keys(PLAIN_LABELS));

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return String(req.socket?.remoteAddress || '127.0.0.1').slice(0, 64);
}

/**
 * Strips legacy commercial AI-token wording from user-facing summaries so the UI
 * stays focused on plain hardware resource management and ETB billing.
 */
function sanitizePlainText(input: unknown, maxLen = 4000): string {
  return String(input || '')
    .replace(/\bAI\s+token(s)?\b/gi, 'compute resource$1')
    .replace(/\btoken\s+bundle(s)?\b/gi, 'service package$1')
    .replace(/\btoken\s+balance\b/gi, 'account balance')
    .replace(/\btoken\s+pricing\b/gi, 'package pricing')
    .replace(/\btoken\s+quota\b/gi, 'resource quota')
    .trim()
    .slice(0, maxLen);
}

function summarizeLiveSnapshot(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const snap = raw as Record<string, unknown>;
  const parts: string[] = [];

  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const runningServers = num(snap.runningServers);
  const totalServers = num(snap.totalServers);
  const openAlerts = num(snap.openAlerts);
  const activeOrders = num(snap.activeOrders);
  const waitingOrders = num(snap.waitingOrders);
  const paidEtb = num(snap.paidEtb);
  const dueEtb = num(snap.dueEtb);
  const totalCustomers = num(snap.totalCustomers);
  const totalPackages = num(snap.totalPackages);
  const openTickets = num(snap.openTickets);

  if (runningServers !== null && totalServers !== null) {
    parts.push(`Live servers: ${runningServers}/${totalServers} running`);
  }
  if (openAlerts !== null) parts.push(`Open alerts: ${openAlerts}`);
  if (Array.isArray(snap.problemServers) && snap.problemServers.length > 0) {
    const names = snap.problemServers
      .slice(0, 8)
      .map((s) => String(s || '').trim().slice(0, 80))
      .filter(Boolean);
    if (names.length) parts.push(`Problem servers: ${names.join(', ')}`);
  }
  if (Array.isArray(snap.warningServers) && snap.warningServers.length > 0) {
    const names = snap.warningServers
      .slice(0, 8)
      .map((s) => String(s || '').trim().slice(0, 80))
      .filter(Boolean);
    if (names.length) parts.push(`Warning servers: ${names.join(', ')}`);
  }
  if (activeOrders !== null || waitingOrders !== null) {
    parts.push(`Orders: ${activeOrders ?? 0} active, ${waitingOrders ?? 0} waiting`);
  }
  if (paidEtb !== null || dueEtb !== null) {
    parts.push(`Billing (ETB): ${paidEtb ?? 0} collected, ${dueEtb ?? 0} due`);
  }
  if (totalCustomers !== null) parts.push(`Customers: ${totalCustomers}`);
  if (totalPackages !== null) parts.push(`Active packages: ${totalPackages}`);
  if (openTickets !== null) parts.push(`Open support tickets: ${openTickets}`);

  return parts.length > 0 ? `Live Cloud Snapshot (Firestore):\n- ${parts.join('\n- ')}` : '';
}

interface HelpArticleSnippet {
  id: string;
  title: string;
  category: string;
  sourceRef: string;
  content: string;
  visibility?: string;
}

function rankHelpArticles(question: string, rawArticles: unknown, isInternal: boolean): HelpArticleSnippet[] {
  if (!Array.isArray(rawArticles)) return [];
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const safeArticles: HelpArticleSnippet[] = rawArticles
    .slice(0, 20)
    .map((a: any, idx: number) => ({
      id: String(a?.id || `art_${idx}`).slice(0, 80),
      title: String(a?.title || 'Help Guide').slice(0, 140),
      category: String(a?.category || 'General').slice(0, 60),
      sourceRef: String(a?.sourceRef || `GUIDE-${idx + 1}`).slice(0, 60),
      content: String(a?.content || '').slice(0, 1800),
      visibility: String(a?.visibility || 'public'),
    }))
    .filter((a) => a.content.length > 0 && (isInternal || a.visibility !== 'internal'));

  const scored = safeArticles
    .map((article) => {
      const hay = `${article.title} ${article.category} ${article.content}`.toLowerCase();
      const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
      return { article, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return scored.map((s) => s.article);
}

function labelForAgent(agentKey: string): string {
  return PLAIN_LABELS[agentKey]?.name || agentKey.replace(/_/g, ' ');
}

export function createFirebaseAgentsRouter(
  db: Database.Database,
  options?: {
    verifier?: (token: string) => Promise<VerifiedFirebaseToken>;
    simulatePrimaryFailure?: boolean;
  }
) {
  const router = Router();
  const requireFirebaseAuth = createFirebaseAuthMiddleware(db, { verifier: options?.verifier });

  // GET /api/live-agents/overview — Admin only
  router.get('/overview', requireFirebaseAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const overview = getMultiAgentOverview(db, req.auth!);
      const controlMap = new Map<string, any>();
      if (overview.runtimeControls && typeof overview.runtimeControls === 'object') {
        for (const [k, v] of Object.entries(overview.runtimeControls)) {
          controlMap.set(k, v);
        }
      }

      const assistants = Object.entries(PLAIN_LABELS).map(([key, meta]) => {
        const ctrl = controlMap.get(key);
        const isRunning = ctrl ? String(ctrl.status) === 'active' : true;
        const perf = (overview.agentPerformance as Record<string, any>)?.[key];
        const latestExec = Array.isArray(perf?.recentExecutions) ? perf.recentExecutions[0] : null;
        return {
          key,
          name: meta.name,
          whatItDoes: meta.whatItDoes,
          focus: meta.focus,
          isRunning,
          runs: Number(perf?.runs ?? perf?.totalRuns ?? 0),
          lastSummary: latestExec?.summary ? sanitizePlainText(latestExec.summary, 300) : null,
          lastRunAt: latestExec?.created_at || null,
        };
      });

      const approvals = (Array.isArray(overview.approvals) ? overview.approvals : []).slice(0, 30).map((a: any) => ({
        id: String(a.id),
        title: sanitizePlainText(a.title, 180),
        actionType: String(a.action_type || 'governance_action'),
        sourceAgentKey: String(a.source_agent_key || ''),
        sourceAgentName: labelForAgent(String(a.source_agent_key || '')),
        status: String(a.status || 'pending'),
        rationale: sanitizePlainText(a.rationale || a.summary || '', 400),
        financialImpactEtb: Number(a.financial_impact_usd || 0),
        requiredRoles: (() => {
          try {
            return JSON.parse(a.required_roles_json || '[]');
          } catch {
            return ['Super Administrator'];
          }
        })(),
        createdAt: a.created_at || null,
        reviewedBy: a.reviewed_by || null,
      }));

      const recentRuns = (Array.isArray(overview.recentRuns) ? overview.recentRuns : []).slice(0, 10).map((r: any) => ({
        id: String(r.id),
        taskPrompt: sanitizePlainText(r.task_prompt || '', 240),
        routingStrategy: String(r.routing_strategy || 'auto_routed'),
        participatingAgents: (() => {
          try {
            const parsed = JSON.parse(r.participating_agents_json || '[]');
            return Array.isArray(parsed) ? parsed.map((k: string) => ({ key: k, name: labelForAgent(k) })) : [];
          } catch {
            return [];
          }
        })(),
        consolidatedBrief: sanitizePlainText(r.consolidated_brief || '', 600),
        totalLatencyMs: Number(r.total_latency_ms || 0),
        createdAt: r.created_at || null,
      }));

      res.json({
        connected: true,
        assistants,
        approvals,
        recentRuns,
        metrics: {
          activeAgents: assistants.filter((a) => a.isRunning).length,
          totalAgents: assistants.length,
          pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
          totalRuns: Number(overview.metrics?.totalRuns ?? recentRuns.length),
          handoffsExecuted: Number(overview.architectureMetrics?.handoffsExecuted ?? 0),
          duplicatesPrevented: Number(overview.architectureMetrics?.duplicateTasksPrevented ?? 0),
        },
      });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Could not load orchestrator status.' });
    }
  });

  // POST /api/live-agents/orchestrate — Admin only
  router.post('/orchestrate', requireFirebaseAuth, requireInternal, async (req: Request, res: Response) => {
    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!rawQuestion) {
      res.status(400).json({ error: 'Enter a task or question for the orchestrator.' });
      return;
    }
    if (rawQuestion.length > 2000) {
      res.status(400).json({ error: 'Question must be 2,000 characters or fewer.' });
      return;
    }

    const forceRerun = Boolean(req.body?.forceRerun);
    const snapshotBlock = summarizeLiveSnapshot(req.body?.liveSnapshot);
    const fullPrompt = snapshotBlock ? `${rawQuestion}\n\n${snapshotBlock}` : rawQuestion;
    const routingStrategy =
      req.body?.routingStrategy === 'full_council' ? 'full_council' : 'auto_routed';

    try {
      const classification = classifyTaskOwnership(rawQuestion, 'internal');
      const result = await runCentralOrchestrator(db, {
        taskPrompt: fullPrompt,
        auth: req.auth!,
        routingStrategy,
        sourceScope: 'all',
        sourceIp: getClientIp(req),
        createProposals: true,
        forceRerun,
      });

      const primaryExecutedModel = String(
        result.agentOutputs?.[0]?.metering?.executedModel ||
          result.agentOutputs?.[0]?.metering?.primaryModel ||
          'grounded-engine'
      );
      const usedFallback = Boolean(
        result.agentOutputs?.some((o) => Boolean(o.metering?.failoverTriggered)) ||
          primaryExecutedModel.includes('fallback')
      );

      res.json({
        runId: result.runId,
        taskId: result.taskId || result.runId,
        routingStrategy: result.routingStrategy,
        duplicateDetected: Boolean(result.duplicateDetected),
        primaryAgent: {
          key: result.primaryAgent || classification.primaryAgent,
          name: labelForAgent(result.primaryAgent || classification.primaryAgent),
        },
        participatingAgents: (result.participatingAgents || []).map((k) => ({
          key: k,
          name: labelForAgent(k),
        })),
        interAgentMessages: (result.interAgentMessages || []).slice(0, 12).map((m: any) => ({
          fromAgent: labelForAgent(String(m.fromAgent || m.from || '')),
          toAgent: labelForAgent(String(m.toAgent || m.to || '')),
          summary: sanitizePlainText(m.summary || m.content || m.message || '', 300),
          intent: String(m.intent || m.messageType || 'handoff'),
        })),
        proposalsCreated: (result.proposalsCreated || []).map((p) => ({
          approvalId: p.approvalId,
          agentName: labelForAgent(p.agentKey),
          actionType: p.actionType,
          title: sanitizePlainText(p.title, 180),
          requiredRoles: p.requiredRoles,
        })),
        consolidatedBrief: sanitizePlainText(result.consolidatedBrief, 8000),
        totalLatencyMs: result.totalLatencyMs,
        engineMode: usedFallback ? 'grounded_fallback' : 'gemini_live',
        modelLabel: usedFallback ? 'Grounded Telemetry Engine' : primaryExecutedModel,
      });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({ error: 'The orchestrator could not complete this request. Please try again.' });
    }
  });

  // POST /api/live-agents/agents/:agentKey/run — Admin only
  router.post('/agents/:agentKey/run', requireFirebaseAuth, requireInternal, async (req: Request, res: Response) => {
    const agentKey = String(req.params.agentKey || '').trim();
    if (!ALLOWED_AGENT_KEYS.has(agentKey)) {
      res.status(404).json({ error: 'Assistant not found.' });
      return;
    }

    const meta = PLAIN_LABELS[agentKey];
    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (rawQuestion.length > 2000) {
      res.status(400).json({ error: 'Question must be 2,000 characters or fewer.' });
      return;
    }

    const basePrompt = rawQuestion || `Provide a concise operational status check for ${meta.name}.`;
    const snapshotBlock = summarizeLiveSnapshot(req.body?.liveSnapshot);
    const fullPrompt = snapshotBlock ? `${basePrompt}\n\n${snapshotBlock}` : basePrompt;

    try {
      const result = await invokeSpecializedAgent(db, {
        agentKey: agentKey as SpecializedAgentKey,
        auth: req.auth!,
        taskPrompt: fullPrompt,
        sourceScope: 'all',
        sourceIp: getClientIp(req),
        createProposalIfActionable: true,
        forceRerun: Boolean(req.body?.forceRerun),
      });

      const executedModel = String(result.metering?.executedModel || 'grounded-engine');
      const usedFallback = Boolean(result.metering?.failoverTriggered) || executedModel.includes('fallback');

      res.json({
        agentKey,
        agentName: meta.name,
        status: result.status || 'completed',
        answer: sanitizePlainText(result.answer, 8000),
        handoff: result.handoff
          ? {
              reason: sanitizePlainText(result.handoff.reason, 280),
              ownerAgentName: labelForAgent(result.handoff.ownerAgentKey),
            }
          : null,
        proposedAction: result.proposedAction
          ? {
              approvalId: result.proposedAction.approvalId,
              title: sanitizePlainText(result.proposedAction.title, 180),
              actionType: result.proposedAction.actionType,
            }
          : null,
        latencyMs: result.latencyMs,
        engineMode: usedFallback ? 'grounded_fallback' : 'gemini_live',
        modelLabel: usedFallback ? 'Grounded Telemetry Engine' : executedModel,
      });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({ error: 'This assistant could not finish the check right now.' });
    }
  });

  // POST /api/live-agents/agents/:agentKey/toggle — Admin only
  router.post('/agents/:agentKey/toggle', requireFirebaseAuth, requireInternal, (req: Request, res: Response) => {
    const agentKey = String(req.params.agentKey || '').trim();
    if (!ALLOWED_AGENT_KEYS.has(agentKey)) {
      res.status(404).json({ error: 'Assistant not found.' });
      return;
    }
    const running = Boolean(req.body?.running);
    try {
      updateAgentRuntimeControl(db, {
        agentKey,
        status: running ? 'active' : 'paused',
        notes: running ? 'Started from AI Assistants page' : 'Paused from AI Assistants page',
        auth: req.auth!,
        sourceIp: getClientIp(req),
      });
      res.json({ agentKey, isRunning: running });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Could not update assistant status.' });
    }
  });

  // POST /api/live-agents/approvals/:id/review — Admin only
  router.post('/approvals/:id/review', requireFirebaseAuth, requireInternal, (req: Request, res: Response) => {
    const approvalId = String(req.params.id || '').trim();
    const decision = req.body?.decision;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 400) : undefined;

    if (!approvalId || approvalId.length > 120) {
      res.status(400).json({ error: 'Invalid approval ID.' });
      return;
    }
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
      return;
    }

    try {
      const result = reviewAuthorityApproval(db, {
        approvalId,
        decision,
        reviewNotes: note,
        auth: req.auth!,
        sourceIp: getClientIp(req),
      });
      res.json({
        approvalId,
        decision,
        status: decision === 'approve' ? 'approved' : 'rejected',
        result,
      });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Could not record your approval decision.' });
    }
  });

  // POST /api/live-agents/support — Signed-in admin OR customer (strictly scoped)
  router.post('/support', requireFirebaseAuth, async (req: Request, res: Response) => {
    const rawQuestion = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!rawQuestion) {
      res.status(400).json({ error: 'Support question is required.' });
      return;
    }
    if (rawQuestion.length > 1500) {
      res.status(400).json({ error: 'Question must be 1,500 characters or fewer.' });
      return;
    }

    const isInternal = req.auth!.scope === 'internal';
    const matchedArticles = rankHelpArticles(rawQuestion, req.body?.articles, isInternal);
    const articlesContext = matchedArticles.length
      ? matchedArticles
          .map((a, i) => `[SRC-${i + 1}] ${a.title} (${a.category}, ${a.sourceRef}):\n${a.content}`)
          .join('\n\n')
      : 'No matching help articles were found in the current knowledge base.';

    try {
      const secured = await executeSecuredAgent(db, {
        agentType: 'customer_support',
        auth: req.auth!,
        customerId: isInternal ? null : req.auth!.customerId,
        sourceIp: getClientIp(req),
        simulatePrimaryFailure: Boolean(options?.simulatePrimaryFailure),
        systemInstruction:
          `You are the ACCTS Help Desk Assistant. Answer clearly and concisely in plain English using ONLY the provided help articles. Cite [SRC-n] references when relevant. Never fabricate pricing or account balances. Do not discuss internal credentials or other customers.\n\n${STANDARDIZED_REPORT_INSTRUCTION}`,
        prompt: `Authorized Help Articles:\n${articlesContext}\n\nQuestion: ${rawQuestion}`,
        userInputToScan: rawQuestion,
        deterministicFallback: () => {
          if (matchedArticles.length === 0) {
            return 'I could not find an exact match for that in our help articles. Please open a support ticket and our team will reply directly.';
          }
          const top = matchedArticles[0];
          const extra = matchedArticles.slice(1, 3).map((a, idx) => `- [SRC-${idx + 2}] ${a.title} (${a.category})`);
          return (
            `From "${top.title}" (${top.category} · [SRC-1]):\n\n${top.content}` +
            (extra.length ? `\n\nRelated guides:\n${extra.join('\n')}` : '')
          );
        },
      });

      const usedFallback = Boolean(secured.completion?.failoverTriggered);
      res.json({
        answer: sanitizePlainText(secured.completion?.text, 5000),
        sources: matchedArticles.map((a, idx) => ({
          tag: `SRC-${idx + 1}`,
          title: a.title,
          category: a.category,
          sourceRef: a.sourceRef,
        })),
        engineMode: usedFallback ? 'grounded_fallback' : 'gemini_live',
      });
    } catch (err) {
      if (err instanceof AgentSecurityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(502).json({ error: 'The help assistant could not answer right now. Try again shortly.' });
    }
  });

  return router;
}
