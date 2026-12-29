-- Ledger rules enforced by the database, independent of application code.
-- Standard PostgreSQL only (portable to any provider).

ALTER TABLE "app"."JournalLine" ADD CONSTRAINT "JournalLine_amount_positive" CHECK ("amount" > 0);

-- The server clock decides when an entry was posted.
CREATE FUNCTION "app"."stamp_posted_at"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."postedAt" := now();
  RETURN NEW;
END $$;
CREATE TRIGGER "stamp_posted_at" BEFORE INSERT ON "app"."JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION "app"."stamp_posted_at"();

-- Lines can only be added in the transaction that created their entry.
CREATE FUNCTION "app"."lines_only_with_new_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT "postedAt" FROM "app"."JournalEntry" WHERE "id" = NEW."entryId")
     IS DISTINCT FROM now()::timestamptz(3) THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: cannot add lines to a posted entry';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "lines_only_with_new_entry" BEFORE INSERT ON "app"."JournalLine"
  FOR EACH ROW EXECUTE FUNCTION "app"."lines_only_with_new_entry"();

-- Every entry must balance when the transaction commits.
CREATE FUNCTION "app"."assert_entry_balanced"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target text;
  n int;
  diff numeric;
BEGIN
  IF TG_TABLE_NAME = 'JournalEntry' THEN target := NEW."id"; ELSE target := NEW."entryId"; END IF;
  SELECT count(*), COALESCE(sum(CASE WHEN "side" = 'DEBIT' THEN "amount" ELSE -"amount" END), 0)
    INTO n, diff FROM "app"."JournalLine" WHERE "entryId" = target;
  IF n < 2 OR diff <> 0 THEN
    RAISE EXCEPTION 'LEDGER_UNBALANCED: entry % has % lines, difference %', target, n, diff;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "entry_balanced" AFTER INSERT ON "app"."JournalEntry"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "app"."assert_entry_balanced"();
CREATE CONSTRAINT TRIGGER "line_balanced" AFTER INSERT ON "app"."JournalLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "app"."assert_entry_balanced"();

-- Posted records are never edited or removed. Only an entry's notes may change.
CREATE FUNCTION "app"."reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABLE: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END $$;
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."JournalLine"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();
CREATE TRIGGER "no_delete" BEFORE DELETE ON "app"."JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();
CREATE TRIGGER "no_change" BEFORE UPDATE OR DELETE ON "app"."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION "app"."reject_change"();

CREATE FUNCTION "app"."only_notes_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'notes') IS DISTINCT FROM (to_jsonb(OLD) - 'notes') THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: only notes can change on a posted entry';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "only_notes_change" BEFORE UPDATE ON "app"."JournalEntry"
  FOR EACH ROW EXECUTE FUNCTION "app"."only_notes_change"();

-- An account's type and kind are fixed, so past reports cannot silently change meaning.
CREATE FUNCTION "app"."account_type_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."type" <> OLD."type" OR NEW."kind" <> OLD."kind" THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: account type and kind cannot change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "account_type_fixed" BEFORE UPDATE ON "app"."LedgerAccount"
  FOR EACH ROW EXECUTE FUNCTION "app"."account_type_fixed"();
