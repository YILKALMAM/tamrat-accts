import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import type Database from 'better-sqlite3';
import { initDatabase } from '../server/db/database';
import { seedDatabaseIfEmpty } from '../server/db/seed';
import {
  advanceOrder,
  createOrder,
  createServer,
  deletePackage,
  deleteServer,
  getBillingSummary,
  getHardwareDashboard,
  getSupportSummary,
  listCustomersSummary,
  listOrders,
  listPackages,
  listServers,
  meterAndBillOrder,
  recordInvoicePayment,
  releaseOrder,
  resizeOrder,
  restartOrder,
  stopOrder,
  toggleServerRunning,
  upsertPackage,
} from '../server/services/hardwarePlatform';
import type { AuthContext } from '../server/middleware/auth';

const adminAuth: AuthContext = {
  sessionId: 'sess_hw_admin',
  userId: 'usr_hw_admin',
  email: 'admin@stratum.cloud',
  fullName: 'Platform Admin',
  roleId: 'role_super_admin',
  roleName: 'Super Administrator',
  scope: 'internal',
  customerId: null,
  orgId: 'org_stratum',
  mfaEnabled: true,
  mfaVerified: true,
};

const custAuth: AuthContext = {
  sessionId: 'sess_hw_cust',
  userId: 'usr_hw_cust',
  email: 'buyer@cbe.et',
  fullName: 'CBE Customer',
  roleId: 'role_cust_admin',
  roleName: 'Customer Administrator',
  scope: 'customer',
  customerId: 'cust_meridian',
  orgId: 'org_stratum',
  mfaEnabled: false,
  mfaVerified: true,
};

