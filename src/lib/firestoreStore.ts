import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  OperationType,
  db,
  handleFirestoreError,
} from './firebase';

export type HwStatus = 'good' | 'warning' | 'problem' | 'no_data';
export type PackageCategory = 'compute' | 'storage' | 'connectivity' | 'bundle';
export type OrderStep = 'ordered' | 'checked' | 'approved' | 'setup' | 'active' | 'stopped' | 'released';
export type AppRole = 'admin' | 'customer';

const SAFE_ID_RE = /[^a-zA-Z0-9_-]/g;
function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(SAFE_ID_RE, '').slice(0, 64);
}

function clampStr(val: unknown, max: number, fallback = ''): string {
  const s = String(val ?? fallback).trim();
  return s.slice(0, max);
}

function pct(used: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}

export function statusFromPct(value: number | null): HwStatus {
  if (value === null || Number.isNaN(value)) return 'no_data';
  if (value >= 90) return 'problem';
  if (value >= 75) return 'warning';
  return 'good';
}

function overallServerStatus(isRunning: boolean, used: { vcpu: number; ram: number; storage: number; bw: number }, total: { vcpu: number; ram: number; storage: number; bw: number }): HwStatus {
  if (!isRunning) return 'no_data';
  const maxPct = Math.max(
    pct(used.vcpu, total.vcpu),
    pct(used.ram, total.ram),
    pct(used.storage, total.storage),
    pct(used.bw, total.bw)
  );
  return statusFromPct(maxPct);
}

export async function syncUserProfile(user: User): Promise<{ role: AppRole; displayName: string; email: string }> {
  const uid = user.uid;
  const email = user.email || '';
  const displayName = clampStr(user.displayName || email.split('@')[0] || 'User', 100, 'User');
  const isBootstrapped = Boolean(user.emailVerified && email === BOOTSTRAP_ADMIN_EMAIL);

  let isAdminUser = isBootstrapped;
  if (!isAdminUser && user.emailVerified) {
    try {
      const grantSnap = await getDoc(doc(db, 'admins', uid));
      if (grantSnap.exists()) isAdminUser = true;
    } catch {
      isAdminUser = false;
    }
  }
  const role: AppRole = isAdminUser ? 'admin' : 'customer';

  const userPath = `users/${uid}`;
  try {
    const existing = await getDoc(doc(db, 'users', uid));
    if (!existing.exists()) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName,
        role: isAdminUser ? 'admin' : 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  const privatePath = `users/${uid}/private/info`;
  try {
    const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!privSnap.exists()) {
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: clampStr(email || 'user@accts.et', 160),
        organizationName: clampStr(isAdminUser ? 'ACCTS Operations Ethiopia' : `${displayName} Organization`, 120),
        country: 'Ethiopia',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, privatePath);
  }

  return { role, displayName, email };
}

export async function isExampleDataSeeded(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'meta', 'seedState'));
    return snap.exists() && snap.data()?.seeded === true;
  } catch {
    return false;
  }
}

