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

-- 5. SupplierAgreement & VendorReview integrity constraints (v3 §8)
ALTER TABLE "SupplierAgreement" DROP CONSTRAINT IF EXISTS chk_agreement_dates;
ALTER TABLE "SupplierAgreement" ADD CONSTRAINT chk_agreement_dates
  CHECK ("endDate" >= "startDate");

ALTER TABLE "SupplierAgreement" DROP CONSTRAINT IF EXISTS chk_agreement_ended_reason_other;
ALTER TABLE "SupplierAgreement" ADD CONSTRAINT chk_agreement_ended_reason_other
  CHECK ("endedReason" <> 'OTHER' OR ("endedReasonOther" IS NOT NULL AND char_length(trim("endedReasonOther")) >= 3));

ALTER TABLE "VendorReview" DROP CONSTRAINT IF EXISTS chk_vendor_review_reason_other;
ALTER TABLE "VendorReview" ADD CONSTRAINT chk_vendor_review_reason_other
  CHECK ("reason" <> 'OTHER' OR ("reasonOther" IS NOT NULL AND char_length(trim("reasonOther")) >= 3));

-- 6. DB-level non-overlap guard for Standby agreements (at most one active standby vendor for overlapping dates)
CREATE OR REPLACE FUNCTION check_standby_agreement_no_overlap()
RETURNS trigger AS $$
BEGIN
  IF NEW."type" = 'STANDBY' THEN
    IF EXISTS (
      SELECT 1 FROM "SupplierAgreement" sa
      WHERE sa."id" <> NEW."id"
        AND sa."type" = 'STANDBY'
        AND sa."startDate" <= NEW."endDate"
        AND sa."endDate" >= NEW."startDate"
    ) THEN
      RAISE EXCEPTION 'AGREEMENT_OVERLAP: Another standby meal vendor already covers these dates.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_standby_agreement_no_overlap ON "SupplierAgreement";
CREATE TRIGGER trg_standby_agreement_no_overlap
  BEFORE INSERT OR UPDATE ON "SupplierAgreement"
  FOR EACH ROW EXECUTE FUNCTION check_standby_agreement_no_overlap();

-- 7. DB-level non-overlap guard for AgreementScope (food groups / items across overlapping dates)
CREATE OR REPLACE FUNCTION check_agreement_scope_no_overlap()
RETURNS trigger AS $$
DECLARE
  v_start TEXT;
  v_end TEXT;
BEGIN
  IF NEW."excluded" = TRUE THEN
    RETURN NEW;
  END IF;

  SELECT sa."startDate", sa."endDate" INTO v_start, v_end
  FROM "SupplierAgreement" sa
  WHERE sa."id" = NEW."agreementId";

  IF NEW."groupNo" IS NOT NULL AND NEW."foodItemId" IS NULL THEN
    IF EXISTS (
      SELECT 1
      FROM "AgreementScope" sc
      JOIN "SupplierAgreement" sa ON sa."id" = sc."agreementId"
      WHERE sc."agreementId" <> NEW."agreementId"
        AND sc."excluded" = FALSE
        AND sc."groupNo" = NEW."groupNo"
        AND sc."foodItemId" IS NULL
        AND sa."startDate" <= v_end
        AND sa."endDate" >= v_start
    ) THEN
      RAISE EXCEPTION 'AGREEMENT_OVERLAP: Another supplier already supplies group % for these dates.', NEW."groupNo";
    END IF;
  END IF;

  IF NEW."foodItemId" IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM "AgreementScope" sc
      JOIN "SupplierAgreement" sa ON sa."id" = sc."agreementId"
      WHERE sc."agreementId" <> NEW."agreementId"
        AND sc."excluded" = FALSE
        AND sc."foodItemId" = NEW."foodItemId"
        AND sa."startDate" <= v_end
        AND sa."endDate" >= v_start
    ) THEN
      RAISE EXCEPTION 'AGREEMENT_OVERLAP: Another supplier already supplies this item for these dates.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_agreement_scope_no_overlap ON "AgreementScope";
CREATE TRIGGER trg_agreement_scope_no_overlap
  BEFORE INSERT OR UPDATE ON "AgreementScope"
  FOR EACH ROW EXECUTE FUNCTION check_agreement_scope_no_overlap();

-- 8. Immutable User.username trigger (v6 C-13.3 / §7)
CREATE OR REPLACE FUNCTION prevent_username_change()
RETURNS trigger AS $$
BEGIN
  IF NEW."username" IS DISTINCT FROM OLD."username" THEN
    RAISE EXCEPTION 'USERNAME_IMMUTABLE: Username cannot be changed once created.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_username_immutable ON "User";
CREATE TRIGGER trg_user_username_immutable
  BEFORE UPDATE ON "User"
  FOR EACH ROW EXECUTE FUNCTION prevent_username_change();
