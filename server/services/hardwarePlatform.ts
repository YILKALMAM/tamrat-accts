import type Database from 'better-sqlite3';
import crypto from 'crypto';
import { createId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { formatDualEthiopianTimestamp } from './ethiopianTime';
import type { AuthContext } from '../middleware/auth';
import {
  getMultiAgentOverview,
  invokeSpecializedAgent,
  updateAgentRuntimeControl,
  type SpecializedAgentKey,
} from './multiAgentOrchestrator';

export type HwStatus = 'good' | 'warning' | 'problem' | 'no_data';
export type PackageCategory = 'compute' | 'storage' | 'connectivity' | 'bundle';
export type OrderStep = 'ordered' | 'checked' | 'approved' | 'setup' | 'active' | 'stopped' | 'released';

export class HwPlatformError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function derivePercentStatus(pct: number | null | undefined): HwStatus {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return 'no_data';
  const n = Number(pct);
  if (n >= 90) return 'problem';
  if (n >= 75) return 'warning';
  return 'good';
}

export function deriveOverallServerStatus(
  isRunning: number,
  cpuPct: number | null,
  ramPct: number | null,
  storagePct: number | null,
  networkPct: number | null
): HwStatus {
  if (!isRunning) return 'no_data';
  const vals = [cpuPct, ramPct, storagePct, networkPct].filter((v): v is number => v !== null && v !== undefined);
  if (vals.length === 0) return 'no_data';
  const max = Math.max(...vals);
  return derivePercentStatus(max);
}

function makeOrderNumber(db: Database.Database): string {
  const row = db.prepare('SELECT COUNT(*) as c FROM hardware_orders').get() as { c: number };
  const seq = 101 + row.c;
  const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `ORD-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}-${suffix}`;
}

export interface ServerRow {
  id: string;
  name: string;
  location: string;
  environment: string;
  total_vcpu: number;
  used_vcpu: number;
  total_ram_gb: number;
  used_ram_gb: number;
  total_storage_gb: number;
  used_storage_gb: number;
  total_bandwidth_mbps: number;
  used_bandwidth_mbps: number;
  cpu_pct: number | null;
  ram_pct: number | null;
  storage_pct: number | null;
  network_pct: number | null;
  status: HwStatus;
  is_running: number;
  is_example: number;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

function safeDualTs(raw?: string | null): string | null {
  if (!raw) return null;
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return null;
  return formatDualEthiopianTimestamp(d);
}

function decorateServer(s: ServerRow) {
  return {
    id: s.id,
    name: s.name,
    location: s.location,
    environment: s.environment,
    totalVcpu: s.total_vcpu,
    usedVcpu: s.used_vcpu,
    freeVcpu: Math.max(0, s.total_vcpu - s.used_vcpu),
    totalRamGb: s.total_ram_gb,
    usedRamGb: s.used_ram_gb,
    freeRamGb: Math.max(0, s.total_ram_gb - s.used_ram_gb),
    totalStorageGb: s.total_storage_gb,
    usedStorageGb: s.used_storage_gb,
    freeStorageGb: Math.max(0, s.total_storage_gb - s.used_storage_gb),
    totalBandwidthMbps: s.total_bandwidth_mbps,
    usedBandwidthMbps: s.used_bandwidth_mbps,
    freeBandwidthMbps: Math.max(0, s.total_bandwidth_mbps - s.used_bandwidth_mbps),
    cpuPct: s.cpu_pct,
    ramPct: s.ram_pct,
    storagePct: s.storage_pct,
    networkPct: s.network_pct,
    status: s.status,
    isRunning: Boolean(s.is_running),
    isExample: Boolean(s.is_example),
    lastCheckedAt: s.last_checked_at,
    lastCheckedDual: safeDualTs(s.last_checked_at),
  };
}

export function getHardwareDashboard(db: Database.Database, auth: AuthContext) {
  if (auth.scope === 'customer') {
    const cid = auth.customerId;
    const orders = db
      .prepare(
        `SELECT o.*, p.name as package_name, p.category as package_category,
                s.name as server_name, s.location as server_location
         FROM hardware_orders o
         JOIN resource_packages p ON p.id = o.package_id
         LEFT JOIN hardware_servers s ON s.id = o.server_id
         WHERE o.customer_id = ?
         ORDER BY o.created_at DESC`
      )
      .all(cid) as any[];

    const active = orders.filter((o) => o.step === 'active' || o.step === 'setup');
    const totals = active.reduce(
      (acc, o) => ({
        vcpu: acc.vcpu + Number(o.vcpu_allocated || 0),
        ramGb: acc.ramGb + Number(o.ram_gb_allocated || 0),
        storageGb: acc.storageGb + Number(o.storage_gb_allocated || 0),
        bandwidthMbps: acc.bandwidthMbps + Number(o.bandwidth_mbps_allocated || 0),
      }),
      { vcpu: 0, ramGb: 0, storageGb: 0, bandwidthMbps: 0 }
    );

    const invRow = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status != 'paid' THEN total_usd - amount_paid_usd ELSE 0 END), 0) as due_etb,
                COUNT(CASE WHEN status = 'overdue' THEN 1 END) as overdue_count
         FROM invoices WHERE customer_id = ?`
      )
      .get(cid) as { due_etb: number; overdue_count: number };

    const customer = db
      .prepare('SELECT id, organization_name, country FROM customers WHERE id = ?')
      .get(cid) as { id: string; organization_name: string; country: string } | undefined;

    return {
      role: 'customer',
      customerName: customer?.organization_name || auth.fullName,
      resources: totals,
      activePackageCount: active.length,
      pendingOrderCount: orders.filter((o) => ['ordered', 'checked', 'approved', 'setup'].includes(o.step)).length,
      amountDueEtb: Number(invRow?.due_etb || 0),
      overdueCount: Number(invRow?.overdue_count || 0),
      paymentStatus:
        (invRow?.overdue_count || 0) > 0
          ? 'problem'
          : (invRow?.due_etb || 0) > 0
            ? 'warning'
            : active.length > 0 || orders.length > 0
              ? 'good'
              : 'no_data',
      recentOrders: orders.slice(0, 5).map(mapOrderRow),
    };
  }

  const servers = db.prepare('SELECT * FROM hardware_servers ORDER BY name ASC').all() as ServerRow[];
  const running = servers.filter((s) => s.is_running === 1);

  const agg = running.reduce(
    (acc, s) => ({
      totalVcpu: acc.totalVcpu + s.total_vcpu,
      usedVcpu: acc.usedVcpu + s.used_vcpu,
      totalRamGb: acc.totalRamGb + s.total_ram_gb,
      usedRamGb: acc.usedRamGb + s.used_ram_gb,
      totalStorageGb: acc.totalStorageGb + s.total_storage_gb,
      usedStorageGb: acc.usedStorageGb + s.used_storage_gb,
      totalBandwidthMbps: acc.totalBandwidthMbps + s.total_bandwidth_mbps,
      usedBandwidthMbps: acc.usedBandwidthMbps + s.used_bandwidth_mbps,
    }),
    {
      totalVcpu: 0,
      usedVcpu: 0,
      totalRamGb: 0,
      usedRamGb: 0,
      totalStorageGb: 0,
      usedStorageGb: 0,
      totalBandwidthMbps: 0,
      usedBandwidthMbps: 0,
    }
  );

  const cpuPct = agg.totalVcpu > 0 ? Math.round((agg.usedVcpu / agg.totalVcpu) * 100) : null;
  const ramPct = agg.totalRamGb > 0 ? Math.round((agg.usedRamGb / agg.totalRamGb) * 100) : null;
  const storagePct = agg.totalStorageGb > 0 ? Math.round((agg.usedStorageGb / agg.totalStorageGb) * 100) : null;
  const networkPct =
    agg.totalBandwidthMbps > 0 ? Math.round((agg.usedBandwidthMbps / agg.totalBandwidthMbps) * 100) : null;

  const alerts = db
    .prepare(
      `SELECT a.*, s.name as server_name
       FROM hardware_alerts a
       LEFT JOIN hardware_servers s ON s.id = a.server_id
       WHERE a.resolved = 0
       ORDER BY CASE a.severity WHEN 'problem' THEN 1 WHEN 'warning' THEN 2 WHEN 'no_data' THEN 3 ELSE 4 END, a.created_at DESC
       LIMIT 8`
    )
    .all() as any[];

  const recentOrders = db
    .prepare(
      `SELECT o.*, c.organization_name as customer_name, p.name as package_name, p.category as package_category,
              s.name as server_name, s.location as server_location
       FROM hardware_orders o
       JOIN customers c ON c.id = o.customer_id
       JOIN resource_packages p ON p.id = o.package_id
       LEFT JOIN hardware_servers s ON s.id = o.server_id
       ORDER BY o.created_at DESC
       LIMIT 6`
    )
    .all() as any[];

  const totalsRow = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM resource_packages WHERE status = 'active') as active_packages,
        (SELECT COUNT(*) FROM customers) as customers,
        (SELECT COUNT(*) FROM hardware_orders WHERE step = 'active') as active_orders,
        (SELECT COALESCE(SUM(amount_paid_usd), 0) FROM invoices) as paid_etb`
    )
    .get() as { active_packages: number; customers: number; active_orders: number; paid_etb: number };

  return {
    role: 'admin',
    serverCount: servers.length,
    runningServerCount: running.length,
    hasExampleData: servers.some((s) => s.is_example === 1),
    cards: {
      cpu: {
        label: 'CPU',
        unit: 'vCPU',
        used: agg.usedVcpu,
        free: Math.max(0, agg.totalVcpu - agg.usedVcpu),
        total: agg.totalVcpu,
        pct: cpuPct,
        status: derivePercentStatus(cpuPct),
      },
      ram: {
        label: 'RAM',
        unit: 'GB',
        used: agg.usedRamGb,
        free: Math.max(0, agg.totalRamGb - agg.usedRamGb),
        total: agg.totalRamGb,
        pct: ramPct,
        status: derivePercentStatus(ramPct),
      },
      storage: {
        label: 'Storage',
        unit: 'GB',
        used: agg.usedStorageGb,
        free: Math.max(0, agg.totalStorageGb - agg.usedStorageGb),
        total: agg.totalStorageGb,
        pct: storagePct,
        status: derivePercentStatus(storagePct),
      },
      network: {
        label: 'Network',
        unit: 'Mbps',
        used: agg.usedBandwidthMbps,
        free: Math.max(0, agg.totalBandwidthMbps - agg.usedBandwidthMbps),
        total: agg.totalBandwidthMbps,
        pct: networkPct,
        status: derivePercentStatus(networkPct),
      },
    },
    alerts: alerts.map((a) => ({
      id: a.id,
      serverId: a.server_id,
      serverName: a.server_name,
      title: a.title,
      description: a.description,
      severity: a.severity as HwStatus,
      isExample: Boolean(a.is_example),
      createdAt: a.created_at,
    })),
    recentOrders: recentOrders.map(mapOrderRow),
    summary: {
      activePackages: totalsRow.active_packages,
      customers: totalsRow.customers,
      activeOrders: totalsRow.active_orders,
      collectedEtb: Number(totalsRow.paid_etb || 0),
    },
  };
}