export async function seedExampleHardwareData(adminUid: string): Promise<{ added: number; skipped: number }> {
  const path = 'meta/seedState';
  let added = 0;
  let skipped = 0;

  async function existingIds(colPath: string): Promise<Set<string>> {
    const snap = await getDocs(query(collection(db, colPath), limit(100)));
    return new Set(snap.docs.map((d) => d.id));
  }

  try {
    const [srvIds, pkgIds, alrIds, artIds, custIds, ordIds, invIds, payIds, tktIds, asstIds] = await Promise.all([
      existingIds('servers'),
      existingIds('packages'),
      existingIds('alerts'),
      existingIds('helpArticles'),
      existingIds('customers'),
      existingIds('orders'),
      existingIds('invoices'),
      existingIds('payments'),
      existingIds('supportTickets'),
      existingIds('assistants'),
    ]);

    // 1. Ethiopian Data Center Servers (Good, Warning, Problem, No data)
    const servers = [
      { id: 'srv_addis_core_1', name: 'Addis Bole Core-01', location: 'Addis Ababa · Bole ICT Park', totalVcpu: 64, usedVcpu: 34, totalRamGb: 256, usedRamGb: 152, totalStorageGb: 8000, usedStorageGb: 4200, totalBandwidthMbps: 10000, usedBandwidthMbps: 3800, status: 'good', isRunning: true },
      { id: 'srv_addis_core_2', name: 'Addis Kazanchis Core-02', location: 'Addis Ababa · Kazanchis Hall B', totalVcpu: 64, usedVcpu: 52, totalRamGb: 256, usedRamGb: 210, totalStorageGb: 10000, usedStorageGb: 8400, totalBandwidthMbps: 10000, usedBandwidthMbps: 6200, status: 'warning', isRunning: true },
      { id: 'srv_adama_stor_1', name: 'Adama Storage-01', location: 'Adama · Oromia ICT Facility', totalVcpu: 32, usedVcpu: 29, totalRamGb: 128, usedRamGb: 98, totalStorageGb: 20000, usedStorageGb: 18400, totalBandwidthMbps: 5000, usedBandwidthMbps: 4600, status: 'problem', isRunning: true },
      { id: 'srv_hawassa_edge_1', name: 'Hawassa Edge-01', location: 'Hawassa · Sidama Industrial Park', totalVcpu: 32, usedVcpu: 12, totalRamGb: 128, usedRamGb: 48, totalStorageGb: 8000, usedStorageGb: 2400, totalBandwidthMbps: 5000, usedBandwidthMbps: 1800, status: 'good', isRunning: true },
      { id: 'srv_mekelle_node_1', name: 'Mekelle Regional-01', location: 'Mekelle · Tigray Regional Center', totalVcpu: 32, usedVcpu: 8, totalRamGb: 128, usedRamGb: 32, totalStorageGb: 6000, usedStorageGb: 1600, totalBandwidthMbps: 4000, usedBandwidthMbps: 1200, status: 'good', isRunning: true },
      { id: 'srv_bahirdar_dr_1', name: 'Bahir Dar Backup-01', location: 'Bahir Dar · Amhara Standby Site', totalVcpu: 32, usedVcpu: 0, totalRamGb: 128, usedRamGb: 0, totalStorageGb: 12000, usedStorageGb: 0, totalBandwidthMbps: 2000, usedBandwidthMbps: 0, status: 'no_data', isRunning: false },
    ];

    const packages = [
      { id: 'pkg_comp_starter', name: 'Starter Compute', category: 'compute', description: 'Ideal for small Ethiopian business websites, internal portals, and testing.', vcpu: 4, ramGb: 16, storageGb: 0, iops: 0, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 6500, overagePriceEtb: 12, overageUnit: 'per vCPU-hour', slaText: '99.5% uptime target (EAT monitored)' },
      { id: 'pkg_comp_growth', name: 'Business Compute Plus', category: 'compute', description: 'Dedicated CPU and memory for ERP systems, payroll apps, and growing teams.', vcpu: 8, ramGb: 32, storageGb: 0, iops: 0, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 12400, overagePriceEtb: 11, overageUnit: 'per vCPU-hour', slaText: '99.9% uptime target' },
      { id: 'pkg_stor_fast', name: 'Fast SSD Storage 1 TB', category: 'storage', description: 'Low-latency NVMe block storage for databases, records, and active business files.', vcpu: 0, ramGb: 0, storageGb: 1000, iops: 6000, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 4800, overagePriceEtb: 6, overageUnit: 'per extra GB/mo', slaText: '99.9% durability target' },
      { id: 'pkg_stor_archive', name: 'Bank-Grade Archive 5 TB', category: 'storage', description: 'Redundant multi-site storage tailored for financial audits, cargo logs, and medical backups.', vcpu: 0, ramGb: 0, storageGb: 5000, iops: 2500, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 14500, overagePriceEtb: 4, overageUnit: 'per extra GB/mo', slaText: '99.95% durability target' },
      { id: 'pkg_conn_500', name: 'Office Connectivity 500', category: 'connectivity', description: 'Steady fiber link connecting regional offices, portals, and branch servers.', vcpu: 0, ramGb: 0, storageGb: 0, iops: 0, bandwidthMbps: 500, dataTransferGb: 2000, priceEtb: 5200, overagePriceEtb: 2.5, overageUnit: 'per extra GB', slaText: '99.9% link target' },
      { id: 'pkg_conn_2g', name: 'Enterprise Fiber 2 Gbps', category: 'connectivity', description: 'High-capacity domestic backbone for payment gateways, telecom hubs, and national traffic.', vcpu: 0, ramGb: 0, storageGb: 0, iops: 0, bandwidthMbps: 2000, dataTransferGb: 10000, priceEtb: 16500, overagePriceEtb: 2, overageUnit: 'per extra GB', slaText: '99.95% link target' },
      { id: 'pkg_bundle_team', name: 'All-in-One Team Bundle', category: 'bundle', description: 'CPU, RAM, fast SSD storage, and 500 Mbps link bundled into one predictable ETB bill.', vcpu: 8, ramGb: 32, storageGb: 1000, iops: 4000, bandwidthMbps: 500, dataTransferGb: 3000, priceEtb: 19800, overagePriceEtb: 10, overageUnit: 'per vCPU-hour', slaText: '99.9% uptime target' },
      { id: 'pkg_bundle_ent', name: 'Sovereign Enterprise Bundle', category: 'bundle', description: 'Full production stack hosted inside Ethiopia with redundant link and priority EAT support.', vcpu: 16, ramGb: 64, storageGb: 4000, iops: 8000, bandwidthMbps: 1000, dataTransferGb: 8000, priceEtb: 44500, overagePriceEtb: 9, overageUnit: 'per vCPU-hour', slaText: '99.95% uptime target' },
    ];

    // Batch 1: servers + packages + alerts
    const b1 = writeBatch(db);
    let b1Count = 0;
    for (const s of servers) {
      if (srvIds.has(s.id)) {
        skipped++;
        continue;
      }
      b1.set(doc(db, 'servers', s.id), {
        name: s.name,
        location: s.location,
        totalVcpu: s.totalVcpu,
        usedVcpu: s.usedVcpu,
        totalRamGb: s.totalRamGb,
        usedRamGb: s.usedRamGb,
        totalStorageGb: s.totalStorageGb,
        usedStorageGb: s.usedStorageGb,
        totalBandwidthMbps: s.totalBandwidthMbps,
        usedBandwidthMbps: s.usedBandwidthMbps,
        status: s.status,
        isRunning: s.isRunning,
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b1Count++;
      added++;
    }
    for (const p of packages) {
      if (pkgIds.has(p.id)) {
        skipped++;
        continue;
      }
      const { id, ...pkgFields } = p;
      b1.set(doc(db, 'packages', id), {
        ...pkgFields,
        billingCycle: 'monthly',
        status: 'active',
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b1Count++;
      added++;
    }
    const alerts = [
      {
        id: 'alr_adama_disk',
        serverId: 'srv_adama_stor_1',
        title: 'Adama Storage-01 is almost full',
        description: 'Storage reached 92% used (1,600 GB free). Move old backups or expand disk space before approving more storage orders.',
        severity: 'problem',
      },
      {
        id: 'alr_addis2_high',
        serverId: 'srv_addis_core_2',
        title: 'Addis Kazanchis Core-02 CPU and RAM are high',
        description: 'CPU is at 81% and RAM is at 82%. Route new customer orders to Addis Bole Core-01 or Hawassa Edge-01.',
        severity: 'warning',
      },
      {
        id: 'alr_awash_overdue',
        serverId: 'srv_hawassa_edge_1',
        title: 'Awash Digital Payments invoice is overdue',
        description: 'Invoice INV-2026-0004 (ETB 18,975.00 incl. 15% VAT) is past due. Confirm CBE or Telebirr settlement before closing ticket.',
        severity: 'warning',
      },
    ];
    for (const a of alerts) {
      if (alrIds.has(a.id)) {
        skipped++;
        continue;
      }
      b1.set(doc(db, 'alerts', a.id), {
        serverId: a.serverId,
        title: a.title,
        description: a.description,
        severity: a.severity,
        resolved: false,
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b1Count++;
      added++;
    }
    if (b1Count > 0) await b1.commit();

    // Batch 2: server chart history (EAT) for all running servers
    const timeLabels = ['06:00 EAT', '08:00 EAT', '10:00 EAT', '12:00 EAT', '14:00 EAT', '16:00 EAT'];
    const b2 = writeBatch(db);
    let b2Count = 0;
    for (const s of servers.filter((x) => x.isRunning)) {
      const existingHist = await getDocs(query(collection(db, 'servers', s.id, 'history'), limit(1)));
      if (!existingHist.empty) continue;
      const baseCpu = Math.round((s.usedVcpu / s.totalVcpu) * 100);
      const baseRam = Math.round((s.usedRamGb / s.totalRamGb) * 100);
      const baseStor = Math.round((s.usedStorageGb / s.totalStorageGb) * 100);
      const baseNet = Math.round((s.usedBandwidthMbps / s.totalBandwidthMbps) * 100);
      timeLabels.forEach((label, idx) => {
        const offset = idx - 3;
        b2.set(doc(db, 'servers', s.id, 'history', `pt_${idx + 1}`), {
          label,
          cpuPct: Math.min(100, Math.max(5, baseCpu + offset * 3)),
          ramPct: Math.min(100, Math.max(5, baseRam + offset * 2)),
          storagePct: Math.min(100, Math.max(5, baseStor + Math.floor(offset / 2))),
          networkPct: Math.min(100, Math.max(5, baseNet + offset * 4)),
          createdAt: serverTimestamp(),
        });
        b2Count++;
        added++;
      });
    }
    if (b2Count > 0) await b2.commit();

    // Batch 3: customers + help articles + assistants
    const customers = [
      { id: 'cust_cbe_digital', name: 'Commercial Bank of Ethiopia Digital', country: 'Addis Ababa, Ethiopia', industry: 'Financial Services' },
      { id: 'cust_ethio_air', name: 'Ethiopian Aviation Cargo Tech', country: 'Bole, Addis Ababa, Ethiopia', industry: 'Logistics & Aviation' },
      { id: 'cust_addis_bio', name: 'Addis BioHealth Diagnostics', country: 'Kazanchis, Addis Ababa, Ethiopia', industry: 'Healthcare' },
      { id: 'cust_awash_pay', name: 'Awash Digital Payments PLC', country: 'Addis Ababa, Ethiopia', industry: 'Fintech' },
      { id: 'cust_hawassa_text', name: 'Hawassa Textile Exports', country: 'Hawassa, Sidama, Ethiopia', industry: 'Manufacturing' },
      { id: 'cust_bdu_cloud', name: 'Bahir Dar University Research Lab', country: 'Bahir Dar, Amhara, Ethiopia', industry: 'Education & Research' },
    ];
    const articles = [
      {
        id: 'art_packages',
        title: 'Resource Packages & Uptime Targets',
        category: 'Packages',
        visibility: 'public',
        sourceRef: 'ACCTS Help Center · Ethiopia',
        content: 'ACCTS offers four simple hardware plans hosted inside Ethiopia: Compute (vCPU and RAM), Storage (GB and IOPS), Connectivity (Mbps fiber link and monthly transfer), and Bundles (all four together in one monthly price). Every order checks real free space before approval so capacity is never oversold.',
      },
      {
        id: 'art_billing',
        title: 'Billing in Ethiopian Birr (ETB) & 15% VAT',
        category: 'Billing',
        visibility: 'public',
        sourceRef: 'ACCTS Finance Desk · Addis Ababa',
        content: 'All invoices are issued in Ethiopian Birr (ETB) with 15% Value Added Tax (VAT) shown clearly on each printable receipt. Orders follow five clear steps—Ordered, Checked, Approved, Set up, and Active—before monthly billing begins.',
      },
      {
        id: 'art_payments',
        title: 'Paying via CBE, Telebirr Business, Awash & Dashen',
        category: 'Billing',
        visibility: 'public',
        sourceRef: 'ACCTS Finance Desk · Addis Ababa',
        content: 'Accepted payment methods in Ethiopia include Commercial Bank of Ethiopia (CBE) Bank Transfer, Telebirr Business, Awash Bank / Dashen Bank transfers, and Corporate Cards. Include your invoice number (for example INV-2026-0003) as the transfer reference so our billing team can mark it paid quickly.',
      },
      {
        id: 'art_eat_hours',
        title: 'Support Hours (EAT) & Ethiopian Data Centers',
        category: 'Support',
        visibility: 'public',
        sourceRef: 'ACCTS Operations · EAT (UTC+3)',
        content: 'Standard customer support runs Monday to Saturday, 08:00–18:00 East Africa Time (EAT / UTC+3). Critical server outages are handled 24/7 across Bole ICT Park, Kazanchis Hall B, Adama Oromia ICT Facility, Hawassa Industrial Park, Mekelle Regional Center, and Bahir Dar Standby Site.',
      },
      {
        id: 'art_ops_runbook',
        title: 'Admin Capacity & Failover Runbook',
        category: 'Operations',
        visibility: 'internal',
        sourceRef: 'Internal SOP · ACCTS NOC',
        content: 'When a server reaches Warning (75%+) route new orders to Addis Bole Core-01 or Hawassa Edge-01. At Problem (90%+) pause new storage allocations on Adama Storage-01, archive inactive snapshots, and verify Bahir Dar Backup-01 standby readiness before performing maintenance.',
      },
    ];
    const assistants = [
      { key: 'orchestrator', name: 'Task Coordinator', focus: 'Coordination', whatItDoes: 'Receives requests, picks the right helper assistant, and brings answers together.', lastSummary: 'Coordinating 6 Ethiopian data center sites and 6 active/pending orders.' },
      { key: 'hardware_orchestration', name: 'Server Resource Helper', focus: 'CPU, RAM, Storage & Network', whatItDoes: 'Checks CPU, RAM, storage, and network health and flags servers that need attention.', lastSummary: '5 of 6 servers running. Problem flagged on Adama Storage-01 (92% storage).' },
      { key: 'business_intelligence', name: 'Business Reports Helper', focus: 'Reports & Revenue (ETB)', whatItDoes: 'Summarizes revenue in ETB (incl. 15% VAT), orders, and business trends in plain language.', lastSummary: 'ETB 88,205 collected; ETB 35,650 due across 5 Ethiopian invoices.' },
      { key: 'customer_intelligence', name: 'Customer Care Helper', focus: 'Customer Health', whatItDoes: 'Spots organizations that may need follow-up or account assistance.', lastSummary: '6 Ethiopian organizations tracked; 2 have open ETB balances.' },
      { key: 'commercial_optimization', name: 'Package Pricing Helper', focus: 'Pricing & Demand', whatItDoes: 'Reviews package pricing and demand to suggest fair ETB plans.', lastSummary: '8 active plans covering Compute, Storage, Connectivity, and Bundles.' },
      { key: 'ai_infrastructure', name: 'Backup Compute Monitor', focus: 'Standby & Expansion', whatItDoes: 'Tracks standby and regional recovery nodes separately from active production hosts.', lastSummary: '1 standby recovery host (Bahir Dar Backup-01) ready for activation.' },
      { key: 'security_fraud', name: 'Account Safety Helper', focus: 'Safety & Access', whatItDoes: 'Watches for unusual sign-ins, suspicious activity, and policy issues.', lastSummary: 'Google Sign-In verification and Firestore role rules active.' },
      { key: 'customer_support_rag', name: 'Help Desk Chat Helper', focus: 'Help Articles & Chat', whatItDoes: 'Answers questions directly from ACCTS help articles.', lastSummary: '5 Ethiopian-standard guides indexed; 2 open/urgent tickets awaiting closure.' },
    ];

    const b3 = writeBatch(db);
    let b3Count = 0;
    for (const c of customers) {
      if (custIds.has(c.id)) {
        skipped++;
        continue;
      }
      b3.set(doc(db, 'customers', c.id), {
        ownerUid: adminUid,
        name: c.name,
        country: c.country,
        industry: c.industry,
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b3Count++;
      added++;
    }
    for (const a of articles) {
      if (artIds.has(a.id)) {
        skipped++;
        continue;
      }
      b3.set(doc(db, 'helpArticles', a.id), {
        title: a.title,
        category: a.category,
        visibility: a.visibility,
        sourceRef: a.sourceRef,
        content: a.content,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b3Count++;
      added++;
    }
    for (const a of assistants) {
      if (asstIds.has(a.key)) {
        skipped++;
        continue;
      }
      b3.set(doc(db, 'assistants', a.key), {
        name: a.name,
        focus: a.focus,
        whatItDoes: a.whatItDoes,
        isRunning: true,
        lastSummary: a.lastSummary,
        updatedAt: serverTimestamp(),
      });
      b3Count++;
      added++;
    }
    if (b3Count > 0) await b3.commit();

    // Batch 4: orders (all 5 workflow steps represented!) + invoices + tickets
    const orders = [
      { id: 'ord_eth_1001', orderNumber: 'ORD-2026-1001', customerName: 'Commercial Bank of Ethiopia Digital', packageId: 'pkg_bundle_ent', packageName: 'Sovereign Enterprise Bundle', packageCategory: 'bundle', serverId: 'srv_addis_core_1', serverName: 'Addis Bole Core-01', step: 'active', status: 'good', vcpuAllocated: 16, ramGbAllocated: 64, storageGbAllocated: 4000, bandwidthMbpsAllocated: 1000, priceEtb: 44500, capacityCheckNote: 'Capacity verified on Addis Bole Core-01 (Bole ICT Park).', rollbackNote: '' },
      { id: 'ord_eth_1002', orderNumber: 'ORD-2026-1002', customerName: 'Addis BioHealth Diagnostics', packageId: 'pkg_bundle_team', packageName: 'All-in-One Team Bundle', packageCategory: 'bundle', serverId: 'srv_addis_core_2', serverName: 'Addis Kazanchis Core-02', step: 'active', status: 'good', vcpuAllocated: 8, ramGbAllocated: 32, storageGbAllocated: 1000, bandwidthMbpsAllocated: 500, priceEtb: 19800, capacityCheckNote: 'Active at Kazanchis Hall B.', rollbackNote: '' },
      { id: 'ord_eth_1003', orderNumber: 'ORD-2026-1003', customerName: 'Ethiopian Aviation Cargo Tech', packageId: 'pkg_stor_archive', packageName: 'Bank-Grade Archive 5 TB', packageCategory: 'storage', serverId: 'srv_adama_stor_1', serverName: 'Adama Storage-01', step: 'setup', status: 'warning', vcpuAllocated: 0, ramGbAllocated: 0, storageGbAllocated: 5000, bandwidthMbpsAllocated: 0, priceEtb: 14500, capacityCheckNote: 'Reserved on Adama Storage-01; completing final volume verification.', rollbackNote: '' },
      { id: 'ord_eth_1004', orderNumber: 'ORD-2026-1004', customerName: 'Awash Digital Payments PLC', packageId: 'pkg_conn_2g', packageName: 'Enterprise Fiber 2 Gbps', packageCategory: 'connectivity', serverId: 'srv_hawassa_edge_1', serverName: 'Hawassa Edge-01', step: 'approved', status: 'good', vcpuAllocated: 0, ramGbAllocated: 0, storageGbAllocated: 0, bandwidthMbpsAllocated: 2000, priceEtb: 16500, capacityCheckNote: 'Approved for Hawassa Edge-01 uplink allocation.', rollbackNote: '' },
      { id: 'ord_eth_1005', orderNumber: 'ORD-2026-1005', customerName: 'Hawassa Textile Exports', packageId: 'pkg_comp_growth', packageName: 'Business Compute Plus', packageCategory: 'compute', serverId: 'srv_mekelle_node_1', serverName: 'Mekelle Regional-01', step: 'checked', status: 'good', vcpuAllocated: 8, ramGbAllocated: 32, storageGbAllocated: 0, bandwidthMbpsAllocated: 0, priceEtb: 12400, capacityCheckNote: 'Space confirmed on Mekelle Regional-01; awaiting admin approval.', rollbackNote: '' },
      { id: 'ord_eth_1006', orderNumber: 'ORD-2026-1006', customerName: 'Bahir Dar University Research Lab', packageId: 'pkg_comp_starter', packageName: 'Starter Compute', packageCategory: 'compute', serverId: '', serverName: '', step: 'ordered', status: 'good', vcpuAllocated: 4, ramGbAllocated: 16, storageGbAllocated: 0, bandwidthMbpsAllocated: 0, priceEtb: 6500, capacityCheckNote: '', rollbackNote: '' },
    ];
    const invoices = [
      { id: 'inv_eth_0001', invoiceNumber: 'INV-2026-0001', orderId: 'ord_eth_1001', customerName: 'Commercial Bank of Ethiopia Digital', description: 'Sovereign Enterprise Bundle (ORD-2026-1001)', subtotalEtb: 44500, vatEtb: 6675, totalEtb: 51175, paidEtb: 51175, status: 'paid' },
      { id: 'inv_eth_0002', invoiceNumber: 'INV-2026-0002', orderId: 'ord_eth_1002', customerName: 'Addis BioHealth Diagnostics', description: 'All-in-One Team Bundle (ORD-2026-1002)', subtotalEtb: 19800, vatEtb: 2970, totalEtb: 22770, paidEtb: 22770, status: 'paid' },
      { id: 'inv_eth_0003', invoiceNumber: 'INV-2026-0003', orderId: 'ord_eth_1003', customerName: 'Ethiopian Aviation Cargo Tech', description: 'Bank-Grade Archive 5 TB (ORD-2026-1003)', subtotalEtb: 14500, vatEtb: 2175, totalEtb: 16675, paidEtb: 0, status: 'issued' },
      { id: 'inv_eth_0004', invoiceNumber: 'INV-2026-0004', orderId: 'ord_eth_1004', customerName: 'Awash Digital Payments PLC', description: 'Enterprise Fiber 2 Gbps (ORD-2026-1004)', subtotalEtb: 16500, vatEtb: 2475, totalEtb: 18975, paidEtb: 0, status: 'overdue' },
      { id: 'inv_eth_0005', invoiceNumber: 'INV-2026-0005', orderId: 'ord_eth_1005', customerName: 'Hawassa Textile Exports', description: 'Business Compute Plus (ORD-2026-1005)', subtotalEtb: 12400, vatEtb: 1860, totalEtb: 14260, paidEtb: 14260, status: 'paid' },
    ];
    const tickets = [
      { id: 'tkt_eth_01', customerName: 'Ethiopian Aviation Cargo Tech', subject: 'Confirm extra 2 TB disk allocation on Adama Storage-01', category: 'Storage', priority: 'high', status: 'in_progress', description: 'We need confirmation that the cargo archive expansion will keep 99.95% durability before month-end close.' },
      { id: 'tkt_eth_02', customerName: 'Awash Digital Payments PLC', subject: 'Payment receipt check for INV-2026-0004 (ETB 18,975)', category: 'Billing', priority: 'urgent', status: 'escalated', description: 'Our finance office sent a Telebirr Business settlement inquiry. Please confirm invoice status and send updated receipt.' },
      { id: 'tkt_eth_03', customerName: 'Addis BioHealth Diagnostics', subject: 'Fiber latency check between Kazanchis and Bole', category: 'Connectivity', priority: 'low', status: 'resolved', description: 'Verified round-trip latency below 4 ms between Addis Kazanchis Core-02 and Addis Bole Core-01.' },
    ];

    const b4 = writeBatch(db);
    let b4Count = 0;
    const newlyCreatedOrders: typeof orders = [];
    for (const o of orders) {
      if (ordIds.has(o.id)) {
        skipped++;
        continue;
      }
      b4.set(doc(db, 'orders', o.id), {
        orderNumber: o.orderNumber,
        ownerUid: adminUid,
        customerName: o.customerName,
        packageId: o.packageId,
        packageName: o.packageName,
        packageCategory: o.packageCategory,
        serverId: o.serverId,
        serverName: o.serverName,
        step: o.step,
        status: o.status,
        vcpuAllocated: o.vcpuAllocated,
        ramGbAllocated: o.ramGbAllocated,
        storageGbAllocated: o.storageGbAllocated,
        bandwidthMbpsAllocated: o.bandwidthMbpsAllocated,
        priceEtb: o.priceEtb,
        capacityCheckNote: o.capacityCheckNote,
        rollbackNote: o.rollbackNote,
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      newlyCreatedOrders.push(o);
      b4Count++;
      added++;
    }
    for (const i of invoices) {
      if (invIds.has(i.id)) {
        skipped++;
        continue;
      }
      b4.set(doc(db, 'invoices', i.id), {
        invoiceNumber: i.invoiceNumber,
        orderId: i.orderId,
        ownerUid: adminUid,
        customerName: i.customerName,
        description: i.description,
        currency: 'ETB',
        subtotalEtb: i.subtotalEtb,
        vatEtb: i.vatEtb,
        totalEtb: i.totalEtb,
        paidEtb: i.paidEtb,
        status: i.status,
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b4Count++;
      added++;
    }
    for (const t of tickets) {
      if (tktIds.has(t.id)) {
        skipped++;
        continue;
      }
      b4.set(doc(db, 'supportTickets', t.id), {
        ownerUid: adminUid,
        customerName: t.customerName,
        subject: t.subject,
        category: t.category,
        priority: t.priority,
        status: t.status,
        description: t.description,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      b4Count++;
      added++;
    }
    if (b4Count > 0) await b4.commit();

    // Batch 5: append-only payments & order audit events (must run AFTER orders/invoices exist)
    const payments = [
      { id: 'pay_eth_0001', invoiceId: 'inv_eth_0001', invoiceNumber: 'INV-2026-0001', customerName: 'Commercial Bank of Ethiopia Digital', amountEtb: 51175, method: 'Bank Transfer (CBE)', referenceCode: 'CBE-FT26018842', status: 'good' },
      { id: 'pay_eth_0002', invoiceId: 'inv_eth_0002', invoiceNumber: 'INV-2026-0002', customerName: 'Addis BioHealth Diagnostics', amountEtb: 22770, method: 'Telebirr Business', referenceCode: 'TLB-88924103', status: 'good' },
      { id: 'pay_eth_0003', invoiceId: 'inv_eth_0005', invoiceNumber: 'INV-2026-0005', customerName: 'Hawassa Textile Exports', amountEtb: 14260, method: 'Bank Transfer (Awash / Dashen)', referenceCode: 'AWB-44102917', status: 'good' },
    ];

    const b5 = writeBatch(db);
    let b5Count = 0;
    for (const p of payments) {
      if (payIds.has(p.id)) {
        skipped++;
        continue;
      }
      b5.set(doc(db, 'payments', p.id), {
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoiceNumber,
        ownerUid: adminUid,
        customerName: p.customerName,
        amountEtb: p.amountEtb,
        method: p.method,
        referenceCode: p.referenceCode,
        status: p.status,
        createdAt: serverTimestamp(),
      });
      b5Count++;
      added++;
    }
    for (const o of newlyCreatedOrders) {
      b5.set(doc(db, 'orders', o.id, 'events', `ev_${o.id}`), {
        action: 'example_seeded',
        fromStep: '',
        toStep: o.step,
        actorUid: adminUid,
        note: `Ethiopian example order loaded at step ${o.step}.`,
        createdAt: serverTimestamp(),
      });
      b5Count++;
      added++;
    }
    b5.set(doc(db, 'meta', 'seedState'), {
      seeded: true,
      seededByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
    if (b5Count > 0 || !srvIds.has('srv_addis_core_1')) {
      await b5.commit();
    } else {
      await setDoc(doc(db, 'meta', 'seedState'), {
        seeded: true,
        seededByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
    }

    return { added, skipped };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listServers() {
  const path = 'servers';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => {
      const s = d.data();
      const running = Boolean(s.isRunning);
      return {
        id: d.id,
        ...s,
        freeVcpu: Math.max(0, Number(s.totalVcpu || 0) - Number(s.usedVcpu || 0)),
        freeRamGb: Math.max(0, Number(s.totalRamGb || 0) - Number(s.usedRamGb || 0)),
        freeStorageGb: Math.max(0, Number(s.totalStorageGb || 0) - Number(s.usedStorageGb || 0)),
        freeBandwidthMbps: Math.max(0, Number(s.totalBandwidthMbps || 0) - Number(s.usedBandwidthMbps || 0)),
        cpuPct: running ? pct(Number(s.usedVcpu || 0), Number(s.totalVcpu || 1)) : null,
        ramPct: running ? pct(Number(s.usedRamGb || 0), Number(s.totalRamGb || 1)) : null,
        storagePct: running ? pct(Number(s.usedStorageGb || 0), Number(s.totalStorageGb || 1)) : null,
        networkPct: running ? pct(Number(s.usedBandwidthMbps || 0), Number(s.totalBandwidthMbps || 1)) : null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getServerDetail(serverId: string) {
  const path = `servers/${serverId}`;
  try {
    const snap = await getDoc(doc(db, 'servers', serverId));
    if (!snap.exists()) throw new Error('We could not find that server.');
    const s = snap.data();
    const running = Boolean(s.isRunning);
    const histSnap = await getDocs(query(collection(db, 'servers', serverId, 'history'), limit(24)));
    const ordersSnap = await getDocs(query(collection(db, 'orders'), where('serverId', '==', serverId), limit(30)));
    return {
      server: {
        id: snap.id,
        ...s,
        freeVcpu: Math.max(0, Number(s.totalVcpu || 0) - Number(s.usedVcpu || 0)),
        freeRamGb: Math.max(0, Number(s.totalRamGb || 0) - Number(s.usedRamGb || 0)),
        freeStorageGb: Math.max(0, Number(s.totalStorageGb || 0) - Number(s.usedStorageGb || 0)),
        freeBandwidthMbps: Math.max(0, Number(s.totalBandwidthMbps || 0) - Number(s.usedBandwidthMbps || 0)),
        cpuPct: running ? pct(Number(s.usedVcpu || 0), Number(s.totalVcpu || 1)) : null,
        ramPct: running ? pct(Number(s.usedRamGb || 0), Number(s.totalRamGb || 1)) : null,
        storagePct: running ? pct(Number(s.usedStorageGb || 0), Number(s.totalStorageGb || 1)) : null,
        networkPct: running ? pct(Number(s.usedBandwidthMbps || 0), Number(s.totalBandwidthMbps || 1)) : null,
      },
      history: histSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      orders: ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o: any) => o.step !== 'released'),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createServer(input: {
  name: string;
  location: string;
  totalVcpu: number;
  totalRamGb: number;
  totalStorageGb: number;
  totalBandwidthMbps: number;
}) {
  const id = makeId('srv');
  const path = `servers/${id}`;
  try {
    await setDoc(doc(db, 'servers', id), {
      name: clampStr(input.name, 80),
      location: clampStr(input.location, 120),
      totalVcpu: Math.max(1, Math.round(input.totalVcpu)),
      usedVcpu: 0,
      totalRamGb: Math.max(1, Math.round(input.totalRamGb)),
      usedRamGb: 0,
      totalStorageGb: Math.max(1, Math.round(input.totalStorageGb)),
      usedStorageGb: 0,
      totalBandwidthMbps: Math.max(1, Math.round(input.totalBandwidthMbps)),
      usedBandwidthMbps: 0,
      status: 'good',
      isRunning: true,
      isExample: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleServerRunning(serverId: string, run: boolean) {
  const path = `servers/${serverId}`;
  try {
    const snap = await getDoc(doc(db, 'servers', serverId));
    if (!snap.exists()) throw new Error('Server not found.');
    const s = snap.data();
    const status = overallServerStatus(
      run,
      { vcpu: Number(s.usedVcpu), ram: Number(s.usedRamGb), storage: Number(s.usedStorageGb), bw: Number(s.usedBandwidthMbps) },
      { vcpu: Number(s.totalVcpu), ram: Number(s.totalRamGb), storage: Number(s.totalStorageGb), bw: Number(s.totalBandwidthMbps) }
    );
    await updateDoc(doc(db, 'servers', serverId), {
      isRunning: run,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteServer(serverId: string) {
  const path = `servers/${serverId}`;
  try {
    const activeOrders = await getDocs(query(collection(db, 'orders'), where('serverId', '==', serverId), limit(5)));
    const blocking = activeOrders.docs.filter((d) => d.data().step !== 'released');
    if (blocking.length > 0) {
      throw new Error(`Cannot delete this server while ${blocking.length} order(s) still use it. Release those orders first.`);
    }
    await deleteDoc(doc(db, 'servers', serverId));
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Cannot delete')) throw err;
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listAlerts() {
  const path = 'alerts';
  try {
    const snap = await getDocs(query(collection(db, path), where('resolved', '==', false), limit(20)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function resolveAlert(alertId: string) {
  const path = `alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'alerts', alertId), { resolved: true, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listPackages(role: AppRole) {
  const path = 'packages';
  try {
    const q =
      role === 'admin'
        ? query(collection(db, path), limit(50))
        : query(collection(db, path), where('status', '==', 'active'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((p) => p.status !== 'archived');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertPackage(input: any, packageId?: string) {
  const id = packageId || makeId('pkg');
  const path = `packages/${id}`;
  try {
    if (packageId) {
      await updateDoc(doc(db, 'packages', id), {
        name: clampStr(input.name, 100),
        category: input.category,
        description: clampStr(input.description, 400),
        vcpu: Math.max(0, Math.round(Number(input.vcpu || 0))),
        ramGb: Math.max(0, Math.round(Number(input.ramGb || 0))),
        storageGb: Math.max(0, Math.round(Number(input.storageGb || 0))),
        iops: Math.max(0, Math.round(Number(input.iops || 0))),
        bandwidthMbps: Math.max(0, Math.round(Number(input.bandwidthMbps || 0))),
        dataTransferGb: Math.max(0, Math.round(Number(input.dataTransferGb || 0))),
        billingCycle: input.billingCycle || 'monthly',
        priceEtb: Math.max(0, Number(input.priceEtb || 0)),
        overagePriceEtb: Math.max(0, Number(input.overagePriceEtb || 0)),
        overageUnit: clampStr(input.overageUnit || '', 60),
        slaText: clampStr(input.slaText || '99.9% uptime target', 120),
        status: input.status || 'active',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'packages', id), {
        name: clampStr(input.name, 100),
        category: input.category,
        description: clampStr(input.description, 400),
        vcpu: Math.max(0, Math.round(Number(input.vcpu || 0))),
        ramGb: Math.max(0, Math.round(Number(input.ramGb || 0))),
        storageGb: Math.max(0, Math.round(Number(input.storageGb || 0))),
        iops: Math.max(0, Math.round(Number(input.iops || 0))),
        bandwidthMbps: Math.max(0, Math.round(Number(input.bandwidthMbps || 0))),
        dataTransferGb: Math.max(0, Math.round(Number(input.dataTransferGb || 0))),
        billingCycle: input.billingCycle || 'monthly',
        priceEtb: Math.max(0, Number(input.priceEtb || 0)),
        overagePriceEtb: Math.max(0, Number(input.overagePriceEtb || 0)),
        overageUnit: clampStr(input.overageUnit || '', 60),
        slaText: clampStr(input.slaText || '99.9% uptime target', 120),
        status: 'active',
        isExample: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, packageId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deletePackage(packageId: string): Promise<{ archived: boolean }> {
  const path = `packages/${packageId}`;
  try {
    const refs = await getDocs(query(collection(db, 'orders'), where('packageId', '==', packageId), limit(1)));
    if (!refs.empty) {
      await updateDoc(doc(db, 'packages', packageId), { status: 'archived', updatedAt: serverTimestamp() });
      return { archived: true };
    }
    await deleteDoc(doc(db, 'packages', packageId));
    return { archived: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listOrders(uid: string, role: AppRole) {
  const path = 'orders';
  try {
    const q =
      role === 'admin'
        ? query(collection(db, path), limit(50))
        : query(collection(db, path), where('ownerUid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOrder(uid: string, customerName: string, pkg: any) {
  const id = makeId('ord');
  const orderNumber = `ORD-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const path = `orders/${id}`;
  try {
    await setDoc(doc(db, 'orders', id), {
      orderNumber,
      ownerUid: uid,
      customerName: clampStr(customerName || 'ACCTS Customer', 120),
      packageId: pkg.id,
      packageName: clampStr(pkg.name, 100),
      packageCategory: pkg.category,
      serverId: '',
      serverName: '',
      step: 'ordered',
      status: 'good',
      vcpuAllocated: Number(pkg.vcpu || 0),
      ramGbAllocated: Number(pkg.ramGb || 0),
      storageGbAllocated: Number(pkg.storageGb || 0),
      bandwidthMbpsAllocated: Number(pkg.bandwidthMbps || 0),
      priceEtb: Number(pkg.priceEtb || 0),
      capacityCheckNote: '',
      rollbackNote: '',
      isExample: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'orders', id, 'events', makeId('oev')), {
      action: 'order_created',
      fromStep: '',
      toStep: 'ordered',
      actorUid: uid,
      note: clampStr(`Order placed for ${pkg.name}.`, 300),
      createdAt: serverTimestamp(),
    });
    return { id, orderNumber };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function serverFits(s: any, need: { vcpu: number; ram: number; storage: number; bw: number }): string | null {
  if (!s.isRunning) return `${s.name} is stopped. Start it first or pick another server.`;
  const fv = Number(s.totalVcpu) - Number(s.usedVcpu);
  const fr = Number(s.totalRamGb) - Number(s.usedRamGb);
  const fs = Number(s.totalStorageGb) - Number(s.usedStorageGb);
  const fb = Number(s.totalBandwidthMbps) - Number(s.usedBandwidthMbps);
  const miss: string[] = [];
  if (need.vcpu > fv) miss.push(`${need.vcpu} vCPU (${Math.max(0, fv)} free)`);
  if (need.ram > fr) miss.push(`${need.ram} GB RAM (${Math.max(0, fr)} free)`);
  if (need.storage > fs) miss.push(`${need.storage} GB storage (${Math.max(0, fs)} free)`);
  if (need.bw > fb) miss.push(`${need.bw} Mbps network (${Math.max(0, fb)} free)`);
  return miss.length > 0 ? `Not enough free capacity on ${s.name}: needs ${miss.join(', ')}.` : null;
}

export async function advanceOrder(orderId: string, adminUid: string) {
  const path = `orders/${orderId}`;
  try {
    const serversSnap = await getDocs(query(collection(db, 'servers'), limit(50)));
    const servers = serversSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

    await runTransaction(db, async (tx) => {
      const ordRef = doc(db, 'orders', orderId);
      const ordSnap = await tx.get(ordRef);
      if (!ordSnap.exists()) throw new Error('Order not found.');
      const o = ordSnap.data();
      const step = o.step as OrderStep;
      const need = {
        vcpu: Number(o.vcpuAllocated || 0),
        ram: Number(o.ramGbAllocated || 0),
        storage: Number(o.storageGbAllocated || 0),
        bw: Number(o.bandwidthMbpsAllocated || 0),
      };

      let nextStep: OrderStep = 'checked';
      if (step === 'ordered') {
        const chosen = servers.find((s) => serverFits(s, need) === null);
        if (!chosen) {
          throw new Error('No running server has enough free CPU, RAM, storage, and network for this order right now.');
        }
        nextStep = 'checked';
        tx.update(ordRef, {
          step: 'checked',
          status: 'good',
          serverId: chosen.id,
          serverName: chosen.name,
          capacityCheckNote: clampStr(`Capacity confirmed on ${chosen.name}.`, 240),
          updatedAt: serverTimestamp(),
        });
      } else if (step === 'checked') {
        nextStep = 'approved';
        tx.update(ordRef, {
          step: 'approved',
          status: 'good',
          serverId: o.serverId,
          serverName: o.serverName,
          capacityCheckNote: o.capacityCheckNote || 'Approved by administrator.',
          updatedAt: serverTimestamp(),
        });
      } else if (step === 'approved') {
        if (!o.serverId) throw new Error('Check capacity first to assign a server.');
        const srvRef = doc(db, 'servers', o.serverId);
        const srvSnap = await tx.get(srvRef);
        if (!srvSnap.exists()) throw new Error('Assigned server no longer exists.');
        const s = srvSnap.data();
        const problem = serverFits(s, need);
        if (problem) throw new Error(problem);
        const nextUsed = {
          vcpu: Number(s.usedVcpu) + need.vcpu,
          ram: Number(s.usedRamGb) + need.ram,
          storage: Number(s.usedStorageGb) + need.storage,
          bw: Number(s.usedBandwidthMbps) + need.bw,
        };
        tx.update(srvRef, {
          usedVcpu: nextUsed.vcpu,
          usedRamGb: nextUsed.ram,
          usedStorageGb: nextUsed.storage,
          usedBandwidthMbps: nextUsed.bw,
          status: overallServerStatus(Boolean(s.isRunning), nextUsed, {
            vcpu: Number(s.totalVcpu),
            ram: Number(s.totalRamGb),
            storage: Number(s.totalStorageGb),
            bw: Number(s.totalBandwidthMbps),
          }),
          updatedAt: serverTimestamp(),
        });
        nextStep = 'setup';
        tx.update(ordRef, {
          step: 'setup',
          status: 'good',
          serverId: o.serverId,
          serverName: o.serverName,
          capacityCheckNote: o.capacityCheckNote || '',
          updatedAt: serverTimestamp(),
        });
      } else if (step === 'setup') {
        nextStep = 'active';
        tx.update(ordRef, {
          step: 'active',
          status: 'good',
          serverId: o.serverId,
          serverName: o.serverName,
          capacityCheckNote: o.capacityCheckNote || '',
          updatedAt: serverTimestamp(),
        });
      } else {
        throw new Error('This order cannot advance further.');
      }

      tx.set(doc(db, 'orders', orderId, 'events', makeId('oev')), {
        action: `step_${nextStep}`,
        fromStep: step,
        toStep: nextStep,
        actorUid: adminUid,
        note: clampStr(`Moved order from ${step} to ${nextStep}.`, 300),
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && /Not enough free capacity|No running server|Check capacity|cannot advance/.test(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function stopOrder(orderId: string, adminUid: string) {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      step: 'stopped',
      status: 'warning',
      rollbackNote: 'Stopped by administrator. Space remains reserved until released.',
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'orders', orderId, 'events', makeId('oev')), {
      action: 'order_stopped',
      fromStep: 'active',
      toStep: 'stopped',
      actorUid: adminUid,
      note: 'Order paused.',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function restartOrder(orderId: string, adminUid: string) {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      step: 'active',
      status: 'good',
      rollbackNote: 'Restarted by administrator.',
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'orders', orderId, 'events', makeId('oev')), {
      action: 'order_restarted',
      fromStep: 'stopped',
      toStep: 'active',
      actorUid: adminUid,
      note: 'Order restarted.',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function releaseOrder(orderId: string, adminUid: string) {
  const path = `orders/${orderId}`;
  try {
    await runTransaction(db, async (tx) => {
      const ordRef = doc(db, 'orders', orderId);
      const ordSnap = await tx.get(ordRef);
      if (!ordSnap.exists()) throw new Error('Order not found.');
      const o = ordSnap.data();
      const reserved = ['setup', 'active', 'stopped'].includes(o.step);
      if (reserved && o.serverId) {
        const srvRef = doc(db, 'servers', o.serverId);
        const srvSnap = await tx.get(srvRef);
        if (srvSnap.exists()) {
          const s = srvSnap.data();
          const nextUsed = {
            vcpu: Math.max(0, Number(s.usedVcpu) - Number(o.vcpuAllocated || 0)),
            ram: Math.max(0, Number(s.usedRamGb) - Number(o.ramGbAllocated || 0)),
            storage: Math.max(0, Number(s.usedStorageGb) - Number(o.storageGbAllocated || 0)),
            bw: Math.max(0, Number(s.usedBandwidthMbps) - Number(o.bandwidthMbpsAllocated || 0)),
          };
          tx.update(srvRef, {
            usedVcpu: nextUsed.vcpu,
            usedRamGb: nextUsed.ram,
            usedStorageGb: nextUsed.storage,
            usedBandwidthMbps: nextUsed.bw,
            status: overallServerStatus(Boolean(s.isRunning), nextUsed, {
              vcpu: Number(s.totalVcpu),
              ram: Number(s.totalRamGb),
              storage: Number(s.totalStorageGb),
              bw: Number(s.totalBandwidthMbps),
            }),
            updatedAt: serverTimestamp(),
          });
        }
      }
      const note = 'Released and capacity returned to server pool.';
      tx.update(ordRef, {
        step: 'released',
        status: 'no_data',
        rollbackNote: note,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'orders', orderId, 'events', makeId('oev')), {
        action: 'order_released',
        fromStep: String(o.step || ''),
        toStep: 'released',
        actorUid: adminUid,
        note,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function resizeOrder(orderId: string, adminUid: string, nextPkg: any) {
  const path = `orders/${orderId}`;
  try {
    await runTransaction(db, async (tx) => {
      const ordRef = doc(db, 'orders', orderId);
      const ordSnap = await tx.get(ordRef);
      if (!ordSnap.exists()) throw new Error('Order not found.');
      const o = ordSnap.data();
      if (o.step === 'released') throw new Error('Cannot resize a released order.');

      const next = {
        vcpu: Number(nextPkg.vcpu || 0),
        ram: Number(nextPkg.ramGb || 0),
        storage: Number(nextPkg.storageGb || 0),
        bw: Number(nextPkg.bandwidthMbps || 0),
      };
      const reserved = ['setup', 'active', 'stopped'].includes(o.step);
      if (reserved && o.serverId) {
        const srvRef = doc(db, 'servers', o.serverId);
        const srvSnap = await tx.get(srvRef);
        if (!srvSnap.exists()) throw new Error('Assigned server no longer exists.');
        const s = srvSnap.data();
        const deltaVcpu = next.vcpu - Number(o.vcpuAllocated || 0);
        const deltaRam = next.ram - Number(o.ramGbAllocated || 0);
        const deltaStorage = next.storage - Number(o.storageGbAllocated || 0);
        const deltaBw = next.bw - Number(o.bandwidthMbpsAllocated || 0);

        const nextUsed = {
          vcpu: Math.max(0, Number(s.usedVcpu) + deltaVcpu),
          ram: Math.max(0, Number(s.usedRamGb) + deltaRam),
          storage: Math.max(0, Number(s.usedStorageGb) + deltaStorage),
          bw: Math.max(0, Number(s.usedBandwidthMbps) + deltaBw),
        };
        const miss: string[] = [];
        if (nextUsed.vcpu > Number(s.totalVcpu)) miss.push(`${nextUsed.vcpu - Number(s.totalVcpu)} more vCPU`);
        if (nextUsed.ram > Number(s.totalRamGb)) miss.push(`${nextUsed.ram - Number(s.totalRamGb)} more GB RAM`);
        if (nextUsed.storage > Number(s.totalStorageGb)) miss.push(`${nextUsed.storage - Number(s.totalStorageGb)} more GB storage`);
        if (nextUsed.bw > Number(s.totalBandwidthMbps)) miss.push(`${nextUsed.bw - Number(s.totalBandwidthMbps)} more Mbps network`);
        if (miss.length > 0) {
          throw new Error(`Not enough free capacity on ${s.name} to resize: needs ${miss.join(', ')}.`);
        }
        tx.update(srvRef, {
          usedVcpu: nextUsed.vcpu,
          usedRamGb: nextUsed.ram,
          usedStorageGb: nextUsed.storage,
          usedBandwidthMbps: nextUsed.bw,
          status: overallServerStatus(Boolean(s.isRunning), nextUsed, {
            vcpu: Number(s.totalVcpu),
            ram: Number(s.totalRamGb),
            storage: Number(s.totalStorageGb),
            bw: Number(s.totalBandwidthMbps),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      const note = clampStr(`Resized from ${o.packageName} to ${nextPkg.name}.`, 240);
      tx.update(ordRef, {
        packageId: nextPkg.id,
        packageName: clampStr(nextPkg.name, 100),
        packageCategory: nextPkg.category,
        vcpuAllocated: next.vcpu,
        ramGbAllocated: next.ram,
        storageGbAllocated: next.storage,
        bandwidthMbpsAllocated: next.bw,
        priceEtb: Number(nextPkg.priceEtb || 0),
        rollbackNote: note,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'orders', orderId, 'events', makeId('oev')), {
        action: 'order_resized',
        fromStep: String(o.step || ''),
        toStep: String(o.step || ''),
        actorUid: adminUid,
        note,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && /Not enough free capacity|Cannot resize|Order not found|no longer exists/.test(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function billOrder(order: any) {
  const id = makeId('inv');
  const invoiceNumber = `INV-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const subtotalEtb = Number(order.priceEtb || 0);
  const vatEtb = Math.round(subtotalEtb * 0.15 * 100) / 100;
  const totalEtb = Math.round((subtotalEtb + vatEtb) * 100) / 100;
  const path = `invoices/${id}`;
  try {
    await setDoc(doc(db, 'invoices', id), {
      invoiceNumber,
      orderId: order.id,
      ownerUid: order.ownerUid,
      customerName: clampStr(order.customerName, 120),
      description: clampStr(`${order.packageName} (${order.orderNumber})`, 240),
      currency: 'ETB',
      subtotalEtb,
      vatEtb,
      totalEtb,
      paidEtb: 0,
      status: 'issued',
      isExample: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { invoiceNumber, totalEtb };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listCustomersSummary() {
  const path = 'customers';
  try {
    const [custSnap, ordSnap, invSnap] = await Promise.all([
      getDocs(query(collection(db, 'customers'), limit(50))),
      getDocs(query(collection(db, 'orders'), limit(50))),
      getDocs(query(collection(db, 'invoices'), limit(50))),
    ]);
    const orders = ordSnap.docs.map((d) => d.data() as any);
    const invoices = invSnap.docs.map((d) => d.data() as any);
    return custSnap.docs.map((d) => {
      const c = d.data() as any;
      const myOrders = orders.filter((o) => o.customerName === c.name && o.step !== 'released');
      const myInv = invoices.filter((i) => i.customerName === c.name);
      const due = myInv.reduce((s, i) => s + Math.max(0, Number(i.totalEtb || 0) - Number(i.paidEtb || 0)), 0);
      const hasOverdue = myInv.some((i) => i.status === 'overdue');
      const status: HwStatus = hasOverdue ? 'problem' : due > 0 ? 'warning' : myInv.length > 0 ? 'good' : 'no_data';
      const label = hasOverdue ? 'Overdue' : due > 0 ? 'Payment due' : myInv.length > 0 ? 'Paid up' : 'No bills yet';
      return {
        id: d.id,
        ownerUid: c.ownerUid,
        name: c.name,
        country: c.country,
        industry: c.industry,
        activePackages: myOrders.map((o) => o.packageName),
        amountDueEtb: due,
        paymentStatus: status,
        paymentLabel: label,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getBillingSummary(uid: string, role: AppRole) {
  const path = 'invoices';
  try {
    const invQ =
      role === 'admin'
        ? query(collection(db, 'invoices'), limit(50))
        : query(collection(db, 'invoices'), where('ownerUid', '==', uid), limit(50));
    const payQ =
      role === 'admin'
        ? query(collection(db, 'payments'), limit(50))
        : query(collection(db, 'payments'), where('ownerUid', '==', uid), limit(50));
    const [invSnap, paySnap] = await Promise.all([getDocs(invQ), getDocs(payQ)]);
    const invoices = invSnap.docs.map((d) => {
      const i = d.data() as any;
      const dueEtb = Math.max(0, Number(i.totalEtb || 0) - Number(i.paidEtb || 0));
      const uiStatus: HwStatus = i.status === 'overdue' ? 'problem' : i.status === 'paid' || dueEtb <= 0.01 ? 'good' : 'warning';
      return {
        id: d.id,
        ...i,
        dueEtb,
        uiStatus,
        uiLabel: i.status === 'overdue' ? 'Overdue' : uiStatus === 'good' ? 'Paid' : 'Due',
      };
    });
    const payments = paySnap.docs.map((d) => {
      const p = d.data() as any;
      return {
        id: d.id,
        ...p,
        statusLabel: p.status === 'good' ? 'Received' : 'Issue',
      };
    });
    return {
      summary: {
        totalInvoices: invoices.length,
        totalDueEtb: invoices.reduce((s, i) => s + i.dueEtb, 0),
        totalPaidEtb: invoices.reduce((s, i) => s + Number(i.paidEtb || 0), 0),
        overdueCount: invoices.filter((i) => i.status === 'overdue').length,
      },
      invoices,
      payments,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordInvoicePayment(invoice: any, method: string, referenceCode: string) {
  const payId = makeId('pay');
  const path = `invoices/${invoice.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const invRef = doc(db, 'invoices', invoice.id);
      const snap = await tx.get(invRef);
      if (!snap.exists()) throw new Error('Invoice not found.');
      const inv = snap.data();
      const due = Math.max(0, Number(inv.totalEtb || 0) - Number(inv.paidEtb || 0));
      if (due <= 0.01) throw new Error('This invoice is already paid.');
      tx.update(invRef, {
        paidEtb: Number(inv.totalEtb),
        status: 'paid',
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'payments', payId), {
        invoiceId: invoice.id,
        invoiceNumber: inv.invoiceNumber,
        ownerUid: inv.ownerUid,
        customerName: inv.customerName,
        amountEtb: due,
        method: clampStr(method || 'Bank Transfer (CBE)', 80),
        referenceCode: clampStr(referenceCode || `TXN-${inv.invoiceNumber}`, 80),
        status: 'good',
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getSupportData(uid: string, role: AppRole) {
  const path = 'helpArticles';
  try {
    const artQ =
      role === 'admin'
        ? query(collection(db, 'helpArticles'), limit(40))
        : query(collection(db, 'helpArticles'), where('visibility', '==', 'public'), limit(40));
    const tktQ =
      role === 'admin'
        ? query(collection(db, 'supportTickets'), limit(40))
        : query(collection(db, 'supportTickets'), where('ownerUid', '==', uid), limit(40));
    const [artSnap, tktSnap] = await Promise.all([getDocs(artQ), getDocs(tktQ)]);
    return {
      articles: artSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
      tickets: tktSnap.docs.map((d) => {
        const t = d.data() as any;
        const tone: HwStatus = t.status === 'resolved' ? 'good' : t.status === 'escalated' ? 'problem' : 'warning';
        const label =
          t.status === 'resolved' ? 'Solved' : t.status === 'escalated' ? 'Urgent' : t.status === 'in_progress' ? 'In progress' : 'Open';
        return { id: d.id, ...t, tone, label };
      }),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createTicket(uid: string, customerName: string, input: { subject: string; category: string; priority: string; description: string }) {
  const id = makeId('tkt');
  const path = `supportTickets/${id}`;
  try {
    await setDoc(doc(db, 'supportTickets', id), {
      ownerUid: uid,
      customerName: clampStr(customerName || 'ACCTS Customer', 120),
      subject: clampStr(input.subject, 140),
      category: input.category,
      priority: input.priority,
      status: 'open',
      description: clampStr(input.description, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTicketStatus(ticketId: string, status: string) {
  const path = `supportTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAssistants() {
  const path = 'assistants';
  try {
    const snap = await getDocs(query(collection(db, path), limit(20)));
    return snap.docs.map((d) => ({ key: d.id, ...(d.data() as any) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleAssistant(assistantKey: string, isRunning: boolean) {
  const path = `assistants/${assistantKey}`;
  try {
    await updateDoc(doc(db, 'assistants', assistantKey), { isRunning, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordAssistantSummary(assistantKey: string, summary: string) {
  const path = `assistants/${assistantKey}`;
  try {
    await updateDoc(doc(db, 'assistants', assistantKey), {
      lastSummary: clampStr(summary, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
