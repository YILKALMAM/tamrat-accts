import type Database from 'better-sqlite3';
import { createId } from '../security/crypto';
import { getCatalogOverview, type CoreResourceType } from './catalogOrders';
import { getCustomerResourceDashboard } from './customerResourceDashboard';

export type NeedsLanguage = 'en' | 'am' | 'om';

const ORGANIZATION_TYPES = ['bank', 'microfinance', 'college', 'health', 'trade', 'software', 'other', 'unknown'] as const;
const MAIN_PURPOSES = [
  'website',
  'business_system',
  'database',
  'file_backup',
  'video',
  'development_testing',
  'ai_workloads',
  'other',
  'unknown',
] as const;
const PEAK_TIMES = ['business_hours', 'evenings', 'weekends', 'all_day', 'varies', 'unknown'] as const;
const DOWNTIME_CRITICALITY = ['low', 'medium', 'high', 'unknown'] as const;
const INTERNET_PROBLEMS = ['none', 'slow', 'unstable', 'outages', 'other', 'unknown'] as const;
const MONTHLY_BUDGETS = ['under_5000', '5000_15000', '15000_50000', 'over_50000', 'unknown', 'prefer_not_to_say'] as const;

export interface CustomerNeedsAnswers {
  organizationType: (typeof ORGANIZATION_TYPES)[number];
  organizationOther: string;
  mainPurpose: (typeof MAIN_PURPOSES)[number];
  purposeOther: string;
  usersCount: number | null;
  concurrentUsers: number | null;
  storedDataValue: number | null;
  storedDataUnit: 'GB' | 'TB';
  annualGrowthValue: number | null;
  annualGrowthUnit: 'GB' | 'TB';
  peakTimes: (typeof PEAK_TIMES)[number];
  downtimeCriticality: (typeof DOWNTIME_CRITICALITY)[number];
  currentInternetMbps: number | null;
  internetProblems: (typeof INTERNET_PROBLEMS)[number];
  internetOther: string;
  monthlyBudget: (typeof MONTHLY_BUDGETS)[number];
}

export interface CustomerNeedsSizingRules {
  cpu_cores_per_concurrent_user: number;
  ram_gb_per_concurrent_user: number;
  storage_growth_years: number;
  storage_buffer_pct: number;
  connectivity_mbps_per_concurrent_user: number;
  critical_downtime_buffer_pct: number;
  starter_multiplier: number;
  recommended_multiplier: number;
  growth_multiplier: number;
  video_connectivity_multiplier: number;
  ai_compute_multiplier: number;
  database_ram_multiplier: number;
  backup_storage_multiplier: number;
  is_sample_data: number;
  updated_by_email: string | null;
  updated_at: string;
}

const RULE_LIMITS: Record<keyof Omit<CustomerNeedsSizingRules, 'is_sample_data' | 'updated_by_email' | 'updated_at'>, [number, number]> = {
  cpu_cores_per_concurrent_user: [0.01, 32],
  ram_gb_per_concurrent_user: [0.05, 256],
  storage_growth_years: [1, 10],
  storage_buffer_pct: [0, 500],
  connectivity_mbps_per_concurrent_user: [0.05, 1000],
  critical_downtime_buffer_pct: [0, 500],
  starter_multiplier: [0.1, 10],
  recommended_multiplier: [0.1, 10],
  growth_multiplier: [0.1, 10],
  video_connectivity_multiplier: [0.1, 10],
  ai_compute_multiplier: [0.1, 10],
  database_ram_multiplier: [0.1, 10],
  backup_storage_multiplier: [0.1, 10],
};

function boundedText(value: unknown, maxLength = 120): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\/?(system|assistant|developer|instruction)[^>]*>/gi, '[removed-tag]')
    .trim()
    .slice(0, maxLength);
}

