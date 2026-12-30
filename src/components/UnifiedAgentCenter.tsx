import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCheck2,
  GitBranch,
  HardDrive,
  History,
  LifeBuoy,
  Network,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Table2,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, formatCurrencyExact, formatTokens } from '../lib/api';

export type UnifiedAgentKey =
  | 'orchestrator'
  | 'business_intelligence'
  | 'customer_intelligence'
  | 'commercial_optimization'
  | 'ai_infrastructure'
  | 'hardware_orchestration'
  | 'security_fraud'
  | 'customer_support_rag';

interface UnifiedAgentMeta {
  key: UnifiedAgentKey;
  name: string;
  department: string;
  responsibility: string;
  defaultPrompt: string;
  icon: React.ComponentType<{ className?: string }>;
  isOrchestrator?: boolean;
  isSupportRag?: boolean;
}

export const UNIFIED_AGENTS: UnifiedAgentMeta[] = [
  {
    key: 'orchestrator',
    name: 'Central Orchestrator Agent',
    department: 'Coordination & Workflow Engine',
    responsibility: 'Coordinate all specialized agents without executing specialist domain work.',
    defaultPrompt: 'Revenue is declining this month. Diagnose causes and propose commercial improvements.',
    icon: Network,
    isOrchestrator: true,
  },
  {
    key: 'business_intelligence',
    name: 'Business Intelligence Agent',
    department: 'Finance & Performance Reporting',
    responsibility: 'Analyze historical & current business performance, MRR/ARR, margins, provider costs, and reconciliation.',
    defaultPrompt: 'Generate the current MRR, ARR, gross margin, provider cost, and overdue receivables report.',
    icon: TrendingUp,
  },
  {
    key: 'customer_intelligence',
    name: 'Customer Intelligence Agent',
    department: 'Customer Success & Retention',
    responsibility: 'Segment customers, monitor CSAT, predict churn risk, analyze LTV, and find expansion opportunities.',
    defaultPrompt: 'Identify at-risk enterprise accounts, churn risk scores, and retention growth recommendations.',
    icon: Users,
  },
  {
    key: 'commercial_optimization',
    name: 'Commercial Optimization Agent',
    department: 'Commercial Strategy & Forecasting',
    responsibility: 'Forecast AI token demand, recommend dynamic pricing, and run margin/discount simulations.',
    defaultPrompt: 'Forecast 30-day and 90-day token demand and recommend dynamic pricing adjustments.',
    icon: Activity,
  },
  {
    key: 'ai_infrastructure',
    name: 'AI Infrastructure Agent',
    department: 'Cloud & Model Operations',
    responsibility: 'Monitor GPU/VRAM utilization, model hosting health, AI provider availability, and model latency.',
    defaultPrompt: 'Assess GPU memory utilization, provider availability, model latency, and GPU scaling recommendations.',
    icon: Cpu,
  },
  {
    key: 'hardware_orchestration',
    name: 'Hardware Orchestration Agent',
    department: 'Compute, Storage & Network Ops',
    responsibility: 'Manage only CPU, RAM, storage, and network connectivity with approval and backup guardrails.',
    defaultPrompt: 'Check CPU, RAM, storage space, and network connectivity health against default thresholds.',
    icon: HardDrive,
  },
  {
    key: 'security_fraud',
    name: 'Security & Fraud Agent',
    department: 'Trust, Security & Compliance',
    responsibility: 'Detect API abuse, token spikes, fraud patterns, auth anomalies, and tenant isolation risks.',
    defaultPrompt: 'Investigate active fraud alerts, suspicious token spikes, and recommended mitigation actions.',
    icon: ShieldAlert,
  },
  {
    key: 'customer_support_rag',
    name: 'Customer Support & RAG Agent',
    department: 'Support & Knowledge Base',
    responsibility: 'Retrieve authorized documentation with [SRC-n] citations, troubleshoot issues, and report knowledge gaps.',
    defaultPrompt: 'How do I configure my API key and handle 429 rate limits?',
    icon: LifeBuoy,
    isSupportRag: true,
  },
];

const COLLAB_EXAMPLES = [
  {
    label: 'A: Revenue declining',
    prompt: 'Revenue is declining. Analyze revenue trends, check if churn contributes, and propose commercial improvements.',
  },
  {
    label: 'B: Token spike (+BI)',
    prompt: 'There is a sudden token consumption spike. Check suspicious abuse, utilization, and financial impact.',
  },
  {
    label: 'C: API slow',
    prompt: 'AI API response has become slow with elevated latency and timeouts.',
  },
  {
    label: 'D: API key setup',
    prompt: 'How do I configure my API key and Bearer headers using the documentation?',
  },
  {
    label: 'E: CPU/RAM/Disk/Net',
    prompt: 'Check CPU throttling, RAM swapping, storage inodes, and packet loss across production hosts.',
  },
];

interface UnifiedAgentCenterProps {
  mode: 'center' | 'orchestrator';
  initialAgentKey?: string;
}

type ViewTab = 'center' | 'orchestrator' | 'matrix' | 'audit';
type DetailTab = 'run' | 'contract' | 'history' | 'permissions' | 'tokens';

function normalizeAgentKey(raw?: string): UnifiedAgentKey | null {
  if (!raw) return null;
  switch (raw) {
    case 'orchestrator':
    case 'business_intelligence':
    case 'customer_intelligence':
    case 'commercial_optimization':
    case 'ai_infrastructure':
    case 'hardware_orchestration':
    case 'security_fraud':
    case 'customer_support_rag':
      return raw;
    case 'executive_bi':
    case 'billing_financial':
    case 'commercial_ops':
      return 'business_intelligence';
    case 'dynamic_pricing':
      return 'commercial_optimization';
    case 'demand_capacity':
    case 'gateway_playground':
      return 'ai_infrastructure';
    case 'fraud_investigation':
      return 'security_fraud';
    case 'retention':
      return 'customer_intelligence';
    case 'customer_support':
      return 'customer_support_rag';
    default:
      return null;
  }
}

function getAgentIcon(key: string): React.ComponentType<{ className?: string }> {
  const found = UNIFIED_AGENTS.find((a) => a.key === key);
  return found?.icon || Bot;
}

function getShortName(key: string): string {
  const map: Record<string, string> = {
    orchestrator: 'Orchestrator',
    business_intelligence: 'Business Intel',
    customer_intelligence: 'Customer Intel',
    commercial_optimization: 'Commercial Opt',
    ai_infrastructure: 'AI Infra',
    hardware_orchestration: 'Hardware Orch',
    security_fraud: 'Security & Fraud',
    customer_support_rag: 'Support & RAG',
  };
  return map[key] || key;
}

function formatRelativeTime(iso?: string | null) {
  if (!iso) return 'Never';
  const d = new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const diffMin = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\[SRC-\d+\]|`[^`]+`)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-100 dark:bg-[#242046] font-mono text-[10.5px] text-slate-800 dark:text-slate-100"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^\[SRC-\d+\]$/.test(part)) {
      return (
        <span
          key={idx}
          className="inline-block px-1 py-0 mx-0.5 rounded bg-blue-50 dark:bg-blue-950/70 text-[#6355F6] dark:text-[#A8A0FC] font-mono text-[10px] font-semibold"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function downloadMarkdownReport(filename: string, content: string) {
  const safeName = filename.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'accts-report';
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function renderTableCell(raw: string): React.ReactNode {
  const val = raw.trim().replace(/\\\|/g, '|');
  const statusMap: Record<string, { dot: string; text: string; label: string }> = {
    Green: { dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', label: 'Green · On Track' },
    Yellow: { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400', label: 'Yellow · Attention' },
    Red: { dot: 'bg-red-500', text: 'text-red-700 dark:text-red-400', label: 'Red · Critical' },
    Gray: { dot: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-400', label: 'Gray · N/A' },
  };
  if (statusMap[val]) {
    const s = statusMap[val];
    return (
      <span className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${s.text}`}>
        <span className={`w-2 h-2 rounded-full ${s.dot}`} />
        {s.label}
      </span>
    );
  }
  if (val === 'Critical' || val === 'High' || val === 'Medium' || val === 'Low' || val === 'Informational') {
    const cls =
      val === 'Critical'
        ? 'text-red-700 dark:text-red-400 font-semibold'
        : val === 'High'
          ? 'text-amber-700 dark:text-amber-400 font-semibold'
          : val === 'Medium'
            ? 'text-blue-700 dark:text-blue-400 font-medium'
            : 'text-slate-600 dark:text-slate-400';
    return <span className={`whitespace-nowrap ${cls}`}>{val}</span>;
  }
  if (val.startsWith('P1') || val.startsWith('P2') || val.startsWith('P3')) {
    const cls = val.startsWith('P1')
      ? 'text-red-700 dark:text-red-400 font-semibold'
      : val.startsWith('P2')
        ? 'text-amber-700 dark:text-amber-400 font-medium'
        : 'text-slate-600 dark:text-slate-400';
    return <span className={`whitespace-nowrap font-mono text-[10.5px] ${cls}`}>{val}</span>;
  }
  return renderInlineFormatting(val);
}

