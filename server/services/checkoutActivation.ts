import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { createId } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';
import { expireStaleQuotesAndReservations } from './catalogOrders';

type ResourceType = 'cpu' | 'ram' | 'storage' | 'connectivity';

export class CheckoutActivationError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CheckoutActivationError';
  }
}

function listCheckoutItems(db: Database.Database, checkoutId: string) {
  return db.prepare(
    `SELECT id, order_id, product_id, product_name, quantity, unit_price_etb,
            subtotal_etb, vat_amount_etb, total_etb, cpu_cores, ram_gb,
            storage_tb, connectivity_mbps
     FROM customer_checkout_items
     WHERE checkout_id = ?
     ORDER BY created_at ASC, id ASC`
  ).all(checkoutId) as Array<{
    id: string;
    order_id: string;
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price_etb: number;
    subtotal_etb: number;
    vat_amount_etb: number;
    total_etb: number;
    cpu_cores: number;
    ram_gb: number;
    storage_tb: number;
    connectivity_mbps: number;
  }>;
}

function mapFinalInvoice(db: Database.Database, checkoutId: string) {
  const invoice = db.prepare('SELECT * FROM customer_final_invoices WHERE checkout_id = ?').get(checkoutId) as
    | {
        id: string;
        invoice_number: string;
        currency: string;
        subtotal_etb: number;
        vat_rate_pct: number;
        vat_amount_etb: number;
        total_etb: number;
        status: string;
        issued_at: string;
        paid_at: string;
      }
    | undefined;
  if (!invoice) return null;
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoice_number,
    currency: invoice.currency,
    subtotalEtb: invoice.subtotal_etb,
    vatRatePct: invoice.vat_rate_pct,
    vatAmountEtb: invoice.vat_amount_etb,
    totalEtb: invoice.total_etb,
    status: invoice.status,
    issuedAt: invoice.issued_at,
    paidAt: invoice.paid_at,
  };
}

function mapProvisioningTask(db: Database.Database, checkoutId: string) {
  const task = db.prepare('SELECT * FROM customer_provisioning_tasks WHERE checkout_id = ?').get(checkoutId) as
    | {
        id: string;
        task_number: string;
        status: string;
        created_at: string;
        completed_at: string | null;
        completion_note: string | null;
      }
    | undefined;
  if (!task) return null;
  return {
    id: task.id,
    taskNumber: task.task_number,
    status: task.status,
    createdAt: task.created_at,
    completedAt: task.completed_at,
    completionNote: task.completion_note,
  };
}

function getActivationCheckout(db: Database.Database, checkoutId: string) {
  return db.prepare(
    `SELECT c.*, p.invoice_number AS proforma_number, p.total_etb AS invoice_total_etb,
            p.subtotal_etb AS invoice_subtotal_etb, p.vat_amount_etb AS invoice_vat_etb
     FROM customer_checkouts c
     JOIN customer_proforma_invoices p ON p.checkout_id = c.id
     WHERE c.id = ?`
  ).get(checkoutId) as
    | {
        id: string;
        checkout_number: string;
        customer_id: string;
        status: string;
        subtotal_etb: number;
        vat_rate_pct: number;
        vat_amount_etb: number;
        total_etb: number;
        invoice_total_etb: number;
        invoice_subtotal_etb: number;
        invoice_vat_etb: number;
      }
    | undefined;
}

export function listAdminCheckoutActivationQueue(db: Database.Database) {
  const eligibleCheckouts = db.prepare(
    `SELECT c.id, c.checkout_number, c.customer_id, c.status, c.total_etb,
            c.updated_at, p.invoice_number AS proforma_number,
            p.total_etb AS invoice_total_etb, cu.organization_name, cu.contact_email
     FROM customer_checkouts c
     JOIN customer_proforma_invoices p ON p.checkout_id = c.id
     JOIN customers cu ON cu.id = c.customer_id
     WHERE c.status = 'paid'
       AND NOT EXISTS (
         SELECT 1 FROM customer_provisioning_tasks t WHERE t.checkout_id = c.id
       )
     ORDER BY c.updated_at ASC`
  ).all();
  const tasks = db.prepare(
    `SELECT t.id, t.task_number, t.checkout_id, t.customer_id, t.status, t.created_at,
            c.checkout_number, c.total_etb, p.invoice_number AS final_invoice_number,
            cu.organization_name, cu.contact_email
     FROM customer_provisioning_tasks t
     JOIN customer_checkouts c ON c.id = t.checkout_id
     JOIN customer_final_invoices p ON p.checkout_id = c.id
     JOIN customers cu ON cu.id = t.customer_id
     WHERE t.status != 'completed'
     ORDER BY t.created_at ASC`
  ).all();
  return { eligibleCheckouts, tasks };
}

