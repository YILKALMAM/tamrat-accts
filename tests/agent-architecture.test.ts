import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import {
  AGENT_MIGRATION_TABLE,
  CANONICAL_SEVEN_AGENTS,
  RESPONSIBILITY_MATRIX,
  SharedDataBus,
  classifyTaskOwnership,
  detectOutOfScopeHandoff,
} from '../server/services/agentGovernance';
import {
  buildAuthorizedAgentContext,
  getMultiAgentOverview,
  invokeSpecializedAgent,
  runCentralOrchestrator,
} from '../server/services/multiAgentOrchestrator';
import {
  evaluateHardwareMetric,
  updateHardwareThreshold,
} from '../server/services/hardwareOrchestration';
import {
  formatDualEthiopianTimestamp,
  toEthiopianDateTime,
} from '../server/services/ethiopianTime';
import { hashPassword } from '../server/security/crypto';
import type { AuthContext } from '../server/middleware/auth';

const internalAuth: AuthContext = {
  sessionId: 'sess_test_admin',
  userId: 'usr_arch_super',
  email: 'arch-admin@accts.et',
  fullName: 'Test Admin',
  roleId: 'role_super_admin',
  roleName: 'Super Administrator',
  scope: 'internal',
  customerId: null,
  orgId: 'org_stratum',
  mfaEnabled: true,
  mfaVerified: true,
};

const customerAuth: AuthContext = {
  sessionId: 'sess_test_cust',
  userId: 'usr_arch_cust',
  email: 'arch-dev@customer.et',
  fullName: 'Customer Developer',
  roleId: 'role_cust_admin',
  roleName: 'Customer Administrator',
  scope: 'customer',
  customerId: 'cust_meridian',
  orgId: 'org_stratum',
  mfaEnabled: false,
  mfaVerified: true,
};

