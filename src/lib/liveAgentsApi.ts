import { auth } from './firebase';

export interface LiveSnapshot {
  runningServers: number;
  totalServers: number;
  problemServers: string[];
  warningServers: string[];
  openAlerts: number;
  activeOrders: number;
  waitingOrders: number;
  paidEtb: number;
  dueEtb: number;
  totalCustomers: number;
  totalPackages: number;
  openTickets: number;
}

export interface OrchestratorApproval {
  id: string;
  title: string;
  actionType: string;
  sourceAgentKey: string;
  sourceAgentName: string;
  status: string;
  rationale: string;
  financialImpactEtb: number;
  requiredRoles: string[];
  createdAt: string | null;
  reviewedBy: string | null;
}

export interface OrchestratorRecentRun {
  id: string;
  taskPrompt: string;
  routingStrategy: string;
  participatingAgents: Array<{ key: string; name: string }>;
  consolidatedBrief: string;
  totalLatencyMs: number;
  createdAt: string | null;
}

export interface LiveAgentsOverview {
  connected: boolean;
  assistants: Array<{
    key: string;
    name: string;
    whatItDoes: string;
    focus: string;
    isRunning: boolean;
    runs: number;
    lastSummary: string | null;
    lastRunAt: string | null;
  }>;
  approvals: OrchestratorApproval[];
  recentRuns: OrchestratorRecentRun[];
  metrics: {
    activeAgents: number;
    totalAgents: number;
    pendingApprovals: number;
    totalRuns: number;
    handoffsExecuted: number;
    duplicatesPrevented: number;
  };
}

export interface OrchestratorResult {
  runId: string;
  taskId: string;
  routingStrategy: string;
  duplicateDetected: boolean;
  primaryAgent: { key: string; name: string };
  participatingAgents: Array<{ key: string; name: string }>;
  interAgentMessages: Array<{
    fromAgent: string;
    toAgent: string;
    summary: string;
    intent: string;
  }>;
  proposalsCreated: Array<{
    approvalId: string;
    agentName: string;
    actionType: string;
    title: string;
    requiredRoles: string[];
  }>;
  consolidatedBrief: string;
  totalLatencyMs: number;
  engineMode: 'gemini_live' | 'grounded_fallback';
  modelLabel: string;
}

export interface AgentRunResult {
  agentKey: string;
  agentName: string;
  status: string;
  answer: string;
  handoff: { reason: string; ownerAgentName: string } | null;
  proposedAction: { approvalId: string; title: string; actionType: string } | null;
  latencyMs: number;
  engineMode: 'gemini_live' | 'grounded_fallback';
  modelLabel: string;
}

export interface SupportChatResult {
  answer: string;
  sources: Array<{ tag: string; title: string; category: string; sourceRef: string }>;
  engineMode: 'gemini_live' | 'grounded_fallback';
}

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google to use the multi-agent orchestrator.');
  }
  return user.getIdToken();
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getBearerToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.error || `Request failed (${res.status}).`));
  }
  return data as T;
}

export function fetchLiveAgentsOverview(): Promise<LiveAgentsOverview> {
  return requestJson<LiveAgentsOverview>('/api/live-agents/overview', { method: 'GET' });
}

export function runLiveOrchestrator(payload: {
  question: string;
  routingStrategy?: 'auto_routed' | 'full_council';
  forceRerun?: boolean;
  liveSnapshot?: LiveSnapshot;
}): Promise<OrchestratorResult> {
  return requestJson<OrchestratorResult>('/api/live-agents/orchestrate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function runLiveAgentCheck(
  agentKey: string,
  payload: { question: string; forceRerun?: boolean; liveSnapshot?: LiveSnapshot }
): Promise<AgentRunResult> {
  return requestJson<AgentRunResult>(`/api/live-agents/agents/${encodeURIComponent(agentKey)}/run`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function toggleLiveAgent(agentKey: string, running: boolean): Promise<{ agentKey: string; isRunning: boolean }> {
  return requestJson<{ agentKey: string; isRunning: boolean }>(
    `/api/live-agents/agents/${encodeURIComponent(agentKey)}/toggle`,
    {
      method: 'POST',
      body: JSON.stringify({ running }),
    }
  );
}

export function reviewLiveApproval(
  approvalId: string,
  decision: 'approve' | 'reject',
  note?: string
): Promise<{ approvalId: string; decision: string; status: string }> {
  return requestJson<{ approvalId: string; decision: string; status: string }>(
    `/api/live-agents/approvals/${encodeURIComponent(approvalId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }
  );
}

export function askLiveSupportAgent(payload: {
  question: string;
  articles: Array<{
    id: string;
    title: string;
    category: string;
    sourceRef: string;
    content: string;
    visibility?: string;
  }>;
}): Promise<SupportChatResult> {
  return requestJson<SupportChatResult>('/api/live-agents/support', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