function enumValue<T extends readonly string[]>(value: unknown, values: T, field: string): T[number] {
  if (typeof value !== 'string' || !values.includes(value)) {
    throw new Error(`Invalid ${field}.`);
  }
  return value as T[number];
}

function optionalNumber(value: unknown, field: string, maximum: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > maximum) {
    throw new Error(`${field} must be a number between 0 and ${maximum}.`);
  }
  return parsed;
}

export function normalizeCustomerNeedsAnswers(input: unknown): CustomerNeedsAnswers {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Survey answers are required.');
  }
  const data = input as Record<string, unknown>;
  const answers: CustomerNeedsAnswers = {
    organizationType: enumValue(data.organizationType, ORGANIZATION_TYPES, 'organization type'),
    organizationOther: boundedText(data.organizationOther),
    mainPurpose: enumValue(data.mainPurpose, MAIN_PURPOSES, 'main purpose'),
    purposeOther: boundedText(data.purposeOther),
    usersCount: optionalNumber(data.usersCount, 'User count', 10_000_000),
    concurrentUsers: optionalNumber(data.concurrentUsers, 'Concurrent user count', 10_000_000),
    storedDataValue: optionalNumber(data.storedDataValue, 'Stored data', 10_000_000),
    storedDataUnit: data.storedDataUnit === 'TB' ? 'TB' : data.storedDataUnit === 'GB' ? 'GB' : (() => { throw new Error('Invalid stored data unit.'); })(),
    annualGrowthValue: optionalNumber(data.annualGrowthValue, 'Annual data growth', 10_000_000),
    annualGrowthUnit: data.annualGrowthUnit === 'TB' ? 'TB' : data.annualGrowthUnit === 'GB' ? 'GB' : (() => { throw new Error('Invalid annual growth unit.'); })(),
    peakTimes: enumValue(data.peakTimes, PEAK_TIMES, 'peak time'),
    downtimeCriticality: enumValue(data.downtimeCriticality, DOWNTIME_CRITICALITY, 'downtime criticality'),
    currentInternetMbps: optionalNumber(data.currentInternetMbps, 'Internet speed', 1_000_000),
    internetProblems: enumValue(data.internetProblems, INTERNET_PROBLEMS, 'internet problems'),
    internetOther: boundedText(data.internetOther),
    monthlyBudget: enumValue(data.monthlyBudget, MONTHLY_BUDGETS, 'monthly budget'),
  };
  if (answers.usersCount !== null && answers.concurrentUsers !== null && answers.concurrentUsers > answers.usersCount) {
    throw new Error('Concurrent users cannot be greater than the total number of users.');
  }
  return answers;
}

export function getCustomerNeedsProfile(db: Database.Database, customerId: string) {
  const row = db
    .prepare('SELECT survey_status, survey_version, consent_at, answers_json, updated_at FROM customer_needs_profiles WHERE customer_id = ?')
    .get(customerId) as
    | { survey_status: 'not_started' | 'skipped' | 'completed' | 'deleted'; survey_version: number; consent_at: string | null; answers_json: string | null; updated_at: string }
    | undefined;
  if (!row) {
    return { status: 'not_started' as const, surveyVersion: 1, consentAt: null, answers: null, updatedAt: null };
  }
  let answers: CustomerNeedsAnswers | null = null;
  if (row.survey_status === 'completed' && row.answers_json) {
    try {
      answers = normalizeCustomerNeedsAnswers(JSON.parse(row.answers_json));
    } catch (error) {
      throw new Error(`Stored customer needs profile is invalid: ${(error as Error).message}`);
    }
  }
  return {
    status: row.survey_status,
    surveyVersion: row.survey_version,
    consentAt: row.consent_at,
    answers,
    updatedAt: row.updated_at,
  };
}