describe('Strict 7-Agent Architecture & Duplication Elimination Rules', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    const pwHash = hashPassword('ArchTestPass#2026!');
    db.prepare(
      `INSERT OR IGNORE INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status)
       VALUES ('usr_arch_super', 'org_stratum', NULL, 'arch-admin@accts.et', 'Test Admin', 'role_super_admin', ?, 0, 'active')`
    ).run(pwHash);
    db.prepare(
      `INSERT OR IGNORE INTO users (id, org_id, customer_id, email, full_name, role_id, password_hash, mfa_enabled, status)
       VALUES ('usr_arch_cust', 'org_stratum', 'cust_meridian', 'arch-dev@customer.et', 'Customer Developer', 'role_cust_admin', ?, 0, 'active')`
    ).run(pwHash);
    // Force seeding of multi-agent & 7-agent tables via overview call
    getMultiAgentOverview(db, internalAuth);
  });

  afterEach(() => {
    db.close();
  });

  it('seeds all 7 canonical agents with complete Rule 6 contracts and runtime controls', () => {
    const contracts = db.prepare('SELECT agent_key FROM agent_contracts ORDER BY sort_order ASC').all() as Array<{
      agent_key: string;
    }>;
    expect(contracts.map((c) => c.agent_key)).toEqual([
      'orchestrator',
      'business_intelligence',
      'customer_intelligence',
      'commercial_optimization',
      'ai_infrastructure',
      'hardware_orchestration',
      'security_fraud',
      'customer_support_rag',
    ]);

    for (const a of CANONICAL_SEVEN_AGENTS) {
      expect(a.primaryResponsibility.length).toBeGreaterThan(10);
      expect(a.allowedTasks.length).toBeGreaterThan(0);
      expect(a.restrictedTasks.length).toBeGreaterThan(0);
      expect(a.requiredInputs.length).toBeGreaterThan(0);
      expect(a.tools.length).toBeGreaterThan(0);
      expect(a.permissions.length).toBeGreaterThan(0);
      expect(a.expectedOutput.length).toBeGreaterThan(0);
      expect(a.handoffConditions.length).toBeGreaterThan(0);

      const ctrl = db.prepare('SELECT status FROM agent_runtime_controls WHERE agent_key = ?').get(a.agentKey) as
        | { status: string }
        | undefined;
      expect(ctrl?.status).toBe('active');
    }

    const migrationCount = (db.prepare('SELECT COUNT(*) as c FROM agent_migration_map').get() as { c: number }).c;
    expect(migrationCount).toBe(AGENT_MIGRATION_TABLE.length);
  });

  it('guarantees Rule 1 single exclusive owner for every Responsibility Matrix task', () => {
    const rows = db.prepare('SELECT task_key, owner_agent_key FROM agent_responsibility_matrix').all() as Array<{
      task_key: string;
      owner_agent_key: string;
    }>;
    expect(rows.length).toBe(RESPONSIBILITY_MATRIX.length);
    const seen = new Set<string>();
    const validOwners = new Set(CANONICAL_SEVEN_AGENTS.map((a) => a.agentKey));
    for (const r of rows) {
      expect(seen.has(r.task_key)).toBe(false);
      seen.add(r.task_key);
      expect(validOwners.has(r.owner_agent_key as any)).toBe(true);
      expect(r.owner_agent_key).not.toBe('orchestrator');
    }
  });

  it('routes Collaboration Examples A, B, C, and D strictly without broadcasting to all agents', () => {
    // Example A: Revenue declining
    const exA = classifyTaskOwnership('Revenue is declining this month. Why?', 'internal');
    expect(exA.primaryAgent).toBe('business_intelligence');
    expect(exA.supportingAgents.map((s) => s.agentKey)).toEqual([
      'customer_intelligence',
      'commercial_optimization',
    ]);

    // Example B (no financial impact requested)
    const exB1 = classifyTaskOwnership('Sudden token consumption spike detected!', 'internal');
    expect(exB1.primaryAgent).toBe('security_fraud');
    expect(exB1.supportingAgents.map((s) => s.agentKey)).toEqual(['ai_infrastructure']);

    // Example B (with financial impact requested)
    const exB2 = classifyTaskOwnership(
      'Sudden token consumption spike detected! Assess financial impact.',
      'internal'
    );
    expect(exB2.primaryAgent).toBe('security_fraud');
    expect(exB2.supportingAgents.map((s) => s.agentKey)).toEqual([
      'ai_infrastructure',
      'business_intelligence',
    ]);

    // Example C (latency only)
    const exC1 = classifyTaskOwnership('AI API response became very slow with timeouts.', 'internal');
    expect(exC1.primaryAgent).toBe('ai_infrastructure');
    expect(exC1.supportingAgents).toHaveLength(0);

    // Example C (with suspicious traffic)
    const exC2 = classifyTaskOwnership(
      'AI API response is slow and we see suspicious bot traffic.',
      'internal'
    );
    expect(exC2.primaryAgent).toBe('ai_infrastructure');
    expect(exC2.supportingAgents.map((s) => s.agentKey)).toEqual(['security_fraud']);

    // Example D: API key setup docs
    const exD = classifyTaskOwnership('How do I configure my API key and Bearer header?', 'internal');
    expect(exD.primaryAgent).toBe('customer_support_rag');
    expect(exD.supportingAgents).toHaveLength(0);
  });

  it('moves demand forecasting strictly from ai_infrastructure to commercial_optimization', () => {
    const infraCtx = buildAuthorizedAgentContext(db, 'ai_infrastructure', internalAuth);
    expect(infraCtx.data.gpuClusters).toBeDefined();
    expect(infraCtx.data.forecasts).toBeUndefined();

    const commercialCtx = buildAuthorizedAgentContext(db, 'commercial_optimization', internalAuth);
    expect(commercialCtx.data.forecasts).toBeDefined();
    expect(commercialCtx.data.modelMargins).toBeDefined();
  });

  it('returns structured Rule 9 handoff when an agent receives an out-of-scope task', async () => {
    const check = detectOutOfScopeHandoff(
      'business_intelligence',
      'Predict customer churn risk score for next quarter'
    );
    expect(check.outOfScope).toBe(true);
    expect(check.ownerAgentKey).toBe('customer_intelligence');

    const res = await invokeSpecializedAgent(db, {
      agentKey: 'business_intelligence',
      auth: internalAuth,
      taskPrompt: 'Predict customer churn risk score for next quarter',
    });
    expect(res.status).toBe('handoff_returned');
    expect(res.handoff?.ownerAgentKey).toBe('customer_intelligence');
    expect(res.metering.totalTokens).toBe(0);

    const logged = db
      .prepare("SELECT status, handoff_target_agent FROM agent_task_executions WHERE execution_id = ?")
      .get(res.executionId) as { status: string; handoff_target_agent: string };
    expect(logged.status).toBe('handoff_returned');
    expect(logged.handoff_target_agent).toBe('customer_intelligence');
  });

  it('prevents duplicate execution via Rule 8 idempotency unless forceRerun is true', async () => {
    const prompt = 'Check GPU cluster memory utilization and provider latency health.';
    const first = await invokeSpecializedAgent(db, {
      agentKey: 'ai_infrastructure',
      auth: internalAuth,
      taskPrompt: prompt,
      simulatePrimaryFailure: true,
    });
    expect(first.status).toBe('completed');

    const second = await invokeSpecializedAgent(db, {
      agentKey: 'ai_infrastructure',
      auth: internalAuth,
      taskPrompt: prompt,
      simulatePrimaryFailure: true,
    });
    expect(second.status).toBe('skipped_duplicate');
    expect(second.duplicateDetected).toBe(true);
    expect(second.duplicateOfExecutionId).toBe(first.executionId);
    expect(second.metering.totalTokens).toBe(0);

    const forced = await invokeSpecializedAgent(db, {
      agentKey: 'ai_infrastructure',
      auth: internalAuth,
      taskPrompt: prompt,
      simulatePrimaryFailure: true,
      forceRerun: true,
    });
    expect(forced.status).toBe('completed');
    expect(forced.duplicateDetected).toBeUndefined();
  });

  it('memoizes shared snapshots via SharedDataBus (Rules 3 & 7)', () => {
    const bus = new SharedDataBus();
    let loads = 0;
    const loader = () => {
      loads += 1;
      return { total: 42 };
    };
    expect(bus.getOrLoad('k1', loader)).toEqual({ total: 42 });
    expect(bus.getOrLoad('k1', loader)).toEqual({ total: 42 });
    expect(loads).toBe(1);
    expect(bus.cacheHits).toBe(1);
  });

  it('coordinates Example A through Central Orchestrator with non-overlapping agents and zero duplicate calls', async () => {
    const run = await runCentralOrchestrator(db, {
      taskPrompt: 'Revenue is declining. Diagnose causes and propose improvements.',
      auth: internalAuth,
      routingStrategy: 'auto_routed',
      simulatePrimaryFailure: true,
      createProposals: false,
    });

    expect(run.primaryAgent).toBe('business_intelligence');
    expect(run.participatingAgents).toEqual([
      'business_intelligence',
      'customer_intelligence',
      'commercial_optimization',
    ]);
    expect(run.taskId).toBeTruthy();

    // Re-running identical workflow should be stopped by idempotency guard
    const dup = await runCentralOrchestrator(db, {
      taskPrompt: 'Revenue is declining. Diagnose causes and propose improvements.',
      auth: internalAuth,
      routingStrategy: 'auto_routed',
      simulatePrimaryFailure: true,
      createProposals: false,
    });
    expect(dup.duplicateDetected).toBe(true);
    expect(dup.totalTokens).toBe(0);
  });

  it('enforces knowledge-gap reporting & tenant scope on Customer Support & RAG Agent', async () => {
    db.prepare(
      `UPDATE agent_security_policies SET fallback_models_json = '["deterministic-telemetry-fallback"]' WHERE agent_type = 'customer_support_rag'`
    ).run();
    const res = await invokeSpecializedAgent(db, {
      agentKey: 'customer_support_rag',
      auth: customerAuth,
      taskPrompt: 'Explain quantum warp drive billing protocol xyzzy999',
      simulatePrimaryFailure: true,
    });
    expect(res.status).toBe('completed');
    expect(res.canonicalAgentKey).toBe('customer_support_rag');
    expect(res.answer).toContain('### A. Report Overview');
    expect(res.answer).toContain('### C. Key Performance Indicators (KPIs)');
    expect(res.answer).toContain('### G. Conclusion');
    expect(res.answer.length).toBeGreaterThan(20);
  });

  it('formats specialist and orchestrator reports with mandatory Sections A-G and Markdown tables', async () => {
    const requiredSections = [
      '### A. Report Overview',
      '### B. Executive Summary',
      '### C. Key Performance Indicators (KPIs)',
      '| KPI | Actual Result | Target | Status |',
      '### D. Detailed Findings',
      '### E. Risk and Issue Assessment',
      '| Issue | Type | Impact | Severity | Recommended Action |',
      '### F. Recommendations and Action Plan',
      '| Action Item | Priority | Responsible Party | Expected Outcome |',
      '### G. Conclusion',
    ];

    const bi = await invokeSpecializedAgent(db, {
      agentKey: 'business_intelligence',
      auth: internalAuth,
      taskPrompt: 'Generate the current MRR, ARR, and gross margin report.',
      simulatePrimaryFailure: true,
    });
    for (const sec of requiredSections) {
      expect(bi.answer).toContain(sec);
    }

    const infra = await invokeSpecializedAgent(db, {
      agentKey: 'ai_infrastructure',
      auth: internalAuth,
      taskPrompt: 'Check GPU utilization and provider health.',
      simulatePrimaryFailure: true,
    });
    for (const sec of requiredSections) {
      expect(infra.answer).toContain(sec);
    }

    const orch = await runCentralOrchestrator(db, {
      taskPrompt: 'Revenue is declining. Diagnose trends, churn, and commercial improvements.',
      auth: internalAuth,
      routingStrategy: 'auto_routed',
      simulatePrimaryFailure: true,
      createProposals: false,
    });
    for (const sec of requiredSections) {
      expect(orch.consolidatedBrief).toContain(sec);
    }
  });

  it('splits CPU/RAM/Storage/Network strictly to hardware_orchestration and GPU/VRAM to ai_infrastructure', () => {
    const cpuRoute = classifyTaskOwnership('Check CPU throttling and RAM swapping on host nodes.', 'internal');
    expect(cpuRoute.primaryAgent).toBe('hardware_orchestration');

    const storageRoute = classifyTaskOwnership('Investigate storage inodes and mount failure.', 'internal');
    expect(storageRoute.primaryAgent).toBe('hardware_orchestration');

    const netRoute = classifyTaskOwnership('Diagnose network packet loss and DNS errors.', 'internal');
    expect(netRoute.primaryAgent).toBe('hardware_orchestration');

    const gpuRoute = classifyTaskOwnership('Check H100 GPU VRAM utilization and model hosting health.', 'internal');
    expect(gpuRoute.primaryAgent).toBe('ai_infrastructure');

    const infraCtx = buildAuthorizedAgentContext(db, 'ai_infrastructure', internalAuth);
    const firstGpu = (infraCtx.data.gpuClusters as any[])[0];
    expect(firstGpu.gpu_utilization_pct).toBeDefined();
    expect(firstGpu.cpu_utilization_pct).toBeUndefined();
    expect(firstGpu.ram_utilization_pct).toBeUndefined();

    const hwCtx = buildAuthorizedAgentContext(db, 'hardware_orchestration', internalAuth);
    const firstHost = (hwCtx.data.hosts as any[])[0];
    expect(firstHost.cpu_utilization_pct).toBeDefined();
    expect(firstHost.ram_utilization_pct).toBeDefined();
    expect(firstHost.storage_utilization_pct).toBeDefined();
    expect(firstHost.gpu_utilization_pct).toBeUndefined();
  });

  it('enforces missing target refusal, honest Gray metrics, threshold overrides, and immediate Red disk failure', async () => {
    db.prepare(
      `UPDATE agent_security_policies SET fallback_models_json = '["deterministic-telemetry-fallback"]' WHERE agent_type = 'hardware_orchestration'`
    ).run();

    // Missing target must block and never guess
    const missing = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Check CPU and RAM utilization right now.',
      simulatePrimaryFailure: true,
    });
    expect(missing.status).toBe('blocked');
    expect(missing.missingInputs?.length).toBeGreaterThan(0);
    expect(missing.metering.totalTokens).toBe(0);

    // Default threshold math checks
    expect(evaluateHardwareMetric(74.9, 75, 90)).toBe('Green');
    expect(evaluateHardwareMetric(75, 75, 90)).toBe('Yellow');
    expect(evaluateHardwareMetric(90, 75, 90)).toBe('Red');
    expect(evaluateHardwareMetric(null, 75, 90)).toBe('Gray');

    // Valid target returns real CPU/RAM/Storage + honest Gray for unavailable probes
    const ok = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Check CPU, RAM, storage, and network connectivity.',
      target: 'All registered infrastructure hosts',
      environment: 'production',
      timeWindow: 'Last 15 minutes',
      simulatePrimaryFailure: true,
    });
    expect(ok.status).toBe('completed');
    expect(ok.answer).toContain('Storage Inodes Used');
    expect(ok.answer).toContain('Not Available');
    expect(ok.answer).toContain('Gray');

    // Reported disk/mount failure is immediately Red
    const diskFail = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Inspect storage volume health.',
      target: 'vol-prod-01',
      environment: 'production',
      reportedDiskFailure: true,
      simulatePrimaryFailure: true,
      forceRerun: true,
    });
    expect(diskFail.hardwareStatus).toBe('Red');
    expect(diskFail.answer).toContain('FAILURE REPORTED');

    // Configured DB thresholds override defaults
    const updated = updateHardwareThreshold(db, {
      metricKey: 'cpu_utilization_pct',
      warningValue: 50,
      criticalValue: 65,
      updatedBy: internalAuth.email,
    });
    expect(updated.warning_value).toBe(50);
    expect(updated.critical_value).toBe(65);
  });

  it('enforces forbidden action blocks, backup confirmation, approval_id gate, handoffs, and task_id reuse', async () => {
    db.prepare(
      `UPDATE agent_security_policies SET fallback_models_json = '["deterministic-telemetry-fallback"]' WHERE agent_type = 'hardware_orchestration'`
    ).run();

    // Forbidden action permanently blocked
    const forbidden = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Delete backups and format volume /dev/sdb1.',
      target: '/dev/sdb1',
      simulatePrimaryFailure: true,
    });
    expect(forbidden.status).toBe('blocked');
    expect(forbidden.forbiddenActionBlocked).toBe(true);

    // Storage change without confirmed restorable backup stops immediately
    const noBackup = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Expand volume /dev/nvme0n1 by 500GB.',
      target: '/dev/nvme0n1',
      backupConfirmed: false,
      simulatePrimaryFailure: true,
    });
    expect(noBackup.status).toBe('blocked');
    expect(noBackup.backupRequired).toBe(true);
    expect(noBackup.answer).toContain('backup');

    // Mutating service action without approval_id stops and requests approval
    const noApproval = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskPrompt: 'Restart service api-gateway on host-01.',
      target: 'host-01',
      simulatePrimaryFailure: true,
    });
    expect(noApproval.status).toBe('blocked');
    expect(noApproval.approvalRequired).toBe(true);

    // Suspicious traffic hands off to security_fraud with required fields
    const secHandoff = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskId: 'task_hw_sec_01',
      taskPrompt: 'High bandwidth due to suspicious traffic and abnormal data growth on host-02.',
      target: 'host-02',
      simulatePrimaryFailure: true,
    });
    expect(secHandoff.status).toBe('handoff_returned');
    expect(secHandoff.handoff?.suggested_owner).toBe('security_fraud');
    expect(secHandoff.handoff?.task_id).toBe('task_hw_sec_01');
    expect(secHandoff.handoff?.evidence).toBeTruthy();

    // GPU fault hands off to orchestrator with required fields
    const gpuHandoff = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskId: 'task_hw_gpu_01',
      taskPrompt: 'Investigate GPU VRAM exhaustion on H100 cluster.',
      target: 'host-02',
      simulatePrimaryFailure: true,
    });
    expect(gpuHandoff.status).toBe('handoff_returned');
    expect(gpuHandoff.handoff?.suggested_owner).toBe('orchestrator');
    expect(gpuHandoff.handoff?.task_id).toBe('task_hw_gpu_01');

    // Re-running with same task_id returns existing result without re-executing
    const dupTask = await invokeSpecializedAgent(db, {
      agentKey: 'hardware_orchestration',
      auth: internalAuth,
      taskId: 'task_hw_gpu_01',
      taskPrompt: 'Investigate GPU VRAM exhaustion on H100 cluster.',
      target: 'host-02',
      simulatePrimaryFailure: true,
    });
    expect(dupTask.status).toBe('skipped_duplicate');
    expect(dupTask.duplicateDetected).toBe(true);
    expect(dupTask.metering.totalTokens).toBe(0);
  });

  it('formats timestamps with standard EAT beside Ethiopian calendar and 12-hour clock', () => {
    // 2026-12-28 08:00 EAT === 2026-12-28T05:00:00Z
    const morning8 = new Date('2026-12-28T05:00:00Z');
    expect(toEthiopianDateTime(morning8).formatted).toBe('19 ታኅሣሥ 2019, 2:00 ጠዋት');
    expect(formatDualEthiopianTimestamp(morning8)).toBe('2026-12-28 08:00 EAT (19 ታኅሣሥ 2019, 2:00 ጠዋት)');

    // 2026-12-28 09:59 EAT === 2026-12-28T06:59:00Z
    const morning959 = new Date('2026-12-28T06:59:00Z');
    expect(toEthiopianDateTime(morning959).formatted).toBe('19 ታኅሣሥ 2019, 3:59 ጠዋት');

    // Enkutatash (New Year) & other clock periods
    expect(toEthiopianDateTime(new Date('2026-09-11T09:00:00Z')).formatted).toBe('1 መስከረም 2019, 6:00 ከሰዓት');
    expect(toEthiopianDateTime(new Date('2026-12-28T16:00:00Z')).formatted).toBe('19 ታኅሣሥ 2019, 1:00 ምሽት');
    expect(toEthiopianDateTime(new Date('2026-12-28T22:00:00Z')).formatted).toBe('20 ታኅሣሥ 2019, 7:00 ሌሊት');
  });
});