export function listServers(db: Database.Database) {
  const rows = db.prepare('SELECT * FROM hardware_servers ORDER BY name ASC').all() as ServerRow[];
  return rows.map(decorateServer);
}

export function getServerDetail(db: Database.Database, serverId: string) {
  const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(serverId) as ServerRow | undefined;
  if (!s) throw new HwPlatformError('We could not find that server. Refresh the Servers list and try again.', 404);

  const history = db
    .prepare(
      `SELECT label, recorded_at, cpu_pct, ram_pct, storage_pct, network_pct
       FROM hardware_server_history
       WHERE server_id = ?
       ORDER BY recorded_at ASC, id ASC`
    )
    .all(serverId) as any[];

  const orders = db
    .prepare(
      `SELECT o.*, c.organization_name as customer_name, p.name as package_name, p.category as package_category
       FROM hardware_orders o
       JOIN customers c ON c.id = o.customer_id
       JOIN resource_packages p ON p.id = o.package_id
       WHERE o.server_id = ? AND o.step != 'released'
       ORDER BY o.created_at DESC`
    )
    .all(serverId) as any[];

  return {
    server: decorateServer(s),
    history: history.map((h) => ({
      label: h.label,
      recordedAt: h.recorded_at,
      cpuPct: h.cpu_pct,
      ramPct: h.ram_pct,
      storagePct: h.storage_pct,
      networkPct: h.network_pct,
    })),
    orders: orders.map(mapOrderRow),
  };
}

export function createServer(
  db: Database.Database,
  actor: AuthContext,
  input: {
    name?: string;
    location?: string;
    environment?: string;
    totalVcpu?: number;
    totalRamGb?: number;
    totalStorageGb?: number;
    totalBandwidthMbps?: number;
  },
  ip = '127.0.0.1'
) {
  const name = String(input.name || '').trim();
  const location = String(input.location || '').trim();
  if (!name || !location) {
    throw new HwPlatformError('Please enter both a server name and a location before saving.', 400);
  }
  const totalVcpu = Number(input.totalVcpu || 0);
  const totalRamGb = Number(input.totalRamGb || 0);
  const totalStorageGb = Number(input.totalStorageGb || 0);
  const totalBandwidthMbps = Number(input.totalBandwidthMbps || 0);
  if (totalVcpu <= 0 || totalRamGb <= 0 || totalStorageGb <= 0 || totalBandwidthMbps <= 0) {
    throw new HwPlatformError(
      'CPU, RAM, Storage, and Network totals must all be greater than zero. Enter positive numbers and try again.',
      400
    );
  }

  const id = createId('srv');
  db.prepare(
    `INSERT INTO hardware_servers (
      id, name, location, environment,
      total_vcpu, used_vcpu, total_ram_gb, used_ram_gb,
      total_storage_gb, used_storage_gb, total_bandwidth_mbps, used_bandwidth_mbps,
      cpu_pct, ram_pct, storage_pct, network_pct,
      status, is_running, is_example, last_checked_at
    ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, 0, ?, 0, 0, 0, 0, 0, 'good', 1, 0, datetime('now'))`
  ).run(
    id,
    name,
    location,
    String(input.environment || 'production'),
    Math.round(totalVcpu),
    Math.round(totalRamGb),
    Math.round(totalStorageGb),
    Math.round(totalBandwidthMbps)
  );

  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_server_created',
    resourceType: 'hardware_server',
    resourceId: id,
    details: { name, location, totalVcpu, totalRamGb, totalStorageGb, totalBandwidthMbps },
    ipAddress: ip,
  });

  return getServerDetail(db, id).server;
}

