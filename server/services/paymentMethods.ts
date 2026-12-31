import type Database from 'better-sqlite3';

export class PaymentMethodError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'PaymentMethodError';
  }
}

type PaymentMethodRow = {
  id: string;
  method_code: string;
  display_name: string;
  method_type: 'mobile_wallet' | 'bank_transfer' | 'gateway';
  enabled: number;
  account_name: string;
  account_identifier: string;
  branch_name: string;
  instructions: string;
  requires_provider_api: number;
  updated_by_email: string | null;
  updated_at: string;
};

function mapPaymentMethod(row: PaymentMethodRow) {
  return {
    id: row.id,
    methodCode: row.method_code,
    displayName: row.display_name,
    methodType: row.method_type,
    enabled: Boolean(row.enabled),
    accountName: row.account_name,
    accountIdentifier: row.account_identifier,
    branchName: row.branch_name,
    instructions: row.instructions,
    requiresProviderApi: Boolean(row.requires_provider_api),
    updatedByEmail: row.updated_by_email,
    updatedAt: row.updated_at,
  };
}

export function listAdminPaymentMethods(db: Database.Database) {
  const rows = db
    .prepare('SELECT * FROM payment_method_settings ORDER BY id')
    .all() as PaymentMethodRow[];
  return rows.map(mapPaymentMethod);
}

export function listEnabledPaymentMethods(db: Database.Database) {
  const rows = db
    .prepare(
      `SELECT * FROM payment_method_settings
       WHERE enabled = 1
       ORDER BY id`
    )
    .all() as PaymentMethodRow[];
  return rows.map((row) => ({
    methodCode: row.method_code,
    displayName: row.display_name,
    methodType: row.method_type,
    accountName: row.account_name,
    accountIdentifier: row.account_identifier,
    branchName: row.branch_name,
    instructions: row.instructions,
  }));
}

export function updateAdminPaymentMethod(
  db: Database.Database,
  methodCode: string,
  input: Record<string, unknown>,
  updatedByEmail: string
) {
  const allowedFields = new Set([
    'enabled',
    'accountName',
    'accountIdentifier',
    'branchName',
    'instructions',
  ]);
  const unknownFields = Object.keys(input).filter((key) => !allowedFields.has(key));
  if (unknownFields.length > 0) {
    throw new PaymentMethodError(`Unsupported payment method field: ${unknownFields[0]}`, 400, 'INVALID_FIELD');
  }
  if (typeof input.enabled !== 'boolean') {
    throw new PaymentMethodError('enabled must be true or false.', 400, 'INVALID_ENABLED');
  }

  const current = db
    .prepare('SELECT * FROM payment_method_settings WHERE method_code = ?')
    .get(methodCode) as PaymentMethodRow | undefined;
  if (!current) {
    throw new PaymentMethodError('Payment method not found.', 404, 'PAYMENT_METHOD_NOT_FOUND');
  }
  if (input.enabled && current.requires_provider_api) {
    throw new PaymentMethodError(
      'This gateway cannot be enabled until its official provider API and merchant access are configured.',
      409,
      'PROVIDER_API_NOT_CONFIGURED'
    );
  }

  const readText = (key: string, previous: string, maxLength: number) => {
    const raw = input[key] === undefined ? previous : input[key];
    if (typeof raw !== 'string' || raw.length > maxLength) {
      throw new PaymentMethodError(`${key} must be text no longer than ${maxLength} characters.`, 400, 'INVALID_FIELD_VALUE');
    }
    return raw.trim();
  };
  const accountName = readText('accountName', current.account_name, 160);
  const accountIdentifier = readText('accountIdentifier', current.account_identifier, 160);
  const branchName = readText('branchName', current.branch_name, 120);
  const instructions = readText('instructions', current.instructions, 1000);
  if (input.enabled && (!accountName || !accountIdentifier)) {
    throw new PaymentMethodError(
      'Enter the official account name and receiving account number or wallet identifier before enabling this method.',
      400,
      'OFFICIAL_ACCOUNT_REQUIRED'
    );
  }

  db.prepare(
    `UPDATE payment_method_settings
     SET enabled = ?, account_name = ?, account_identifier = ?, branch_name = ?,
         instructions = ?, updated_by_email = ?, updated_at = datetime('now')
     WHERE method_code = ?`
  ).run(
    input.enabled ? 1 : 0,
    accountName,
    accountIdentifier,
    branchName,
    instructions,
    updatedByEmail,
    methodCode
  );
  const updated = db
    .prepare('SELECT * FROM payment_method_settings WHERE method_code = ?')
    .get(methodCode) as PaymentMethodRow;
  return mapPaymentMethod(updated);
}
