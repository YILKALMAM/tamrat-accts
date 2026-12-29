-- Convert platform organization, all registered customers, invoices, pricing versions,
-- API key labels, alerts, tickets, and approval records to Ethiopia & Ethiopian Birr (ETB)
UPDATE organizations
SET name = 'ACCTS Operations Ethiopia',
    country = 'Ethiopia',
    currency = 'ETB'
WHERE id = 'org_stratum';

UPDATE customers SET country = 'Ethiopia', currency = 'ETB';

UPDATE customers SET
  organization_name = 'Commercial Bank of Ethiopia Digital',
  contact_name = 'Selamawit Tesfaye',
  contact_email = 'selamawit.t@cbedigital.example',
  account_manager = 'Abebe Bikila',
  tax_rate_pct = 15.0
WHERE id = 'cust_meridian';

UPDATE customers SET
  organization_name = 'Addis BioHealth Diagnostics',
  contact_name = 'Dr. Dawit Bekele',
  contact_email = 'd.bekele@addisbiohealth.example',
  account_manager = 'Tigist Hailu',
  tax_rate_pct = 15.0
WHERE id = 'cust_kestrel';

UPDATE customers SET
  organization_name = 'Abyssinia Legal & Advisory PLC',
  contact_name = 'Hana Mekonnen',
  contact_email = 'h.mekonnen@abyssinialegal.example',
  account_manager = 'Abebe Bikila',
  tax_rate_pct = 15.0
WHERE id = 'cust_halcyon';

UPDATE customers SET
  organization_name = 'Sheger Logistics & Freight Tech',
  contact_name = 'Yohannes Alemu',
  contact_email = 'yohannes@shegerlogistics.example',
  account_manager = 'Mekdes Assefa',
  tax_rate_pct = 15.0
WHERE id = 'cust_cobalt';

UPDATE customers SET
  organization_name = 'Zema Digital Media Studio',
  contact_name = 'Betelhem Girma',
  contact_email = 'betelhem@zemamedia.example',
  account_manager = 'Mekdes Assefa',
  tax_rate_pct = 15.0
WHERE id = 'cust_veridian';

UPDATE customers SET
  organization_name = 'Awash Robotics & Automation',
  contact_name = 'Tewodros Kassahun',
  contact_email = 'tewodros@awashrobotics.example',
  account_manager = 'Tigist Hailu',
  tax_rate_pct = 15.0
WHERE id = 'cust_polaris';

UPDATE customers SET
  organization_name = 'Abay Energy & Grid Analytics',
  contact_name = 'Meron Tadesse',
  contact_email = 'meron@abayenergy.example',
  account_manager = 'Tigist Hailu',
  tax_rate_pct = 15.0
WHERE id = 'cust_nordic';

UPDATE customers SET
  organization_name = 'Kality Dev Collective PLC',
  contact_name = 'Natnael Desta',
  contact_email = 'natnael@kalitydev.example',
  account_manager = 'Mekdes Assefa',
  tax_rate_pct = 15.0
WHERE id = 'cust_atelier';

UPDATE api_keys SET name = 'CBE Digital Core Gateway' WHERE id = 'key_meridian_prod';
UPDATE api_keys SET name = 'Addis BioHealth RAG Pipeline' WHERE id = 'key_kestrel_rag';
UPDATE api_keys SET name = 'Abyssinia Legal Analyzer' WHERE id = 'key_halcyon_draft';
UPDATE api_keys SET name = 'Sheger Dispatch Agent' WHERE id = 'key_cobalt_ops';
UPDATE api_keys SET name = 'Zema Media Studio' WHERE id = 'key_veridian_gen';
UPDATE api_keys SET name = 'Awash Inference Cluster' WHERE id = 'key_polaris_fleet';
UPDATE api_keys SET name = 'Abay Load Forecaster' WHERE id = 'key_nordic_grid';
UPDATE api_keys SET name = 'Kality Sandbox Key' WHERE id = 'key_atelier_dev';

UPDATE invoices SET currency = 'ETB';
UPDATE pricing_versions SET currency = 'ETB';

UPDATE pricing_recommendations
SET rationale = REPLACE(
  REPLACE(
    REPLACE(rationale, 'Meridian and Halcyon', 'Commercial Bank of Ethiopia Digital and Abyssinia Legal'),
    'Polaris Robotics', 'Awash Robotics'
  ),
  '$', 'ETB '
);

UPDATE approval_workflows
SET title = REPLACE(REPLACE(title, 'Veridian Media', 'Zema Media'), '$', 'ETB '),
    summary = REPLACE(REPLACE(summary, 'Veridian Media', 'Zema Media'), '$', 'ETB ');

UPDATE notifications
SET title = REPLACE(REPLACE(REPLACE(title, 'Veridian Media', 'Zema Media'), 'Halcyon Legal', 'Abyssinia Legal'), '$', 'ETB '),
    message = REPLACE(REPLACE(REPLACE(message, 'Veridian Media', 'Zema Media'), 'Halcyon Legal', 'Abyssinia Legal'), '$', 'ETB ');

UPDATE fraud_alerts
SET llm_explanation = REPLACE(llm_explanation, 'Canadian subnet', 'Addis Ababa corporate subnet')
WHERE id = 'frd_veridian_spike';

UPDATE support_tickets
SET assigned_to = 'Abebe Bikila'
WHERE id = 'tkt_101';

UPDATE support_tickets
SET description = REPLACE(description, 'Cobalt Dispatch Agent', 'Sheger Dispatch Agent')
WHERE id = 'tkt_103';

UPDATE capacity_recommendations
SET target_resource = REPLACE(REPLACE(target_resource, 'Polaris Robotics Inc.', 'Awash Robotics'), 'Meridian FinTech', 'CBE Digital'),
    explanation = REPLACE(explanation, '$', 'ETB ');

UPDATE agent_authority_approvals
SET title = REPLACE(REPLACE(REPLACE(title, 'Halcyon Legal', 'Abyssinia Legal'), 'Veridian Media', 'Zema Media'), '$', 'ETB '),
    rationale = REPLACE(REPLACE(REPLACE(rationale, 'Halcyon Legal', 'Abyssinia Legal'), 'Veridian Media', 'Zema Media'), '$', 'ETB ');