export function toggleServerRunning(
  db: Database.Database,
  actor: AuthContext,
  serverId: string,
  run: boolean,
  ip = '127.0.0.1'
) {
  const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(serverId) as ServerRow | undefined;
  if (!s) throw new HwPlatformError('We could not find that server. Refresh the page and try again.', 404);

  const cpuPct = run ? Math.round((s.used_vcpu / s.total_vcpu) * 100) : null;
  const ramPct = run ? Math.round((s.used_ram_gb / s.total_ram_gb) * 100) : null;
  const storagePct = run ? Math.round((s.used_storage_gb / s.total_storage_gb) * 100) : null;
  const networkPct = run ? Math.round((s.used_bandwidth_mbps / s.total_bandwidth_mbps) * 100) : null;
  const nextStatus = deriveOverallServerStatus(run ? 1 : 0, cpuPct, ramPct, storagePct, networkPct);

  db.prepare(
    `UPDATE hardware_servers
     SET is_running = ?, cpu_pct = ?, ram_pct = ?, storage_pct = ?, network_pct = ?,
         status = ?, last_checked_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(run ? 1 : 0, cpuPct, ramPct, storagePct, networkPct, nextStatus, run ? 1 : 0, serverId);

  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: run ? 'hardware_server_started' : 'hardware_server_stopped',
    resourceType: 'hardware_server',
    resourceId: serverId,
    details: { name: s.name, previousRunning: Boolean(s.is_running), newRunning: run },
    ipAddress: ip,
  });

  return getServerDetail(db, serverId).server;
}

export function deleteServer(db: Database.Database, actor: AuthContext, serverId: string, ip = '127.0.0.1') {
  const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(serverId) as ServerRow | undefined;
  if (!s) throw new HwPlatformError('We could not find that server. It may have already been removed.', 404);

  const active = db
    .prepare(
      `SELECT COUNT(*) as c FROM hardware_orders
       WHERE server_id = ? AND step IN ('checked', 'approved', 'setup', 'active', 'stopped')`
    )
    .get(serverId) as { c: number };
  if (active.c > 0) {
    throw new HwPlatformError(
      `Cannot delete ${s.name} because ${active.c} customer order(s) still use it. Release or move those orders first, then try deleting again.`,
      409
    );
  }

  db.prepare('DELETE FROM hardware_servers WHERE id = ?').run(serverId);
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_server_deleted',
    resourceType: 'hardware_server',
    resourceId: serverId,
    details: { name: s.name, location: s.location },
    ipAddress: ip,
  });
  return { deleted: true, id: serverId, name: s.name };
}

export function resolveAlert(db: Database.Database, actor: AuthContext, alertId: string, ip = '127.0.0.1') {
  const existing = db.prepare('SELECT * FROM hardware_alerts WHERE id = ?').get(alertId) as any;
  if (!existing) throw new HwPlatformError('That alert could not be found. Refresh the Home page.', 404);
  db.prepare('UPDATE hardware_alerts SET resolved = 1 WHERE id = ?').run(alertId);
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_alert_resolved',
    resourceType: 'hardware_alert',
    resourceId: alertId,
    details: { title: existing.title },
    ipAddress: ip,
  });
  return { resolved: true, id: alertId };
}

function mapPackageRow(p: any) {
  return {
    id: p.id,
    name: p.name,
    category: p.category as PackageCategory,
    description: p.description,
    vcpu: Number(p.vcpu || 0),
    ramGb: Number(p.ram_gb || 0),
    storageGb: Number(p.storage_gb || 0),
    iops: Number(p.iops || 0),
    bandwidthMbps: Number(p.bandwidth_mbps || 0),
    dataTransferGb: Number(p.data_transfer_gb || 0),
    billingCycle: p.billing_cycle as 'hourly' | 'monthly' | 'yearly',
    priceEtb: Number(p.price_etb || 0),
    overagePriceEtb: Number(p.overage_price_etb || 0),
    overageUnit: p.overage_unit || '',
    slaText: p.sla_text || '99.9% uptime target',
    status: p.status as 'active' | 'draft' | 'archived',
    isExample: Boolean(p.is_example),
    updatedAt: p.updated_at,
  };
}

export function listPackages(db: Database.Database, includeArchived = false) {
  const rows = includeArchived
    ? db.prepare('SELECT * FROM resource_packages ORDER BY category, price_etb ASC').all()
    : db.prepare("SELECT * FROM resource_packages WHERE status != 'archived' ORDER BY category, price_etb ASC").all();
  return rows.map(mapPackageRow);
}

export function upsertPackage(
  db: Database.Database,
  actor: AuthContext,
  input: any,
  packageId?: string,
  ip = '127.0.0.1'
) {
  const name = String(input.name || '').trim();
  const category = String(input.category || 'compute') as PackageCategory;
  const description = String(input.description || '').trim();
  const priceEtb = Number(input.priceEtb);

  if (!name || !description) {
    throw new HwPlatformError('Please enter both a package name and a short description.', 400);
  }
  if (!['compute', 'storage', 'connectivity', 'bundle'].includes(category)) {
    throw new HwPlatformError('Choose a package type: Compute, Storage, Connectivity, or Bundle.', 400);
  }
  if (Number.isNaN(priceEtb) || priceEtb < 0) {
    throw new HwPlatformError('Enter a valid price in ETB (0 or higher).', 400);
  }

  const vcpu = Math.max(0, Math.round(Number(input.vcpu || 0)));
  const ramGb = Math.max(0, Math.round(Number(input.ramGb || 0)));
  const storageGb = Math.max(0, Math.round(Number(input.storageGb || 0)));
  const iops = Math.max(0, Math.round(Number(input.iops || 0)));
  const bandwidthMbps = Math.max(0, Math.round(Number(input.bandwidthMbps || 0)));
  const dataTransferGb = Math.max(0, Math.round(Number(input.dataTransferGb || 0)));
  const billingCycle = ['hourly', 'monthly', 'yearly'].includes(input.billingCycle) ? input.billingCycle : 'monthly';
  const overagePriceEtb = Math.max(0, Number(input.overagePriceEtb || 0));
  const overageUnit = String(input.overageUnit || '').trim();
  const slaText = String(input.slaText || '99.9% uptime target').trim();
  const status = ['active', 'draft', 'archived'].includes(input.status) ? input.status : 'active';

  if (packageId) {
    const existing = db.prepare('SELECT id FROM resource_packages WHERE id = ?').get(packageId);
    if (!existing) throw new HwPlatformError('We could not find that package. Refresh the Packages page.', 404);
    db.prepare(
      `UPDATE resource_packages
       SET name = ?, category = ?, description = ?, vcpu = ?, ram_gb = ?, storage_gb = ?, iops = ?,
           bandwidth_mbps = ?, data_transfer_gb = ?, billing_cycle = ?, price_etb = ?,
           overage_price_etb = ?, overage_unit = ?, sla_text = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      name,
      category,
      description,
      vcpu,
      ramGb,
      storageGb,
      iops,
      bandwidthMbps,
      dataTransferGb,
      billingCycle,
      priceEtb,
      overagePriceEtb,
      overageUnit,
      slaText,
      status,
      packageId
    );
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'hardware_package_updated',
      resourceType: 'resource_package',
      resourceId: packageId,
      details: { name, category, priceEtb },
      ipAddress: ip,
    });
    return mapPackageRow(db.prepare('SELECT * FROM resource_packages WHERE id = ?').get(packageId));
  }

  const id = createId('pkg');
  db.prepare(
    `INSERT INTO resource_packages (
      id, name, category, description, vcpu, ram_gb, storage_gb, iops,
      bandwidth_mbps, data_transfer_gb, billing_cycle, price_etb,
      overage_price_etb, overage_unit, sla_text, status, is_example
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    id,
    name,
    category,
    description,
    vcpu,
    ramGb,
    storageGb,
    iops,
    bandwidthMbps,
    dataTransferGb,
    billingCycle,
    priceEtb,
    overagePriceEtb,
    overageUnit,
    slaText,
    status
  );
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_package_created',
    resourceType: 'resource_package',
    resourceId: id,
    details: { name, category, priceEtb },
    ipAddress: ip,
  });
  return mapPackageRow(db.prepare('SELECT * FROM resource_packages WHERE id = ?').get(id));
}

export function deletePackage(db: Database.Database, actor: AuthContext, packageId: string, ip = '127.0.0.1') {
  const pkg = db.prepare('SELECT * FROM resource_packages WHERE id = ?').get(packageId) as any;
  if (!pkg) throw new HwPlatformError('We could not find that package. It may have already been removed.', 404);

  const refs = db
    .prepare('SELECT COUNT(*) as c FROM hardware_orders WHERE package_id = ?')
    .get(packageId) as { c: number };
  if (refs.c > 0) {
    db.prepare("UPDATE resource_packages SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(
      packageId
    );
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'hardware_package_archived',
      resourceType: 'resource_package',
      resourceId: packageId,
      details: { name: pkg.name, reason: `Referenced by ${refs.c} order(s)` },
      ipAddress: ip,
    });
    return { deleted: false, archived: true, id: packageId, name: pkg.name };
  }

  db.prepare('DELETE FROM resource_packages WHERE id = ?').run(packageId);
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_package_deleted',
    resourceType: 'resource_package',
    resourceId: packageId,
    details: { name: pkg.name },
    ipAddress: ip,
  });
  return { deleted: true, archived: false, id: packageId, name: pkg.name };
}

function mapOrderRow(o: any) {
  return {
    id: o.id,
    orderNumber: o.order_number,
    taskId: o.task_id,
    idempotencyKey: o.idempotency_key,
    customerId: o.customer_id,
    customerName: o.customer_name || '',
    packageId: o.package_id,
    packageName: o.package_name || '',
    packageCategory: (o.package_category || 'bundle') as PackageCategory,
    serverId: o.server_id || null,
    serverName: o.server_name || null,
    serverLocation: o.server_location || null,
    step: o.step as OrderStep,
    status: o.status as HwStatus,
    vcpuAllocated: Number(o.vcpu_allocated || 0),
    ramGbAllocated: Number(o.ram_gb_allocated || 0),
    storageGbAllocated: Number(o.storage_gb_allocated || 0),
    bandwidthMbpsAllocated: Number(o.bandwidth_mbps_allocated || 0),
    priceEtb: Number(o.price_etb || 0),
    capacityCheckNote: o.capacity_check_note || null,
    approvalBy: o.approval_by || null,
    approvalAt: o.approval_at || null,
    rollbackNote: o.rollback_note || null,
    isExample: Boolean(o.is_example),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    createdDual: safeDualTs(o.created_at),
  };
}

function logOrderEvent(
  db: Database.Database,
  orderId: string,
  taskId: string,
  action: string,
  fromStep: string | null,
  toStep: string,
  actorEmail: string,
  note: string
) {
  db.prepare(
    `INSERT INTO hardware_order_events (id, order_id, task_id, action, from_step, to_step, actor_email, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(createId('oev'), orderId, taskId, action, fromStep, toStep, actorEmail, note);
}

function serverCanFit(
  s: ServerRow,
  vcpu: number,
  ramGb: number,
  storageGb: number,
  bandwidthMbps: number
): { fits: boolean; reason?: string } {
  if (!s.is_running) {
    return { fits: false, reason: `${s.name} is currently stopped. Start it first or pick a running server.` };
  }
  const freeVcpu = s.total_vcpu - s.used_vcpu;
  const freeRam = s.total_ram_gb - s.used_ram_gb;
  const freeStorage = s.total_storage_gb - s.used_storage_gb;
  const freeBw = s.total_bandwidth_mbps - s.used_bandwidth_mbps;

  const missing: string[] = [];
  if (vcpu > freeVcpu) missing.push(`${vcpu} vCPU (only ${Math.max(0, freeVcpu)} free)`);
  if (ramGb > freeRam) missing.push(`${ramGb} GB RAM (only ${Math.max(0, freeRam)} free)`);
  if (storageGb > freeStorage) missing.push(`${storageGb} GB storage (only ${Math.max(0, freeStorage)} free)`);
  if (bandwidthMbps > freeBw) missing.push(`${bandwidthMbps} Mbps network (only ${Math.max(0, freeBw)} free)`);

  if (missing.length > 0) {
    return {
      fits: false,
      reason: `Not enough free capacity on ${s.name}: needs ${missing.join(', ')}. Choose another server or pick a smaller package.`,
    };
  }
  return { fits: true };
}

function recomputeServerUsagePct(db: Database.Database, serverId: string) {
  const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(serverId) as ServerRow | undefined;
  if (!s) return;
  if (!s.is_running) {
    db.prepare(
      `UPDATE hardware_servers SET cpu_pct = NULL, ram_pct = NULL, storage_pct = NULL, network_pct = NULL,
       status = 'no_data', updated_at = datetime('now') WHERE id = ?`
    ).run(serverId);
    return;
  }
  const cpuPct = Math.round((s.used_vcpu / s.total_vcpu) * 100);
  const ramPct = Math.round((s.used_ram_gb / s.total_ram_gb) * 100);
  const storagePct = Math.round((s.used_storage_gb / s.total_storage_gb) * 100);
  const networkPct = Math.round((s.used_bandwidth_mbps / s.total_bandwidth_mbps) * 100);
  const status = deriveOverallServerStatus(1, cpuPct, ramPct, storagePct, networkPct);
  db.prepare(
    `UPDATE hardware_servers
     SET cpu_pct = ?, ram_pct = ?, storage_pct = ?, network_pct = ?,
         status = ?, last_checked_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`
  ).run(cpuPct, ramPct, storagePct, networkPct, status, serverId);
}

export function listOrders(db: Database.Database, auth: AuthContext) {
  const sql = `
    SELECT o.*, c.organization_name as customer_name, p.name as package_name, p.category as package_category,
           s.name as server_name, s.location as server_location
    FROM hardware_orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN resource_packages p ON p.id = o.package_id
    LEFT JOIN hardware_servers s ON s.id = o.server_id
    ${auth.scope === 'customer' ? 'WHERE o.customer_id = ?' : ''}
    ORDER BY o.created_at DESC
  `;
  const rows = (auth.scope === 'customer' ? db.prepare(sql).all(auth.customerId) : db.prepare(sql).all()) as any[];
  return rows.map((row) => {
    const events = db
      .prepare('SELECT action, from_step, to_step, actor_email, note, created_at FROM hardware_order_events WHERE order_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(row.id) as any[];
    return {
      ...mapOrderRow(row),
      events: events.map((e) => ({
        action: e.action,
        fromStep: e.from_step,
        toStep: e.to_step,
        actorEmail: e.actor_email,
        note: e.note,
        createdAt: e.created_at,
        createdDual: safeDualTs(e.created_at),
      })),
    };
  });
}

export function createOrder(
  db: Database.Database,
  actor: AuthContext,
  input: { packageId?: string; customerId?: string; idempotencyKey?: string },
  ip = '127.0.0.1'
) {
  const packageId = String(input.packageId || '').trim();
  const pkg = db.prepare('SELECT * FROM resource_packages WHERE id = ?').get(packageId) as any;
  if (!pkg || pkg.status !== 'active') {
    throw new HwPlatformError(
      'Please choose an active package. Refresh the Packages page to see available plans.',
      400
    );
  }

  const customerId =
    actor.scope === 'customer'
      ? String(actor.customerId || '')
      : String(input.customerId || 'cust_meridian').trim();

  const customer = db.prepare('SELECT id, organization_name FROM customers WHERE id = ?').get(customerId) as any;
  if (!customer) {
    throw new HwPlatformError('We could not find the selected customer. Choose a customer and try again.', 400);
  }

  const idemKey = String(input.idempotencyKey || createId('idem'));
  const existing = db.prepare('SELECT id FROM hardware_orders WHERE idempotency_key = ?').get(idemKey) as
    | { id: string }
    | undefined;
  if (existing) {
    const orders = listOrders(db, actor);
    return orders.find((o) => o.id === existing.id);
  }

  const id = createId('ord');
  const orderNumber = makeOrderNumber(db);
  const taskId = createId('task_hw');

  db.prepare(
    `INSERT INTO hardware_orders (
      id, order_number, task_id, idempotency_key, customer_id, package_id, server_id,
      step, status, vcpu_allocated, ram_gb_allocated, storage_gb_allocated, bandwidth_mbps_allocated,
      price_etb, is_example
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'ordered', 'good', ?, ?, ?, ?, ?, 0)`
  ).run(
    id,
    orderNumber,
    taskId,
    idemKey,
    customerId,
    pkg.id,
    pkg.vcpu,
    pkg.ram_gb,
    pkg.storage_gb,
    pkg.bandwidth_mbps,
    pkg.price_etb
  );

  logOrderEvent(
    db,
    id,
    taskId,
    'order_created',
    null,
    'ordered',
    actor.email,
    `Order placed for ${pkg.name} (${customer.organization_name}).`
  );
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_order_created',
    resourceType: 'hardware_order',
    resourceId: id,
    details: { orderNumber, taskId, packageId: pkg.id, customerId },
    ipAddress: ip,
  });

  const row = db
    .prepare(
      `SELECT o.*, c.organization_name as customer_name, p.name as package_name, p.category as package_category,
              s.name as server_name, s.location as server_location
       FROM hardware_orders o
       JOIN customers c ON c.id = o.customer_id
       JOIN resource_packages p ON p.id = o.package_id
       LEFT JOIN hardware_servers s ON s.id = o.server_id
       WHERE o.id = ?`
    )
    .get(id);
  return mapOrderRow(row);
}