export function startCheckoutActivation(
  db: Database.Database,
  input: { checkoutId: string; auth: AuthContext; ipAddress?: string; nowIso?: string }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const tx = db.transaction(() => {
    expireStaleQuotesAndReservations(db, nowIso);
    const checkout = getActivationCheckout(db, input.checkoutId);
    if (!checkout) throw new CheckoutActivationError('Checkout not found.', 404, 'CHECKOUT_NOT_FOUND');
    if (checkout.status === 'activating' || checkout.status === 'active') {
      return {
        duplicate: true,
        checkoutStatus: checkout.status,
        finalInvoice: mapFinalInvoice(db, checkout.id),
        provisioningTask: mapProvisioningTask(db, checkout.id),
      };
    }
    if (checkout.status !== 'paid') {
      throw new CheckoutActivationError('Only a finance-confirmed, fully paid checkout can be activated.', 409, 'CHECKOUT_NOT_PAID');
    }

    const paymentTotals = db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount_etb ELSE 0 END), 0) AS confirmed_etb,
              SUM(CASE WHEN status = 'under_review' THEN 1 ELSE 0 END) AS pending_count
       FROM customer_payment_submissions WHERE checkout_id = ?`
    ).get(checkout.id) as { confirmed_etb: number; pending_count: number | null };
    if (paymentTotals.confirmed_etb + 0.009 < checkout.invoice_total_etb || Number(paymentTotals.pending_count || 0) > 0) {
      throw new CheckoutActivationError(
        'Finance must reconcile the full invoice amount and finish all receipt reviews before activation.',
        409,
        'PAYMENT_RECONCILIATION_INCOMPLETE'
      );
    }

    const items = listCheckoutItems(db, checkout.id);
    const expected: Record<ResourceType, number> = { cpu: 0, ram: 0, storage: 0, connectivity: 0 };
    for (const item of items) {
      expected.cpu += Number(item.cpu_cores);
      expected.ram += Number(item.ram_gb);
      expected.storage += Number(item.storage_tb);
      expected.connectivity += Number(item.connectivity_mbps);
    }
    const reservations = db.prepare(
      `SELECT r.id, r.order_id, r.resource_type, r.quantity, r.status
       FROM capacity_reservations r
       JOIN customer_checkout_items ci ON ci.order_id = r.order_id
       WHERE ci.checkout_id = ?`
    ).all(checkout.id) as Array<{
      id: string;
      order_id: string;
      resource_type: ResourceType;
      quantity: number;
      status: string;
    }>;
    if (reservations.length === 0 || reservations.some((reservation) => reservation.status !== 'active')) {
      throw new CheckoutActivationError(
        'The original capacity reservation is no longer active. Staff must resolve capacity before activation.',
        409,
        'CAPACITY_RESERVATION_MISSING'
      );
    }
    const reservedByType: Record<ResourceType, number> = { cpu: 0, ram: 0, storage: 0, connectivity: 0 };
    for (const reservation of reservations) {
      reservedByType[reservation.resource_type] += Number(reservation.quantity);
    }
    for (const resourceType of Object.keys(expected) as ResourceType[]) {
      if (Math.abs(expected[resourceType] - reservedByType[resourceType]) > 0.001) {
        throw new CheckoutActivationError(
          `The ${resourceType} reservation does not match the ordered package.`,
          409,
          'CAPACITY_RESERVATION_MISMATCH'
        );
      }
    }

    const capacityRows = db.prepare(
      `SELECT p.resource_type, p.total_capacity, p.committed_capacity,
              COALESCE((
                SELECT SUM(r.quantity)
                FROM capacity_reservations r
                WHERE r.resource_type = p.resource_type AND r.status = 'active'
                  AND r.order_id NOT IN (
                    SELECT ci.order_id FROM customer_checkout_items ci WHERE ci.checkout_id = ?
                  )
                  AND (r.expires_at > ? OR EXISTS (
                    SELECT 1 FROM customer_checkout_items ci
                    JOIN customer_checkouts other_checkout ON other_checkout.id = ci.checkout_id
                    WHERE ci.order_id = r.order_id AND other_checkout.status IN ('under_review', 'paid')
                  ))
              ), 0) AS other_reserved
       FROM resource_capacity_pools p`
    ).all(checkout.id, nowIso) as Array<{
      resource_type: ResourceType;
      total_capacity: number;
      committed_capacity: number;
      other_reserved: number;
    }>;
    const byType = new Map(capacityRows.map((row) => [row.resource_type, row]));
    const shortages: Array<{ resourceType: ResourceType; required: number; available: number }> = [];
    for (const resourceType of Object.keys(expected) as ResourceType[]) {
      const required = expected[resourceType];
      if (required <= 0) continue;
      const pool = byType.get(resourceType);
      const available = pool
        ? Number(pool.total_capacity) - Number(pool.committed_capacity) - Number(pool.other_reserved)
        : 0;
      if (!pool || required > available + 0.001) {
        shortages.push({ resourceType, required, available: Math.max(0, available) });
      }
    }
    if (shortages.length > 0) {
      throw new CheckoutActivationError(
        'Capacity changed since checkout. No resources were released; staff must resolve the shortage.',
        409,
        'CAPACITY_CHANGED',
        { shortages }
      );
    }

    const finalInvoiceId = createId('finv');
    const finalInvoiceNumber = `FIN-${createId('inv').slice(4).toUpperCase()}`;
    db.prepare(
      `INSERT INTO customer_final_invoices (
         id, checkout_id, customer_id, invoice_number, currency, subtotal_etb,
         vat_rate_pct, vat_amount_etb, total_etb, status, issued_at, paid_at
       ) VALUES (?, ?, ?, ?, 'ETB', ?, 15, ?, ?, 'paid', ?, ?)`
    ).run(
      finalInvoiceId,
      checkout.id,
      checkout.customer_id,
      finalInvoiceNumber,
      checkout.invoice_subtotal_etb,
      checkout.invoice_vat_etb,
      checkout.invoice_total_etb,
      nowIso,
      nowIso
    );
    const insertInvoiceItem = db.prepare(
      `INSERT INTO customer_final_invoice_items (
         id, invoice_id, product_id, description, quantity, unit_price_etb,
         subtotal_etb, vat_amount_etb, total_etb
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of items) {
      insertInvoiceItem.run(
        createId('fitem'),
        finalInvoiceId,
        item.product_id,
        item.product_name,
        item.quantity,
        item.unit_price_etb,
        item.subtotal_etb,
        item.vat_amount_etb,
        item.total_etb
      );
    }

    const commitPool = db.prepare(
      `UPDATE resource_capacity_pools
       SET committed_capacity = committed_capacity + ?, updated_at = ?
       WHERE resource_type = ? AND total_capacity - committed_capacity >= ?`
    );
    for (const resourceType of Object.keys(expected) as ResourceType[]) {
      if (expected[resourceType] <= 0) continue;
      const committed = commitPool.run(expected[resourceType], nowIso, resourceType, expected[resourceType]);
      if (committed.changes !== 1) {
        throw new CheckoutActivationError('Capacity changed during activation; no resources were released.', 409, 'CAPACITY_CHANGED');
      }
    }
    const converted = db.prepare(
      `UPDATE capacity_reservations
       SET status = 'converted', released_at = ?, release_reason = 'checkout_activated'
       WHERE status = 'active' AND order_id IN (
         SELECT order_id FROM customer_checkout_items WHERE checkout_id = ?
       )`
    ).run(nowIso, checkout.id);
    if (converted.changes !== reservations.length) {
      throw new CheckoutActivationError('Capacity reservation changed during activation.', 409, 'CAPACITY_RESERVATION_CHANGED');
    }
    db.prepare(
      `UPDATE orders
       SET status = 'approved', reviewed_by_user_id = ?, reviewed_by_email = ?,
           reviewed_by_role = ?, reviewed_at = ?, updated_at = ?
       WHERE id IN (SELECT order_id FROM customer_checkout_items WHERE checkout_id = ?)
         AND status = 'pending_approval'`
    ).run(input.auth.userId, input.auth.email, input.auth.roleName, nowIso, nowIso, checkout.id);
    const taskId = createId('ptask');
    const taskNumber = `ACT-${createId('task').slice(5).toUpperCase()}`;
    db.prepare(
      `INSERT INTO customer_provisioning_tasks (
         id, task_number, checkout_id, customer_id, status, created_by_user_id,
         created_by_email, created_at
       ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?)`
    ).run(taskId, taskNumber, checkout.id, checkout.customer_id, input.auth.userId, input.auth.email, nowIso);
    db.prepare(
      "UPDATE customer_checkouts SET status = 'activating', updated_at = ? WHERE id = ? AND status = 'paid'"
    ).run(nowIso, checkout.id);

    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'CHECKOUT_CAPACITY_RELEASED_AND_ACTIVATION_QUEUED',
      resourceType: 'customer_checkout',
      resourceId: checkout.id,
      details: {
        taskId,
        taskNumber,
        finalInvoiceNumber,
        committedResources: expected,
        totalEtb: checkout.invoice_total_etb,
      },
      ipAddress: input.ipAddress,
    });
    createNotification(db, {
      customerId: checkout.customer_id,
      alertType: 'checkout_activating',
      severity: 'info',
      title: 'Payment confirmed; service is activating',
      message: `Finance confirmed payment and staff released capacity. Activation task ${taskNumber} is with the infrastructure team.`,
    });
    return {
      duplicate: false,
      checkoutStatus: 'activating',
      finalInvoice: mapFinalInvoice(db, checkout.id),
      provisioningTask: mapProvisioningTask(db, checkout.id),
    };
  });
  return tx.immediate();
}

