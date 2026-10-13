-- Temporary plan overrides (trials, comps, tests): explicit reason + expiry, never silent.
CREATE TABLE public.entitlement_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tier text NOT NULL CHECK (tier IN ('Free','Starter','Pro','Agency')),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  expires_at timestamptz NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entitlement_overrides_user_idx ON public.entitlement_overrides (user_id, expires_at DESC);
GRANT SELECT ON public.entitlement_overrides TO authenticated;
GRANT ALL ON public.entitlement_overrides TO service_role;
ALTER TABLE public.entitlement_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own overrides" ON public.entitlement_overrides FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- Append-only usage ledger: one row per billable attempt, keyed for idempotent retries.
CREATE TABLE public.usage_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  billing_period text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('analysis','lead_reveal','outreach')),
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  ref_id text,
  effective_tier text NOT NULL,
  quota_limit integer NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (user_id, kind, idempotency_key)
);
CREATE INDEX usage_ledger_period_idx ON public.usage_ledger (user_id, billing_period, kind, status);
GRANT SELECT ON public.usage_ledger TO authenticated;
GRANT ALL ON public.usage_ledger TO service_role;
ALTER TABLE public.usage_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own ledger" ON public.usage_ledger FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- Ledger history is immutable: no deletes; only forward status transitions.
CREATE OR REPLACE FUNCTION public.usage_ledger_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'usage_ledger rows cannot be deleted'; END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.kind <> OLD.kind OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.billing_period <> OLD.billing_period OR NEW.quantity <> OLD.quantity OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'usage_ledger rows are immutable';
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('succeeded','failed'))
       OR (OLD.status = 'succeeded' AND NEW.status = 'refunded')
       OR OLD.status = NEW.status) THEN
    RAISE EXCEPTION 'invalid usage_ledger transition % -> %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usage_ledger_guard BEFORE UPDATE OR DELETE ON public.usage_ledger FOR EACH ROW EXECUTE FUNCTION public.usage_ledger_guard();

-- Reserve one unit atomically. Pending reservations older than 15 minutes stop holding quota.
CREATE OR REPLACE FUNCTION public.reserve_usage(_user_id uuid, _kind text, _key text, _period text, _limit integer, _tier text, _ref text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _row public.usage_ledger;
  _held integer;
BEGIN
  INSERT INTO public.usage_periods (user_id, billing_period, analysis_limit)
  VALUES (_user_id, _period, 0) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM public.usage_periods WHERE user_id = _user_id AND billing_period = _period FOR UPDATE;

  SELECT * INTO _row FROM public.usage_ledger WHERE user_id = _user_id AND kind = _kind AND idempotency_key = _key;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', _row.status IN ('pending','succeeded'), 'id', _row.id, 'status', _row.status, 'replay', true);
  END IF;

  SELECT coalesce(sum(quantity), 0) INTO _held FROM public.usage_ledger
  WHERE user_id = _user_id AND billing_period = _period AND kind = _kind
    AND (status = 'succeeded' OR (status = 'pending' AND created_at > now() - interval '15 minutes'));
  IF _limit IS NOT NULL AND _held >= _limit THEN
    RETURN jsonb_build_object('ok', false, 'status', 'over_limit', 'used', _held, 'limit', _limit);
  END IF;

  INSERT INTO public.usage_ledger (user_id, billing_period, kind, idempotency_key, effective_tier, quota_limit, ref_id)
  VALUES (_user_id, _period, _kind, _key, _tier, coalesce(_limit, -1), _ref)
  RETURNING * INTO _row;
  RETURN jsonb_build_object('ok', true, 'id', _row.id, 'status', 'pending', 'replay', false);
END $$;

-- Settle a reservation and keep the usage_periods counters in step with the ledger.
CREATE OR REPLACE FUNCTION public.settle_usage(_id uuid, _status text, _reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _row public.usage_ledger;
  _delta integer := 0;
BEGIN
  SELECT * INTO _row FROM public.usage_ledger WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF _row.status = _status THEN RETURN _row.status; END IF;
  UPDATE public.usage_ledger SET status = _status, settled_at = now(), reason = coalesce(_reason, reason) WHERE id = _id;
  IF _status = 'succeeded' THEN _delta := _row.quantity; ELSIF _status = 'refunded' THEN _delta := -_row.quantity; END IF;
  IF _delta <> 0 THEN
    UPDATE public.usage_periods SET
      analyses_used = CASE WHEN _row.kind = 'analysis' THEN greatest(0, analyses_used + _delta) ELSE analyses_used END,
      lead_reveals_used = CASE WHEN _row.kind = 'lead_reveal' THEN greatest(0, lead_reveals_used + _delta) ELSE lead_reveals_used END,
      outreach_used = CASE WHEN _row.kind = 'outreach' THEN greatest(0, outreach_used + _delta) ELSE outreach_used END
    WHERE user_id = _row.user_id AND billing_period = _row.billing_period;
  END IF;
  RETURN _status;
END $$;

REVOKE ALL ON FUNCTION public.reserve_usage(uuid, text, text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_usage(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_usage(uuid, text, text, text, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_usage(uuid, text, text) TO service_role;