export function advanceOrder(
  db: Database.Database,
  actor: AuthContext,
  orderId: string,
  options: { targetStep?: OrderStep; serverId?: string; note?: string },
  ip = '127.0.0.1'
) {
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM hardware_orders WHERE id = ?').get(orderId) as any;
    if (!order) throw new HwPlatformError('We could not find that order. Refresh the Orders page.', 404);

    const current = order.step as OrderStep;
    const nextMap: Record<string, OrderStep> = {
      ordered: 'checked',
      checked: 'approved',
      approved: 'setup',
      setup: 'active',
    };
    const next = options.targetStep || nextMap[current];
    if (!next || nextMap[current] !== next) {
      throw new HwPlatformError(
        `This order is currently at "${current}" and cannot jump directly to "${next || 'next'}". Follow the steps in order.`,
        400
      );
    }

    if (next === 'checked') {
      const requestedServerId = options.serverId || order.server_id;
      let chosen: ServerRow | undefined;
      if (requestedServerId) {
        const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(requestedServerId) as ServerRow | undefined;
        if (!s) throw new HwPlatformError('Selected server was not found. Pick a server from the list.', 404);
        const check = serverCanFit(
          s,
          order.vcpu_allocated,
          order.ram_gb_allocated,
          order.storage_gb_allocated,
          order.bandwidth_mbps_allocated
        );
        if (!check.fits) throw new HwPlatformError(check.reason || 'Not enough free space on that server.', 409);
        chosen = s;
      } else {
        const candidates = db
          .prepare('SELECT * FROM hardware_servers WHERE is_running = 1 ORDER BY (total_vcpu - used_vcpu) DESC')
          .all() as ServerRow[];
        chosen = candidates.find(
          (s) =>
            serverCanFit(
              s,
              order.vcpu_allocated,
              order.ram_gb_allocated,
              order.storage_gb_allocated,
              order.bandwidth_mbps_allocated
            ).fits
        );
        if (!chosen) {
          throw new HwPlatformError(
            'No running server has enough free CPU, RAM, storage, and network for this order right now. Add a server or release unused orders first.',
            409
          );
        }
      }

      const note = `Capacity confirmed on ${chosen.name} (${chosen.location}).`;
      db.prepare(
        `UPDATE hardware_orders
         SET step = 'checked', server_id = ?, capacity_check_note = ?, status = 'good', updated_at = datetime('now')
         WHERE id = ?`
      ).run(chosen.id, note, orderId);
      logOrderEvent(db, orderId, order.task_id, 'capacity_checked', current, 'checked', actor.email, note);
    } else if (next === 'approved') {
      db.prepare(
        `UPDATE hardware_orders
         SET step = 'approved', approval_by = ?, approval_at = datetime('now'), status = 'good', updated_at = datetime('now')
         WHERE id = ?`
      ).run(actor.email, orderId);
      logOrderEvent(
        db,
        orderId,
        order.task_id,
        'order_approved',
        current,
        'approved',
        actor.email,
        options.note || 'Approved by administrator.'
      );
    } else if (next === 'setup') {
      if (!order.server_id) {
        throw new HwPlatformError('No server is assigned yet. Run Check Capacity first.', 400);
      }
      const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(order.server_id) as ServerRow | undefined;
      if (!s) throw new HwPlatformError('The assigned server could not be found.', 404);
      const check = serverCanFit(
        s,
        order.vcpu_allocated,
        order.ram_gb_allocated,
        order.storage_gb_allocated,
        order.bandwidth_mbps_allocated
      );
      if (!check.fits) throw new HwPlatformError(check.reason || 'Insufficient server capacity.', 409);

      db.prepare(
        `UPDATE hardware_servers
         SET used_vcpu = used_vcpu + ?, used_ram_gb = used_ram_gb + ?,
             used_storage_gb = used_storage_gb + ?, used_bandwidth_mbps = used_bandwidth_mbps + ?
         WHERE id = ?`
      ).run(
        order.vcpu_allocated,
        order.ram_gb_allocated,
        order.storage_gb_allocated,
        order.bandwidth_mbps_allocated,
        s.id
      );
      recomputeServerUsagePct(db, s.id);

      db.prepare(
        `UPDATE hardware_orders
         SET step = 'setup', status = 'good', updated_at = datetime('now')
         WHERE id = ?`
      ).run(orderId);
      logOrderEvent(
        db,
        orderId,
        order.task_id,
        'order_setup_started',
        current,
        'setup',
        actor.email,
        `Reserved resources on ${s.name}.`
      );
    } else if (next === 'active') {
      db.prepare(
        `UPDATE hardware_orders
         SET step = 'active', status = 'good', updated_at = datetime('now')
         WHERE id = ?`
      ).run(orderId);
      logOrderEvent(
        db,
        orderId,
        order.task_id,
        'order_activated',
        current,
        'active',
        actor.email,
        'Package is now live and ready for customer use.'
      );
    }

    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: `hardware_order_${next}`,
      resourceType: 'hardware_order',
      resourceId: orderId,
      details: { taskId: order.task_id, fromStep: current, toStep: next },
      ipAddress: ip,
    });

    const updated = db
      .prepare(
        `SELECT o.*, c.organization_name as customer_name, p.name as package_name, p.category as package_category,
                s.name as server_name, s.location as server_location
         FROM hardware_orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN resource_packages p ON p.id = o.package_id
         LEFT JOIN hardware_servers s ON s.id = o.server_id
         WHERE o.id = ?`
      )
      .get(orderId);
    return mapOrderRow(updated);
  });

  return tx();
}