function splitMarkdownRow(line: string): string[] {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let buf = '';
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === '\\' && cleaned[i + 1] === '|') {
      buf += '\\|';
      i++;
    } else if (cleaned[i] === '|') {
      cells.push(buf.trim());
      buf = '';
    } else {
      buf += cleaned[i];
    }
  }
  cells.push(buf.trim());
  return cells;
}

function renderCraftedOutput(raw: string): React.ReactNode {
  if (!raw || !raw.trim()) {
    return <p className="text-slate-500 dark:text-slate-400 italic">No output text returned.</p>;
  }
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let tableLines: string[] = [];

  const flushBullets = (key: string) => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={key} className="space-y-1 pl-4 list-disc marker:text-[#6355F6] dark:marker:text-[#A8A0FC]">
        {bullets.map((b, i) => (
          <li key={i} className="text-[12px] text-slate-700 dark:text-slate-200 leading-relaxed">
            {renderInlineFormatting(b)}
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };

  const flushTable = (key: string) => {
    if (tableLines.length === 0) return;
    const rows = tableLines
      .filter((l) => !/^\|?[\s:-]+\|[\s|:-]+\|?$/.test(l.trim()))
      .map(splitMarkdownRow);
    if (rows.length > 0) {
      const [header, ...body] = rows;
      blocks.push(
        <div key={key} className="overflow-x-auto rounded-md border border-[#E6E4F0] dark:border-[#2C2854]">
          <table className="w-full text-left border-collapse text-[11.5px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#1B1836] border-b border-[#E6E4F0] dark:border-[#2C2854] text-[10.5px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {header.map((h, hi) => (
                  <th key={hi} className="py-1.5 px-2.5 whitespace-nowrap">
                    {h.replace(/\\\|/g, '|')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#242046] bg-white dark:bg-[#131129]">
              {body.map((r, ri) => (
                <tr key={ri} className="align-top">
                  {header.map((_, ci) => (
                    <td key={ci} className="py-1.5 px-2.5 text-slate-700 dark:text-slate-200 leading-snug">
                      {renderTableCell(r[ci] || '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    tableLines = [];
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      flushBullets(`b-${idx}`);
      tableLines.push(trimmed);
      return;
    }
    flushTable(`t-${idx}`);
    if (!trimmed) {
      flushBullets(`b-${idx}`);
      return;
    }
    if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
      flushBullets(`b-${idx}`);
      const title = trimmed.replace(/^#{2,3}\s+/, '');
      blocks.push(
        <h4
          key={`h-${idx}`}
          className="text-[11px] font-bold uppercase tracking-wider text-[#0B2545] dark:text-[#CFC9FC] pt-2.5 first:pt-0 border-b border-slate-200/80 dark:border-[#2C2854] pb-1"
        >
          {title}
        </h4>
      );
      return;
    }
    if (/^[-•*]\s+/.test(trimmed)) {
      bullets.push(trimmed.replace(/^[-•*]\s+/, ''));
      return;
    }
    flushBullets(`b-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className="text-[12px] text-slate-800 dark:text-slate-200 leading-relaxed">
        {renderInlineFormatting(trimmed)}
      </p>
    );
  });
  flushBullets('b-end');
  flushTable('t-end');

  return <div className="space-y-2.5">{blocks}</div>;
}

function statusColorClass(status?: string) {
  switch (status) {
    case 'handoff_returned':
      return 'text-amber-600 dark:text-amber-400';
    case 'skipped_duplicate':
      return 'text-blue-600 dark:text-blue-400';
    case 'failed':
    case 'blocked':
      return 'text-red-600 dark:text-red-400';
    default:
      return 'text-emerald-600 dark:text-emerald-400';
  }
}

export const UnifiedAgentCenter: React.FC<UnifiedAgentCenterProps> = ({
  mode,
  initialAgentKey,
}) => {
  const [viewMode, setViewMode] = useState<ViewTab>(mode);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const normalizedInitial = useMemo<UnifiedAgentKey | null>(
    () => normalizeAgentKey(initialAgentKey),
    [initialAgentKey]
  );

  const [selectedKey, setSelectedKey] = useState<UnifiedAgentKey | null>(normalizedInitial);
  const [detailTab, setDetailTab] = useState<DetailTab>('run');

  // Agent Run state
  const [agentPrompt, setAgentPrompt] = useState('');
  const [forceAgentRerun, setForceAgentRerun] = useState(false);
  const [hwInputs, setHwInputs] = useState({
    taskId: '',
    executionId: '',
    target: '',
    environment: 'production' as 'development' | 'staging' | 'production',
    timeWindow: 'Last 15 minutes',
    approvalId: '',
    backupConfirmed: false,
    reportedDiskFailure: false,
  });
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentResultsMap, setAgentResultsMap] = useState<Record<string, any>>({});
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [controlBusy, setControlBusy] = useState<string | null>(null);

  // Permissions form
  const [permForm, setPermForm] = useState({
    requireApproval: true,
    allowExternalRag: true,
    maxTokensPerRun: 2048,
    notes: '',
  });

  // Orchestrator state
  const [taskPrompt, setTaskPrompt] = useState(COLLAB_EXAMPLES[0].prompt);
  const [routingStrategy, setRoutingStrategy] = useState<'auto_routed' | 'full_council' | 'single_agent'>('auto_routed');
  const [forceOrchRerun, setForceOrchRerun] = useState(false);
  const [selectedCouncilAgents, setSelectedCouncilAgents] = useState<string[]>([
    'business_intelligence',
    'customer_intelligence',
    'commercial_optimization',
  ]);
  const [classificationPreview, setClassificationPreview] = useState<any>(null);
  const [classifying, setClassifying] = useState(false);
  const [orchBusy, setOrchBusy] = useState(false);
  const [orchResult, setOrchResult] = useState<any>(null);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  // Matrix filter
  const [matrixDomainFilter, setMatrixDomainFilter] = useState<string>('all');

  useEffect(() => {
    setViewMode(mode);
  }, [mode]);

  useEffect(() => {
    if (normalizedInitial) {
      setSelectedKey(normalizedInitial);
      const def = UNIFIED_AGENTS.find((a) => a.key === normalizedInitial);
      if (def) setAgentPrompt(def.defaultPrompt);
    }
  }, [normalizedInitial]);

  const load = async () => {
    try {
      const ma = await apiFetch('/multi-agent/overview').catch(() => null);
      if (ma) setOverview(ma);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!selectedKey) return;
    const def = UNIFIED_AGENTS.find((a) => a.key === selectedKey);
    if (def) setAgentPrompt(def.defaultPrompt);
  }, [selectedKey]);

  const canonicalAgents: any[] = useMemo(() => {
    if (Array.isArray(overview?.canonicalAgents) && overview.canonicalAgents.length > 0) {
      return overview.canonicalAgents;
    }
    return UNIFIED_AGENTS.map((a) => ({
      agentKey: a.key,
      name: a.name,
      shortName: getShortName(a.key),
      department: a.department,
      isOrchestrator: Boolean(a.isOrchestrator),
      primaryResponsibility: a.responsibility,
      exclusiveOwnership: a.responsibility,
      description: a.responsibility,
      status: 'active',
      assignedTasksCount: 0,
      assignedTasks: [],
      currentExecution: 'idle',
      lastExecutionAt: null,
      totalRuns: 0,
      successRatePct: 100,
      failureRatePct: 0,
      totalTokens: 0,
      avgLatencyMs: 0,
      pendingApprovals: 0,
      blockedRuns: 0,
      allowedTasks: [],
      restrictedTasks: [],
      requiredInputs: [],
      tools: [],
      permissions: [],
      expectedOutput: [],
      handoffConditions: [],
      replacesLegacyKeys: [],
      recentExecutions: [],
      dailySeries: [],
    }));
  }, [overview?.canonicalAgents]);

  const responsibilityMatrix: any[] = overview?.responsibilityMatrix || [];
  const migrationTable: any[] = overview?.migrationTable || [];
  const taskExecutions: any[] = overview?.taskExecutions || [];
  const duplicateDetections: any[] = overview?.duplicateDetections || [];
  const archMetrics = overview?.architectureMetrics || {
    canonicalAgentCount: canonicalAgents.length,
    uniqueTasksOwned: responsibilityMatrix.length,
    duplicateTasksPrevented: 0,
    handoffsExecuted: 0,
    totalCacheHits: 0,
    avgSuccessRatePct: 100,
  };

  useEffect(() => {
    if (!selectedKey) return;
    const found = canonicalAgents.find((a) => a.agentKey === selectedKey);
    const ctrl = overview?.runtimeControls?.[selectedKey] || found?.runtimeControl;
    setPermForm({
      requireApproval: ctrl ? Boolean(ctrl.require_approval) : true,
      allowExternalRag: ctrl ? Boolean(ctrl.allow_external_rag) : true,
      maxTokensPerRun: ctrl ? Number(ctrl.max_tokens_per_run || 2048) : 2048,
      notes: ctrl ? String(ctrl.notes || '') : '',
    });
  }, [selectedKey, overview?.runtimeControls, canonicalAgents]);

  const handleToggleStatus = async (agentKey: UnifiedAgentKey, currentStatus: 'active' | 'paused') => {
    const nextStatus = currentStatus === 'paused' ? 'active' : 'paused';
    setControlBusy(agentKey);
    setBanner(null);
    try {
      await apiFetch(`/multi-agent/agents/${agentKey}/control`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus }),
      });
      await load();
      setBanner({
        type: 'ok',
        text: `${getShortName(agentKey)} status updated to ${nextStatus === 'active' ? 'Active' : 'Paused'}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Failed to update agent status.' });
    } finally {
      setControlBusy(null);
    }
  };

  const handleSavePermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKey) return;
    setControlBusy(selectedKey);
    setBanner(null);
    try {
      await apiFetch(`/multi-agent/agents/${selectedKey}/control`, {
        method: 'POST',
        body: JSON.stringify({
          requireApproval: permForm.requireApproval,
          allowExternalRag: permForm.allowExternalRag,
          maxTokensPerRun: Number(permForm.maxTokensPerRun),
          notes: permForm.notes,
        }),
      });
      await load();
      setBanner({ type: 'ok', text: 'Agent permissions and execution limits saved.' });
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Failed to save agent permissions.' });
    } finally {
      setControlBusy(null);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKey || !agentPrompt.trim()) return;
    const runningKey = selectedKey;
    const submittedPrompt = agentPrompt.trim();

    if (runningKey === 'orchestrator') {
      setTaskPrompt(submittedPrompt);
      setViewMode('orchestrator');
      return;
    }

    setAgentBusy(true);
    setBanner(null);
    try {
      const payload: Record<string, unknown> = {
        taskPrompt: submittedPrompt,
        sourceScope: permForm.allowExternalRag ? 'all' : 'internal',
        createProposal: permForm.requireApproval,
        forceRerun: forceAgentRerun,
      };
      if (runningKey === 'hardware_orchestration') {
        if (hwInputs.taskId.trim()) payload.taskId = hwInputs.taskId.trim();
        if (hwInputs.executionId.trim()) payload.executionId = hwInputs.executionId.trim();
        if (hwInputs.target.trim()) payload.target = hwInputs.target.trim();
        if (hwInputs.timeWindow.trim()) payload.timeWindow = hwInputs.timeWindow.trim();
        payload.environment = hwInputs.environment;
        if (hwInputs.approvalId.trim()) payload.approvalId = hwInputs.approvalId.trim();
        payload.backupConfirmed = hwInputs.backupConfirmed;
        payload.reportedDiskFailure = hwInputs.reportedDiskFailure;
      }

      const res = await apiFetch(`/multi-agent/agents/${runningKey}/invoke`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAgentResultsMap((prev) => ({
        ...prev,
        [runningKey]: {
          prompt: submittedPrompt,
          status: res.status || 'completed',
          taskId: res.taskId,
          executionId: res.executionId,
          hardwareStatus: res.hardwareStatus || null,
          approvalRequired: Boolean(res.approvalRequired),
          backupRequired: Boolean(res.backupRequired),
          forbiddenActionBlocked: Boolean(res.forbiddenActionBlocked),
          missingInputs: res.missingInputs || [],
          handoff: res.handoff || null,
          duplicateDetected: Boolean(res.duplicateDetected),
          duplicateOfExecutionId: res.duplicateOfExecutionId || null,
          summary: res.answer || res.analysis || res.summary || 'No response text returned from this agent.',
          model: res.metering?.executedModel || res.securityContext?.executedModel || res.executedModel || 'Grounded Engine',
          citations: res.ragSources || res.ragCitations || res.sources || [],
          ragChunks: res.ragChunks || [],
          latencyMs: res.latencyMs ?? res.metering?.latencyMs,
          tokens: res.metering?.totalTokens ?? res.totalTokens,
          proposedAction: res.proposedAction,
          authorizedDatasets: res.authorizedDatasets || [],
          ranAt: new Date().toLocaleTimeString(),
        },
      }));
      await load();
      if (res.status === 'handoff_returned') {
        setBanner({
          type: 'ok',
          text: `Boundary enforced: task handed off to ${res.handoff?.ownerAgentName || 'exclusive owner'}.`,
        });
      } else if (res.status === 'blocked') {
        setBanner({
          type: 'err',
          text: res.forbiddenActionBlocked
            ? 'Blocked: forbidden destructive hardware action.'
            : (res.missingInputs || []).length > 0
              ? `Input required: ${res.missingInputs.join(', ')}.`
              : 'Stopped by approval or backup safety guardrail.',
        });
      } else if (res.status === 'skipped_duplicate') {
        setBanner({
          type: 'ok',
          text: `Duplicate task prevented via idempotency guard (matched ${res.duplicateOfExecutionId}).`,
        });
      } else {
        setBanner({
          type: 'ok',
          text: 'Agent execution completed. Output, task ID, and knowledge base citations are shown below.',
        });
      }
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Agent execution failed.' });
    } finally {
      setAgentBusy(false);
    }
  };

  const handleClassifyPreview = async (promptOverride?: string) => {
    const promptToClassify = (promptOverride ?? taskPrompt).trim();
    if (!promptToClassify) return;
    setClassifying(true);
    setBanner(null);
    try {
      const res = await apiFetch('/multi-agent/classify', {
        method: 'POST',
        body: JSON.stringify({ taskPrompt: promptToClassify }),
      });
      setClassificationPreview(res.classification || null);
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Classification preview failed.' });
    } finally {
      setClassifying(false);
    }
  };

  const handleRunOrchestrator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskPrompt.trim()) return;
    setOrchBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch('/multi-agent/orchestrate', {
        method: 'POST',
        body: JSON.stringify({
          taskPrompt: taskPrompt.trim(),
          routingStrategy,
          selectedAgents: routingStrategy === 'single_agent' ? selectedCouncilAgents : undefined,
          createProposals: true,
          forceRerun: forceOrchRerun,
        }),
      });
      setOrchResult(res);
      if (res.classification) setClassificationPreview(res.classification);
      if (res.duplicateDetected) {
        setBanner({
          type: 'ok',
          text: `Duplicate workflow prevented via idempotency key (matched ${res.duplicateOfExecutionId}). Enable Force Re-run to execute again.`,
        });
      } else {
        setBanner({
          type: 'ok',
          text: `Assigned primary owner ${getShortName(res.primaryAgent || res.participatingAgents?.[0] || '')} with ${(res.supportingAgents || []).length} supporting agent(s) · ${res.queryCacheHits || 0} shared bus cache hit(s).`,
        });
      }
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Orchestration run failed.' });
    } finally {
      setOrchBusy(false);
    }
  };

  const handleReviewApproval = async (approvalId: string, decision: 'approve' | 'reject') => {
    setBusyApprovalId(approvalId);
    setBanner(null);
    try {
      await apiFetch(`/multi-agent/approvals/${approvalId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNotes: reviewNotes[approvalId] || '',
        }),
      });
      setBanner({ type: 'ok', text: `Proposal ${decision === 'approve' ? 'approved & executed' : 'rejected'}.` });
      await load();
    } catch (err: any) {
      setBanner({ type: 'err', text: err?.message || 'Approval review failed.' });
    } finally {
      setBusyApprovalId(null);
    }
  };

  const approvals: any[] = overview?.approvals || [];
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const recentRuns: any[] = overview?.recentRuns || [];

  const activeAgent = selectedKey
    ? canonicalAgents.find((a) => a.agentKey === selectedKey) || null
    : null;
  const activeAgentResult = selectedKey ? agentResultsMap[selectedKey] || null : null;

  const matrixDomains = useMemo(
    () => Array.from(new Set(responsibilityMatrix.map((r) => r.domain))),
    [responsibilityMatrix]
  );
  const filteredMatrix = useMemo(
    () =>
      matrixDomainFilter === 'all'
        ? responsibilityMatrix
        : responsibilityMatrix.filter((r) => r.domain === matrixDomainFilter),
    [responsibilityMatrix, matrixDomainFilter]
  );

  if (loading && !overview) {
    return (
      <div className="space-y-3">
        <div className="h-10 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-44 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Compact Header Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3 py-2">
        <div className="flex flex-wrap items-center gap-1 p-0.5 bg-[#ECEBF7] dark:bg-[#131129] rounded-md">
          <button
            type="button"
            onClick={() => setViewMode('center')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'center'
                ? 'bg-white dark:bg-[#2E2960] text-[#6355F6] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            Agent Center ({canonicalAgents.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('orchestrator')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'orchestrator'
                ? 'bg-white dark:bg-[#2E2960] text-[#6355F6] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            Central Orchestrator
            {pendingApprovals.length > 0 && (
              <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-blue-100 dark:bg-blue-950/70 text-[#6355F6] dark:text-[#A8A0FC] leading-none">
                {pendingApprovals.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('matrix')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'matrix'
                ? 'bg-white dark:bg-[#2E2960] text-[#6355F6] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            Responsibility Matrix
          </button>
          <button
            type="button"
            onClick={() => setViewMode('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === 'audit'
                ? 'bg-white dark:bg-[#2E2960] text-[#6355F6] dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Audit &amp; Migration
            {(archMetrics.duplicateTasksPrevented > 0 || archMetrics.handoffsExecuted > 0) && (
              <span className="font-mono text-[10px] px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 leading-none">
                {archMetrics.duplicateTasksPrevented + archMetrics.handoffsExecuted}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            <strong className="text-slate-900 dark:text-white">
              {canonicalAgents.filter((a) => a.status === 'active').length}/{canonicalAgents.length}
            </strong>{' '}
            active
          </span>
          <span className="tabular-nums">
            <strong className="text-slate-900 dark:text-white">{archMetrics.uniqueTasksOwned}</strong> exclusive tasks
          </span>
          <span className="tabular-nums hidden sm:inline">
            <strong className="text-slate-900 dark:text-white">{archMetrics.duplicateTasksPrevented}</strong> deduped
          </span>
          <button
            type="button"
            onClick={load}
            className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
          >
            <RefreshCw className="w-3 h-3" />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60 text-blue-800 dark:text-blue-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {/* VIEW 1: SEVEN-AGENT COMMAND CENTER */}
      {viewMode === 'center' && (
        <>
          {!activeAgent ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {canonicalAgents.map((agent) => {
                const Icon = getAgentIcon(agent.agentKey);
                const isPaused = agent.status === 'paused';
                return (
                  <div
                    key={agent.agentKey}
                    className={`bg-white dark:bg-[#1B1836] border rounded-lg p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                      agent.isOrchestrator
                        ? 'border-[#6355F6]/60 dark:border-[#7A6FF8] md:col-span-2 lg:col-span-3'
                        : 'border-[#E6E4F0] dark:border-[#2C2854] hover:border-[#6355F6]/60 dark:hover:border-[#7A6FF8]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-md bg-[#F2F0FD] dark:bg-[#242046] text-[#6355F6] dark:text-[#A8A0FC] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                                {agent.name}
                              </h3>
                              {agent.isOrchestrator && (
                                <span className="text-[10px] font-mono uppercase tracking-wider text-[#6355F6] dark:text-[#A8A0FC]">
                                  Coordinator Only
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                              {agent.department}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`text-[10.5px] font-medium shrink-0 ${
                            isPaused
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isPaused ? 'Paused' : 'Active'}
                        </span>
                      </div>

                      <p className="text-[11.5px] text-slate-700 dark:text-slate-200 leading-snug">
                        <span className="font-semibold text-slate-900 dark:text-white">Primary Responsibility:</span>{' '}
                        {agent.primaryResponsibility}
                      </p>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
                        {agent.description}
                      </p>

                      <div className={`grid gap-2 pt-2 border-t border-slate-100 dark:border-[#242046] text-[10.5px] ${agent.isOrchestrator ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7' : 'grid-cols-3'}`}>
                        <div>
                          <p className="text-slate-400">Assigned Tasks</p>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                            {agent.isOrchestrator ? `${archMetrics.uniqueTasksOwned} routed` : `${agent.assignedTasksCount} owned`}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Current State</p>
                          <p className={`font-medium capitalize truncate ${statusColorClass(agent.currentExecution)}`}>
                            {String(agent.currentExecution || 'idle').replace('_', ' ')}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Last Run</p>
                          <p className="font-mono text-slate-800 dark:text-slate-200">
                            {formatRelativeTime(agent.lastExecutionAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Success / Fail</p>
                          <p className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {agent.successRatePct}%{' '}
                            <span className="text-slate-400 font-normal">/ {agent.failureRatePct}%</span>
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Tokens</p>
                          <p className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                            {formatTokens(agent.totalTokens || 0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Permissions</p>
                          <p className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                            {(agent.permissions || []).length} rules
                          </p>
                        </div>
                        {agent.isOrchestrator && (
                          <div>
                            <p className="text-slate-400">Connected Tools</p>
                            <p className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                              {(agent.tools || []).length} tools
                            </p>
                          </div>
                        )}
                      </div>
                      {!agent.isOrchestrator && (
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 pt-1">
                          <span className="truncate">
                            Tools: {(agent.tools || []).length} connected · {agent.totalRuns || 0} runs
                          </span>
                          {agent.pendingApprovals > 0 && (
                            <span className="text-[#6355F6] dark:text-[#A8A0FC] font-medium shrink-0">
                              {agent.pendingApprovals} pending approval
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={controlBusy === agent.agentKey}
                        onClick={() => handleToggleStatus(agent.agentKey as UnifiedAgentKey, agent.status)}
                        className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046] disabled:opacity-50"
                      >
                        {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                        {isPaused ? 'Resume' : 'Pause'}
                      </button>
                      <div className="flex items-center gap-1.5">
                        {agent.isOrchestrator && (
                          <button
                            type="button"
                            onClick={() => setViewMode('orchestrator')}
                            className="h-7 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#6355F6]/40 text-[#6355F6] dark:text-[#A8A0FC] text-[11px] font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40"
                          >
                            <Network className="w-3 h-3" />
                            Open Coordinator
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedKey(agent.agentKey as UnifiedAgentKey);
                            setDetailTab(agent.isOrchestrator ? 'contract' : 'run');
                          }}
                          className="h-7 inline-flex items-center gap-1 px-3 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white text-[11px] font-medium"
                        >
                          View Details
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Shared Unified Agent Management Interface */
            <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-3 bg-[#F5F4FC]/70 dark:bg-[#131129]">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedKey(null)}
                    className="h-7 inline-flex items-center gap-1 px-2 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#1B1836] text-[11px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    All 7 Agents
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {activeAgent.name}
                      </h3>
                      <span
                        className={`text-[11px] font-medium ${
                          activeAgent.status === 'paused'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        · {activeAgent.status === 'paused' ? 'Paused' : 'Active'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {activeAgent.primaryResponsibility}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={controlBusy === activeAgent.agentKey}
                  onClick={() => handleToggleStatus(activeAgent.agentKey as UnifiedAgentKey, activeAgent.status)}
                  className="h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] bg-white dark:bg-[#242046] text-[11px] font-medium text-slate-800 dark:text-slate-100"
                >
                  {activeAgent.status === 'paused' ? (
                    <>
                      <Play className="w-3 h-3" /> Resume Agent
                    </>
                  ) : (
                    <>
                      <Pause className="w-3 h-3" /> Pause Agent
                    </>
                  )}
                </button>
              </div>

              {/* Detail Tabs */}
              <div className="px-4 py-1.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap gap-1">
                {(
                  [
                    { id: 'run', label: activeAgent.isOrchestrator ? 'Coordinate Task' : 'Run Agent', icon: Play },
                    { id: 'contract', label: 'Contract & Boundaries', icon: FileCheck2 },
                    { id: 'history', label: 'Execution Logs', icon: History },
                    { id: 'permissions', label: 'Permissions & Controls', icon: Sliders },
                    { id: 'tokens', label: 'Token Consumption', icon: Zap },
                  ] as Array<{ id: DetailTab; label: string; icon: any }>
                ).map((t) => {
                  const TabIcon = t.icon;
                  const active = detailTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#6355F6] text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#242046]'
                      }`}
                    >
                      <TabIcon className="w-3.5 h-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-4">
                {detailTab === 'run' && (
                  <div className="space-y-3">
                    <form onSubmit={handleRunAgent} className="space-y-2.5 text-xs">
                      <label className="block font-medium text-slate-700 dark:text-slate-300">
                        Task prompt for {activeAgent.name}
                      </label>
                      <textarea
                        rows={3}
                        value={agentPrompt}
                        onChange={(e) => setAgentPrompt(e.target.value)}
                        className="w-full p-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#6355F6]"
                      />
                      {activeAgent.agentKey === 'hardware_orchestration' && (
                        <div className="p-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] space-y-2 text-[11px]">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <input
                              type="text"
                              placeholder="Target host, volume, or service (required)"
                              value={hwInputs.target}
                              onChange={(e) => setHwInputs((p) => ({ ...p, target: e.target.value }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100"
                            />
                            <select
                              value={hwInputs.environment}
                              onChange={(e) => setHwInputs((p) => ({ ...p, environment: e.target.value as any }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100"
                            >
                              <option value="production">production</option>
                              <option value="staging">staging</option>
                              <option value="development">development</option>
                            </select>
                            <input
                              type="text"
                              placeholder="Time window (e.g. Last 15 minutes)"
                              value={hwInputs.timeWindow}
                              onChange={(e) => setHwInputs((p) => ({ ...p, timeWindow: e.target.value }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                            <input
                              type="text"
                              placeholder="Optional task_id"
                              value={hwInputs.taskId}
                              onChange={(e) => setHwInputs((p) => ({ ...p, taskId: e.target.value }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100 font-mono"
                            />
                            <input
                              type="text"
                              placeholder="Optional execution_id"
                              value={hwInputs.executionId}
                              onChange={(e) => setHwInputs((p) => ({ ...p, executionId: e.target.value }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100 font-mono"
                            />
                            <input
                              type="text"
                              placeholder="Optional approval_id (for changes)"
                              value={hwInputs.approvalId}
                              onChange={(e) => setHwInputs((p) => ({ ...p, approvalId: e.target.value }))}
                              className="h-7 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50 dark:bg-[#1B1836] text-slate-900 dark:text-slate-100 font-mono"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={hwInputs.backupConfirmed}
                                onChange={(e) => setHwInputs((p) => ({ ...p, backupConfirmed: e.target.checked }))}
                              />
                              Restorable backup confirmed (storage changes)
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={hwInputs.reportedDiskFailure}
                                onChange={(e) => setHwInputs((p) => ({ ...p, reportedDiskFailure: e.target.checked }))}
                              />
                              Reported disk / mount failure (immediate Red)
                            </label>
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={forceAgentRerun}
                            onChange={(e) => setForceAgentRerun(e.target.checked)}
                          />
                          Force re-run (bypass duplicate-task idempotency guard)
                        </label>
                        <button
                          type="submit"
                          disabled={agentBusy || activeAgent.status === 'paused'}
                          className="h-8 inline-flex items-center gap-1.5 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {activeAgent.isOrchestrator
                            ? 'Open in Orchestrator'
                            : agentBusy
                              ? 'Running...'
                              : 'Run Agent'}
                        </button>
                      </div>
                    </form>

                    {activeAgentResult && (
                      <div
                        className={`mt-3 rounded-lg bg-white dark:bg-[#131129] border overflow-hidden text-xs shadow-xs ${
                          activeAgentResult.status === 'blocked'
                            ? 'border-red-300 dark:border-red-700'
                            : activeAgentResult.status === 'handoff_returned'
                              ? 'border-amber-300 dark:border-amber-700'
                              : activeAgentResult.status === 'skipped_duplicate'
                                ? 'border-blue-300 dark:border-blue-700'
                                : 'border-[#E6E4F0] dark:border-[#2C2854]'
                        }`}
                      >
                        <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#1B1836] border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                            {activeAgentResult.status === 'blocked' ? (
                              <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
                            ) : activeAgentResult.status === 'handoff_returned' ? (
                              <ArrowLeftRight className="w-3.5 h-3.5 text-amber-500" />
                            ) : activeAgentResult.status === 'skipped_duplicate' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-blue-500" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            )}
                            {activeAgentResult.status === 'blocked'
                              ? 'Guardrail Blocked / Input Required'
                              : activeAgentResult.status === 'handoff_returned'
                                ? 'Structured Out-of-Scope Handoff'
                                : activeAgentResult.status === 'skipped_duplicate'
                                  ? 'Duplicate Execution Prevented'
                                  : `${activeAgent.name} Output`}
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              · {activeAgentResult.model}
                            </span>
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {activeAgentResult.taskId ? `${activeAgentResult.taskId.slice(0, 12)} · ` : ''}
                              {activeAgentResult.tokens ? `${formatTokens(activeAgentResult.tokens)} tok · ` : '0 tok · '}
                              {activeAgentResult.latencyMs ? `${activeAgentResult.latencyMs}ms` : ''}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyText(activeAgentResult.summary)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                              >
                                {copiedOutput ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                {copiedOutput ? 'Copied' : 'Copy'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  downloadMarkdownReport(
                                    `${activeAgent.agentKey}-report-${activeAgentResult.taskId || 'snapshot'}`,
                                    activeAgentResult.summary
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                              >
                                <Download className="w-3 h-3" />
                                Export .md
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="p-4 space-y-3">
                          {renderCraftedOutput(activeAgentResult.summary)}

                          {activeAgentResult.handoff?.ownerAgentKey && (
                            <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px]">
                              <span className="text-amber-800 dark:text-amber-200">
                                Exclusive owner: <strong>{activeAgentResult.handoff.ownerAgentName}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextKey = activeAgentResult.handoff.ownerAgentKey as UnifiedAgentKey;
                                  setSelectedKey(nextKey);
                                  setAgentPrompt(activeAgentResult.prompt);
                                  setDetailTab('run');
                                }}
                                className="h-6 px-2.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-medium"
                              >
                                Switch to {getShortName(activeAgentResult.handoff.ownerAgentKey)}
                              </button>
                            </div>
                          )}

                          {(activeAgentResult.ragChunks?.length > 0 || activeAgentResult.citations?.length > 0) && (
                            <div className="pt-3 border-t border-slate-200/80 dark:border-[#2C2854] space-y-2">
                              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#A8A0FC]" />
                                Referenced Knowledge Base Sources ({activeAgentResult.ragChunks?.length || activeAgentResult.citations?.length})
                              </p>
                              {activeAgentResult.ragChunks?.length > 0 ? (
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                  {activeAgentResult.ragChunks.map((c: any, idx: number) => (
                                    <div
                                      key={`${c.citationTag}-${idx}`}
                                      className="p-2.5 rounded-md bg-slate-50 dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] space-y-1"
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="font-mono text-[10px] font-semibold text-[#6355F6] dark:text-[#A8A0FC]">
                                          {c.citationTag}
                                        </span>
                                        <span className="text-[10px] uppercase text-slate-400">{c.sourceType}</span>
                                      </div>
                                      <p className="text-[11px] font-semibold text-slate-900 dark:text-white line-clamp-1">
                                        {c.title}
                                      </p>
                                      {c.excerpt && (
                                        <p className="text-[10.5px] text-slate-600 dark:text-slate-300 line-clamp-3 leading-snug">
                                          {c.excerpt}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                                  {activeAgentResult.citations.map((src: string, idx: number) => (
                                    <li key={idx}>• {src}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}

                          {activeAgentResult.proposedAction && (
                            <div className="p-2.5 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-[11px] text-[#5143E0] dark:text-[#CFC9FC]">
                              Submitted to Human Approval Gate: <strong>{activeAgentResult.proposedAction.title}</strong>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'contract' && (
                  <div className="space-y-4 text-xs">
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] space-y-1">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Exclusive Ownership
                      </p>
                      <p className="text-slate-900 dark:text-white font-medium">{activeAgent.exclusiveOwnership}</p>
                      {(activeAgent.replacesLegacyKeys || []).length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                          Consolidated / migrated from: <span className="font-mono">{activeAgent.replacesLegacyKeys.join(', ')}</span>
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                          Allowed Tasks ({(activeAgent.allowedTasks || []).length})
                        </h4>
                        <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                          {(activeAgent.allowedTasks || []).map((t: string, i: number) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 space-y-2">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                          Strict Restrictions — DO NOT ({(activeAgent.restrictedTasks || []).length})
                        </h4>
                        <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                          {(activeAgent.restrictedTasks || []).map((t: string, i: number) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="p-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] space-y-1.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Required Inputs
                        </h4>
                        <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                          {(activeAgent.requiredInputs || []).map((item: string, i: number) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] space-y-1.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Connected Tools &amp; Permissions
                        </h4>
                        <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                          {(activeAgent.tools || []).map((item: string, i: number) => (
                            <li key={`tool-${i}`}>{item}</li>
                          ))}
                        </ul>
                        <div className="pt-2 border-t border-slate-100 dark:border-[#242046] space-y-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                          {(activeAgent.permissions || []).map((p: string, i: number) => (
                            <p key={`perm-${i}`}>• {p}</p>
                          ))}
                        </div>
                      </div>
                      <div className="p-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] space-y-1.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Expected Output
                        </h4>
                        <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-200 list-disc pl-4">
                          {(activeAgent.expectedOutput || []).map((item: string, i: number) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {(activeAgent.handoffConditions || []).length > 0 && (
                      <div className="rounded-md border border-[#E6E4F0] dark:border-[#2C2854] overflow-hidden">
                        <div className="px-3 py-2 bg-slate-50 dark:bg-[#131129] border-b border-[#E6E4F0] dark:border-[#2C2854] text-[11px] font-semibold text-slate-900 dark:text-white">
                          Structured Handoff Conditions (Rule 9)
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-[#242046]">
                          {activeAgent.handoffConditions.map((hc: any, i: number) => (
                            <div key={i} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                              <span className="text-slate-700 dark:text-slate-200">{hc.trigger}</span>
                              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-[#6355F6] dark:text-[#A8A0FC]">
                                <ArrowRight className="w-3 h-3" />
                                {getShortName(hc.targetAgentKey)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'history' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-3 font-medium">Timestamp</th>
                          <th className="py-2 px-3 font-medium">Task / Role</th>
                          <th className="py-2 px-3 font-medium">Summary</th>
                          <th className="py-2 px-3 font-medium text-right">Tokens</th>
                          <th className="py-2 px-3 font-medium text-right">Latency</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                        {(activeAgent.recentExecutions || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                              No execution history logged yet for this agent.
                            </td>
                          </tr>
                        ) : (
                          (activeAgent.recentExecutions || []).map((row: any) => (
                            <tr key={row.id}>
                              <td className="py-2 px-3 font-mono text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {String(row.created_at || '').slice(0, 19)}
                              </td>
                              <td className="py-2 px-3 font-mono text-[10.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {row.task_id ? `${row.task_id.slice(0, 10)} · ` : ''}
                                {row.executed_model}
                              </td>
                              <td className="py-2 px-3 text-slate-900 dark:text-white max-w-xs truncate">
                                {row.summary || row.executed_model}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {row.total_tokens ? formatTokens(row.total_tokens) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {row.latency_ms ? `${row.latency_ms}ms` : '—'}
                              </td>
                              <td className="py-2 px-3">
                                <span className={`font-medium ${statusColorClass(row.security_status)}`}>
                                  {row.security_status}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {detailTab === 'permissions' && (
                  <form onSubmit={handleSavePermissions} className="max-w-xl space-y-3 text-xs">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permForm.requireApproval}
                        onChange={(e) => setPermForm({ ...permForm, requireApproval: e.target.checked })}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">Require human approval for actions</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          AI recommendations never execute financial, security, or infrastructure operations without approval.
                        </p>
                      </div>
                    </label>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permForm.allowExternalRag}
                        onChange={(e) => setPermForm({ ...permForm, allowExternalRag: e.target.checked })}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">Allow external knowledge retrieval</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          When disabled, restricts this agent to internal company documentation only.
                        </p>
                      </div>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Max tokens per run
                        </label>
                        <input
                          type="number"
                          min={256}
                          max={16384}
                          step={256}
                          value={permForm.maxTokensPerRun}
                          onChange={(e) => setPermForm({ ...permForm, maxTokensPerRun: Number(e.target.value) })}
                          className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] font-mono tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Governance notes
                      </label>
                      <input
                        value={permForm.notes}
                        onChange={(e) => setPermForm({ ...permForm, notes: e.target.value })}
                        placeholder="Optional approval boundary note..."
                        className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={controlBusy === activeAgent.agentKey}
                      className="h-8 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium disabled:opacity-50"
                    >
                      Save Permissions
                    </button>
                  </form>
                )}

                {detailTab === 'tokens' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] p-3">
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Total Tokens</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                          {formatTokens(activeAgent.totalTokens || 0)}
                        </p>
                      </div>
                      <div className="rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] p-3">
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Total Runs</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                          {activeAgent.totalRuns || 0}
                        </p>
                      </div>
                      <div className="rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] p-3">
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Avg Latency</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                          {activeAgent.avgLatencyMs ? `${activeAgent.avgLatencyMs}ms` : '—'}
                        </p>
                      </div>
                      <div className="rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] p-3">
                        <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Blocked Requests</p>
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                          {activeAgent.blockedRuns || 0}
                        </p>
                      </div>
                    </div>

                    {(activeAgent.dailySeries || []).length === 0 ? (
                      <div className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-[#E6E4F0] dark:border-[#2C2854] rounded-md">
                        Run this agent to populate daily token consumption charts.
                      </div>
                    ) : (
                      <div className="h-52">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={activeAgent.dailySeries}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#94A3B8" strokeOpacity={0.2} />
                            <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748B' }} />
                            <YAxis tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(v) => formatTokens(v)} />
                            <Tooltip />
                            <Bar dataKey="inputTokens" name="Input Tokens" fill="#6355F6" radius={[2, 2, 0, 0]} />
                            <Bar dataKey="outputTokens" name="Output Tokens" fill="#A8A0FC" radius={[2, 2, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* VIEW 2: CENTRAL ORCHESTRATOR */}
      {viewMode === 'orchestrator' && (
        <div className="space-y-3">
          {/* Visual Pipeline Flow */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Strict Single-Owner Coordination Pipeline
              </h3>
              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                1 primary owner · memoized SharedDataBus · idempotency guard · approval gate
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {[
                { step: '01', label: 'Task Intake', desc: 'Assign taskId & scope' },
                { step: '02', label: 'Idempotency', desc: `${archMetrics.duplicateTasksPrevented} duplicates stopped` },
                { step: '03', label: 'Matrix Router', desc: '1 primary owner only' },
                { step: '04', label: 'SharedDataBus', desc: `${archMetrics.totalCacheHits} query cache hits` },
                { step: '05', label: 'Approval Gate', desc: `${pendingApprovals.length} pending review` },
                { step: '06', label: 'Unified Brief', desc: 'Combine without overlap' },
              ].map((s, idx) => (
                <div
                  key={s.step}
                  className="relative rounded-md bg-slate-50 dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-semibold text-[#6355F6] dark:text-[#A8A0FC]">
                      {s.step}
                    </span>
                    {idx < 5 && (
                      <ArrowRight className="w-3 h-3 text-slate-300 dark:text-slate-600 hidden lg:block" />
                    )}
                  </div>
                  <p className="text-[11.5px] font-semibold text-slate-900 dark:text-white mt-0.5">{s.label}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{s.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Launch Orchestration */}
            <div className="lg:col-span-7 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Coordinate Workflow Execution
                </h3>
                <select
                  value={routingStrategy}
                  onChange={(e) => setRoutingStrategy(e.target.value as any)}
                  className="h-7 px-2 text-[11px] rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                >
                  <option value="auto_routed">Auto-Routed (Single Primary Owner)</option>
                  <option value="single_agent">Selected Specialists</option>
                  <option value="full_council">Full Council (Manual Override)</option>
                </select>
              </div>

              {/* Quick Collaboration Scenario Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400">Scenarios:</span>
                {COLLAB_EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => {
                      setTaskPrompt(ex.prompt);
                      handleClassifyPreview(ex.prompt);
                    }}
                    className="h-6 px-2 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-[10.5px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046]"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleRunOrchestrator} className="space-y-2.5 text-xs">
                <textarea
                  rows={3}
                  value={taskPrompt}
                  onChange={(e) => setTaskPrompt(e.target.value)}
                  className="w-full p-2.5 rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#6355F6]"
                  placeholder="Describe the request for the Central Orchestrator to classify and route..."
                />
                {routingStrategy === 'single_agent' && (
                  <div className="flex flex-wrap gap-2">
                    {UNIFIED_AGENTS.filter((a) => !a.isOrchestrator).map((a) => {
                      const checked = selectedCouncilAgents.includes(a.key);
                      return (
                        <label
                          key={a.key}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-[11px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedCouncilAgents((prev) =>
                                checked ? prev.filter((k) => k !== a.key) : [...prev, a.key]
                              )
                            }
                          />
                          {getShortName(a.key)}
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={forceOrchRerun}
                      onChange={(e) => setForceOrchRerun(e.target.checked)}
                    />
                    Force re-run (bypass duplicate guard)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={classifying}
                      onClick={() => handleClassifyPreview()}
                      className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#242046] font-medium disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#A8A0FC]" />
                      {classifying ? 'Classifying...' : 'Classify Task'}
                    </button>
                    <button
                      type="submit"
                      disabled={orchBusy}
                      className="h-8 inline-flex items-center gap-1.5 px-4 rounded-md bg-[#6355F6] hover:bg-[#5143E0] text-white font-medium disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {orchBusy ? 'Coordinating...' : 'Run Orchestrator'}
                    </button>
                  </div>
                </div>
              </form>

              {/* Live Classification Preview */}
              {classificationPreview && (
                <div className="rounded-md bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#0B2545] dark:text-[#CFC9FC]">
                      Routing Plan: {classificationPreview.taskLabel}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
                      {classificationPreview.approvalRequired ? 'Approval Required' : 'Read-Only Execution'}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-slate-700 dark:text-slate-200 space-y-1">
                    <p>
                      <strong>Primary Owner:</strong> {classificationPreview.primaryAgentName}
                    </p>
                    {classificationPreview.supportingAgents?.length > 0 ? (
                      <div className="space-y-1 pt-0.5">
                        <p className="font-semibold">Targeted Supporting Agents (non-overlapping):</p>
                        {classificationPreview.supportingAgents.map((sa: any) => (
                          <p key={sa.agentKey} className="pl-3 text-[11px] text-slate-600 dark:text-slate-300">
                            • <strong>{sa.agentName}:</strong> {sa.specificQuestion}
                          </p>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        <strong>Supporting Agents:</strong> None needed (handled exclusively by primary owner).
                      </p>
                    )}
                  </div>
                </div>
              )}

              {orchResult && (
                <div className="space-y-3 text-xs">
                  <div
                    className={`rounded-md bg-slate-50 dark:bg-[#131129] border overflow-hidden ${
                      orchResult.duplicateDetected
                        ? 'border-blue-300 dark:border-blue-700'
                        : 'border-[#E6E4F0] dark:border-[#2C2854]'
                    }`}
                  >
                    <div className="px-3.5 py-2 bg-white dark:bg-[#1B1836] border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        {orchResult.duplicateDetected ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-blue-500" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                        {orchResult.duplicateDetected
                          ? 'Duplicate Workflow Prevented'
                          : 'Unified Orchestrator Brief'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {orchResult.taskId ? `${orchResult.taskId.slice(0, 12)} · ` : ''}
                          {(orchResult.participatingAgents || []).length} agent(s) ·{' '}
                          {orchResult.queryCacheHits ?? 0} cache hit(s) ·{' '}
                          {orchResult.totalTokens ? `${formatTokens(orchResult.totalTokens)} tok` : '0 tok'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(orchResult.consolidatedBrief)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                        >
                          {copiedOutput ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          {copiedOutput ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadMarkdownReport(
                              `orchestrator-report-${orchResult.taskId || 'run'}`,
                              orchResult.consolidatedBrief
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E6E4F0] dark:border-[#2C2854] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242046]"
                        >
                          <Download className="w-3 h-3" />
                          Export .md
                        </button>
                      </div>
                    </div>
                    <div className="p-3.5">{renderCraftedOutput(orchResult.consolidatedBrief)}</div>
                  </div>

                  {(orchResult.agentOutputs || []).length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Non-Overlapping Specialist Outputs ({orchResult.agentOutputs.length})
                      </p>
                      <div className="space-y-2">
                        {orchResult.agentOutputs.map((out: any, idx: number) => (
                          <details
                            key={`${out.agentKey}-${idx}`}
                            open={idx === 0}
                            className="rounded-md bg-white dark:bg-[#131129] border border-[#E6E4F0] dark:border-[#2C2854] overflow-hidden"
                          >
                            <summary className="px-3.5 py-2 cursor-pointer flex items-center justify-between gap-2 text-[11.5px] font-semibold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-[#1B1836]">
                              <span>
                                {out.agentName || out.agentKey}{' '}
                                <span className="font-normal text-[10.5px] text-[#6355F6] dark:text-[#A8A0FC]">
                                  ({idx === 0 ? 'Primary Owner' : 'Supporting'})
                                </span>
                              </span>
                              <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                {out.ragSources?.length || 0} KB refs · {out.latencyMs || 0}ms
                              </span>
                            </summary>
                            <div className="px-3.5 py-3 border-t border-slate-100 dark:border-[#2C2854] space-y-2">
                              {renderCraftedOutput(out.answer)}
                              {(out.ragSources || []).length > 0 && (
                                <div className="pt-2 border-t border-slate-100 dark:border-[#2C2854] flex flex-wrap gap-1.5">
                                  {out.ragSources.map((s: string, si: number) => (
                                    <span
                                      key={si}
                                      className="text-[10px] px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#6355F6] dark:text-[#CFC9FC]"
                                    >
                                      {s}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </details>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Human Approval Queue */}
            <div className="lg:col-span-5 bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#6355F6] dark:text-[#A8A0FC]" />
                  Human Approval Gate ({pendingApprovals.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#242046] max-h-[380px] overflow-y-auto flex-1">
                {pendingApprovals.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No pending approvals awaiting authorization.
                  </p>
                ) : (
                  pendingApprovals.map((a) => (
                    <div key={a.id} className="p-3 space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-slate-900 dark:text-white leading-snug">{a.title}</p>
                        {Number(a.financial_impact_usd || 0) !== 0 && (
                          <span className="font-mono text-[10.5px] text-slate-700 dark:text-slate-300 shrink-0">
                            {formatCurrencyExact(Math.abs(Number(a.financial_impact_usd || 0)))}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {a.source_agent_name || a.source_agent_key} · {a.rationale}
                      </p>
                      <input
                        value={reviewNotes[a.id] || ''}
                        onChange={(e) => setReviewNotes((prev) => ({ ...prev, [a.id]: e.target.value }))}
                        placeholder="Optional review note..."
                        className="w-full h-7 px-2 text-[11px] rounded bg-slate-50 dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
                      />
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={busyApprovalId === a.id}
                          onClick={() => handleReviewApproval(a.id, 'approve')}
                          className="h-7 inline-flex items-center gap-1 px-2.5 rounded bg-[#6355F6] hover:bg-[#5143E0] text-white text-[11px] font-medium disabled:opacity-50"
                        >
                          <Check className="w-3 h-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyApprovalId === a.id}
                          onClick={() => handleReviewApproval(a.id, 'reject')}
                          className="h-7 inline-flex items-center gap-1 px-2.5 rounded border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-[11px] font-medium hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                        >
                          <X className="w-3 h-3" /> Reject
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Execution History & Collaboration Log */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Orchestration Execution Monitor
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Task</th>
                    <th className="py-2 px-3 font-medium">Routing</th>
                    <th className="py-2 px-3 font-medium text-right">Tokens</th>
                    <th className="py-2 px-3 font-medium text-right">Latency</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {recentRuns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        No orchestration runs recorded yet.
                      </td>
                    </tr>
                  ) : (
                    recentRuns.slice(0, 10).map((run) => {
                      const isExpanded = expandedRunId === run.id;
                      return (
                        <React.Fragment key={run.id}>
                          <tr
                            onClick={() => setExpandedRunId(isExpanded ? null : run.id)}
                            className="hover:bg-slate-50 dark:hover:bg-[#242046] cursor-pointer"
                          >
                            <td className="py-2 px-3 max-w-md truncate font-medium text-slate-900 dark:text-white">
                              {run.task_prompt}
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {run.routing_strategy}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatTokens(run.total_tokens || 0)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {run.total_latency_ms || 0}ms
                            </td>
                            <td className="py-2 px-3">
                              <span className={`font-medium ${statusColorClass(run.status)}`}>
                                {run.status}
                              </span>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="bg-slate-50/70 dark:bg-[#131129]/70">
                              <td colSpan={5} className="px-4 py-3 text-[11.5px] space-y-3">
                                {renderCraftedOutput(run.consolidated_brief || 'No brief recorded for this run.')}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: RESPONSIBILITY MATRIX */}
      {viewMode === 'matrix' && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Single-Owner Responsibility Matrix ({filteredMatrix.length} Tasks)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Rule 1 &amp; 2 enforcement: every task belongs to exactly one exclusive owner agent.
                </p>
              </div>
              <select
                value={matrixDomainFilter}
                onChange={(e) => setMatrixDomainFilter(e.target.value)}
                className="h-7 px-2 text-[11px] rounded-md bg-white dark:bg-[#14122B] border border-[#E6E4F0] dark:border-[#2C2854]"
              >
                <option value="all">All Domains</option>
                {matrixDomains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Task</th>
                    <th className="py-2 px-3 font-medium">Domain</th>
                    <th className="py-2 px-3 font-medium">Exclusive Owner</th>
                    <th className="py-2 px-3 font-medium">Supporting Agents</th>
                    <th className="py-2 px-3 font-medium">Approval</th>
                    <th className="py-2 px-3 font-medium">Legacy Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {filteredMatrix.map((row) => (
                    <tr key={row.taskKey} className="hover:bg-slate-50/70 dark:hover:bg-[#242046]/50">
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">
                        {row.taskLabel}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.domain}</td>
                      <td className="py-2 px-3 font-semibold text-[#6355F6] dark:text-[#A8A0FC]">
                        {getShortName(row.ownerAgentKey)}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                        {(row.supportingAgents || []).length > 0
                          ? row.supportingAgents.map((k: string) => getShortName(k)).join(', ')
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-[11px]">
                        <span className={row.approvalRequired ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                          {row.approvalRequired ? 'Required' : 'Read-only'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                        {row.legacySource}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {COLLAB_EXAMPLES.map((ex, idx) => (
              <div
                key={ex.label}
                className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg p-3 space-y-2 text-xs"
              >
                <p className="font-semibold text-slate-900 dark:text-white">Example {ex.label}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {idx === 0 && 'Orchestrator → Business Intel (trends) + Customer Intel (churn) + Commercial Opt (improvements).'}
                  {idx === 1 && 'Orchestrator → Security & Fraud (primary) + AI Infra (utilization) + BI (only if financial impact asked).'}
                  {idx === 2 && 'Orchestrator → AI Infra (latency/provider health). Security joins only if suspicious traffic.'}
                  {idx === 3 && 'Orchestrator → Customer Support & RAG only (authorized docs with [SRC-n] citations).'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTaskPrompt(ex.prompt);
                    setViewMode('orchestrator');
                    handleClassifyPreview(ex.prompt);
                  }}
                  className="h-6 px-2.5 rounded border border-[#6355F6]/40 text-[#6355F6] dark:text-[#A8A0FC] text-[10.5px] font-medium hover:bg-blue-50 dark:hover:bg-blue-950/40"
                >
                  Test Routing
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 4: AUDIT, DUPLICATE DETECTION & MIGRATION TABLE */}
      {viewMode === 'audit' && (
        <div className="space-y-3">
          {/* Architecture KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {[
              { label: 'Canonical Agents', value: String(archMetrics.canonicalAgentCount) },
              { label: 'Unique Owned Tasks', value: String(archMetrics.uniqueTasksOwned) },
              { label: 'Duplicates Prevented', value: String(archMetrics.duplicateTasksPrevented) },
              { label: 'Handoffs Enforced', value: String(archMetrics.handoffsExecuted) },
              { label: 'Shared Bus Cache Hits', value: String(archMetrics.totalCacheHits) },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg px-3 py-2.5"
              >
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{kpi.label}</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {/* Old-Agent-to-New-Agent Migration Table */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Old-Agent-to-New-Agent Migration &amp; Consolidation Audit ({migrationTable.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Legacy Agent</th>
                    <th className="py-2 px-3 font-medium">Action</th>
                    <th className="py-2 px-3 font-medium">New Canonical Owner(s)</th>
                    <th className="py-2 px-3 font-medium">Overlap Eliminated</th>
                    <th className="py-2 px-3 font-medium">Capabilities Preserved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {migrationTable.map((m) => (
                    <tr key={m.legacyKey} className="align-top">
                      <td className="py-2 px-3">
                        <p className="font-medium text-slate-900 dark:text-white">{m.legacyName}</p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{m.legacyKey}</p>
                      </td>
                      <td className="py-2 px-3 font-mono text-[10.5px] uppercase text-[#6355F6] dark:text-[#A8A0FC] whitespace-nowrap">
                        {String(m.migrationAction || '').replace('_', ' ')}
                      </td>
                      <td className="py-2 px-3 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {getShortName(m.targetCanonicalKey)}
                        {m.secondaryTargetKey ? ` + ${getShortName(m.secondaryTargetKey)}` : ''}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                        {m.overlapsEliminated}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                        {m.uniqueFeaturesPreserved}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Duplicate & Handoff Detections */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Duplicate-Task &amp; Boundary Handoff Detections ({duplicateDetections.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Timestamp</th>
                    <th className="py-2 px-3 font-medium">Agent</th>
                    <th className="py-2 px-3 font-medium">Event</th>
                    <th className="py-2 px-3 font-medium">Target / Original ID</th>
                    <th className="py-2 px-3 font-medium">Prompt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {duplicateDetections.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-5 text-center text-slate-500 dark:text-slate-400">
                        No duplicate tasks or out-of-scope handoffs intercepted yet.
                      </td>
                    </tr>
                  ) : (
                    duplicateDetections.map((d) => (
                      <tr key={d.execution_id}>
                        <td className="py-2 px-3 font-mono text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {String(d.created_at || '').slice(0, 19)}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">
                          {getShortName(d.canonical_agent_key)}
                        </td>
                        <td className="py-2 px-3">
                          <span className={`font-medium ${statusColorClass(d.status)}`}>
                            {d.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
                          {d.handoff_target_agent
                            ? `→ ${getShortName(d.handoff_target_agent)}`
                            : d.duplicate_of_execution_id || '—'}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-200 max-w-sm truncate">
                          {d.prompt_preview}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Traceable Task Execution Ledger */}
          <div className="bg-white dark:bg-[#1B1836] border border-[#E6E4F0] dark:border-[#2C2854] rounded-lg overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#E6E4F0] dark:border-[#2C2854]">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Traceable Task Execution Ledger ({taskExecutions.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E6E4F0] dark:border-[#2C2854] bg-slate-50/70 dark:bg-[#131129] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 font-medium">Task ID</th>
                    <th className="py-2 px-3 font-medium">Agent</th>
                    <th className="py-2 px-3 font-medium">Role</th>
                    <th className="py-2 px-3 font-medium text-right">Cache Hits</th>
                    <th className="py-2 px-3 font-medium text-right">Tokens</th>
                    <th className="py-2 px-3 font-medium text-right">Latency</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#242046]">
                  {taskExecutions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-5 text-center text-slate-500 dark:text-slate-400">
                        Run an agent or orchestrator workflow to populate execution logs.
                      </td>
                    </tr>
                  ) : (
                    taskExecutions.slice(0, 25).map((ex) => (
                      <tr key={ex.execution_id}>
                        <td className="py-2 px-3 font-mono text-[10.5px] text-slate-600 dark:text-slate-300">
                          {String(ex.task_id || '').slice(0, 12)}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">
                          {getShortName(ex.canonical_agent_key)}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 capitalize">
                          {ex.role_in_task}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {ex.query_cache_hits || 0}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {ex.total_tokens ? formatTokens(ex.total_tokens) : '0'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {ex.latency_ms || 0}ms
                        </td>
                        <td className="py-2 px-3">
                          <span className={`font-medium ${statusColorClass(ex.status)}`}>{ex.status}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
