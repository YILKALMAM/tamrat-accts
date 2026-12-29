import { formatDualEthiopianTimestamp } from './ethiopianTime';

export type ReportStatusIndicator = 'Green' | 'Yellow' | 'Red' | 'Gray';

export interface ReportKpiRow {
  kpi: string;
  actual: string;
  target: string;
  status: ReportStatusIndicator;
}

export interface ReportRiskRow {
  issue: string;
  type: 'Confirmed Issue' | 'Potential Risk';
  impact: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low' | 'Informational';
  recommendedAction: string;
}

export interface ReportActionRow {
  actionItem: string;
  priority: 'P1 (Immediate)' | 'P2 (High)' | 'P3 (Standard)';
  responsibleParty: string;
  expectedOutcome: string;
}

export interface StandardizedReportInput {
  title: string;
  reportingPeriod: string;
  responsibleAgent: string;
  reportStatus: 'Completed' | 'Completed with Warnings' | 'Knowledge Gap Identified' | 'Blocked / Unavailable';
  executiveSummary: string;
  kpis: ReportKpiRow[];
  findings: {
    successfulActivities: string[];
    identifiedIssues: string[];
    performanceObservations: string[];
    importantChanges: string[];
    exceptionsAndAnomalies: string[];
  };
  risks: ReportRiskRow[];
  actions: ReportActionRow[];
  conclusion: string;
  dataSources: string[];
  assumptionsOrMissingData: string[];
  knowledgeBaseRefs?: string;
}

export const STANDARDIZED_REPORT_INSTRUCTION = `
MANDATORY STANDARDIZED AGENT REPORTING FRAMEWORK:
Format EVERY response as a clear, concise, decision-oriented executive report using these EXACT 7 sections:

### A. Report Overview
- **Report Title:** [concise title]
- **Reporting Period:** [period or "Current live snapshot"]
- **Generated Date and Time:** [YYYY-MM-DD HH:MM EAT (Ethiopian date, time)]
- **Responsible Agent:** [your exact agent name]
- **Report Status:** [Completed | Completed with Warnings | Knowledge Gap Identified]

### B. Executive Summary
Short paragraph explaining what was analyzed, key findings, key results, critical issues, and overall conclusion.

### C. Key Performance Indicators (KPIs)
Use a Markdown table:
| KPI | Actual Result | Target | Status |
|---|---|---|---|
Status values MUST be strictly one of: Green (On Track), Yellow (Requires Attention), Red (Critical/Failed), or Gray (Not Available). Only assign Green/Yellow/Red when backed by real numbers and clear thresholds. NEVER fabricate missing values—use "Not Available" and Gray.

### D. Detailed Findings
Group concisely under: **Successful Activities**, **Identified Issues**, **Performance Observations**, **Important Changes**, and **Exceptions and Anomalies** (only include bullets supported by data; explicitly note when unavailable).

### E. Risk and Issue Assessment
Use a Markdown table:
| Issue | Type | Impact | Severity | Recommended Action |
|---|---|---|---|---|
Clearly mark Type as "Confirmed Issue" or "Potential Risk".

### F. Recommendations and Action Plan
Use a Markdown table:
| Action Item | Priority | Responsible Party | Expected Outcome |
|---|---|---|---|

### G. Conclusion
Short summary answering: (1) What happened? (2) Current status? (3) What the data shows? (4) Risks/problems? (5) Recommended next actions?
Append a brief **Data Sources & Assumptions** bullet list separating facts from missing data/assumptions.

RULES:
- Use Ethiopian Birr (ETB) for all currency figures; expand technical abbreviations on first use (e.g., MRR = Monthly Recurring Revenue, GPU = Graphics Processing Unit, API = Application Programming Interface).
- Never invent KPIs, dates, prices, or conclusions. Maintain neutral, executive-ready business language.
- Cite [SRC-n] references inline whenever grounded in Knowledge Base documents.
`.trim();

export function formatReportDateTime(date = new Date()): string {
  return formatDualEthiopianTimestamp(date);
}

