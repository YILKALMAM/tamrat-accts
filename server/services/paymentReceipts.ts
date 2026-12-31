import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type Database from 'better-sqlite3';
import type { AuthContext } from '../middleware/auth';
import { createId } from '../security/crypto';
import { createNotification, recordAuditEvent } from './audit';
import { expireStaleQuotesAndReservations } from './catalogOrders';

const execFileAsync = promisify(execFile);
const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

export type ReceiptScanner = (filePath: string) => Promise<'clean' | 'infected' | 'unavailable'>;

export class PaymentReceiptError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'PaymentReceiptError';
  }
}

type PaymentSubmissionRow = {
  id: string;
  checkout_id: string;
  customer_id: string;
  method_code: string;
  transaction_number: string;
  amount_etb: number;
  payment_reference: string;
  receiving_account_identifier: string;
  transfer_date: string;
  receipt_storage_key: string;
  receipt_mime_type: string;
  receipt_size_bytes: number;
  receipt_sha256: string;
  status: string;
  overpayment_resolution: string | null;
  review_note: string | null;
  reviewed_by_email: string | null;
  reviewed_at: string | null;
  submitted_at: string;
};

function roundEtb(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function getReceiptExtension(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'pdf';
  if (mimeType === 'image/jpeg') return 'jpg';
  return 'png';
}

function decodeReceipt(dataBase64: unknown, mimeType: unknown) {
  if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new PaymentReceiptError('Upload a PDF, JPEG, or PNG receipt.', 400, 'UNSUPPORTED_RECEIPT_TYPE');
  }
  if (typeof dataBase64 !== 'string' || dataBase64.length === 0) {
    throw new PaymentReceiptError('Receipt file data is required.', 400, 'RECEIPT_REQUIRED');
  }
  const maximumEncodedLength = Math.ceil(MAX_RECEIPT_BYTES / 3) * 4;
  if (dataBase64.length > maximumEncodedLength || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(dataBase64)) {
    throw new PaymentReceiptError('Receipt must be a valid base64 file no larger than 2 MB.', 413, 'RECEIPT_TOO_LARGE_OR_INVALID');
  }
  const buffer = Buffer.from(dataBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_RECEIPT_BYTES || buffer.toString('base64') !== dataBase64) {
    throw new PaymentReceiptError('Receipt must be a valid base64 file no larger than 2 MB.', 413, 'RECEIPT_TOO_LARGE_OR_INVALID');
  }
  const signatureMatches =
    (mimeType === 'application/pdf' && buffer.subarray(0, 5).toString('ascii') === '%PDF-') ||
    (mimeType === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (mimeType === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  if (!signatureMatches) {
    throw new PaymentReceiptError('The file contents do not match the selected receipt type.', 400, 'RECEIPT_TYPE_MISMATCH');
  }
  return buffer;
}

function normalizeTransactionNumber(value: unknown): { display: string; key: string } {
  if (typeof value !== 'string') {
    throw new PaymentReceiptError('Transaction number is required.', 400, 'TRANSACTION_NUMBER_REQUIRED');
  }
  const display = value.trim();
  if (!display || display.length > 128 || /[\u0000-\u001f\u007f]/.test(display)) {
    throw new PaymentReceiptError('Enter a valid transaction number (up to 128 characters).', 400, 'INVALID_TRANSACTION_NUMBER');
  }
  return { display, key: display.toUpperCase().replace(/\s+/g, '') };
}

function normalizeTransferDate(value: unknown, nowIso: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PaymentReceiptError('Transfer date must use YYYY-MM-DD format.', 400, 'INVALID_TRANSFER_DATE');
  }
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw new PaymentReceiptError('Enter a valid transfer date.', 400, 'INVALID_TRANSFER_DATE');
  }
  if (value > nowIso.slice(0, 10)) {
    throw new PaymentReceiptError('Transfer date cannot be in the future.', 400, 'FUTURE_TRANSFER_DATE');
  }
  return value;
}