describe('Hardware Resource Platform (CPU, RAM, Storage, Connectivity)', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = initDatabase(':memory:');
    seedDatabaseIfEmpty(db);
  });

  afterEach(() => {
    db.close();
  });

  it('preserves archived tables while seeding hardware tables and clean help articles', () => {
    const tables = (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((r) => r.name);

    // Archived historical tables preserved
    expect(tables).toContain('invoices');
    expect(tables).toContain('products');
    expect(tables).toContain('api_usage_events');
    expect(tables).toContain('api_keys');

    // New hardware tables present
    expect(tables).toContain('hardware_servers');
    expect(tables).toContain('resource_packages');
    expect(tables).toContain('hardware_orders');
    expect(tables).toContain('hardware_order_events');
    expect(tables).toContain('hardware_alerts');
    expect(tables).toContain('hardware_usage_meters');

    const sup = getSupportSummary(db, custAuth);
    expect(sup.articles.length).toBeGreaterThan(0);
    // Customers see only public articles, never internal runbooks
    expect(sup.articles.every((a) => a.visibility === 'public')).toBe(true);
    expect(sup.articles.some((a) => /Synthetic Test Pack/i.test(a.title))).toBe(false);
  });

  it('returns four CPU, RAM, Storage, and Network cards with used and free on Admin Home', () => {
    const dash = getHardwareDashboard(db, adminAuth) as any;
    expect(dash.role).toBe('admin');
    expect(dash.cards.cpu.used + dash.cards.cpu.free).toBe(dash.cards.cpu.total);
    expect(dash.cards.ram.used + dash.cards.ram.free).toBe(dash.cards.ram.total);
    expect(dash.cards.storage.used + dash.cards.storage.free).toBe(dash.cards.storage.total);
    expect(dash.cards.network.used + dash.cards.network.free).toBe(dash.cards.network.total);
    expect(dash.alerts.length).toBeGreaterThan(0);
    expect(dash.recentOrders.length).toBeGreaterThan(0);
  });

  it('runs the full order lifecycle for all 4 package types and bills in ETB with 15% VAT', () => {
    const srv = createServer(db, adminAuth, {
      name: 'Mekelle Test-01',
      location: 'Mekelle',
      totalVcpu: 64,
      totalRamGb: 256,
      totalStorageGb: 10000,
      totalBandwidthMbps: 5000,
    });

    const packages = listPackages(db);
    const categories = ['compute', 'storage', 'connectivity', 'bundle'] as const;

    for (const cat of categories) {
      const pkg = packages.find((p) => p.category === cat);
      expect(pkg).toBeTruthy();

      const created = createOrder(db, adminAuth, {
        packageId: pkg!.id,
        customerId: 'cust_meridian',
      });
      expect(created!.step).toBe('ordered');

      const checked = advanceOrder(db, adminAuth, created!.id, { targetStep: 'checked', serverId: srv.id });
      expect(checked.step).toBe('checked');

      const approved = advanceOrder(db, adminAuth, created!.id, { targetStep: 'approved' });
      expect(approved.step).toBe('approved');

      const setup = advanceOrder(db, adminAuth, created!.id, { targetStep: 'setup' });
      expect(setup.step).toBe('setup');

      const active = advanceOrder(db, adminAuth, created!.id, { targetStep: 'active' });
      expect(active.step).toBe('active');

      const bill = meterAndBillOrder(db, adminAuth, created!.id);
      expect(bill.subtotalEtb).toBe(pkg!.priceEtb);
      expect(bill.vatEtb).toBeCloseTo(pkg!.priceEtb * 0.15, 2);
      expect(bill.totalEtb).toBeCloseTo(pkg!.priceEtb * 1.15, 2);

      // Verify paying the invoice clears amount due
      const pay = recordInvoicePayment(db, adminAuth, bill.invoiceId, { method: 'Bank Transfer (CBE)' });
      expect(pay.paid).toBe(true);
    }

    // Cannot delete server while active orders are running on it
    expect(() => deleteServer(db, adminAuth, srv.id)).toThrow(/Cannot delete/);

    // Billing summary includes all ETB invoices with zero token-commerce descriptions
    const billing = getBillingSummary(db, adminAuth);
    expect(billing.invoices.every((i) => i.currency === 'ETB')).toBe(true);
    expect(billing.invoices.some((i) => /token/i.test(i.description))).toBe(false);
  });

  it('prevents overselling capacity and supports stop, restart, resize, and release with audit trail', () => {
    const tinySrv = createServer(db, adminAuth, {
      name: 'Tiny Node-01',
      location: 'Dire Dawa',
      totalVcpu: 4,
      totalRamGb: 16,
      totalStorageGb: 500,
      totalBandwidthMbps: 500,
    });

    const starter = listPackages(db).find((p) => p.id === 'pkg_comp_starter')!;
    const business = listPackages(db).find((p) => p.id === 'pkg_comp_business')!;

    // First starter fits (4 vCPU / 16 GB RAM)
    const ord1 = createOrder(db, adminAuth, { packageId: starter.id, customerId: 'cust_kestrel' })!;
    advanceOrder(db, adminAuth, ord1.id, { targetStep: 'checked', serverId: tinySrv.id });
    advanceOrder(db, adminAuth, ord1.id, { targetStep: 'approved' });
    advanceOrder(db, adminAuth, ord1.id, { targetStep: 'setup' });
    advanceOrder(db, adminAuth, ord1.id, { targetStep: 'active' });

    // Oversell check: resizing ord1 to business (8 vCPU / 32 GB RAM) must fail cleanly
    expect(() => resizeOrder(db, adminAuth, ord1.id, business.id)).toThrow(/Not enough free capacity/);

    // Second starter order cannot be checked onto tinySrv because it is full
    const ord2 = createOrder(db, adminAuth, { packageId: starter.id, customerId: 'cust_cobalt' })!;
    expect(() => advanceOrder(db, adminAuth, ord2.id, { targetStep: 'checked', serverId: tinySrv.id })).toThrow(
      /Not enough free capacity/
    );

    // Stop and restart ord1
    const stopped = stopOrder(db, adminAuth, ord1.id);
    expect(stopped!.step).toBe('stopped');
    const restarted = restartOrder(db, adminAuth, ord1.id);
    expect(restarted!.step).toBe('active');

    // Release ord1 returns capacity to tinySrv
    const released = releaseOrder(db, adminAuth, ord1.id);
    expect(released!.step).toBe('released');
    const srvAfter = listServers(db).find((s) => s.id === tinySrv.id)!;
    expect(srvAfter.usedVcpu).toBe(0);
    expect(srvAfter.usedRamGb).toBe(0);

    // Now server can be safely deleted
    expect(deleteServer(db, adminAuth, tinySrv.id).deleted).toBe(true);

    // Audit events logged for ord1
    const ord1Events = listOrders(db, adminAuth).find((o) => o.id === ord1.id)!.events;
    expect(ord1Events.length).toBeGreaterThanOrEqual(6);
  });

  it('supports package CRUD, server start/stop no_data status, and tenant isolation', () => {
    const pkg = upsertPackage(db, adminAuth, {
      name: 'Jimma Starter Compute',
      category: 'compute',
      description: 'Simple small business compute plan.',
      vcpu: 2,
      ramGb: 8,
      priceEtb: 3200,
    });
    expect(pkg.priceEtb).toBe(3200);
    expect(deletePackage(db, adminAuth, pkg.id).deleted).toBe(true);

    const stoppedSrv = toggleServerRunning(db, adminAuth, 'srv_addis_core_1', false);
    expect(stoppedSrv.status).toBe('no_data');
    expect(stoppedSrv.cpuPct).toBeNull();
    const restartedSrv = toggleServerRunning(db, adminAuth, 'srv_addis_core_1', true);
    expect(restartedSrv.isRunning).toBe(true);

    const custOrders = listOrders(db, custAuth);
    expect(custOrders.every((o) => o.customerId === 'cust_meridian')).toBe(true);

    const customers = listCustomersSummary(db);
    expect(customers.length).toBeGreaterThanOrEqual(8);
    expect(customers.every((c) => c.country === 'Ethiopia')).toBe(true);
  });
});