export function stopOrder(db: Database.Database, actor: AuthContext, orderId: string, ip = '127.0.0.1') {
  const order = db.prepare('SELECT * FROM hardware_orders WHERE id = ?').get(orderId) as any;
  if (!order) throw new HwPlatformError('We could not find that order.', 404);
  if (order.step !== 'active' && order.step !== 'setup') {
    throw new HwPlatformError('Only active or setting-up orders can be stopped.', 400);
  }
  db.prepare(
    `UPDATE hardware_orders SET step = 'stopped', status = 'warning', rollback_note = 'Stopped by administrator. Capacity kept reserved until released.', updated_at = datetime('now')
     WHERE id = ?`
  ).run(orderId);
  logOrderEvent(
    db,
    orderId,
    order.task_id,
    'order_stopped',
    order.step,
    'stopped',
    actor.email,
    'Order stopped; resources remain reserved so it can be restarted.'
  );
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_order_stopped',
    resourceType: 'hardware_order',
    resourceId: orderId,
    details: { taskId: order.task_id },
    ipAddress: ip,
  });
  return listOrders(db, actor).find((o) => o.id === orderId);
}

export function restartOrder(db: Database.Database, actor: AuthContext, orderId: string, ip = '127.0.0.1') {
  const order = db.prepare('SELECT * FROM hardware_orders WHERE id = ?').get(orderId) as any;
  if (!order) throw new HwPlatformError('We could not find that order.', 404);
  if (order.step !== 'stopped') {
    throw new HwPlatformError('Only stopped orders can be restarted.', 400);
  }
  db.prepare(`UPDATE hardware_orders SET step = 'active', status = 'good', updated_at = datetime('now') WHERE id = ?`).run(
    orderId
  );
  logOrderEvent(db, orderId, order.task_id, 'order_restarted', 'stopped', 'active', actor.email, 'Order restarted and active.');
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'hardware_order_restarted',
    resourceType: 'hardware_order',
    resourceId: orderId,
    details: { taskId: order.task_id },
    ipAddress: ip,
  });
  return listOrders(db, actor).find((o) => o.id === orderId);
}

export function resizeOrder(
  db: Database.Database,
  actor: AuthContext,
  orderId: string,
  newPackageId: string,
  ip = '127.0.0.1'
) {
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM hardware_orders WHERE id = ?').get(orderId) as any;
    if (!order) throw new HwPlatformError('We could not find that order.', 404);
    if (order.step === 'released') {
      throw new HwPlatformError('Released orders cannot be resized. Place a new order instead.', 400);
    }

    const pkg = db.prepare('SELECT * FROM resource_packages WHERE id = ?').get(newPackageId) as any;
    if (!pkg || pkg.status !== 'active') {
      throw new HwPlatformError('Choose an active package to resize to.', 400);
    }

    const reserved = ['setup', 'active', 'stopped'].includes(order.step);
    if (reserved && order.server_id) {
      const s = db.prepare('SELECT * FROM hardware_servers WHERE id = ?').get(order.server_id) as ServerRow | undefined;
      if (!s) throw new HwPlatformError('The assigned server could not be found.', 404);

      const dVcpu = pkg.vcpu - order.vcpu_allocated;
      const dRam = pkg.ram_gb - order.ram_gb_allocated;
      const dStorage = pkg.storage_gb - order.storage_gb_allocated;
      const dBw = pkg.bandwidth_mbps - order.bandwidth_mbps_allocated;

      const check = serverCanFit(s, Math.max(0, dVcpu), Math.max(0, dRam), Math.max(0, dStorage), Math.max(0, dBw));
      if (!check.fits) throw new HwPlatformError(check.reason || 'Not enough free capacity to resize on this server.', 409);

      db.prepare(
        `UPDATE hardware_servers
         SET used_vcpu = MAX(0, used_vcpu + ?), used_ram_gb = MAX(0, used_ram_gb + ?),
             used_storage_gb = MAX(0, used_storage_gb + ?), used_bandwidth_mbps = MAX(0, used_bandwidth_mbps + ?)
         WHERE id = ?`
      ).run(dVcpu, dRam, dStorage, dBw, s.id);
      recomputeServerUsagePct(db, s.id);
    }

    db.prepare(
      `UPDATE hardware_orders
       SET package_id = ?, vcpu_allocated = ?, ram_gb_allocated = ?,
           storage_gb_allocated = ?, bandwidth_mbps_allocated = ?, price_etb = ?,
           rollback_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      pkg.id,
      pkg.vcpu,
      pkg.ram_gb,
      pkg.storage_gb,
      pkg.bandwidth_mbps,
      pkg.price_etb,
      `Previous size: ${order.vcpu_allocated} vCPU / ${order.ram_gb_allocated} GB RAM / ${order.storage_gb_allocated} GB storage / ${order.bandwidth_mbps_allocated} Mbps.`,
      orderId
    );

    logOrderEvent(
      db,
      orderId,
      order.task_id,
      'order_resized',
      order.step,
      order.step,
      actor.email,
      `Resized to ${pkg.name} (ETB ${Number(pkg.price_etb).toLocaleString()}).`
    );
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'hardware_order_resized',
      resourceType: 'hardware_order',
      resourceId: orderId,
      details: { taskId: order.task_id, newPackageId: pkg.id },
      ipAddress: ip,
    });
    return listOrders(db, actor).find((o) => o.id === orderId);
  });
  return tx();
}

export function releaseOrder(db: Database.Database, actor: AuthContext, orderId: string, ip = '127.0.0.1') {
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM hardware_orders WHERE id = ?').get(orderId) as any;
    if (!order) throw new HwPlatformError('We could not find that order.', 404);
    if (order.step === 'released') {
      throw new HwPlatformError('This order has already been released.', 400);
    }

    const reserved = ['setup', 'active', 'stopped'].includes(order.step);
    if (reserved && order.server_id) {
      db.prepare(
        `UPDATE hardware_servers
         SET used_vcpu = MAX(0, used_vcpu - ?), used_ram_gb = MAX(0, used_ram_gb - ?),
             used_storage_gb = MAX(0, used_storage_gb - ?), used_bandwidth_mbps = MAX(0, used_bandwidth_mbps - ?)
         WHERE id = ?`
      ).run(
        order.vcpu_allocated,
        order.ram_gb_allocated,
        order.storage_gb_allocated,
        order.bandwidth_mbps_allocated,
        order.server_id
      );
      recomputeServerUsagePct(db, order.server_id);
    }

    const rollbackNote = `Released on ${new Date().toISOString().slice(0, 10)}. Returned ${order.vcpu_allocated} vCPU, ${order.ram_gb_allocated} GB RAM, ${order.storage_gb_allocated} GB storage, ${order.bandwidth_mbps_allocated} Mbps to pool.`;
    db.prepare(
      `UPDATE hardware_orders
       SET step = 'released', status = 'no_data', rollback_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(rollbackNote, orderId);

    logOrderEvent(db, orderId, order.task_id, 'order_released', order.step, 'released', actor.email, rollbackNote);
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'hardware_order_released',
      resourceType: 'hardware_order',
      resourceId: orderId,
      details: { taskId: order.task_id, rollbackNote },
      ipAddress: ip,
    });
    return listOrders(db, actor).find((o) => o.id === orderId);
  });
  return tx();
}