function getStorageRoot(override?: string): string {
  return path.resolve(override || path.join(process.cwd(), 'data', 'private', 'payment-receipts'));
}

function resolveStoredReceiptPath(storageRoot: string, storageKey: string): string {
  if (!/^[A-Za-z0-9_-]+\.(pdf|jpg|png)$/.test(storageKey)) {
    throw new PaymentReceiptError('Stored receipt reference is invalid.', 500, 'INVALID_STORED_RECEIPT');
  }
  const root = path.resolve(storageRoot);
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(`${root}${path.sep}`)) {
    throw new PaymentReceiptError('Stored receipt reference is invalid.', 500, 'INVALID_STORED_RECEIPT');
  }
  return fullPath;
}

export async function scanReceiptWithConfiguredClamAV(filePath: string): Promise<'clean' | 'infected' | 'unavailable'> {
  const scannerPath = process.env.PAYMENT_RECEIPT_CLAMSCAN_PATH;
  if (!scannerPath) return 'unavailable';
  try {
    await execFileAsync(scannerPath, ['--no-summary', filePath], {
      timeout: 20_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    return 'clean';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (Number(code) === 1) return 'infected';
    return 'unavailable';
  }
}

function validateSubmissionAgainstDatabase(
  db: Database.Database,
  input: {
    checkoutId: string;
    customerId: string;
    methodCode: string;
    paymentReference: unknown;
    receivingAccountIdentifier: unknown;
    amountEtb: unknown;
    transactionKey: string;
    transferDate: string;
    nowIso: string;
  }
) {
  const checkout = db.prepare(
    `SELECT c.*, p.payment_reference, p.total_etb AS invoice_total_etb, p.due_at,
            p.status AS invoice_status
     FROM customer_checkouts c
     JOIN customer_proforma_invoices p ON p.checkout_id = c.id
     WHERE c.id = ? AND c.customer_id = ?`
  ).get(input.checkoutId, input.customerId) as
    | {
        id: string;
        customer_id: string;
        status: string;
        total_etb: number;
        hold_expires_at: string;
        payment_reference: string;
        invoice_total_etb: number;
        due_at: string;
        invoice_status: string;
      }
    | undefined;
  if (!checkout) throw new PaymentReceiptError('Checkout not found.', 404, 'CHECKOUT_NOT_FOUND');
  if (!['awaiting_payment', 'under_review', 'expired', 'cancelled'].includes(checkout.status)) {
    throw new PaymentReceiptError('This checkout cannot accept another payment receipt.', 409, 'CHECKOUT_NOT_PAYABLE');
  }

  const method = db.prepare(
    `SELECT method_code, enabled, account_identifier, requires_provider_api
     FROM payment_method_settings WHERE method_code = ?`
  ).get(input.methodCode) as
    | { method_code: string; enabled: number; account_identifier: string; requires_provider_api: number }
    | undefined;
  if (!method || method.requires_provider_api) {
    throw new PaymentReceiptError('This payment method has no configured provider integration.', 409, 'PAYMENT_METHOD_UNAVAILABLE');
  }
  const isLateCheckout = checkout.status === 'expired' || checkout.status === 'cancelled';
  if (!method.enabled && !isLateCheckout) {
    throw new PaymentReceiptError('This payment method is not currently enabled.', 409, 'PAYMENT_METHOD_DISABLED');
  }
  if (!method.account_identifier || input.receivingAccountIdentifier !== method.account_identifier) {
    throw new PaymentReceiptError('Receiving account does not match the configured official account.', 400, 'RECEIVING_ACCOUNT_MISMATCH');
  }
  if (input.paymentReference !== checkout.payment_reference) {
    throw new PaymentReceiptError('Payment reference does not match this proforma invoice.', 400, 'PAYMENT_REFERENCE_MISMATCH');
  }

  const amount = Number(input.amountEtb);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000_000) {
    throw new PaymentReceiptError('Enter a positive payment amount in ETB.', 400, 'INVALID_PAYMENT_AMOUNT');
  }
  if (roundEtb(amount) !== amount) {
    throw new PaymentReceiptError('Payment amount must have no more than two decimal places.', 400, 'INVALID_PAYMENT_AMOUNT');
  }
  const duplicate = db
    .prepare('SELECT id FROM customer_payment_submissions WHERE transaction_number_key = ?')
    .get(input.transactionKey);
  if (duplicate) {
    throw new PaymentReceiptError('This transaction number has already been submitted.', 409, 'DUPLICATE_TRANSACTION');
  }

  const late =
    isLateCheckout ||
    (checkout.status !== 'under_review' && Date.parse(checkout.hold_expires_at) <= Date.parse(input.nowIso)) ||
    input.transferDate > checkout.due_at.slice(0, 10);
  return { checkout, method, amountEtb: roundEtb(amount), late };
}

export async function submitCustomerPaymentReceipt(
  db: Database.Database,
  input: {
    checkoutId: string;
    customerId: string;
    methodCode: string;
    paymentReference: unknown;
    receivingAccountIdentifier: unknown;
    transactionNumber: unknown;
    amountEtb: unknown;
    transferDate: unknown;
    mimeType: unknown;
    dataBase64: unknown;
    auth: AuthContext;
    ipAddress?: string;
    scanner?: ReceiptScanner;
    storageRoot?: string;
    nowIso?: string;
  }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const transferDate = normalizeTransferDate(input.transferDate, nowIso);
  const transaction = normalizeTransactionNumber(input.transactionNumber);
  const buffer = decodeReceipt(input.dataBase64, input.mimeType);
  const preflight = validateSubmissionAgainstDatabase(db, {
    checkoutId: input.checkoutId,
    customerId: input.customerId,
    methodCode: input.methodCode,
    paymentReference: input.paymentReference,
    receivingAccountIdentifier: input.receivingAccountIdentifier,
    amountEtb: input.amountEtb,
    transactionKey: transaction.key,
    transferDate,
    nowIso,
  });

  const receiptId = createId('rcpt');
  const mimeType = String(input.mimeType);
  const storageKey = `${receiptId}.${getReceiptExtension(mimeType)}`;
  const storageRoot = getStorageRoot(input.storageRoot);
  const filePath = resolveStoredReceiptPath(storageRoot, storageKey);
  await mkdir(storageRoot, { recursive: true, mode: 0o700 });
  await writeFile(filePath, buffer, { flag: 'wx', mode: 0o600 });

  try {
    let scanResult: 'clean' | 'infected' | 'unavailable';
    try {
      scanResult = await (input.scanner || scanReceiptWithConfiguredClamAV)(filePath);
    } catch {
      scanResult = 'unavailable';
    }
    if (scanResult === 'infected') {
      throw new PaymentReceiptError('The receipt file was rejected by the malware scanner.', 400, 'MALWARE_DETECTED');
    }
    if (scanResult !== 'clean') {
      throw new PaymentReceiptError(
        'Receipt upload is unavailable because the local malware scanner is not ready. Contact an administrator.',
        503,
        'MALWARE_SCANNER_UNAVAILABLE'
      );
    }

    const result = db.transaction(() => {
      expireStaleQuotesAndReservations(db, nowIso);
      const current = validateSubmissionAgainstDatabase(db, {
        checkoutId: input.checkoutId,
        customerId: input.customerId,
        methodCode: input.methodCode,
        paymentReference: input.paymentReference,
        receivingAccountIdentifier: input.receivingAccountIdentifier,
        amountEtb: input.amountEtb,
        transactionKey: transaction.key,
        transferDate,
        nowIso,
      });
      if (current.amountEtb !== preflight.amountEtb) {
        throw new PaymentReceiptError('Payment amount changed during upload.', 409, 'PAYMENT_DATA_CHANGED');
      }
      const status = current.late ? 'late' : 'under_review';
      db.prepare(
        `INSERT INTO customer_payment_submissions (
           id, checkout_id, customer_id, method_code, transaction_number,
           transaction_number_key, amount_etb, payment_reference, receiving_account_identifier,
           transfer_date, receipt_storage_key, receipt_mime_type, receipt_size_bytes,
           receipt_sha256, scan_status, status, submitted_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'clean', ?, ?, ?)`
      ).run(
        receiptId,
        input.checkoutId,
        input.customerId,
        input.methodCode,
        transaction.display,
        transaction.key,
        current.amountEtb,
        String(input.paymentReference),
        String(input.receivingAccountIdentifier),
        transferDate,
        storageKey,
        mimeType,
        buffer.length,
        createHash('sha256').update(buffer).digest('hex'),
        status,
        nowIso,
        nowIso
      );
      if (!current.late && current.checkout.status === 'awaiting_payment') {
        db.prepare(
          "UPDATE customer_checkouts SET status = 'under_review', updated_at = ? WHERE id = ? AND status = 'awaiting_payment'"
        ).run(nowIso, input.checkoutId);
      }

      recordAuditEvent(db, {
        actorUserId: input.auth.userId,
        actorEmail: input.auth.email,
        actorRole: input.auth.roleName,
        action: status === 'late' ? 'LATE_PAYMENT_RECEIPT_SUBMITTED' : 'PAYMENT_RECEIPT_SUBMITTED',
        resourceType: 'customer_checkout',
        resourceId: input.checkoutId,
        details: { paymentSubmissionId: receiptId, methodCode: input.methodCode, amountEtb: current.amountEtb },
        ipAddress: input.ipAddress,
      });
      createNotification(db, {
        customerId: input.customerId,
        alertType: status === 'late' ? 'late_payment_receipt' : 'payment_under_review',
        severity: status === 'late' ? 'warning' : 'info',
        title: status === 'late' ? 'Late payment needs finance review' : 'Payment receipt submitted',
        message:
          status === 'late'
            ? 'The payment was submitted after the capacity hold expired or was cancelled. It will not activate service; finance must review next steps.'
            : 'Your receipt is under finance review. Service is not active until finance confirms the payment and staff complete activation.',
      });
      return getCustomerPaymentSubmission(db, receiptId, input.customerId);
    })();

    return result;
  } catch (error) {
    await rm(filePath, { force: true });
    if (error instanceof PaymentReceiptError) throw error;
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed: customer_payment_submissions.transaction_number_key')) {
      throw new PaymentReceiptError('This transaction number has already been submitted.', 409, 'DUPLICATE_TRANSACTION');
    }
    throw error;
  }
}

