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

export async function seedExampleHardwareData(adminUid: string): Promise<void> {
  const path = 'meta/seedState';
  try {
    const already = await getDoc(doc(db, 'meta', 'seedState'));
    if (already.exists() && already.data()?.seeded === true) return;

    const batch = writeBatch(db);
    // 4 Ethiopian data center servers (shows Good, Warning, Problem, No data)
    const servers = [
      { id: 'srv_addis_core_1', name: 'Addis Core-01', location: 'Addis Ababa · Bole Data Center', totalVcpu: 64, usedVcpu: 34, totalRamGb: 256, usedRamGb: 152, totalStorageGb: 8000, usedStorageGb: 4200, totalBandwidthMbps: 10000, usedBandwidthMbps: 3800, status: 'good', isRunning: true },
      { id: 'srv_addis_core_2', name: 'Addis Core-02', location: 'Addis Ababa · Kazanchis Hall B', totalVcpu: 64, usedVcpu: 52, totalRamGb: 256, usedRamGb: 210, totalStorageGb: 10000, usedStorageGb: 8400, totalBandwidthMbps: 10000, usedBandwidthMbps: 6200, status: 'warning', isRunning: true },
      { id: 'srv_adama_stor_1', name: 'Adama Storage-01', location: 'Adama · Rift Valley Facility', totalVcpu: 32, usedVcpu: 29, totalRamGb: 128, usedRamGb: 98, totalStorageGb: 20000, usedStorageGb: 18400, totalBandwidthMbps: 5000, usedBandwidthMbps: 4600, status: 'problem', isRunning: true },
      { id: 'srv_bahirdar_dr_1', name: 'Bahir Dar Backup-01', location: 'Bahir Dar · Standby Site', totalVcpu: 32, usedVcpu: 0, totalRamGb: 128, usedRamGb: 0, totalStorageGb: 12000, usedStorageGb: 0, totalBandwidthMbps: 2000, usedBandwidthMbps: 0, status: 'no_data', isRunning: false },
    ];
    for (const s of servers) {
      batch.set(doc(db, 'servers', s.id), {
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
    }

    // 4 core packages covering Compute, Storage, Connectivity, and Bundle
    const packages = [
      { id: 'pkg_comp_starter', name: 'Starter Compute', category: 'compute', description: 'Good for small business websites, internal tools, and testing.', vcpu: 4, ramGb: 16, storageGb: 0, iops: 0, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 6500, overagePriceEtb: 12, overageUnit: 'per vCPU-hour', slaText: '99.5% uptime target' },
      { id: 'pkg_stor_fast', name: 'Fast SSD Storage 1 TB', category: 'storage', description: 'Fast block storage for databases, records, and active files.', vcpu: 0, ramGb: 0, storageGb: 1000, iops: 6000, bandwidthMbps: 0, dataTransferGb: 0, priceEtb: 4800, overagePriceEtb: 6, overageUnit: 'per extra GB/mo', slaText: '99.9% durability target' },
      { id: 'pkg_conn_500', name: 'Office Connectivity 500', category: 'connectivity', description: 'Steady link for offices, portals, and file transfers.', vcpu: 0, ramGb: 0, storageGb: 0, iops: 0, bandwidthMbps: 500, dataTransferGb: 2000, priceEtb: 5200, overagePriceEtb: 2.5, overageUnit: 'per extra GB', slaText: '99.9% link target' },
      { id: 'pkg_bundle_team', name: 'All-in-One Team Bundle', category: 'bundle', description: 'CPU, RAM, fast storage, and network link together in one monthly plan.', vcpu: 8, ramGb: 32, storageGb: 1000, iops: 4000, bandwidthMbps: 500, dataTransferGb: 3000, priceEtb: 19800, overagePriceEtb: 10, overageUnit: 'per vCPU-hour', slaText: '99.9% uptime target' },
    ];
    for (const p of packages) {
      batch.set(doc(db, 'packages', p.id), {
        ...p,
        billingCycle: 'monthly',
        status: 'active',
        isExample: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 2 example alerts
    batch.set(doc(db, 'alerts', 'alr_adama_disk'), {
      serverId: 'srv_adama_stor_1',
      title: 'Adama Storage-01 is almost full',
      description: 'Storage reached 92% used (1,600 GB free). Move old backups or add space before placing new orders here.',
      severity: 'problem',
      resolved: false,
      isExample: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'alerts', 'alr_addis2_high'), {
      serverId: 'srv_addis_core_2',
      title: 'Addis Core-02 CPU and memory are high',
      description: 'CPU is at 81% and RAM is at 82%. Consider placing new orders on Addis Core-01.',
      severity: 'warning',
      resolved: false,
      isExample: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Sentinel doc (must be inside same batch so it only runs once!)
    batch.set(doc(db, 'meta', 'seedState'), {
      seeded: true,
      seededByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    // Second small batch: help articles + example customers + history points (keeps <=10 docs/action nicely grouped)
    const batch2 = writeBatch(db);
    batch2.set(doc(db, 'helpArticles', 'art_packages'), {
      title: 'Resource Packages & Uptime Targets',
      category: 'Packages',
      visibility: 'public',
      sourceRef: 'ACCTS Help Center',
      content: 'ACCTS offers four simple package types: Compute (CPU and RAM), Storage (GB and IOPS), Connectivity (Mbps link and monthly transfer), and Bundles (all four together in one monthly price in ETB plus 15% VAT).',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'helpArticles', 'art_billing'), {
      title: 'Billing in Ethiopian Birr (ETB) & 15% VAT',
      category: 'Billing',
      visibility: 'public',
      sourceRef: 'ACCTS Help Center',
      content: 'All invoices are shown in Ethiopian Birr (ETB) with 15% VAT listed clearly. Orders move through Ordered, Checked, Approved, Set up, and Active before monthly billing starts.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'customers', 'cust_cbe_digital'), {
      ownerUid: adminUid,
      name: 'Commercial Bank of Ethiopia Digital',
      country: 'Ethiopia',
      industry: 'Financial Services',
      isExample: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch2.set(doc(db, 'customers', 'cust_addis_bio'), {
      ownerUid: adminUid,
      name: 'Addis BioHealth Diagnostics',
      country: 'Ethiopia',
      industry: 'Healthcare',
      isExample: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const labels = ['07:00', '08:00', '09:00', '10:00'];
    labels.forEach((label, i) => {
      batch2.set(doc(db, 'servers', 'srv_addis_core_1', 'history', `pt_${i + 1}`), {
        label,
        cpuPct: 42 + i * 4,
        ramPct: 50 + i * 3,
        storagePct: 51 + i,
        networkPct: 30 + i * 3,
        createdAt: serverTimestamp(),
      });
    });
    await batch2.commit();

    // Third small batch: 2 example orders + 8 assistant control cards
    const batch3 = writeBatch(db);
    const assistants = [
      { key: 'orchestrator', name: 'Task Coordinator', focus: 'Coordination', whatItDoes: 'Receives requests, picks the right helper assistant, and brings answers together.' },
      { key: 'hardware_orchestration', name: 'Server Resource Helper', focus: 'CPU, RAM, Storage & Network', whatItDoes: 'Checks CPU, RAM, storage, and network health and flags servers that need attention.' },
      { key: 'business_intelligence', name: 'Business Reports Helper', focus: 'Reports & Revenue', whatItDoes: 'Summarizes revenue in ETB, orders, and business trends in plain language.' },
      { key: 'customer_intelligence', name: 'Customer Care Helper', focus: 'Customer Health', whatItDoes: 'Spots customers who may need help or follow-up.' },
      { key: 'commercial_optimization', name: 'Package Pricing Helper', focus: 'Pricing & Demand', whatItDoes: 'Reviews package pricing and demand to suggest fair ETB plans.' },
      { key: 'ai_infrastructure', name: 'Backup Compute Monitor', focus: 'Specialized Compute', whatItDoes: 'Tracks specialized compute nodes separately from standard servers.' },
      { key: 'security_fraud', name: 'Account Safety Helper', focus: 'Safety & Access', whatItDoes: 'Watches for unusual sign-ins, suspicious activity, and policy issues.' },
      { key: 'customer_support_rag', name: 'Help Desk Chat Helper', focus: 'Help Articles & Chat', whatItDoes: 'Answers questions directly from ACCTS help articles.' },
    ];
    for (const a of assistants) {
      batch3.set(doc(db, 'assistants', a.key), {
        name: a.name,
        focus: a.focus,
        whatItDoes: a.whatItDoes,
        isRunning: true,
        lastSummary: 'Ready for checks.',
        updatedAt: serverTimestamp(),
      });
    }
    await batch3.commit();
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