export function meterAndBillOrder(db: Database.Database, actor: AuthContext, orderId: string, ip = '127.0.0.1') {
  const tx = db.transaction(() => {
    const order = db
      .prepare(
        `SELECT o.*, p.name as package_name, p.category as package_category, c.organization_name as customer_name
         FROM hardware_orders o
         JOIN resource_packages p ON p.id = o.package_id
         JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`
      )
      .get(orderId) as any;
    if (!order) throw new HwPlatformError('We could not find that order.', 404);
    if (!['active', 'stopped'].includes(order.step)) {
      throw new HwPlatformError('You can only create a bill once an order is Active or Stopped.', 400);
    }

    const subtotal = Number(order.price_etb || 0);
    const vat = Math.round(subtotal * 0.15 * 100) / 100;
    const total = Math.round((subtotal + vat) * 100) / 100;
    const invoiceId = createId('inv');
    const invoiceNum = `INV-${new Date().getFullYear()}-HW-${String(Math.floor(1000 + Math.random() * 8999))}`;
    const start = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const end = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);

    db.prepare(
      `INSERT INTO invoices (
        id, invoice_number, customer_id, billing_period_start, billing_period_end,
        currency, subtotal_usd, discount_usd, tax_usd, credits_applied_usd,
        total_usd, amount_paid_usd, status, due_at
      ) VALUES (?, ?, ?, ?, ?, 'ETB', ?, 0, ?, 0, ?, 0, 'issued', ?)`
    ).run(invoiceId, invoiceNum, order.customer_id, start, end, subtotal, vat, total, due);

    db.prepare(
      `INSERT INTO invoice_items (id, invoice_id, description, category, quantity, unit_price_usd, amount_usd)
       VALUES (?, ?, ?, ?, 1, ?, ?)`
    ).run(
      createId('iit'),
      invoiceId,
      `${order.package_name} (${order.order_number})`,
      `Hardware · ${order.package_category}`,
      subtotal,
      subtotal
    );

    const meterId = createId('mtr');
    db.prepare(
      `INSERT INTO hardware_usage_meters (
        id, order_id, customer_id, vcpu_hours, ram_gb_hours, storage_gb_months, data_transfer_gb,
        amount_etb, billed, invoice_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      meterId,
      orderId,
      order.customer_id,
      Number(order.vcpu_allocated || 0) * 720,
      Number(order.ram_gb_allocated || 0) * 720,
      Number(order.storage_gb_allocated || 0),
      Number(order.bandwidth_mbps_allocated || 0) * 2,
      total,
      invoiceId
    );

    logOrderEvent(
      db,
      orderId,
      order.task_id,
      'order_billed',
      order.step,
      order.step,
      actor.email,
      `Created invoice ${invoiceNum} for ETB ${total.toLocaleString()} (includes 15% VAT).`
    );
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'hardware_order_billed',
      resourceType: 'invoice',
      resourceId: invoiceId,
      details: { orderId, invoiceNum, subtotal, vat, total },
      ipAddress: ip,
    });

    return {
      invoiceId,
      invoiceNumber: invoiceNum,
      subtotalEtb: subtotal,
      vatEtb: vat,
      totalEtb: total,
      meterId,
    };
  });
  return tx();
}

export function listCustomersSummary(db: Database.Database) {
  const customers = db
    .prepare('SELECT id, organization_name, country, industry FROM customers ORDER BY organization_name ASC')
    .all() as Array<{ id: string; organization_name: string; country: string; industry: string }>;

  return customers.map((c) => {
    const activeOrders = db
      .prepare(
        `SELECT o.id, o.order_number, p.name as package_name, p.category, o.step, o.price_etb
         FROM hardware_orders o
         JOIN resource_packages p ON p.id = o.package_id
         WHERE o.customer_id = ? AND o.step IN ('ordered', 'checked', 'approved', 'setup', 'active')`
      )
      .all(c.id) as any[];

    const inv = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) as overdue,
                SUM(CASE WHEN status IN ('issued', 'draft') THEN 1 ELSE 0 END) as open_cnt,
                COALESCE(SUM(CASE WHEN status != 'paid' THEN total_usd - amount_paid_usd ELSE 0 END), 0) as due_etb
         FROM invoices WHERE customer_id = ?`
      )
      .get(c.id) as { total: number; overdue: number; open_cnt: number; due_etb: number };

    let paymentStatus: HwStatus = 'no_data';
    let paymentLabel = 'No bills yet';
    if (inv.overdue > 0) {
      paymentStatus = 'problem';
      paymentLabel = 'Overdue';
    } else if (inv.open_cnt > 0 || inv.due_etb > 0) {
      paymentStatus = 'warning';
      paymentLabel = 'Payment due';
    } else if (inv.total > 0) {
      paymentStatus = 'good';
      paymentLabel = 'Paid up';
    }

    return {
      id: c.id,
      name: c.organization_name,
      country: c.country,
      industry: c.industry,
      activePackages: activeOrders.map((o) => ({
        orderId: o.id,
        orderNumber: o.order_number,
        name: o.package_name,
        category: o.category,
        step: o.step,
        priceEtb: Number(o.price_etb || 0),
      })),
      activePackageCount: activeOrders.length,
      amountDueEtb: Number(inv.due_etb || 0),
      paymentStatus,
      paymentLabel,
    };
  });
}