export function saveCustomerNeedsProfile(
  db: Database.Database,
  input: { customerId: string; userId: string; consent: boolean; answers: unknown }
) {
  if (input.consent !== true) throw new Error('Consent is required before saving survey answers.');
  const answers = normalizeCustomerNeedsAnswers(input.answers);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customer_needs_profiles (
       id, customer_id, survey_status, survey_version, consent_at, answers_json, updated_by_user_id, created_at, updated_at
     ) VALUES (?, ?, 'completed', 1, ?, ?, ?, ?, ?)
     ON CONFLICT(customer_id) DO UPDATE SET
       survey_status = 'completed',
       survey_version = 1,
       consent_at = excluded.consent_at,
       answers_json = excluded.answers_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`
  ).run(createId('need'), input.customerId, now, JSON.stringify(answers), input.userId, now, now);
  return getCustomerNeedsProfile(db, input.customerId);
}

export function skipCustomerNeedsSurvey(db: Database.Database, customerId: string, userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customer_needs_profiles (
       id, customer_id, survey_status, survey_version, updated_by_user_id, created_at, updated_at
     ) VALUES (?, ?, 'skipped', 1, ?, ?, ?)
     ON CONFLICT(customer_id) DO UPDATE SET
       survey_status = CASE WHEN customer_needs_profiles.survey_status = 'completed' THEN 'completed' ELSE 'skipped' END,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`
  ).run(createId('need'), customerId, userId, now, now);
  return getCustomerNeedsProfile(db, customerId);
}

export function deleteCustomerNeedsProfile(db: Database.Database, customerId: string, userId: string) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO customer_needs_profiles (
       id, customer_id, survey_status, survey_version, updated_by_user_id, created_at, updated_at
     ) VALUES (?, ?, 'deleted', 1, ?, ?, ?)
     ON CONFLICT(customer_id) DO UPDATE SET
       survey_status = 'deleted',
       consent_at = NULL,
       answers_json = NULL,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`
  ).run(createId('need'), customerId, userId, now, now);
  return getCustomerNeedsProfile(db, customerId);
}

export function getCustomerNeedsSizingRules(db: Database.Database) {
  return db.prepare('SELECT * FROM customer_needs_sizing_rules WHERE id = 1').get() as CustomerNeedsSizingRules | undefined;
}

export function updateCustomerNeedsSizingRules(
  db: Database.Database,
  input: Record<string, unknown>,
  updatedByEmail: string
) {
  const current = getCustomerNeedsSizingRules(db);
  if (!current) throw new Error('Customer sizing rules are not initialized.');
  const fields = Object.keys(RULE_LIMITS) as Array<keyof typeof RULE_LIMITS>;
  const next = {} as Record<(typeof fields)[number], number>;
  for (const field of fields) {
    const raw = input[field];
    if (raw === undefined) {
      next[field] = current[field];
      continue;
    }
    const value = Number(raw);
    const [min, max] = RULE_LIMITS[field];
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${field} must be between ${min} and ${max}.`);
    }
    next[field] = value;
  }
  if (!(next.starter_multiplier <= next.recommended_multiplier && next.recommended_multiplier <= next.growth_multiplier)) {
    throw new Error('Sizing multipliers must be ordered Starter ≤ Recommended ≤ Growth.');
  }
  db.prepare(
    `UPDATE customer_needs_sizing_rules SET
      cpu_cores_per_concurrent_user = @cpu_cores_per_concurrent_user,
      ram_gb_per_concurrent_user = @ram_gb_per_concurrent_user,
      storage_growth_years = @storage_growth_years,
      storage_buffer_pct = @storage_buffer_pct,
      connectivity_mbps_per_concurrent_user = @connectivity_mbps_per_concurrent_user,
      critical_downtime_buffer_pct = @critical_downtime_buffer_pct,
      starter_multiplier = @starter_multiplier,
      recommended_multiplier = @recommended_multiplier,
      growth_multiplier = @growth_multiplier,
      video_connectivity_multiplier = @video_connectivity_multiplier,
      ai_compute_multiplier = @ai_compute_multiplier,
      database_ram_multiplier = @database_ram_multiplier,
      backup_storage_multiplier = @backup_storage_multiplier,
      updated_by_email = @updated_by_email,
      updated_at = datetime('now')
     WHERE id = 1`
  ).run({ ...next, updated_by_email: updatedByEmail });
  return getCustomerNeedsSizingRules(db)!;
}

