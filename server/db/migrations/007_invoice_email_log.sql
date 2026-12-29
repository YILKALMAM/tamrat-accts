CREATE TABLE IF NOT EXISTS invoice_email_logs (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  cc_email TEXT,
  subject TEXT NOT NULL,
  message TEXT,
  delivery_mode TEXT NOT NULL CHECK(delivery_mode IN ('resend', 'mailto_handoff')),
  status TEXT NOT NULL CHECK(status IN ('sent', 'logged', 'failed')),
  provider_message_id TEXT,
  error_message TEXT,
  sent_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_invoice_email_logs_invoice ON invoice_email_logs(invoice_id);