export function setProvisioningTaskInProgress(
  db: Database.Database,
  input: { taskId: string; auth: AuthContext; ipAddress?: string; nowIso?: string }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const tx = db.transaction(() => {
    const task = db.prepare('SELECT * FROM customer_provisioning_tasks WHERE id = ?').get(input.taskId) as
      | { id: string; checkout_id: string; customer_id: string; status: string; task_number: string }
      | undefined;
    if (!task) throw new CheckoutActivationError('Activation task not found.', 404, 'ACTIVATION_TASK_NOT_FOUND');
    if (task.status === 'completed') {
      throw new CheckoutActivationError('This activation task is already complete.', 409, 'ACTIVATION_TASK_COMPLETED');
    }
    if (task.status === 'in_progress') return { duplicate: true, task };
    const updated = db.prepare(
      "UPDATE customer_provisioning_tasks SET status = 'in_progress' WHERE id = ? AND status = 'open'"
    ).run(task.id);
    if (updated.changes !== 1) {
      throw new CheckoutActivationError('Activation task changed while being started.', 409, 'ACTIVATION_TASK_CHANGED');
    }
    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'PROVISIONING_TASK_STARTED',
      resourceType: 'provisioning_task',
      resourceId: task.id,
      details: { checkoutId: task.checkout_id, taskNumber: task.task_number },
      ipAddress: input.ipAddress,
    });
    return { duplicate: false, task: { ...task, status: 'in_progress' } };
  });
  return tx.immediate();
}

