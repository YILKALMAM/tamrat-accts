ALTER TABLE subscription_resource_usage_daily
  ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'sample'
  CHECK (source_kind IN ('sample', 'live'));

ALTER TABLE api_usage_events
  ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'sample'
  CHECK (source_kind IN ('sample', 'live'));