export function formatEtb(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Not Available';
  }
  return `ETB ${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return 'Not Available';
  }
  return `${Number(value).toFixed(decimals)}%`;
}

export function evalHighIsGood(
  actual: number | null | undefined,
  greenThreshold: number,
  yellowThreshold: number
): ReportStatusIndicator {
  if (actual === null || actual === undefined || !Number.isFinite(Number(actual))) return 'Gray';
  if (actual >= greenThreshold) return 'Green';
  if (actual >= yellowThreshold) return 'Yellow';
  return 'Red';
}

export function evalLowIsGood(
  actual: number | null | undefined,
  greenThreshold: number,
  yellowThreshold: number
): ReportStatusIndicator {
  if (actual === null || actual === undefined || !Number.isFinite(Number(actual))) return 'Gray';
  if (actual <= greenThreshold) return 'Green';
  if (actual <= yellowThreshold) return 'Yellow';
  return 'Red';
}

function cell(text: string): string {
  return String(text || 'Not Available')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function renderList(items: string[], fallback: string): string {
  const valid = items.map((s) => String(s || '').trim()).filter(Boolean);
  if (valid.length === 0) return `- ${fallback}`;
  return valid.map((item) => `- ${item}`).join('\n');
}

export function buildStandardizedReport(input: StandardizedReportInput): string {
  const generatedAt = formatReportDateTime();

  const kpiRows =
    input.kpis.length > 0
      ? input.kpis
          .map(
            (row) =>
              `| ${cell(row.kpi)} | ${cell(row.actual)} | ${cell(row.target)} | ${cell(row.status)} |`
          )
          .join('\n')
      : '| No measurable KPIs provided | Not Available | Not defined | Gray |';

  const riskRows =
    input.risks.length > 0
      ? input.risks
          .map(
            (r) =>
              `| ${cell(r.issue)} | ${cell(r.type)} | ${cell(r.impact)} | ${cell(r.severity)} | ${cell(r.recommendedAction)} |`
          )
          .join('\n')
      : '| No active issues or risks identified in the authorized dataset | Potential Risk | None observed at snapshot time | Informational | Continue routine monitoring |';

  const actionRows =
    input.actions.length > 0
      ? input.actions
          .map(
            (a) =>
              `| ${cell(a.actionItem)} | ${cell(a.priority)} | ${cell(a.responsibleParty)} | ${cell(a.expectedOutcome)} |`
          )
          .join('\n')
      : '| Continue scheduled monitoring | P3 (Standard) | Responsible Operations Owner | Maintain baseline service quality |';

  const kbBlock =
    input.knowledgeBaseRefs && input.knowledgeBaseRefs.trim().length > 0
      ? `\n**Knowledge Base Citations:**\n${input.knowledgeBaseRefs.trim()}\n`
      : '';

  const sourcesBlock =
    input.dataSources.length > 0
      ? `- **Data Sources:** ${input.dataSources.join('; ')}`
      : '- **Data Sources:** Authorized live platform telemetry';

  const assumptionsBlock =
    input.assumptionsOrMissingData.length > 0
      ? `- **Missing Data & Assumptions:** ${input.assumptionsOrMissingData.join('; ')}`
      : '- **Missing Data & Assumptions:** All displayed metrics reflect live authorized records at report generation time.';

  return [
    `### A. Report Overview`,
    `- **Report Title:** ${input.title}`,
    `- **Reporting Period:** ${input.reportingPeriod}`,
    `- **Generated Date and Time:** ${generatedAt}`,
    `- **Responsible Agent:** ${input.responsibleAgent}`,
    `- **Report Status:** ${input.reportStatus}`,
    '',
    `### B. Executive Summary`,
    input.executiveSummary.trim(),
    '',
    `### C. Key Performance Indicators (KPIs)`,
    `| KPI | Actual Result | Target | Status |`,
    `|---|---|---|---|`,
    kpiRows,
    '',
    `### D. Detailed Findings`,
    `**Successful Activities**`,
    renderList(input.findings.successfulActivities, 'No completed activities recorded for this snapshot.'),
    '',
    `**Identified Issues**`,
    renderList(input.findings.identifiedIssues, 'No confirmed issues detected in available data.'),
    '',
    `**Performance Observations**`,
    renderList(input.findings.performanceObservations, 'Baseline performance telemetry unavailable for comparison.'),
    '',
    `**Important Changes**`,
    renderList(input.findings.importantChanges, 'Historical period-over-period delta not available in current snapshot.'),
    '',
    `**Exceptions and Anomalies**`,
    renderList(input.findings.exceptionsAndAnomalies, 'No exceptions or anomalies flagged.'),
    kbBlock,
    `### E. Risk and Issue Assessment`,
    `| Issue | Type | Impact | Severity | Recommended Action |`,
    `|---|---|---|---|---|`,
    riskRows,
    '',
    `### F. Recommendations and Action Plan`,
    `| Action Item | Priority | Responsible Party | Expected Outcome |`,
    `|---|---|---|---|`,
    actionRows,
    '',
    `### G. Conclusion`,
    input.conclusion.trim(),
    '',
    sourcesBlock,
    assumptionsBlock,
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