export function getBillingSummary(db: Database.Database, auth: AuthContext) {
  const isCust = auth.scope === 'customer';
  const invoices = (
    isCust
      ? db
          .prepare(
            `SELECT i.*, c.organization_name as customer_name,
                    (SELECT GROUP_CONCAT(description, '; ') FROM invoice_items WHERE invoice_id = i.id) as items_summary
             FROM invoices i
             JOIN customers c ON c.id = i.customer_id
             WHERE i.customer_id = ?
             ORDER BY i.issued_at DESC`
          )
          .all(auth.customerId)
      : db
          .prepare(
            `SELECT i.*, c.organization_name as customer_name,
                    (SELECT GROUP_CONCAT(description, '; ') FROM invoice_items WHERE invoice_id = i.id) as items_summary
             FROM invoices i
             JOIN customers c ON c.id = i.customer_id
             ORDER BY i.issued_at DESC`
          )
          .all()
  ) as any[];

  const payments = (
    isCust
      ? db
          .prepare(
            `SELECT p.*, i.invoice_number, c.organization_name as customer_name
             FROM payments p
             JOIN invoices i ON i.id = p.invoice_id
             JOIN customers c ON c.id = p.customer_id
             WHERE p.customer_id = ?
             ORDER BY p.paid_at DESC LIMIT 30`
          )
          .all(auth.customerId)
      : db
          .prepare(
            `SELECT p.*, i.invoice_number, c.organization_name as customer_name
             FROM payments p
             JOIN invoices i ON i.id = p.invoice_id
             JOIN customers c ON c.id = p.customer_id
             ORDER BY p.paid_at DESC LIMIT 40`
          )
          .all()
  ) as any[];

  const sanitizedInvoices = invoices.map((i) => {
    const rawDesc = String(i.items_summary || '');
    const isArchivedLegacy = /token/i.test(rawDesc);
    const dueEtb = Math.max(0, Number(i.total_usd || 0) - Number(i.amount_paid_usd || 0));
    let uiStatus: HwStatus = 'good';
    let uiLabel = 'Paid';
    if (i.status === 'overdue') {
      uiStatus = 'problem';
      uiLabel = 'Overdue';
    } else if (i.status === 'paid' || dueEtb <= 0.01) {
      uiStatus = 'good';
      uiLabel = 'Paid';
    } else {
      uiStatus = 'warning';
      uiLabel = 'Due';
    }
    return {
      id: i.id,
      invoiceNumber: i.invoice_number,
      customerId: i.customer_id,
      customerName: i.customer_name,
      periodStart: i.billing_period_start,
      periodEnd: i.billing_period_end,
      currency: 'ETB',
      subtotalEtb: Number(i.subtotal_usd || 0),
      vatEtb: Number(i.tax_usd || 0),
      totalEtb: Number(i.total_usd || 0),
      paidEtb: Number(i.amount_paid_usd || 0),
      dueEtb,
      status: uiStatus,
      statusLabel: uiLabel,
      rawStatus: i.status,
      dueAt: i.due_at,
      issuedAt: i.issued_at,
      isArchivedLegacy,
      description: isArchivedLegacy ? 'Archived monthly service statement' : rawDesc || 'Hardware resource package',
    };
  });

  const totalDueEtb = sanitizedInvoices.reduce((s, i) => s + i.dueEtb, 0);
  const totalPaidEtb = sanitizedInvoices.reduce((s, i) => s + i.paidEtb, 0);
  const overdueCount = sanitizedInvoices.filter((i) => i.rawStatus === 'overdue').length;

  return {
    summary: {
      totalInvoices: sanitizedInvoices.length,
      totalDueEtb,
      totalPaidEtb,
      overdueCount,
    },
    invoices: sanitizedInvoices,
    payments: payments.map((p) => ({
      id: p.id,
      invoiceNumber: p.invoice_number,
      customerName: p.customer_name,
      amountEtb: Number(p.amount_usd || 0),
      method: p.method,
      status: p.status === 'succeeded' ? 'good' : 'problem',
      statusLabel: p.status === 'succeeded' ? 'Received' : 'Failed',
      referenceCode: p.reference_code,
      paidAt: p.paid_at,
    })),
  };
}

export function recordInvoicePayment(
  db: Database.Database,
  actor: AuthContext,
  invoiceId: string,
  input: { method?: string; referenceCode?: string },
  ip = '127.0.0.1'
) {
  const tx = db.transaction(() => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
    if (!inv) throw new HwPlatformError('We could not find that invoice. Refresh the Billing page.', 404);
    if (actor.scope === 'customer' && inv.customer_id !== actor.customerId) {
      throw new HwPlatformError('You can only pay invoices for your own account.', 403);
    }

    const due = Math.max(0, Number(inv.total_usd || 0) - Number(inv.amount_paid_usd || 0));
    if (due <= 0.01) {
      throw new HwPlatformError('This invoice is already fully paid.', 400);
    }

    const method = String(input.method || 'Bank Transfer (CBE)').trim();
    const ref = String(input.referenceCode || `TXN-${inv.invoice_number}`).trim();

    db.prepare(
      `INSERT INTO payments (id, invoice_id, customer_id, amount_usd, method, status, reference_code)
       VALUES (?, ?, ?, ?, ?, 'succeeded', ?)`
    ).run(createId('pay'), invoiceId, inv.customer_id, due, method, ref);

    db.prepare(`UPDATE invoices SET amount_paid_usd = total_usd, status = 'paid' WHERE id = ?`).run(invoiceId);
    recordAuditEvent(db, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      action: 'invoice_payment_recorded',
      resourceType: 'invoice',
      resourceId: invoiceId,
      details: { invoiceNumber: inv.invoice_number, amountEtb: due, method, ref },
      ipAddress: ip,
    });
    return { paid: true, invoiceNumber: inv.invoice_number, amountEtb: due };
  });
  return tx();
}

export function getSupportSummary(db: Database.Database, auth: AuthContext) {
  const isCust = auth.scope === 'customer';
  const articles = (
    isCust
      ? db
          .prepare("SELECT id, title, category, visibility, content, source_ref, updated_at FROM knowledge_documents WHERE visibility = 'public' ORDER BY category, title ASC")
          .all()
      : db
          .prepare('SELECT id, title, category, visibility, content, source_ref, updated_at FROM knowledge_documents ORDER BY category, title ASC')
          .all()
  ) as any[];

  const tickets = (
    isCust
      ? db
          .prepare(
            `SELECT t.*, c.organization_name as customer_name
             FROM support_tickets t
             JOIN customers c ON c.id = t.customer_id
             WHERE t.customer_id = ?
             ORDER BY t.created_at DESC`
          )
          .all(auth.customerId)
      : db
          .prepare(
            `SELECT t.*, c.organization_name as customer_name
             FROM support_tickets t
             JOIN customers c ON c.id = t.customer_id
             ORDER BY t.created_at DESC`
          )
          .all()
  ) as any[];

  return {
    articles: articles.map((a) => ({
      id: a.id,
      title: a.title,
      category: a.category,
      visibility: a.visibility,
      content: a.content,
      sourceRef: a.source_ref,
      updatedAt: a.updated_at,
    })),
    tickets: tickets.map((t) => {
      const cleanSubject = /token|opus|claude/i.test(String(t.subject))
        ? 'Legacy service request (archived)'
        : t.subject;
      const cleanDesc = /token|opus|claude/i.test(String(t.description))
        ? 'Historical archived request kept for audit reference.'
        : t.description;
      return {
        id: t.id,
        customerId: t.customer_id,
        customerName: t.customer_name,
        subject: cleanSubject,
        category: t.category,
        priority: t.priority,
        status: t.status,
        statusTone: (t.status === 'resolved' ? 'good' : t.status === 'escalated' ? 'problem' : 'warning') as HwStatus,
        statusLabel:
          t.status === 'resolved'
            ? 'Solved'
            : t.status === 'escalated'
              ? 'Urgent'
              : t.status === 'in_progress'
                ? 'In progress'
                : 'Open',
        description: cleanDesc,
        createdAt: t.created_at,
      };
    }),
  };
}

export function createSupportTicket(
  db: Database.Database,
  actor: AuthContext,
  input: { subject?: string; category?: string; priority?: string; description?: string; customerId?: string }
) {
  const subject = String(input.subject || '').trim();
  const description = String(input.description || '').trim();
  if (!subject || !description) {
    throw new HwPlatformError('Please enter a short subject and describe the issue so our team can help.', 400);
  }
  const customerId =
    actor.scope === 'customer'
      ? String(actor.customerId || '')
      : String(input.customerId || 'cust_meridian');

  const id = createId('tkt');
  db.prepare(
    `INSERT INTO support_tickets (id, customer_id, subject, category, priority, status, description)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`
  ).run(
    id,
    customerId,
    subject,
    String(input.category || 'Hardware'),
    ['low', 'medium', 'high', 'urgent'].includes(String(input.priority)) ? String(input.priority) : 'medium',
    description
  );
  return { id, subject, status: 'open' };
}

export function updateTicketStatus(
  db: Database.Database,
  actor: AuthContext,
  ticketId: string,
  status: string
) {
  if (!['open', 'in_progress', 'escalated', 'resolved'].includes(status)) {
    throw new HwPlatformError('Choose a valid status: Open, In progress, Urgent, or Solved.', 400);
  }
  const existing = db.prepare('SELECT id FROM support_tickets WHERE id = ?').get(ticketId);
  if (!existing) throw new HwPlatformError('We could not find that support ticket.', 404);
  db.prepare("UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, ticketId);
  recordAuditEvent(db, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    action: 'support_ticket_status_updated',
    resourceType: 'support_ticket',
    resourceId: ticketId,
    details: { status },
    ipAddress: '127.0.0.1',
  });
  return { id: ticketId, status };
}

