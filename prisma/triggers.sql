-- DietDesk PostgreSQL Integrity Constraints & Triggers (12_DATABASE_DESIGN §4)

-- 1. Partial unique index: at most one active (undischarged) patient per bed
CREATE UNIQUE INDEX IF NOT EXISTS "Patient_bedId_active_unique"
  ON "Patient" ("bedId")
  WHERE "dischargedAt" IS NULL;

-- 2. Partial unique index: at most one open DietEntry per patient
CREATE UNIQUE INDEX IF NOT EXISTS "DietEntry_patientId_open_unique"
  ON "DietEntry" ("patientId")
  WHERE "validTo" IS NULL;

-- 3. Immutable trigger function (blocks UPDATE and DELETE)
CREATE OR REPLACE FUNCTION prevent_immutable_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable (% not allowed)', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

-- Apply to Snapshot, SnapshotLine, AuditLog
DROP TRIGGER IF EXISTS trg_snapshot_immutable ON "Snapshot";
CREATE TRIGGER trg_snapshot_immutable
  BEFORE UPDATE OR DELETE ON "Snapshot"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

DROP TRIGGER IF EXISTS trg_snapshot_line_immutable ON "SnapshotLine";
CREATE TRIGGER trg_snapshot_line_immutable
  BEFORE UPDATE OR DELETE ON "SnapshotLine"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON "AuditLog";
CREATE TRIGGER trg_audit_log_immutable
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_mutation();

-- 4. Check constraints for "Other" sibling text columns (BR-14 / 12_DATABASE_DESIGN §2a)
ALTER TABLE "Patient" DROP CONSTRAINT IF EXISTS chk_patient_outcome_other;
ALTER TABLE "Patient" ADD CONSTRAINT chk_patient_outcome_other
  CHECK ("outcome" <> 'OTHER' OR ("outcomeOtherText" IS NOT NULL AND char_length(trim("outcomeOtherText")) >= 3));

ALTER TABLE "ShortageEntry" DROP CONSTRAINT IF EXISTS chk_shortage_reason_other;
ALTER TABLE "ShortageEntry" ADD CONSTRAINT chk_shortage_reason_other
  CHECK ("reason" <> 'OTHER' OR ("reasonOtherText" IS NOT NULL AND char_length(trim("reasonOtherText")) >= 3));

ALTER TABLE "WardMealCheck" DROP CONSTRAINT IF EXISTS chk_meal_check_reason_other;
ALTER TABLE "WardMealCheck" ADD CONSTRAINT chk_meal_check_reason_other
  CHECK ("reason" <> 'OTHER' OR ("reasonOtherText" IS NOT NULL AND char_length(trim("reasonOtherText")) >= 3));

ALTER TABLE "SpecialSituation" DROP CONSTRAINT IF EXISTS chk_situation_reason_other;
ALTER TABLE "SpecialSituation" ADD CONSTRAINT chk_situation_reason_other
  CHECK ("reason" <> 'OTHER' OR ("reasonText" IS NOT NULL AND char_length(trim("reasonText")) >= 3));

ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS chk_order_return_other;
ALTER TABLE "Order" ADD CONSTRAINT chk_order_return_other
  CHECK ("returnCategory" <> 'OTHER' OR ("returnOtherText" IS NOT NULL AND char_length(trim("returnOtherText")) >= 3));

ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS chk_order_cancel_other;
ALTER TABLE "Order" ADD CONSTRAINT chk_order_cancel_other
  CHECK ("cancelCategory" <> 'OTHER' OR ("cancelOtherText" IS NOT NULL AND char_length(trim("cancelOtherText")) >= 3));
