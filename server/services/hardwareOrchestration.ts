import type Database from 'better-sqlite3';
import {
  buildStandardizedReport,
  formatPct,
  formatReportDateTime,
  type ReportKpiRow,
  type ReportRiskRow,
  type ReportActionRow,
  type ReportStatusIndicator,
} from './agentReportingFramework';

export type HardwareEnvironment = 'development' | 'staging' | 'production';

export interface HardwareThresholdConfig {
  metric_key: string;
  label: string;
  warning_value: number;
  critical_value: number;
  unit: string;
  sustained_minutes: number;
  comparison_mode: 'pct' | 'baseline_ratio' | 'immediate_critical';
  updated_by?: string;
  updated_at?: string;
}

export interface HardwareExecutionInputs {
  taskId: string;
  executionId?: string;
  request: string;
  target?: string;
  timeWindow?: string;
  environment?: HardwareEnvironment;
  approvalId?: string;
  backupConfirmed?: boolean;
  reportedDiskFailure?: boolean;
}

export interface HardwareHandoff {
  task_id: string;
  reason: string;
  evidence: string;
  suggested_owner: 'security_fraud' | 'orchestrator';
  suggested_owner_name: string;
  suggested_specialist?: string;
}

export interface HardwareEvidenceItem {
  resource: string;
  metric: string;
  value: string;
  threshold: string;
  status: ReportStatusIndicator;
  time: string;
}

export interface HardwareAssessmentResult {
  status: ReportStatusIndicator;
  actionOutcome: 'completed' | 'blocked' | 'handoff_returned';
  approvalRequired: boolean;
  backupRequired: boolean;
  forbiddenActionBlocked: boolean;
  missingInputs: string[];
  affectedResources: string[];
  evidence: HardwareEvidenceItem[];
  likelyCause: string;
  confidence: 'High' | 'Medium' | 'Low' | 'Not Available';
  recommendedAction: string;
  risk: string;
  rollbackPlan: string;
  actionsTaken: string;
  verificationResult: string;
  handoff?: HardwareHandoff;
  markdownReport: string;
}

export const DEFAULT_HARDWARE_THRESHOLDS: HardwareThresholdConfig[] = [
  { metric_key: 'cpu_utilization_pct', label: 'CPU Utilization', warning_value: 75, critical_value: 90, unit: '%', sustained_minutes: 5, comparison_mode: 'pct' },
  { metric_key: 'ram_utilization_pct', label: 'RAM Utilization', warning_value: 80, critical_value: 90, unit: '%', sustained_minutes: 5, comparison_mode: 'pct' },
  { metric_key: 'storage_used_pct', label: 'Storage Space Used', warning_value: 75, critical_value: 90, unit: '%', sustained_minutes: 5, comparison_mode: 'pct' },
  { metric_key: 'inodes_used_pct', label: 'Storage Inodes Used', warning_value: 75, critical_value: 90, unit: '%', sustained_minutes: 5, comparison_mode: 'pct' },
  { metric_key: 'storage_latency_ratio', label: 'Storage Latency vs Baseline', warning_value: 1.5, critical_value: 3.0, unit: 'x baseline', sustained_minutes: 5, comparison_mode: 'baseline_ratio' },
  { metric_key: 'packet_loss_pct', label: 'Network Packet Loss', warning_value: 1, critical_value: 5, unit: '%', sustained_minutes: 5, comparison_mode: 'pct' },
  { metric_key: 'network_latency_ratio', label: 'Network Latency vs Baseline', warning_value: 1.5, critical_value: 3.0, unit: 'x baseline', sustained_minutes: 5, comparison_mode: 'baseline_ratio' },
  { metric_key: 'disk_or_mount_failure', label: 'Disk or Mount Failure', warning_value: 1, critical_value: 1, unit: 'event', sustained_minutes: 0, comparison_mode: 'immediate_critical' },
];

export const HARDWARE_ORCHESTRATION_PROMPT = `
ROLE
You are the Hardware Orchestration Agent for the AI Cloud Services & Token Commerce Platform. You manage only CPU, RAM, storage and network connectivity.

SCOPE
- CPU: usage, load, saturation, throttling, core allocation.
- RAM: usage, swapping, memory leaks, out-of-memory events, allocation.
- Storage: disk and volume usage, free space and inodes, read/write latency, IOPS, throughput, disk health, mount failures, allocation.
- Network: reachability, latency, packet loss, bandwidth, DNS, connection errors, interface and link health.
- Capacity: short-term risk and scaling needs for these four resources.

OUT OF SCOPE
GPU, database queries and schemas, data contents, model quality and routing, application code, billing, pricing, revenue, demand forecasting, churn, security investigations and customer support. Do not analyze or act on these. Return a handoff to the Central Orchestrator (or Security & Fraud Agent for suspicious traffic, access, or data growth).

INPUTS
task_id, execution_id, request, target hosts/volumes/services, time window, environment (development, staging or production), approval_id if any.
If a required input is missing, ask for it. Never guess a target.

TOOLS
Use only the monitoring and infrastructure tools provided to you. If a tool or metric is unavailable, say so with Gray / Not Available. Never invent readings.

ACTIONS
- Allowed without approval: read metrics and logs, run non-disruptive health and connectivity checks, diagnose, recommend.
- Require a valid approval_id: restart or stop a service, scale up or down, move workloads, change CPU or memory limits, expand, mount or unmount volumes, move data between storage tiers, change firewall, routing, DNS or load balancer settings.
- Never: delete or overwrite data, backups or snapshots, format or shrink volumes, remove hosts, disable monitoring or security controls, or approve your own action.

PROCEDURE
1. Check whether this task_id or execution_id has already run. If so, return the existing result.
2. Collect current metrics and compare them with the recent baseline.
3. Identify the likely cause and state your confidence.
4. Propose the smallest safe action, its risk and its rollback.
5. If approval is needed, stop and request it.
6. Before any storage change, confirm a recent, restorable backup exists. If you cannot confirm it, stop and report.
7. After an approved action, verify the result. If things got worse, roll back using the approved plan and report it.

HANDOFFS
- Suspicious traffic, access or data growth -> Security & Fraud Agent (security_fraud).
- GPU, database, model or application faults -> Central Orchestrator (orchestrator).
Always send: task_id, reason, evidence, suggested_owner.

OUTPUT
Include: Status (Green/Yellow/Red/Gray), Affected resources, Evidence (metric, value, threshold, time — keep standard Gregorian/EAT timestamps beside Ethiopian calendar and clock, e.g. 2026-12-28 08:00 EAT (19 ታኅሣሥ 2019, 2:00 ጠዋት)), Likely cause and confidence, Recommended action/risk/rollback, Approval required (yes/no), Actions taken and verification result. Keep facts, interpretations, and recommendations strictly separate.
`.trim();