function mapCustomerSubmission(row: PaymentSubmissionRow) {
  return {
    id: row.id,
    checkoutId: row.checkout_id,
    methodCode: row.method_code,
    transactionNumber: row.transaction_number,
    amountEtb: row.amount_etb,
    paymentReference: row.payment_reference,
    receivingAccountIdentifier: row.receiving_account_identifier,
    transferDate: row.transfer_date,
    status: row.status,
    overpaymentResolution: row.overpayment_resolution,
    reviewNote: row.review_note,
    reviewedByEmail: row.reviewed_by_email,
    reviewedAt: row.reviewed_at,
    submittedAt: row.submitted_at,
  };
}

export function getCustomerPaymentSubmission(db: Database.Database, paymentId: string, customerId: string) {
  const row = db
    .prepare('SELECT * FROM customer_payment_submissions WHERE id = ? AND customer_id = ?')
    .get(paymentId, customerId) as PaymentSubmissionRow | undefined;
  return row ? mapCustomerSubmission(row) : null;
}

export function listCustomerPaymentSubmissions(db: Database.Database, checkoutId: string, customerId: string) {
  const rows = db
    .prepare(
      `SELECT * FROM customer_payment_submissions
       WHERE checkout_id = ? AND customer_id = ?
       ORDER BY submitted_at ASC, id ASC`
    )
    .all(checkoutId, customerId) as PaymentSubmissionRow[];
  return rows.map(mapCustomerSubmission);
}

