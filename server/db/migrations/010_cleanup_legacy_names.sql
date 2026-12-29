-- Clean up any remaining legacy company names and '$' signs inside pre-seeded approvals and orchestrator run logs
UPDATE agent_authority_approvals
SET title = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      title,
      'Meridian FinTech Holdings', 'Commercial Bank of Ethiopia Digital'),
      'Polaris Robotics Inc.', 'Awash Robotics & Automation'),
      'Kestrel BioHealth Labs', 'Addis BioHealth Diagnostics'),
      'Halcyon Legal Group', 'Abyssinia Legal & Advisory PLC'),
      'Cobalt Freight Systems', 'Sheger Logistics & Freight Tech'),
      'Veridian Digital Media', 'Zema Digital Media Studio'),
      'NordicPulse Energy', 'Abay Energy & Grid Analytics'),
      'AtelierCode Collective', 'Kality Dev Collective PLC'),
    rationale = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      REPLACE(rationale, '$', 'ETB '),
      'Meridian FinTech Holdings', 'Commercial Bank of Ethiopia Digital'),
      'Polaris Robotics Inc.', 'Awash Robotics & Automation'),
      'Kestrel BioHealth Labs', 'Addis BioHealth Diagnostics'),
      'Halcyon Legal Group', 'Abyssinia Legal & Advisory PLC'),
      'Cobalt Freight Systems', 'Sheger Logistics & Freight Tech'),
      'Veridian Digital Media', 'Zema Digital Media Studio'),
      'NordicPulse Energy', 'Abay Energy & Grid Analytics'),
      'AtelierCode Collective', 'Kality Dev Collective PLC');

UPDATE orchestrator_runs
SET task_prompt = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      task_prompt,
      'Meridian FinTech Holdings', 'Commercial Bank of Ethiopia Digital'),
      'Polaris Robotics Inc.', 'Awash Robotics & Automation'),
      'Cobalt Freight Systems', 'Sheger Logistics & Freight Tech'),
      'Halcyon Legal Group', 'Abyssinia Legal & Advisory PLC'),
      '$', 'ETB '),
    consolidated_brief = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      consolidated_brief,
      'Meridian FinTech Holdings', 'Commercial Bank of Ethiopia Digital'),
      'Polaris Robotics Inc.', 'Awash Robotics & Automation'),
      'Cobalt Freight Systems', 'Sheger Logistics & Freight Tech'),
      'Halcyon Legal Group', 'Abyssinia Legal & Advisory PLC'),
      '$', 'ETB '),
    agent_outputs_json = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
      agent_outputs_json,
      'Meridian FinTech Holdings', 'Commercial Bank of Ethiopia Digital'),
      'Polaris Robotics Inc.', 'Awash Robotics & Automation'),
      'Cobalt Freight Systems', 'Sheger Logistics & Freight Tech'),
      'Halcyon Legal Group', 'Abyssinia Legal & Advisory PLC'),
      '$', 'ETB ');