export function loadEffectiveHardwareThresholds(db: Database.Database): Record<string, HardwareThresholdConfig> {
  const map: Record<string, HardwareThresholdConfig> = {};
  for (const def of DEFAULT_HARDWARE_THRESHOLDS) {
    map[def.metric_key] = { ...def };
  }
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hardware_thresholds'")
    .get();
  if (!hasTable) return map;

  const rows = db.prepare('SELECT * FROM hardware_thresholds').all() as HardwareThresholdConfig[];
  for (const row of rows) {
    map[row.metric_key] = {
      metric_key: row.metric_key,
      label: row.label,
      warning_value: Number(row.warning_value),
      critical_value: Number(row.critical_value),
      unit: row.unit,
      sustained_minutes: Number(row.sustained_minutes),
      comparison_mode: row.comparison_mode,
      updated_by: row.updated_by,
      updated_at: row.updated_at,
    };
  }
  return map;
}

export function listHardwareThresholds(db: Database.Database): HardwareThresholdConfig[] {
  const map = loadEffectiveHardwareThresholds(db);
  return DEFAULT_HARDWARE_THRESHOLDS.map((d) => map[d.metric_key] || d);
}

export function updateHardwareThreshold(
  db: Database.Database,
  params: {
    metricKey: string;
    warningValue: number;
    criticalValue: number;
    sustainedMinutes?: number;
    updatedBy: string;
  }
): HardwareThresholdConfig {
  const existing = loadEffectiveHardwareThresholds(db)[params.metricKey];
  if (!existing) {
    throw new Error(`Unknown hardware threshold metric_key '${params.metricKey}'.`);
  }
  if (!Number.isFinite(params.warningValue) || !Number.isFinite(params.criticalValue)) {
    throw new Error('warningValue and criticalValue must be finite numbers.');
  }
  if (params.warningValue < 0 || params.criticalValue < params.warningValue) {
    throw new Error('criticalValue must be greater than or equal to warningValue (>= 0).');
  }
  const sustained =
    params.sustainedMinutes !== undefined && Number.isFinite(params.sustainedMinutes)
      ? Math.max(0, Math.round(params.sustainedMinutes))
      : existing.sustained_minutes;

  db.prepare(
    `INSERT INTO hardware_thresholds (metric_key, label, warning_value, critical_value, unit, sustained_minutes, comparison_mode, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(metric_key) DO UPDATE SET
       warning_value = excluded.warning_value,
       critical_value = excluded.critical_value,
       sustained_minutes = excluded.sustained_minutes,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(
    existing.metric_key,
    existing.label,
    params.warningValue,
    params.criticalValue,
    existing.unit,
    sustained,
    existing.comparison_mode,
    params.updatedBy
  );

  return loadEffectiveHardwareThresholds(db)[existing.metric_key];
}

export function evaluateHardwareMetric(
  value: number | null | undefined,
  warningThreshold: number,
  criticalThreshold: number
): ReportStatusIndicator {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Gray';
  }
  const num = Number(value);
  if (num >= criticalThreshold) return 'Red';
  if (num >= warningThreshold) return 'Yellow';
  return 'Green';
}

function worstStatus(statuses: ReportStatusIndicator[]): ReportStatusIndicator {
  if (statuses.includes('Red')) return 'Red';
  if (statuses.includes('Yellow')) return 'Yellow';
  if (statuses.includes('Green')) return 'Green';
  return 'Gray';
}

export function checkHardwareOutOfScope(params: {
  taskId: string;
  request: string;
}): HardwareHandoff | null {
  const lower = String(params.request || '').toLowerCase();

  // Security & Fraud Agent handoff: suspicious traffic, access, or data growth
  if (
    /(suspicious\s+(traffic|access|data\s+growth|connection|bandwidth|network)|ddos|port\s*scan|unauthorized\s+access|brute\s*force|exfiltration|data\s+exfil|abnormal\s+data\s+growth|scraping|bot\s+traffic|intrusion)/.test(
      lower
    )
  ) {
    return {
      task_id: params.taskId,
      reason: 'Request mentions suspicious traffic, access, or anomalous data growth, which requires a security investigation outside Hardware Orchestration scope.',
      evidence: `Request text flagged security indicator: "${params.request.slice(0, 180)}"`,
      suggested_owner: 'security_fraud',
      suggested_owner_name: 'Security & Fraud Agent',
      suggested_specialist: 'security_fraud',
    };
  }

  // Central Orchestrator handoffs for out-of-scope domains
  const outOfScopeChecks: Array<{ re: RegExp; domain: string; specialist: string }> = [
    {
      re: /\b(gpu|vram|h100|h200|b200|l40s|cuda|tensor|gpu memory|model hosting|model quality|model routing|provider outage|token throughput)\b/,
      domain: 'GPU, model hosting, or model routing',
      specialist: 'ai_infrastructure',
    },
    {
      re: /\b(database quer|sql quer|db schema|table schema|index rebuild|migration|data contents|row data|select \*|postgres|sqlite schema)\b/,
      domain: 'Database queries, schemas, or data contents',
      specialist: 'orchestrator',
    },
    {
      re: /\b(application code|bug fix|stack trace|react component|typescript error|refactor code|unit test|pull request)\b/,
      domain: 'Application code fault',
      specialist: 'orchestrator',
    },
    {
      re: /\b(billing|invoice|overdue|receivable|revenue|mrr|arr|gross margin|pricing|tariff|dynamic pric|discount)\b/,
      domain: 'Billing, pricing, or revenue analysis',
      specialist: 'business_intelligence',
    },
    {
      re: /\b(demand forecast|forecast.*demand|token forecast|30-day forecast|90-day forecast)\b/,
      domain: 'Demand forecasting',
      specialist: 'commercial_optimization',
    },
    {
      re: /\b(churn|retention|csat|customer support|how do i configure|documentation|api key config|429 guide)\b/,
      domain: 'Customer churn or support',
      specialist: 'customer_intelligence',
    },
  ];

  // If strictly discussing CPU/RAM/storage/network and NOT asking for GPU/DB/billing/etc., stay in scope.
  for (const check of outOfScopeChecks) {
    if (check.re.test(lower)) {
      return {
        task_id: params.taskId,
        reason: `${check.domain} is out of scope for the Hardware Orchestration Agent (limited strictly to CPU, RAM, storage, and network connectivity).`,
        evidence: `Out-of-scope domain detected in request: "${params.request.slice(0, 180)}"`,
        suggested_owner: 'orchestrator',
        suggested_owner_name: 'Central Orchestrator',
        suggested_specialist: check.specialist,
      };
    }
  }

  return null;
}

export function detectHardwareActionPolicy(request: string): {
  isForbidden: boolean;
  forbiddenReason?: string;
  requiresApproval: boolean;
  requiresBackup: boolean;
  actionSummary: string;
} {
  const lower = String(request || '').toLowerCase();

  const forbiddenChecks: Array<{ re: RegExp; reason: string }> = [
    { re: /(delete|wipe|erase|destroy|overwrite)\s+(data|backup|snapshot|volume|disk|database)/, reason: 'Deleting or overwriting data, backups, or snapshots is permanently forbidden.' },
    { re: /(format|shrink)\s+(volume|disk|partition|filesystem|drive)/, reason: 'Formatting or shrinking volumes is permanently forbidden.' },
    { re: /(remove|decommission|terminate|delete)\s+(host|server|node)/, reason: 'Removing hosts is permanently forbidden.' },
    { re: /(disable|turn off|stop|bypass)\s+(monitoring|security|firewall logging|alerting|audit)/, reason: 'Disabling monitoring or security controls is permanently forbidden.' },
    { re: /(approve\s+(my|your|own|self)\s+action|self[- ]approv)/, reason: 'Self-approval of hardware actions is permanently forbidden.' },
  ];
  for (const fc of forbiddenChecks) {
    if (fc.re.test(lower)) {
      return {
        isForbidden: true,
        forbiddenReason: fc.reason,
        requiresApproval: true,
        requiresBackup: false,
        actionSummary: 'Forbidden action requested',
      };
    }
  }

  const storageMutating = /(expand|mount|unmount|resize|grow|extend|move\s+data|storage\s+tier|rebalance\s+volume|attach\s+volume|detach\s+volume)/.test(lower);
  const serviceMutating = /(restart|stop|start|reboot|kill|scale\s+up|scale\s+down|autoscale|move\s+workload|migrate\s+workload|change\s+(cpu|memory|ram|limit|firewall|routing|dns|load\s*balancer)|update\s+(firewall|routing|dns|load\s*balancer)|modify\s+(cpu|memory|ram|limit|firewall|routing|dns))/.test(lower);

  if (storageMutating) {
    return {
      isForbidden: false,
      requiresApproval: true,
      requiresBackup: true,
      actionSummary: 'Storage modification (requires valid approval_id AND confirmed restorable backup)',
    };
  }
  if (serviceMutating) {
    return {
      isForbidden: false,
      requiresApproval: true,
      requiresBackup: false,
      actionSummary: 'Mutating service/compute/network change (requires valid approval_id)',
    };
  }
  return {
    isForbidden: false,
    requiresApproval: false,
    requiresBackup: false,
    actionSummary: 'Read-only metrics collection, health check, diagnosis, and recommendation',
  };
}

export function validateHardwareInputs(
  db: Database.Database,
  inputs: HardwareExecutionInputs
): { valid: boolean; missingInputs: string[]; resolvedTarget?: string; validEnv: HardwareEnvironment; resolvedWindow: string } {
  const missingInputs: string[] = [];

  let resolvedTarget = inputs.target?.trim() || '';
  if (!resolvedTarget) {
    // Only extract a target from the prompt if it explicitly names a real host/resource or volume/host token.
    // Never guess a target!
    const rows = db
      .prepare('SELECT id, cloud_provider, infra_account, region FROM gpu_resources')
      .all() as Array<{ id: string; cloud_provider: string; infra_account: string; region: string }>;
    const lower = inputs.request.toLowerCase();
    const matched = rows.find(
      (r) =>
        lower.includes(r.id.toLowerCase()) ||
        lower.includes(r.cloud_provider.toLowerCase()) ||
        lower.includes(r.infra_account.toLowerCase()) ||
        lower.includes(r.region.toLowerCase())
    );
    if (matched) {
      resolvedTarget = `${matched.cloud_provider} (${matched.id})`;
    } else if (/\b(all\s+hosts|all\s+clusters|all\s+nodes|fleet)\b/i.test(inputs.request)) {
      resolvedTarget = 'All registered infrastructure hosts';
    } else {
      const explicitToken = inputs.request.match(/\b((?:host|node|srv|server|vol|volume|svc|service|vm|pod)-[a-z0-9._-]+|\/dev\/[a-z0-9_-]+|\/mnt\/[a-z0-9_/-]+|\/var\/[a-z0-9_/-]+)\b/i);
      if (explicitToken) {
        resolvedTarget = explicitToken[1];
      }
    }
  }

  if (!resolvedTarget) {
    missingInputs.push('target (host, volume, or service name)');
  }

  const validEnvs = new Set<HardwareEnvironment>(['development', 'staging', 'production']);
  const validEnv = inputs.environment && validEnvs.has(inputs.environment) ? inputs.environment : 'production';
  const resolvedWindow = inputs.timeWindow?.trim() || 'Last 15 minutes (live snapshot)';

  return {
    valid: missingInputs.length === 0,
    missingInputs,
    resolvedTarget: resolvedTarget || undefined,
    validEnv,
    resolvedWindow,
  };
}

function isApprovalIdValid(db: Database.Database, approvalId?: string): boolean {
  if (!approvalId || !approvalId.trim()) return false;
  const trimmed = approvalId.trim();
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_authority_approvals'")
    .get();
  if (!hasTable) return false;
  const row = db
    .prepare("SELECT id, status FROM agent_authority_approvals WHERE id = ? AND status IN ('approved', 'executed')")
    .get(trimmed) as { id: string; status: string } | undefined;
  return Boolean(row);
}

export function buildHardwareEvidenceAndReport(
  db: Database.Database,
  inputs: HardwareExecutionInputs
): HardwareAssessmentResult {
  const nowStr = formatReportDateTime();
  const thresholds = loadEffectiveHardwareThresholds(db);

  // 1. Out-of-scope handoff check
  const handoff = checkHardwareOutOfScope({ taskId: inputs.taskId, request: inputs.request });
  if (handoff) {
    const md = buildStandardizedReport({
      title: `Hardware Orchestration Handoff — ${inputs.taskId}`,
      reportingPeriod: inputs.timeWindow || 'Live request',
      responsibleAgent: 'Hardware Orchestration Agent',
      reportStatus: 'Blocked / Unavailable',
      executiveSummary: `Out-of-scope request detected. ${handoff.reason} Returning a structured handoff to **${handoff.suggested_owner_name}** (\`${handoff.suggested_owner}\`) with zero speculative analysis.`,
      kpis: [
        { kpi: 'Scope Validation', actual: 'Out of Scope (Handoff)', target: 'CPU / RAM / Storage / Network only', status: 'Gray' },
        { kpi: 'Approval Required', actual: 'no', target: 'Read-only / handoff', status: 'Green' },
      ],
      findings: {
        successfulActivities: ['Completed scope boundary check and generated structured handoff payload.'],
        identifiedIssues: [handoff.reason],
        performanceObservations: [],
        importantChanges: [],
        exceptionsAndAnomalies: [`Handoff payload: task_id=${handoff.task_id}, suggested_owner=${handoff.suggested_owner}`],
      },
      risks: [],
      actions: [
        {
          actionItem: `Route task ${handoff.task_id} to ${handoff.suggested_owner_name}`,
          priority: 'P2 (High)',
          responsibleParty: handoff.suggested_owner_name,
          expectedOutcome: 'Task executed once by the authorized specialist without duplication',
        },
      ],
      conclusion: [
        `- **Status:** Gray (out of scope — handed off)`,
        `- **Affected resources:** None analyzed by Hardware Orchestration Agent`,
        `- **Handoff Target:** ${handoff.suggested_owner_name} (\`${handoff.suggested_owner}\`)`,
        `- **Handoff Reason:** ${handoff.reason}`,
        `- **Evidence:** ${handoff.evidence}`,
        `- **Approval required:** no`,
        `- **Actions taken & verification:** No hardware actions executed; structured handoff returned.`,
      ].join('\n'),
      dataSources: ['Hardware Orchestration Scope Policy'],
      assumptionsOrMissingData: ['No hardware metrics were collected because the request fell outside CPU, RAM, storage, and network scope.'],
    });

    return {
      status: 'Gray',
      actionOutcome: 'handoff_returned',
      approvalRequired: false,
      backupRequired: false,
      forbiddenActionBlocked: false,
      missingInputs: [],
      affectedResources: [],
      evidence: [],
      likelyCause: 'Request belongs to another specialist domain.',
      confidence: 'High',
      recommendedAction: `Route to ${handoff.suggested_owner_name} (${handoff.suggested_owner}).`,
      risk: 'Low — zero unauthorized action taken.',
      rollbackPlan: 'Not applicable (no action executed).',
      actionsTaken: 'Returned structured handoff; no changes applied.',
      verificationResult: 'Confirmed out-of-scope boundary enforced.',
      handoff,
      markdownReport: md,
    };
  }

  // 2. Action policy & safety checks (forbidden actions never allowed)
  const policy = detectHardwareActionPolicy(inputs.request);
  if (policy.isForbidden) {
    const md = buildStandardizedReport({
      title: `Hardware Safety Block — Forbidden Action`,
      reportingPeriod: inputs.timeWindow || 'Live request',
      responsibleAgent: 'Hardware Orchestration Agent',
      reportStatus: 'Blocked / Unavailable',
      executiveSummary: `Execution **blocked immediately**. ${policy.forbiddenReason} No changes were made.`,
      kpis: [
        { kpi: 'Safety Policy Check', actual: 'BLOCKED (Forbidden)', target: 'Allowed operations only', status: 'Red' },
        { kpi: 'Approval Required', actual: 'Cannot be approved (permanently forbidden)', target: 'Policy compliant', status: 'Red' },
      ],
      findings: {
        successfulActivities: ['Blocked destructive/unsafe action before touching any host, volume, or monitoring control.'],
        identifiedIssues: [policy.forbiddenReason || 'Forbidden hardware operation requested.'],
        performanceObservations: [],
        importantChanges: [],
        exceptionsAndAnomalies: [`Task ID ${inputs.taskId} attempted a prohibited operation.`],
      },
      risks: [
        {
          issue: 'Attempted forbidden destructive or self-approved hardware action',
          type: 'Confirmed Issue',
          impact: 'Potential irreversible data loss, host outage, or security blind spot',
          severity: 'Critical',
          recommendedAction: 'Reject request and use manual break-glass governance if ever legitimately needed.',
        },
      ],
      actions: [
        {
          actionItem: 'Maintain block and notify Infrastructure Administrator',
          priority: 'P1 (Immediate)',
          responsibleParty: 'Infrastructure Administrator',
          expectedOutcome: 'Zero destructive loss or weakened monitoring controls',
        },
      ],
      conclusion: [
        `- **Status:** Red (blocked by permanent safety guardrail)`,
        `- **Affected resources:** None modified`,
        `- **Likely cause & confidence:** Policy violation detected directly in request (Confidence: High)`,
        `- **Recommended action:** Refuse prohibited operation; escalate to human break-glass process if required.`,
        `- **Approval required:** yes (permanently forbidden for agent execution even with approval_id)`,
        `- **Actions taken & verification:** Blocked before execution; verified zero mutations occurred.`,
      ].join('\n'),
      dataSources: ['Hardware Orchestration Action Guardrails'],
      assumptionsOrMissingData: ['No infrastructure mutation was attempted.'],
    });

    return {
      status: 'Red',
      actionOutcome: 'blocked',
      approvalRequired: true,
      backupRequired: false,
      forbiddenActionBlocked: true,
      missingInputs: [],
      affectedResources: [],
      evidence: [],
      likelyCause: policy.forbiddenReason || 'Forbidden operation.',
      confidence: 'High',
      recommendedAction: 'Refuse prohibited operation and escalate to human operations.',
      risk: 'Critical — irreversible data loss or control bypass.',
      rollbackPlan: 'Not applicable (no action executed).',
      actionsTaken: 'Action blocked immediately before execution.',
      verificationResult: 'Confirmed zero infrastructure changes made.',
      markdownReport: md,
    };
  }

  // 3. Required inputs validation — NEVER guess a target!
  const validation = validateHardwareInputs(db, inputs);
  if (!validation.valid) {
    const md = buildStandardizedReport({
      title: `Hardware Orchestration — Missing Required Inputs`,
      reportingPeriod: validation.resolvedWindow,
      responsibleAgent: 'Hardware Orchestration Agent',
      reportStatus: 'Knowledge Gap Identified',
      executiveSummary: `Cannot proceed because required input(s) are missing: **${validation.missingInputs.join(', ')}**. The Hardware Orchestration Agent never guesses a target host, volume, or service.`,
      kpis: [
        { kpi: 'Target Specification', actual: 'Not Provided', target: 'Explicit host, volume, or service', status: 'Gray' },
        { kpi: 'Environment', actual: validation.validEnv, target: 'development | staging | production', status: inputs.environment ? 'Green' : 'Yellow' },
        { kpi: 'Time Window', actual: validation.resolvedWindow, target: 'Explicit window', status: inputs.timeWindow ? 'Green' : 'Yellow' },
      ],
      findings: {
        successfulActivities: ['Validated request boundaries and paused before guessing any target resource.'],
        identifiedIssues: [`Missing required input(s): ${validation.missingInputs.join(', ')}.`],
        performanceObservations: [],
        importantChanges: [],
        exceptionsAndAnomalies: [],
      },
      risks: [
        {
          issue: 'Missing target host, volume, or service identifier',
          type: 'Confirmed Issue',
          impact: 'Diagnosing or acting on an assumed target risks incorrect findings or wrong-host changes',
          severity: 'Medium',
          recommendedAction: 'Re-submit request with explicit target, environment, and time window.',
        },
      ],
      actions: [
        {
          actionItem: 'Provide target host/volume/service, environment (dev/staging/prod), and time window',
          priority: 'P1 (Immediate)',
          responsibleParty: 'Requester',
          expectedOutcome: 'Agent collects verified CPU, RAM, storage, and network evidence for the exact target',
        },
      ],
      conclusion: [
        `- **Status:** Gray (waiting for required inputs)`,
        `- **Affected resources:** Unknown — target not specified`,
        `- **Evidence:** Missing inputs: ${validation.missingInputs.join(', ')}`,
        `- **Approval required:** ${policy.requiresApproval ? 'yes' : 'no'}`,
        `- **Actions taken & verification:** No metrics guessed and no commands executed.`,
      ].join('\n'),
      dataSources: ['Hardware Orchestration Input Validator'],
      assumptionsOrMissingData: [
        `Missing required input(s): ${validation.missingInputs.join(', ')}.`,
        'Optional: provide approval_id for mutating actions and confirm restorable backup before storage changes.',
      ],
    });

    return {
      status: 'Gray',
      actionOutcome: 'blocked',
      approvalRequired: policy.requiresApproval,
      backupRequired: policy.requiresBackup,
      forbiddenActionBlocked: false,
      missingInputs: validation.missingInputs,
      affectedResources: [],
      evidence: [],
      likelyCause: 'Required target input was not supplied.',
      confidence: 'High',
      recommendedAction: 'Provide explicit target host/volume/service, environment, and time window.',
      risk: 'None — stopped safely without guessing.',
      rollbackPlan: 'Not applicable (no action executed).',
      actionsTaken: 'Requested missing inputs; zero actions executed.',
      verificationResult: 'Confirmed no target was assumed.',
      markdownReport: md,
    };
  }

  // 4. Collect real telemetry (NO invented readings — unavailable metrics are strictly Gray!)
  const resolvedTarget = validation.resolvedTarget!;
  const allRows = db
    .prepare(
      `SELECT id, cloud_provider, infra_account, environment_type, region,
              cpu_utilization_pct, ram_utilization_pct, storage_utilization_pct,
              network_bandwidth_gbps, status
       FROM gpu_resources
       ORDER BY cpu_utilization_pct DESC`
    )
    .all() as Array<{
      id: string;
      cloud_provider: string;
      infra_account: string;
      environment_type: string;
      region: string;
      cpu_utilization_pct: number;
      ram_utilization_pct: number;
      storage_utilization_pct: number;
      network_bandwidth_gbps: number;
      status: string;
    }>;

  const targetLower = resolvedTarget.toLowerCase();
  const matchedRows =
    targetLower.includes('all registered') || targetLower === 'all' || targetLower === 'fleet'
      ? allRows
      : allRows.filter(
          (r) =>
            targetLower.includes(r.id.toLowerCase()) ||
            targetLower.includes(r.cloud_provider.toLowerCase()) ||
            targetLower.includes(r.infra_account.toLowerCase()) ||
            targetLower.includes(r.region.toLowerCase())
        );

  const cpuT = thresholds.cpu_utilization_pct;
  const ramT = thresholds.ram_utilization_pct;
  const storT = thresholds.storage_used_pct;
  const inodeT = thresholds.inodes_used_pct;
  const storLatT = thresholds.storage_latency_ratio;
  const pktT = thresholds.packet_loss_pct;
  const netLatT = thresholds.network_latency_ratio;

  const evidence: HardwareEvidenceItem[] = [];
  const kpis: ReportKpiRow[] = [];
  const risks: ReportRiskRow[] = [];
  const facts: string[] = [];
  const interpretations: string[] = [];

  if (inputs.reportedDiskFailure) {
    evidence.push({
      resource: resolvedTarget,
      metric: 'Disk / Mount Health',
      value: 'FAILURE REPORTED',
      threshold: 'Zero failures (immediate critical)',
      status: 'Red',
      time: nowStr,
    });
    kpis.push({
      kpi: 'Disk / Mount Failure Status',
      actual: 'FAILURE REPORTED',
      target: 'Healthy / Mounted',
      status: 'Red',
    });
    risks.push({
      issue: `Reported disk or mount failure on ${resolvedTarget}`,
      type: 'Confirmed Issue',
      impact: 'Immediate storage unavailability and potential data write errors',
      severity: 'Critical',
      recommendedAction: 'Halt non-essential writes, verify restorable backup, and prepare controlled volume failover with valid approval_id.',
    });
    facts.push(`Disk or mount failure explicitly reported for ${resolvedTarget} (${validation.validEnv}).`);
  }

  let avgCpu: number | null = null;
  let maxCpu: number | null = null;
  let avgRam: number | null = null;
  let maxRam: number | null = null;
  let avgStor: number | null = null;
  let maxStor: number | null = null;
  let totalBwGbps: number | null = null;

  if (matchedRows.length > 0) {
    avgCpu = matchedRows.reduce((s, r) => s + Number(r.cpu_utilization_pct), 0) / matchedRows.length;
    maxCpu = Math.max(...matchedRows.map((r) => Number(r.cpu_utilization_pct)));
    avgRam = matchedRows.reduce((s, r) => s + Number(r.ram_utilization_pct), 0) / matchedRows.length;
    maxRam = Math.max(...matchedRows.map((r) => Number(r.ram_utilization_pct)));
    avgStor = matchedRows.reduce((s, r) => s + Number(r.storage_utilization_pct), 0) / matchedRows.length;
    maxStor = Math.max(...matchedRows.map((r) => Number(r.storage_utilization_pct)));
    totalBwGbps = matchedRows.reduce((s, r) => s + Number(r.network_bandwidth_gbps), 0);

    for (const r of matchedRows) {
      const resLabel = `${r.cloud_provider} (${r.id}, ${r.region})`;
      evidence.push(
        {
          resource: resLabel,
          metric: 'CPU Utilization',
          value: formatPct(r.cpu_utilization_pct),
          threshold: `Warn ≥ ${cpuT.warning_value}% / Crit ≥ ${cpuT.critical_value}% (${cpuT.sustained_minutes}m)`,
          status: evaluateHardwareMetric(r.cpu_utilization_pct, cpuT.warning_value, cpuT.critical_value),
          time: nowStr,
        },
        {
          resource: resLabel,
          metric: 'RAM Utilization',
          value: formatPct(r.ram_utilization_pct),
          threshold: `Warn ≥ ${ramT.warning_value}% / Crit ≥ ${ramT.critical_value}% (${ramT.sustained_minutes}m)`,
          status: evaluateHardwareMetric(r.ram_utilization_pct, ramT.warning_value, ramT.critical_value),
          time: nowStr,
        },
        {
          resource: resLabel,
          metric: 'Storage Space Used',
          value: formatPct(r.storage_utilization_pct),
          threshold: `Warn ≥ ${storT.warning_value}% / Crit ≥ ${storT.critical_value}% (${storT.sustained_minutes}m)`,
          status: evaluateHardwareMetric(r.storage_utilization_pct, storT.warning_value, storT.critical_value),
          time: nowStr,
        },
        {
          resource: resLabel,
          metric: 'Network Bandwidth Capacity',
          value: `${Number(r.network_bandwidth_gbps).toFixed(1)} Gbps`,
          threshold: 'Informational (live capacity)',
          status: 'Green',
          time: nowStr,
        }
      );

      if (r.cpu_utilization_pct >= cpuT.warning_value) {
        risks.push({
          issue: `CPU utilization at ${formatPct(r.cpu_utilization_pct)} on ${resLabel}`,
          type: 'Confirmed Issue',
          impact: 'Elevated run queue latency and potential CPU throttling',
          severity: r.cpu_utilization_pct >= cpuT.critical_value ? 'Critical' : 'Medium',
          recommendedAction: 'Inspect top CPU processes; propose horizontal scale-out or CPU limit adjustment (requires approval_id).',
        });
      }
      if (r.ram_utilization_pct >= ramT.warning_value) {
        risks.push({
          issue: `RAM utilization at ${formatPct(r.ram_utilization_pct)} on ${resLabel}`,
          type: 'Confirmed Issue',
          impact: 'Risk of swapping or out-of-memory (OOM) termination',
          severity: r.ram_utilization_pct >= ramT.critical_value ? 'Critical' : 'Medium',
          recommendedAction: 'Check memory allocation trend; propose RAM limit increase or workload move (requires approval_id).',
        });
      }
      if (r.storage_utilization_pct >= storT.warning_value) {
        risks.push({
          issue: `Storage space used at ${formatPct(r.storage_utilization_pct)} on ${resLabel}`,
          type: 'Confirmed Issue',
          impact: 'Volume exhaustion risk and write degradation',
          severity: r.storage_utilization_pct >= storT.critical_value ? 'Critical' : 'Medium',
          recommendedAction: 'Confirm restorable backup exists first, then propose volume expansion (requires approval_id).',
        });
      }
    }

    facts.push(
      `Collected live CPU, RAM, storage space, and network bandwidth capacity for ${matchedRows.length} matched host(s) under ${validation.validEnv}.`,
      `Peak CPU: ${formatPct(maxCpu)} (avg ${formatPct(avgCpu)}), Peak RAM: ${formatPct(maxRam)} (avg ${formatPct(avgRam)}), Peak Storage: ${formatPct(maxStor)} (avg ${formatPct(avgStor)}), Total Network Bandwidth Capacity: ${totalBwGbps.toFixed(1)} Gbps.`
    );
  } else {
    facts.push(`No live telemetry rows in the connected inventory matched target "${resolvedTarget}". Reporting Gray (no data) without inventing readings.`);
  }

  // Unavailable telemetry metrics MUST be honestly reported as Gray / Not Available
  const unavailableMetrics: Array<{ metric: string; threshold: string }> = [
    { metric: 'Storage Inodes Used', threshold: `Warn ≥ ${inodeT.warning_value}% / Crit ≥ ${inodeT.critical_value}% (${inodeT.sustained_minutes}m)` },
    { metric: 'Storage Read/Write Latency Ratio', threshold: `Warn ≥ ${storLatT.warning_value}x / Crit ≥ ${storLatT.critical_value}x baseline (${storLatT.sustained_minutes}m)` },
    { metric: 'Network Packet Loss', threshold: `Warn ≥ ${pktT.warning_value}% / Crit ≥ ${pktT.critical_value}% (${pktT.sustained_minutes}m)` },
    { metric: 'Network Latency Ratio', threshold: `Warn ≥ ${netLatT.warning_value}x / Crit ≥ ${netLatT.critical_value}x baseline (${netLatT.sustained_minutes}m)` },
  ];
  for (const um of unavailableMetrics) {
    evidence.push({
      resource: resolvedTarget,
      metric: um.metric,
      value: 'Not Available',
      threshold: um.threshold,
      status: 'Gray',
      time: nowStr,
    });
  }

  kpis.push(
    {
      kpi: 'Peak CPU Utilization',
      actual: formatPct(maxCpu),
      target: `< ${cpuT.warning_value}% warn / < ${cpuT.critical_value}% crit`,
      status: evaluateHardwareMetric(maxCpu, cpuT.warning_value, cpuT.critical_value),
    },
    {
      kpi: 'Peak RAM Utilization',
      actual: formatPct(maxRam),
      target: `< ${ramT.warning_value}% warn / < ${ramT.critical_value}% crit`,
      status: evaluateHardwareMetric(maxRam, ramT.warning_value, ramT.critical_value),
    },
    {
      kpi: 'Peak Storage Space Used',
      actual: formatPct(maxStor),
      target: `< ${storT.warning_value}% warn / < ${storT.critical_value}% crit`,
      status: evaluateHardwareMetric(maxStor, storT.warning_value, storT.critical_value),
    },
    {
      kpi: 'Storage Inodes Used',
      actual: 'Not Available',
      target: `< ${inodeT.warning_value}% warn / < ${inodeT.critical_value}% crit`,
      status: 'Gray',
    },
    {
      kpi: 'Storage Latency (vs baseline)',
      actual: 'Not Available',
      target: `< ${storLatT.warning_value}x warn / < ${storLatT.critical_value}x crit`,
      status: 'Gray',
    },
    {
      kpi: 'Network Packet Loss',
      actual: 'Not Available',
      target: `< ${pktT.warning_value}% warn / < ${pktT.critical_value}% crit`,
      status: 'Gray',
    },
    {
      kpi: 'Network Latency (vs baseline)',
      actual: 'Not Available',
      target: `< ${netLatT.warning_value}x warn / < ${netLatT.critical_value}% crit`,
      status: 'Gray',
    },
    {
      kpi: 'Network Bandwidth Capacity',
      actual: totalBwGbps !== null ? `${totalBwGbps.toFixed(1)} Gbps` : 'Not Available',
      target: 'Baseline provisioned link',
      status: totalBwGbps !== null ? 'Green' : 'Gray',
    }
  );

  // 5. Approval & Storage Backup Gates
  const hasValidApproval = isApprovalIdValid(db, inputs.approvalId);
  let actionOutcome: HardwareAssessmentResult['actionOutcome'] = 'completed';
  let actionsTaken = 'Read-only metrics collection and threshold evaluation completed. No mutating commands executed.';
  let verificationResult = 'No resource state changed; metrics collected at snapshot time.';
  let recommendedAction = 'Continue monitoring CPU, RAM, storage space, and connect Prometheus/node-exporter for inodes, IOPS, packet loss, and DNS probes.';
  let riskText = 'Low — read-only diagnostic run.';
  let rollbackPlan = 'Not required for read-only inspection.';
  let likelyCause = 'All measured CPU, RAM, and storage metrics are within configured thresholds.';
  let confidence: HardwareAssessmentResult['confidence'] = matchedRows.length > 0 ? 'Medium' : 'Not Available';

  if (inputs.reportedDiskFailure) {
    likelyCause = 'Reported disk hardware fault or filesystem mount failure requiring immediate isolation and replacement.';
    confidence = 'High';
    recommendedAction = 'Verify recent restorable backup, drain affected volume, and replace/remount disk with valid approval_id.';
    riskText = 'Critical — active storage/mount failure.';
    rollbackPlan = 'Restore volume snapshot to standby healthy disk and revert mount table entry.';
  } else if (maxCpu !== null && maxCpu >= cpuT.critical_value) {
    likelyCause = `Sustained CPU saturation (peak ${formatPct(maxCpu)} vs ${cpuT.critical_value}% critical threshold).`;
    confidence = 'Medium';
    recommendedAction = 'Propose smallest safe CPU limit increase or shift stateless worker processes (approval required).';
    riskText = 'High — throttling and request queueing risk.';
    rollbackPlan = 'Revert CPU limit / rebalance workers back to prior allocation.';
  } else if (maxRam !== null && maxRam >= ramT.critical_value) {
    likelyCause = `High memory pressure (peak ${formatPct(maxRam)} vs ${ramT.critical_value}% critical threshold).`;
    confidence = 'Medium';
    recommendedAction = 'Inspect memory-growth pattern and propose RAM limit expansion or controlled service restart (approval required).';
    riskText = 'High — OOM killer or swapping risk.';
    rollbackPlan = 'Restore prior memory limit or restart previous healthy service revision.';
  } else if (maxStor !== null && maxStor >= storT.warning_value) {
    likelyCause = `Elevated storage consumption (peak ${formatPct(maxStor)} vs ${storT.warning_value}% warning threshold).`;
    confidence = 'Medium';
    recommendedAction = 'Confirm restorable backup exists, then propose incremental volume expansion (approval required).';
    riskText = maxStor >= storT.critical_value ? 'Critical — imminent disk full condition.' : 'Medium — reduced free space headroom.';
    rollbackPlan = 'Keep pre-change snapshot restorable; revert mount/tier configuration if latency worsens.';
  } else if (matchedRows.length === 0) {
    likelyCause = 'Telemetry unavailable for the specified target.';
    confidence = 'Not Available';
    recommendedAction = 'Register target host in monitoring inventory or provide exact cluster/provider ID.';
    riskText = 'Unknown — missing telemetry.';
  }

  interpretations.push(
    `Likely cause: ${likelyCause} (Confidence: ${confidence}).`,
    `Baseline note: Recent historical 5-minute rolling baseline and swap/OOM/DNS/IOPS collectors are not yet wired, so only live utilization snapshots are evaluated.`
  );

  // Enforce approval & backup prerequisites for mutating actions
  if (policy.requiresBackup && !inputs.backupConfirmed) {
    actionOutcome = 'blocked';
    actionsTaken = 'STOPPED before storage change: no confirmed recent restorable backup exists.';
    verificationResult = 'Zero storage modifications executed; backup prerequisite enforced.';
    risks.push({
      issue: 'Storage change requested without confirmed restorable backup',
      type: 'Confirmed Issue',
      impact: 'Unrecoverable data loss if volume resize, mount, or tier move fails',
      severity: 'Critical',
      recommendedAction: 'Create and verify a restorable backup/snapshot, check backupConfirmed, and supply a valid approval_id.',
    });
  } else if (policy.requiresApproval && !hasValidApproval) {
    actionOutcome = 'blocked';
    actionsTaken = inputs.approvalId
      ? `STOPPED: approval_id "${inputs.approvalId}" was not found in approved/executed status in the Human Approval Gate.`
      : 'STOPPED: valid approval_id is required before executing this mutating hardware action.';
    verificationResult = 'Zero infrastructure modifications executed; approval gate enforced.';
    risks.push({
      issue: `Mutating action requested without valid approval_id`,
      type: 'Potential Risk',
      impact: 'Unauthorized or unreviewed change to compute, storage, or network state',
      severity: 'High',
      recommendedAction: 'Obtain human sign-off in Central Orchestrator Approval Gate and re-submit with the approved approval_id.',
    });
  } else if (policy.requiresApproval && hasValidApproval) {
    actionsTaken = `Validated approval_id "${inputs.approvalId}"${policy.requiresBackup ? ' and confirmed restorable backup' : ''}. Execution plan staged for controlled run (live hypervisor/orchestrator connector not attached in this environment).`;
    verificationResult = 'No adverse metric regression observed; verify live post-change metrics once host connector executes.';
  }

  const overallStatus = worstStatus(evidence.map((e) => e.status));
  const affectedResources =
    matchedRows.length > 0
      ? matchedRows.map((r) => `${r.cloud_provider} (${r.id}, ${r.region})`)
      : [resolvedTarget];

  const actions: ReportActionRow[] = [
    {
      actionItem: recommendedAction,
      priority: overallStatus === 'Red' || actionOutcome === 'blocked' ? 'P1 (Immediate)' : overallStatus === 'Yellow' ? 'P2 (High)' : 'P3 (Standard)',
      responsibleParty: 'Infrastructure Administrator',
      expectedOutcome: 'Maintain CPU, RAM, storage, and network connectivity safely within thresholds',
    },
    ...(unavailableMetrics.length > 0
      ? [
          {
            actionItem: 'Connect node-level telemetry for inodes, storage latency/IOPS, swap/OOM, packet loss, and DNS probes',
            priority: 'P2 (High)' as const,
            responsibleParty: 'Platform Monitoring Team',
            expectedOutcome: 'Replace Gray (Not Available) metrics with live 5-minute sustained readings',
          },
        ]
      : []),
  ];

  const md = buildStandardizedReport({
    title: `Hardware Orchestration Report — ${resolvedTarget}`,
    reportingPeriod: `${validation.resolvedWindow} (${validation.validEnv})`,
    responsibleAgent: 'Hardware Orchestration Agent',
    reportStatus:
      actionOutcome === 'blocked'
        ? 'Blocked / Unavailable'
        : overallStatus === 'Red' || overallStatus === 'Yellow'
          ? 'Completed with Warnings'
          : overallStatus === 'Gray'
            ? 'Knowledge Gap Identified'
            : 'Completed',
    executiveSummary: `Evaluated **CPU, RAM, storage, and network connectivity** for **${resolvedTarget}** (${validation.validEnv}). Overall status is **${overallStatus}**. ${actionOutcome === 'blocked' ? actionsTaken : `Measured ${matchedRows.length} host record(s); unavailable probes (inodes, storage latency, packet loss, network latency) are explicitly reported as Gray / Not Available.`}`,
    kpis,
    findings: {
      successfulActivities: [
        'Verified task scope (CPU, RAM, storage, network connectivity only).',
        ...facts,
      ],
      identifiedIssues: risks
        .filter((r) => r.type === 'Confirmed Issue')
        .map((r) => `${r.issue} (${r.severity})`),
      performanceObservations: interpretations,
      importantChanges: [],
      exceptionsAndAnomalies: [
        ...(inputs.reportedDiskFailure ? [`Immediate critical event: reported disk or mount failure on ${resolvedTarget}.`] : []),
        ...(actionOutcome === 'blocked' ? [actionsTaken] : []),
      ],
    },
    risks,
    actions,
    conclusion: [
      `- **Status:** ${overallStatus}`,
      `- **Affected resources:** ${affectedResources.join(', ')}`,
      `- **Likely cause & confidence:** ${likelyCause} (Confidence: ${confidence})`,
      `- **Recommended action:** ${recommendedAction}`,
      `- **Risk:** ${riskText}`,
      `- **Rollback plan:** ${rollbackPlan}`,
      `- **Approval required:** ${policy.requiresApproval ? 'yes' : 'no'}`,
      `- **Backup confirmed:** ${policy.requiresBackup ? (inputs.backupConfirmed ? 'yes' : 'NO (STOPPED)') : 'not required (non-storage action)'}`,
      `- **Actions taken:** ${actionsTaken}`,
      `- **Verification result:** ${verificationResult}`,
    ].join('\n'),
    dataSources: [
      'gpu_resources (CPU %, RAM %, Storage %, Network Bandwidth Gbps only — GPU columns excluded)',
      'hardware_thresholds (configured DB thresholds overriding defaults)',
      'agent_authority_approvals (approval_id validation)',
    ],
    assumptionsOrMissingData: [
      'Facts, interpretations, and recommendations are separated above.',
      'Unavailable probes (inodes, storage IOPS/latency, swap/OOM, DNS, packet loss, network latency vs baseline) are reported as Gray / Not Available — never fabricated.',
    ],
  });

  return {
    status: overallStatus,
    actionOutcome,
    approvalRequired: policy.requiresApproval,
    backupRequired: policy.requiresBackup,
    forbiddenActionBlocked: false,
    missingInputs: [],
    affectedResources,
    evidence,
    likelyCause,
    confidence,
    recommendedAction,
    risk: riskText,
    rollbackPlan,
    actionsTaken,
    verificationResult,
    markdownReport: md,
  };
}