export function getCustomerPaymentSummary(db: Database.Database, checkoutId: string, customerId: string) {
  const totals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount_etb ELSE 0 END), 0) AS confirmed_etb,
         COALESCE(SUM(CASE WHEN status = 'under_review' THEN amount_etb ELSE 0 END), 0) AS under_review_etb
       FROM customer_payment_submissions
       WHERE checkout_id = ? AND customer_id = ?`
    )
    .get(checkoutId, customerId) as { confirmed_etb: number; under_review_etb: number };
  const invoice = db
    .prepare('SELECT total_etb FROM customer_proforma_invoices WHERE checkout_id = ? AND customer_id = ?')
    .get(checkoutId, customerId) as { total_etb: number } | undefined;
  if (!invoice) return { confirmedEtb: 0, underReviewEtb: 0, balanceDueEtb: 0, payments: [] };
  return {
    confirmedEtb: roundEtb(totals.confirmed_etb),
    underReviewEtb: roundEtb(totals.under_review_etb),
    balanceDueEtb: roundEtb(Math.max(0, invoice.total_etb - totals.confirmed_etb)),
    payments: listCustomerPaymentSubmissions(db, checkoutId, customerId),
  };
}

export function listAdminPaymentSubmissions(db: Database.Database, statusFilter = 'under_review') {
  const allowed = new Set(['under_review', 'late', 'confirmed', 'rejected', 'all']);
  if (!allowed.has(statusFilter)) {
    throw new PaymentReceiptError('Unsupported payment status filter.', 400, 'INVALID_STATUS_FILTER');
  }
  const rows = db
    .prepare(
      `SELECT ps.*, c.organization_name, c.contact_email, co.checkout_number,
              pi.invoice_number, pi.total_etb AS invoice_total_etb, pi.due_at
       FROM customer_payment_submissions ps
       JOIN customers c ON c.id = ps.customer_id
       JOIN customer_checkouts co ON co.id = ps.checkout_id
       JOIN customer_proforma_invoices pi ON pi.checkout_id = co.id
       ${statusFilter === 'all' ? '' : 'WHERE ps.status = ?'}
       ORDER BY CASE ps.status WHEN 'under_review' THEN 0 WHEN 'late' THEN 1 ELSE 2 END,
                ps.submitted_at ASC`
    )
    .all(...(statusFilter === 'all' ? [] : [statusFilter])) as Array<
      PaymentSubmissionRow & {
        organization_name: string;
        contact_email: string;
        checkout_number: string;
        invoice_number: string;
        invoice_total_etb: number;
        due_at: string;
      }
    >;
  return rows.map((row) => ({
    ...mapCustomerSubmission(row),
    organizationName: row.organization_name,
    contactEmail: row.contact_email,
    checkoutNumber: row.checkout_number,
    invoiceNumber: row.invoice_number,
    invoiceTotalEtb: row.invoice_total_etb,
    dueAt: row.due_at,
    receiptMimeType: row.receipt_mime_type,
    receiptSizeBytes: row.receipt_size_bytes,
  }));
}

export function reviewAdminPaymentSubmission(
  db: Database.Database,
  input: {
    paymentId: string;
    decision: 'confirm' | 'reject';
    reviewNote?: string;
    overpaymentResolution?: 'manual_refund' | 'manual_credit';
    auth: AuthContext;
    ipAddress?: string;
    nowIso?: string;
  }
) {
  const nowIso = input.nowIso || new Date().toISOString();
  const reviewNote = String(input.reviewNote || '').trim().slice(0, 1000);
  if (
    input.overpaymentResolution !== undefined &&
    input.overpaymentResolution !== 'manual_refund' &&
    input.overpaymentResolution !== 'manual_credit'
  ) {
    throw new PaymentReceiptError('Invalid overpayment resolution.', 400, 'INVALID_OVERPAYMENT_RESOLUTION');
  }
  if (input.decision === 'reject' && !reviewNote) {
    throw new PaymentReceiptError('Enter a reason when rejecting a payment receipt.', 400, 'REJECTION_REASON_REQUIRED');
  }
  const tx = db.transaction(() => {
    const payment = db
      .prepare('SELECT * FROM customer_payment_submissions WHERE id = ?')
      .get(input.paymentId) as PaymentSubmissionRow | undefined;
    if (!payment) throw new PaymentReceiptError('Payment submission not found.', 404, 'PAYMENT_NOT_FOUND');
    if (payment.status === 'late') {
      if (input.decision !== 'reject') {
        throw new PaymentReceiptError(
          'A late payment cannot activate this expired checkout. Finance must handle re-reservation or refund outside this flow.',
          409,
          'LATE_PAYMENT_REQUIRES_MANUAL_RESOLUTION'
        );
      }
      db.prepare(
        `UPDATE customer_payment_submissions
         SET status = 'rejected', review_note = ?, reviewed_by_user_id = ?,
             reviewed_by_email = ?, reviewed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(reviewNote, input.auth.userId, input.auth.email, nowIso, nowIso, payment.id);
      recordAuditEvent(db, {
        actorUserId: input.auth.userId,
        actorEmail: input.auth.email,
        actorRole: input.auth.roleName,
        action: 'LATE_PAYMENT_REVIEWED',
        resourceType: 'payment_submission',
        resourceId: payment.id,
        details: { checkoutId: payment.checkout_id, action: 'rejected', financeNote: reviewNote },
        ipAddress: input.ipAddress,
      });
      createNotification(db, {
        customerId: payment.customer_id,
        alertType: 'late_payment_reviewed',
        severity: 'warning',
        title: 'Late payment needs follow-up',
        message: 'Finance reviewed the late payment submission. Contact finance for re-reservation or refund arrangements.',
      });
      return db.prepare('SELECT * FROM customer_payment_submissions WHERE id = ?').get(payment.id);
    }
    if (payment.status !== 'under_review') {
      throw new PaymentReceiptError('Only a payment under review can be decided here.', 409, 'PAYMENT_NOT_REVIEWABLE');
    }
    const checkout = db
      .prepare(
        `SELECT c.status, c.total_etb, p.total_etb AS invoice_total_etb
         FROM customer_checkouts c
         JOIN customer_proforma_invoices p ON p.checkout_id = c.id
         WHERE c.id = ?`
      )
      .get(payment.checkout_id) as { status: string; total_etb: number; invoice_total_etb: number };

    if (input.decision === 'reject') {
      db.prepare(
        `UPDATE customer_payment_submissions
         SET status = 'rejected', review_note = ?, reviewed_by_user_id = ?,
             reviewed_by_email = ?, reviewed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(reviewNote, input.auth.userId, input.auth.email, nowIso, nowIso, payment.id);
      const pending = db.prepare(
        `SELECT COUNT(*) AS count FROM customer_payment_submissions
         WHERE checkout_id = ? AND status = 'under_review' AND id != ?`
      ).get(payment.checkout_id, payment.id) as { count: number };
      const confirmed = db.prepare(
        `SELECT COALESCE(SUM(amount_etb), 0) AS amount FROM customer_payment_submissions
         WHERE checkout_id = ? AND status = 'confirmed'`
      ).get(payment.checkout_id) as { amount: number };
      if (checkout.status === 'under_review' && pending.count === 0 && confirmed.amount === 0) {
        db.prepare(
          `UPDATE customer_checkouts SET status = 'awaiting_payment', updated_at = ?
           WHERE id = ? AND status = 'under_review'`
        ).run(nowIso, payment.checkout_id);
        expireStaleQuotesAndReservations(db, nowIso);
      }
      recordAuditEvent(db, {
        actorUserId: input.auth.userId,
        actorEmail: input.auth.email,
        actorRole: input.auth.roleName,
        action: 'PAYMENT_RECEIPT_REJECTED',
        resourceType: 'payment_submission',
        resourceId: payment.id,
        details: { checkoutId: payment.checkout_id, reason: reviewNote },
        ipAddress: input.ipAddress,
      });
      createNotification(db, {
        customerId: payment.customer_id,
        alertType: 'payment_rejected',
        severity: 'warning',
        title: 'Payment receipt rejected',
        message: reviewNote,
      });
    } else {
      const previous = db
        .prepare(
          `SELECT COALESCE(SUM(amount_etb), 0) AS amount FROM customer_payment_submissions
           WHERE checkout_id = ? AND status = 'confirmed'`
        )
        .get(payment.checkout_id) as { amount: number };
      const totalConfirmed = roundEtb(previous.amount + payment.amount_etb);
      const invoiceTotal = Number(checkout.invoice_total_etb);
      const hasOverpayment = totalConfirmed > invoiceTotal + 0.009;
      if (
        hasOverpayment &&
        (!input.overpaymentResolution || !reviewNote)
      ) {
        throw new PaymentReceiptError(
          'The confirmed amount would exceed the invoice total. Record the finance-approved manual refund or credit resolution and a note.',
          409,
          'OVERPAYMENT_RESOLUTION_REQUIRED'
        );
      }
      db.prepare(
        `UPDATE customer_payment_submissions
         SET status = 'confirmed', overpayment_resolution = ?, review_note = ?,
             reviewed_by_user_id = ?, reviewed_by_email = ?, reviewed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        hasOverpayment ? input.overpaymentResolution : null,
        reviewNote || null,
        input.auth.userId,
        input.auth.email,
        nowIso,
        nowIso,
        payment.id
      );
      if (totalConfirmed + 0.009 >= invoiceTotal) {
        db.prepare(
          `UPDATE customer_checkouts SET status = 'paid', updated_at = ?
           WHERE id = ? AND status = 'under_review'`
        ).run(nowIso, payment.checkout_id);
        db.prepare(
          `UPDATE customer_proforma_invoices SET status = 'paid' WHERE checkout_id = ? AND status = 'issued'`
        ).run(payment.checkout_id);
      }
      recordAuditEvent(db, {
        actorUserId: input.auth.userId,
        actorEmail: input.auth.email,
        actorRole: input.auth.roleName,
        action: hasOverpayment ? 'PAYMENT_CONFIRMED_OVERPAYMENT_RESOLVED' : 'PAYMENT_RECEIPT_CONFIRMED',
        resourceType: 'payment_submission',
        resourceId: payment.id,
        details: {
          checkoutId: payment.checkout_id,
          confirmedAmountEtb: payment.amount_etb,
          totalConfirmedEtb: totalConfirmed,
          invoiceTotalEtb: invoiceTotal,
          overpaymentResolution: hasOverpayment ? input.overpaymentResolution : null,
          reviewNote: reviewNote || null,
        },
        ipAddress: input.ipAddress,
      });
      createNotification(db, {
        customerId: payment.customer_id,
        alertType: totalConfirmed + 0.009 >= invoiceTotal ? 'payment_confirmed' : 'partial_payment_confirmed',
        severity: 'info',
        title: totalConfirmed + 0.009 >= invoiceTotal ? 'Payment confirmed' : 'Partial payment confirmed',
        message:
          totalConfirmed + 0.009 >= invoiceTotal
            ? 'Finance confirmed payment. Staff will recheck capacity and complete activation; service is not active yet.'
            : `Finance confirmed a partial payment of ETB ${payment.amount_etb.toFixed(2)}. The remaining balance is ETB ${Math.max(0, invoiceTotal - totalConfirmed).toFixed(2)}.`,
      });
    }
    return db.prepare('SELECT * FROM customer_payment_submissions WHERE id = ?').get(payment.id);
  });
  return tx.immediate();
}

export async function readAdminReceiptFile(db: Database.Database, paymentId: string, storageRoot?: string) {
  const record = db.prepare(
    'SELECT receipt_storage_key, receipt_mime_type FROM customer_payment_submissions WHERE id = ?'
  ).get(paymentId) as { receipt_storage_key: string; receipt_mime_type: string } | undefined;
  if (!record) return null;
  const filePath = resolveStoredReceiptPath(getStorageRoot(storageRoot), record.receipt_storage_key);
  try {
    return {
      contents: await readFile(filePath),
      mimeType: record.receipt_mime_type,
      extension: getReceiptExtension(record.receipt_mime_type),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
