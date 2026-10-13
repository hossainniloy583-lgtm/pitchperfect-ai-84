-- Count pre-ledger usage too: quota held = settled counter + live pending reservations.
CREATE OR REPLACE FUNCTION public.reserve_usage(_user_id uuid, _kind text, _key text, _period text, _limit integer, _tier text, _ref text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _row public.usage_ledger;
  _used integer;
  _pending integer;
BEGIN
  INSERT INTO public.usage_periods (user_id, billing_period, analysis_limit)
  VALUES (_user_id, _period, 0) ON CONFLICT DO NOTHING;
  SELECT CASE _kind WHEN 'analysis' THEN analyses_used WHEN 'lead_reveal' THEN lead_reveals_used ELSE outreach_used END
    INTO _used FROM public.usage_periods WHERE user_id = _user_id AND billing_period = _period FOR UPDATE;

  SELECT * INTO _row FROM public.usage_ledger WHERE user_id = _user_id AND kind = _kind AND idempotency_key = _key;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', _row.status IN ('pending','succeeded'), 'id', _row.id, 'status', _row.status, 'replay', true);
  END IF;

  SELECT coalesce(sum(quantity), 0) INTO _pending FROM public.usage_ledger
  WHERE user_id = _user_id AND billing_period = _period AND kind = _kind
    AND status = 'pending' AND created_at > now() - interval '15 minutes';
  IF _limit IS NOT NULL AND coalesce(_used, 0) + _pending >= _limit THEN
    RETURN jsonb_build_object('ok', false, 'status', 'over_limit', 'used', coalesce(_used, 0), 'pending', _pending, 'limit', _limit);
  END IF;

  INSERT INTO public.usage_ledger (user_id, billing_period, kind, idempotency_key, effective_tier, quota_limit, ref_id)
  VALUES (_user_id, _period, _kind, _key, _tier, coalesce(_limit, -1), _ref)
  RETURNING * INTO _row;
  RETURN jsonb_build_object('ok', true, 'id', _row.id, 'status', 'pending', 'replay', false);
END $$;
REVOKE ALL ON FUNCTION public.reserve_usage(uuid, text, text, text, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_usage(uuid, text, text, text, integer, text, text) TO service_role;