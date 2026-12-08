-- =====================================================================
-- 202612082000_shipani_downtime_rule_key.sql  (owner: Shipani)
-- The downtime rule key is DOWNTIME_GRACE_HRS (used by Money Out exceptions).
-- An earlier Material In seed created it as DOWNTIME_THRESHOLD_HRS – rename it back.
-- =====================================================================

-- Rename when only the old key exists
UPDATE business_rules br
  LEFT JOIN business_rules g ON g.rule_key = 'DOWNTIME_GRACE_HRS'
   SET br.rule_key = 'DOWNTIME_GRACE_HRS', br.label = 'Downtime grace period'
 WHERE br.rule_key = 'DOWNTIME_THRESHOLD_HRS' AND g.id IS NULL;

-- If both exist, drop the old one (only when it was never edited)
DELETE br FROM business_rules br
  LEFT JOIN business_rule_history h ON h.rule_id = br.id
 WHERE br.rule_key = 'DOWNTIME_THRESHOLD_HRS' AND h.id IS NULL;