export function completeProvisioningTask(
  db: Database.Database,
  input: { taskId: string; completionNote: string; auth: AuthContext; ipAddress?: string; nowIso?: string }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const completionNote = String(input.completionNote || '').trim().slice(0, 1000);
  if (!completionNote) {
    throw new CheckoutActivationError('Enter an activation completion note.', 400, 'COMPLETION_NOTE_REQUIRED');
  }
  const tx = db.transaction(() => {
    const task = db.prepare('SELECT * FROM customer_provisioning_tasks WHERE id = ?').get(input.taskId) as
      | { id: string; checkout_id: string; customer_id: string; status: string; task_number: string }
      | undefined;
    if (!task) throw new CheckoutActivationError('Activation task not found.', 404, 'ACTIVATION_TASK_NOT_FOUND');
    if (task.status === 'completed') return { duplicate: true, status: task.status };
    const checkout = db.prepare('SELECT status FROM customer_checkouts WHERE id = ?').get(task.checkout_id) as
      | { status: string }
      | undefined;
    if (!checkout || checkout.status !== 'activating') {
      throw new CheckoutActivationError('This checkout is not awaiting manual activation.', 409, 'CHECKOUT_NOT_ACTIVATING');
    }
    db.prepare(
      `UPDATE customer_provisioning_tasks
       SET status = 'completed', completed_by_user_id = ?, completed_by_email = ?,
           completed_at = ?, completion_note = ?
       WHERE id = ? AND status != 'completed'`
    ).run(input.auth.userId, input.auth.email, nowIso, completionNote, task.id);
    db.prepare(
      "UPDATE customer_checkouts SET status = 'active', updated_at = ? WHERE id = ? AND status = 'activating'"
    ).run(nowIso, task.checkout_id);
    recordAuditEvent(db, {
      actorUserId: input.auth.userId,
      actorEmail: input.auth.email,
      actorRole: input.auth.roleName,
      action: 'PROVISIONING_TASK_COMPLETED',
      resourceType: 'provisioning_task',
      resourceId: task.id,
      details: { checkoutId: task.checkout_id, taskNumber: task.task_number, completionNote },
      ipAddress: input.ipAddress,
    });
    createNotification(db, {
      customerId: task.customer_id,
      alertType: 'checkout_active',
      severity: 'info',
      title: 'Service activation completed',
      message: `Your resources for checkout ${task.task_number} have been activated.`,
    });
    return { duplicate: false, status: 'active' };
  });
  return tx.immediate();
}
