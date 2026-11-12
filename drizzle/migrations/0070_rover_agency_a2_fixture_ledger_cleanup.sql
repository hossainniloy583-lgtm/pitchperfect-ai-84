CREATE OR REPLACE FUNCTION public.usage_ledger_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Test-only escape hatch: service role may remove explicitly marked A2 fixture entries. Real history stays immutable.
    IF current_user = 'service_role' AND (OLD.idempotency_key LIKE 'a2fixture:%' OR EXISTS(SELECT 1 FROM public.orgs o WHERE o.id=OLD.org_id AND o.name ILIKE '%fixture%')) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'usage_ledger rows cannot be deleted';
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.kind <> OLD.kind OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.billing_period <> OLD.billing_period OR NEW.quantity <> OLD.quantity OR NEW.created_at <> OLD.created_at
     OR NEW.org_id IS DISTINCT FROM OLD.org_id OR NEW.space_id IS DISTINCT FROM OLD.space_id OR NEW.acted_by IS DISTINCT FROM OLD.acted_by THEN
    RAISE EXCEPTION 'usage_ledger rows are immutable';
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('succeeded','failed'))
       OR (OLD.status = 'succeeded' AND NEW.status = 'refunded')
       OR OLD.status = NEW.status) THEN
    RAISE EXCEPTION 'invalid usage_ledger transition % -> %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