const PLAIN_ASSISTANT_LABELS: Record<string, { name: string; whatItDoes: string; focus: string }> = {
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

export function getAssistantsOverview(db: Database.Database, auth: AuthContext) {
  const raw = getMultiAgentOverview(db, auth) as any;
  const controls = new Map<string, any>(
    (raw.controls || raw.runtimeControls || []).map((c: any) => [c.agent_key || c.agentKey, c])
  );
  const contracts = (raw.contracts || raw.agentContracts || []) as any[];
  const recentRuns = (raw.recentExecutions || raw.executions || []) as any[];

  const assistants = Object.entries(PLAIN_ASSISTANT_LABELS).map(([key, meta]) => {
    const ctrl = controls.get(key) || {};
    const statusRaw = String(ctrl.status || 'active');
    const isRunning = statusRaw === 'active';
    const contract = contracts.find((c) => (c.agent_key || c.agentKey) === key);
    const actions = recentRuns
      .filter((r) => (r.agent_key || r.agentKey) === key)
      .slice(0, 4)
      .map((r) => ({
        id: r.id || r.task_id,
        summary: String(r.summary || r.objective || r.action_type || 'Completed check').replace(/token/gi, 'resource'),
        status: r.status === 'failed' ? 'problem' : r.status === 'running' ? 'warning' : 'good',
        statusLabel: r.status === 'failed' ? 'Problem' : r.status === 'running' ? 'Working' : 'Done',
        when: r.created_at || r.started_at || new Date().toISOString(),
        whenDual: safeDualTs(r.created_at || r.started_at || new Date().toISOString()),
      }));

    return {
      key,
      name: meta.name,
      whatItDoes: meta.whatItDoes,
      focus: meta.focus,
      isRunning,
      status: (isRunning ? 'good' : 'warning') as HwStatus,
      statusLabel: isRunning ? 'Running' : 'Paused',
      lastRunAt: actions[0]?.when || null,
      lastRunDual: actions[0]?.whenDual || null,
      recentActions: actions,
      contractAvailable: Boolean(contract),
    };
  });

  return { assistants };
}

export async function toggleAssistant(
  db: Database.Database,
  auth: AuthContext,
  agentKey: string,
  running: boolean,
  ip = '127.0.0.1'
) {
  if (!PLAIN_ASSISTANT_LABELS[agentKey]) {
    throw new HwPlatformError('We could not find that assistant.', 404);
  }
  updateAgentRuntimeControl(db, {
    agentKey,
    status: running ? 'active' : 'paused',
    notes: running ? 'Started from AI Assistants page' : 'Paused by administrator',
    auth,
    sourceIp: ip,
  });
  return { agentKey, isRunning: running };
}

export async function runAssistantCheck(
  db: Database.Database,
  auth: AuthContext,
  agentKey: string,
  question: string,
  ip = '127.0.0.1'
) {
  if (!PLAIN_ASSISTANT_LABELS[agentKey]) {
    throw new HwPlatformError('We could not find that assistant.', 404);
  }
  const prompt = String(question || '').trim() || `Give a short status check for ${PLAIN_ASSISTANT_LABELS[agentKey].name}.`;
  const result = await invokeSpecializedAgent(db, {
    agentKey: agentKey as SpecializedAgentKey,
    auth,
    taskPrompt: prompt,
    sourceIp: ip,
  });
  return result;
}

export function seedHardwarePlatformDefaults(db: Database.Database): void {
  const hasOrders = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hardware_orders'")
    .get();
  if (!hasOrders) return;

  const hasCustomer = db.prepare("SELECT id FROM customers WHERE id = 'cust_meridian'").get();
  if (!hasCustomer) return;

  db.exec(`
    INSERT OR IGNORE INTO hardware_orders (
      id, order_number, task_id, idempotency_key, customer_id, package_id, server_id,
      step, status, vcpu_allocated, ram_gb_allocated, storage_gb_allocated, bandwidth_mbps_allocated,
      price_etb, capacity_check_note, approval_by, approval_at, is_example, created_at
    ) VALUES
      ('ord_cbe_bundle', 'ORD-2026-0101', 'task_ord_0101', 'idem_ord_0101',
       'cust_meridian', 'pkg_bundle_growth', 'srv_addis_core_1',
       'active', 'good', 16, 64, 4000, 1500, 38500,
       'Capacity confirmed on Addis Core-01.', 'admin@stratum.cloud', datetime('now', '-6 days'), 1, datetime('now', '-7 days')),
      ('ord_bio_compute', 'ORD-2026-0102', 'task_ord_0102', 'idem_ord_0102',
       'cust_kestrel', 'pkg_comp_business', 'srv_addis_core_2',
       'setup', 'good', 8, 32, 0, 0, 12400,
       'Capacity confirmed on Addis Core-02.', 'admin@stratum.cloud', datetime('now', '-2 days'), 1, datetime('now', '-3 days')),
      ('ord_sheger_conn', 'ORD-2026-0103', 'task_ord_0103', 'idem_ord_0103',
       'cust_cobalt', 'pkg_conn_500', 'srv_hawassa_edge_1',
       'approved', 'good', 0, 0, 0, 500, 5200,
       'Capacity confirmed on Hawassa Edge-01.', 'admin@stratum.cloud', datetime('now', '-1 days'), 1, datetime('now', '-2 days')),
      ('ord_abay_stor', 'ORD-2026-0104', 'task_ord_0104', 'idem_ord_0104',
       'cust_nordic', 'pkg_stor_fast', 'srv_addis_core_1',
       'checked', 'good', 0, 0, 1000, 0, 4800,
       'Free space checked on Addis Core-01 (3,800 GB free).', NULL, NULL, 1, datetime('now', '-12 hours')),
      ('ord_kality_start', 'ORD-2026-0105', 'task_ord_0105', 'idem_ord_0105',
       'cust_atelier', 'pkg_comp_starter', NULL,
       'ordered', 'good', 4, 16, 0, 0, 6500,
       NULL, NULL, NULL, 1, datetime('now', '-3 hours'));

    INSERT OR IGNORE INTO hardware_order_events (id, order_id, task_id, action, from_step, to_step, actor_email, note, created_at) VALUES
      ('oev_0101_a', 'ord_cbe_bundle', 'task_ord_0101', 'order_created', NULL, 'ordered', 'admin@stratum.cloud', 'Order placed for Growth Data Center Bundle.', datetime('now', '-7 days')),
      ('oev_0101_b', 'ord_cbe_bundle', 'task_ord_0101', 'capacity_checked', 'ordered', 'checked', 'admin@stratum.cloud', 'Checked Addis Core-01: enough CPU, RAM, storage, and network.', datetime('now', '-6 days', '-12 hours')),
      ('oev_0101_c', 'ord_cbe_bundle', 'task_ord_0101', 'order_approved', 'checked', 'approved', 'admin@stratum.cloud', 'Approved by administrator.', datetime('now', '-6 days')),
      ('oev_0101_d', 'ord_cbe_bundle', 'task_ord_0101', 'order_activated', 'setup', 'active', 'admin@stratum.cloud', 'Package is live and running.', datetime('now', '-5 days')),
      ('oev_0102_a', 'ord_bio_compute', 'task_ord_0102', 'order_created', NULL, 'ordered', 'admin@stratum.cloud', 'Order placed for Business Compute.', datetime('now', '-3 days')),
      ('oev_0102_b', 'ord_bio_compute', 'task_ord_0102', 'order_setup', 'approved', 'setup', 'admin@stratum.cloud', 'Setting up server resources on Addis Core-02.', datetime('now', '-1 days')),
      ('oev_0103_a', 'ord_sheger_conn', 'task_ord_0103', 'order_approved', 'checked', 'approved', 'admin@stratum.cloud', 'Ready to start setup on Hawassa Edge-01.', datetime('now', '-1 days')),
      ('oev_0104_a', 'ord_abay_stor', 'task_ord_0104', 'capacity_checked', 'ordered', 'checked', 'admin@stratum.cloud', 'Checked Addis Core-01: 3,800 GB storage free.', datetime('now', '-10 hours')),
      ('oev_0105_a', 'ord_kality_start', 'task_ord_0105', 'order_created', NULL, 'ordered', 'admin@stratum.cloud', 'Waiting for capacity check.', datetime('now', '-3 hours'));

    INSERT OR IGNORE INTO support_tickets (id, customer_id, subject, category, priority, status, description) VALUES
      ('tkt_hw_201', 'cust_meridian', 'Requesting extra 500 GB storage on Addis Core-01', 'Storage', 'medium', 'open', 'We plan to store two extra months of audit archives and want to check free disk space before upgrading.'),
      ('tkt_hw_202', 'cust_cobalt', 'Confirm Hawassa link speed after package approval', 'Connectivity', 'low', 'in_progress', 'Our Office Connectivity 500 order is approved. Please confirm when setup starts.');

    UPDATE agent_runtime_controls
    SET notes = 'Canonical 8-assistant default control'
    WHERE notes LIKE '%Canonical 7-agent%';
  `);
}