export function confirmCustomerNeedsSizingRules(db: Database.Database, updatedByEmail: string) {
  db.prepare(
    `UPDATE customer_needs_sizing_rules
     SET is_sample_data = 0, updated_by_email = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(updatedByEmail);
  return getCustomerNeedsSizingRules(db);
}

function budgetMaximum(monthlyBudget: CustomerNeedsAnswers['monthlyBudget']): number | null {
  switch (monthlyBudget) {
    case 'under_5000': return 5000;
    case '5000_15000': return 15000;
    case '15000_50000': return 50000;
    case 'over_50000':
    case 'unknown':
    case 'prefer_not_to_say': return null;
  }
}

function toGb(value: number, unit: 'GB' | 'TB'): number {
  return value * (unit === 'TB' ? 1024 : 1);
}

function purposeFactors(answers: CustomerNeedsAnswers, rules: CustomerNeedsSizingRules) {
  return {
    cpu: answers.mainPurpose === 'ai_workloads' ? rules.ai_compute_multiplier : 1,
    ram: answers.mainPurpose === 'database' ? rules.database_ram_multiplier : 1,
    storage: answers.mainPurpose === 'file_backup' ? rules.backup_storage_multiplier : 1,
    connectivity: answers.mainPurpose === 'video' ? rules.video_connectivity_multiplier : 1,
  };
}

const TIER_DEFINITIONS = [
  { id: 'starter', multiplierField: 'starter_multiplier', label: 'Starter' },
  { id: 'recommended', multiplierField: 'recommended_multiplier', label: 'Recommended' },
  { id: 'growth', multiplierField: 'growth_multiplier', label: 'Growth' },
] as const;

type CatalogPackage = ReturnType<typeof getCatalogOverview>['packages'][number];

function chooseCheapestResourcePackage(
  packages: CatalogPackage[],
  resource: CoreResourceType,
  target: number
): { pkg: CatalogPackage; quantity: number } | null {
  const field = {
    cpu: 'cpuCores',
    ram: 'ramGb',
    storage: 'storageTb',
    connectivity: 'connectivityMbps',
  }[resource] as 'cpuCores' | 'ramGb' | 'storageTb' | 'connectivityMbps';
  const choices = packages
    .filter((pkg) => pkg.isOrderable && pkg[field] > 0)
    .map((pkg) => ({ pkg, quantity: Math.max(1, Math.ceil(target / pkg[field])) }))
    .sort((a, b) => a.quantity * a.pkg.unitPriceEtb - b.quantity * b.pkg.unitPriceEtb);
  return choices[0] || null;
}

export function getCustomerNeedsRecommendations(db: Database.Database, customerId: string) {
  const profile = getCustomerNeedsProfile(db, customerId);
  if (profile.status !== 'completed' || !profile.answers) {
    return {
      surveyStatus: profile.status,
      enoughInformation: false,
      handoverRequired: false,
      handoverMessage: null,
      budgetInsufficient: false,
      sizingRulesSample: Boolean(getCustomerNeedsSizingRules(db)?.is_sample_data),
      options: [],
      realUsageGuidance: null,
    };
  }
  const rules = getCustomerNeedsSizingRules(db);
  if (!rules) throw new Error('Customer sizing rules are not initialized.');
  const answers = profile.answers;
  const missing: string[] = [];
  if (answers.concurrentUsers === null) missing.push('how many people use the service at the same time');
  if (answers.storedDataValue === null) missing.push('how much data you store now');
  if (answers.annualGrowthValue === null) missing.push('how much your data grows each year');
  if (answers.currentInternetMbps === null) missing.push('your current internet speed');
  if (missing.length) {
    return {
      surveyStatus: profile.status,
      enoughInformation: false,
      handoverRequired: true,
      handoverMessage: `We need more detail about ${missing.join(', ')} to estimate capacity safely. You can update your answers or ask a person to help.`,
      budgetInsufficient: false,
      sizingRulesSample: Boolean(rules.is_sample_data),
      options: [],
      realUsageGuidance: null,
    };
  }

  const catalog = getCatalogOverview(db);
  const factors = purposeFactors(answers, rules);
  const criticalityFactor = answers.downtimeCriticality === 'high'
    ? 1 + rules.critical_downtime_buffer_pct / 100
    : 1;
  const currentStoredGb = toGb(answers.storedDataValue!, answers.storedDataUnit);
  const growthGb = toGb(answers.annualGrowthValue!, answers.annualGrowthUnit);
  const storageTb = (
    (currentStoredGb + growthGb * rules.storage_growth_years) *
    (1 + rules.storage_buffer_pct / 100) *
    factors.storage
  ) / 1024;
  const baseDemand = {
    cpu: Math.max(1, answers.concurrentUsers! * rules.cpu_cores_per_concurrent_user * factors.cpu * criticalityFactor),
    ram: Math.max(1, answers.concurrentUsers! * rules.ram_gb_per_concurrent_user * factors.ram * criticalityFactor),
    storage: Math.max(0.1, storageTb * criticalityFactor),
    connectivity: Math.max(
      answers.currentInternetMbps!,
      answers.concurrentUsers! * rules.connectivity_mbps_per_concurrent_user * factors.connectivity
    ) * criticalityFactor,
  };
  const availableByResource = new Map(catalog.capacityPools.map((pool) => [pool.resourceType, pool.availableCapacity]));
  const monthlyBudget = budgetMaximum(answers.monthlyBudget);

  const options = TIER_DEFINITIONS.map((tier) => {
    const multiplier = rules[tier.multiplierField];
    const required = {
      cpu: Math.ceil(baseDemand.cpu * multiplier),
      ram: Math.ceil(baseDemand.ram * multiplier),
      storage: Math.ceil(baseDemand.storage * multiplier * 100) / 100,
      connectivity: Math.ceil(baseDemand.connectivity * multiplier),
    };
    const selected = new Map<string, { pkg: CatalogPackage; quantity: number }>();
    for (const resource of ['cpu', 'ram', 'storage', 'connectivity'] as const) {
      const choice = chooseCheapestResourcePackage(catalog.packages, resource, required[resource]);
      if (!choice) continue;
      const previous = selected.get(choice.pkg.productId);
      selected.set(choice.pkg.productId, {
        pkg: choice.pkg,
        quantity: Math.max(previous?.quantity || 0, choice.quantity),
      });
    }
    const packageLines = Array.from(selected.values()).map(({ pkg, quantity }) => ({
      productId: pkg.productId,
      name: pkg.name,
      quantity,
      cpuCores: pkg.cpuCores * quantity,
      ramGb: pkg.ramGb * quantity,
      storageTb: pkg.storageTb * quantity,
      connectivityMbps: pkg.connectivityMbps * quantity,
      unitPriceEtb: pkg.unitPriceEtb,
      monthlySubtotalEtb: pkg.unitPriceEtb * quantity,
      monthlyVatEtb: Math.round(pkg.unitPriceEtb * quantity * 0.15 * 100) / 100,
      monthlyTotalEtb: Math.round(pkg.unitPriceEtb * quantity * 1.15 * 100) / 100,
      isSamplePrice: pkg.isSampleData,
      maxOrderableUnits: pkg.maxOrderableUnits,
    }));
    const provided = {
      cpu: packageLines.reduce((sum, line) => sum + line.cpuCores, 0),
      ram: packageLines.reduce((sum, line) => sum + line.ramGb, 0),
      storage: packageLines.reduce((sum, line) => sum + line.storageTb, 0),
      connectivity: packageLines.reduce((sum, line) => sum + line.connectivityMbps, 0),
    };
    const available = packageLines.length > 0 &&
      (['cpu', 'ram', 'storage', 'connectivity'] as const).every((resource) =>
        provided[resource] + 1e-6 >= required[resource] &&
        provided[resource] <= (availableByResource.get(resource) || 0) + 1e-6
      ) &&
      packageLines.every((line) => line.quantity <= line.maxOrderableUnits);
    const subtotalEtb = packageLines.reduce((sum, line) => sum + line.monthlySubtotalEtb, 0);
    const vatEtb = Math.round(subtotalEtb * 0.15 * 100) / 100;
    const totalEtb = subtotalEtb + vatEtb;
    const affordable = monthlyBudget === null || totalEtb <= monthlyBudget;
    const profileReason = `${answers.concurrentUsers} concurrent users; ${answers.mainPurpose.replace(/_/g, ' ')}; ${currentStoredGb.toFixed(0)} GB stored plus ${growthGb.toFixed(0)} GB expected annual growth.`;
    return {
      id: tier.id,
      label: tier.label,
      reason: `${profileReason} Includes ${required.cpu} vCPU, ${required.ram} GB RAM, ${required.storage.toFixed(2)} TB storage, and ${required.connectivity} Mbps estimated capacity.`,
      required,
      provided,
      packages: packageLines,
      monthlySubtotalEtb: Math.round(subtotalEtb * 100) / 100,
      vatRatePct: 15,
      monthlyVatEtb: Math.round(vatEtb * 100) / 100,
      monthlyTotalEtb: Math.round(totalEtb * 100) / 100,
      available,
      affordable,
      isSamplePrice: packageLines.some((line) => line.isSamplePrice),
      capacityShortages: (['cpu', 'ram', 'storage', 'connectivity'] as const)
        .filter((resource) =>
          provided[resource] + 1e-6 < required[resource] ||
          provided[resource] > (availableByResource.get(resource) || 0) + 1e-6
        )
        .map((resource) => resource),
    };
  });
  const affordableOptions = monthlyBudget === null ? options : options.filter((option) => option.affordable);
  const budgetInsufficient = monthlyBudget !== null && affordableOptions.length === 0;

  let realUsageGuidance: { action: 'upgrade' | 'downgrade'; message: string } | null = null;
  const dashboard = getCustomerResourceDashboard(db, customerId, { windowDays: 30 });
  if (dashboard?.dataSource?.isLive) {
    if (dashboard.alerts?.some((alert: any) => ['warning', 'critical', 'over_quota'].includes(alert.level))) {
      realUsageGuidance = { action: 'upgrade', message: 'Recent live usage is approaching a resource limit; consider reviewing a higher-capacity option.' };
    } else if (
      dashboard.resources?.length &&
      dashboard.resources.every((resource: any) => resource.history?.length >= 14 && resource.utilizationPct < 25)
    ) {
      realUsageGuidance = { action: 'downgrade', message: 'Recent live usage is consistently low; a smaller option may reduce monthly cost.' };
    }
  }

  return {
    surveyStatus: profile.status,
    enoughInformation: true,
    handoverRequired: !options.some((option) => option.available),
    handoverMessage: options.some((option) => option.available)
      ? null
      : 'The required capacity is not currently available. We will not promise a delivery date; you can ask a person to review alternatives.',
    budgetInsufficient,
    budgetMaximumEtb: monthlyBudget,
    sizingRulesSample: Boolean(rules.is_sample_data),
    options: monthlyBudget === null ? options : affordableOptions.length > 0 ? affordableOptions : options.slice(0, 1),
    realUsageGuidance,
  };
}

export type ReturnTypeOfNeedsRecommendations = ReturnType<typeof getCustomerNeedsRecommendations>;
