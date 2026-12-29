UPDATE agent_security_policies
SET fallback_models_json = '["gemini-helium","deterministic-telemetry-fallback"]'
WHERE fallback_models_json LIKE '%gemini-2.5-flash%';
