-- Only one receiving wallet per org per chain
CREATE UNIQUE INDEX wallet_one_receiving ON "Wallet"("organizationId","chainId") WHERE "isReceiving" = true;

-- Money must be non-negative
ALTER TABLE "Payment" ADD CONSTRAINT payment_amount_pos CHECK ("amountUnits" > 0 AND "feeUnits" >= 0 AND "netUnits" >= 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT ledger_amount_pos CHECK ("amountUnits" > 0);
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_totals CHECK ("totalUnits" >= 0 AND "paidUnits" >= 0);

-- Ledger and audit are append-only
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_tx_immutable BEFORE UPDATE OR DELETE ON "LedgerTransaction" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER payment_event_immutable BEFORE UPDATE OR DELETE ON "PaymentEvent" FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Every ledger transaction balances (checked at commit)
CREATE OR REPLACE FUNCTION ledger_balanced() RETURNS trigger AS $$
DECLARE d numeric; c numeric;
BEGIN
  SELECT COALESCE(SUM(CASE WHEN side='DEBIT' THEN "amountUnits" END),0),
         COALESCE(SUM(CASE WHEN side='CREDIT' THEN "amountUnits" END),0)
    INTO d, c FROM "LedgerEntry" WHERE "transactionId" = NEW."transactionId";
  IF d <> c THEN RAISE EXCEPTION 'ledger transaction % unbalanced: % vs %', NEW."transactionId", d, c; END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ledger_balanced_check AFTER INSERT ON "LedgerEntry"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_balanced();

-- Platform ledger accounts have a NULL organizationId, and Postgres treats NULLs as distinct in a
-- plain UNIQUE index, so @@unique([organizationId, code, currency]) cannot stop duplicate platform
-- accounts. This partial index does.
CREATE UNIQUE INDEX ledger_platform_account ON "LedgerAccount"("code", "currency") WHERE "organizationId" IS NULL;
