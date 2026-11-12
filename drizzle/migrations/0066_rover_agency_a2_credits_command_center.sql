ALTER TABLE public.usage_ledger
  ADD COLUMN org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE,
  ADD COLUMN space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
  ADD COLUMN acted_by uuid;
CREATE INDEX a2_usage_pool_idx ON public.usage_ledger(user_id,billing_period,kind,status,created_at);
CREATE INDEX a2_usage_client_idx ON public.usage_ledger(org_id,space_id,billing_period,kind,status) WHERE org_id IS NOT NULL;

CREATE TABLE public.client_allowances (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('analysis','lead_reveal','outreach')),
  monthly_limit integer CHECK(monthly_limit IS NULL OR monthly_limit >= 0),
  alert_at_pct integer NOT NULL DEFAULT 80 CHECK(alert_at_pct BETWEEN 1 AND 100),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(org_id,space_id,kind),
  FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
REVOKE ALL ON public.client_allowances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_allowances TO authenticated;
GRANT ALL ON public.client_allowances TO service_role;
ALTER TABLE public.client_allowances ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_allowances_admin_read ON public.client_allowances FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=client_allowances.org_id AND m.user_id=auth.uid() AND m.role IN ('owner','admin')));

CREATE TABLE public.agency_billing_settings (
  org_id uuid PRIMARY KEY REFERENCES public.orgs(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'USD' CHECK(currency ~ '^[A-Z]{3}$'),
  analysis_unit_cost numeric(14,6) CHECK(analysis_unit_cost >= 0),
  lead_reveal_unit_cost numeric(14,6) CHECK(lead_reveal_unit_cost >= 0),
  outreach_unit_cost numeric(14,6) CHECK(outreach_unit_cost >= 0),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.agency_billing_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agency_billing_settings TO authenticated;
GRANT ALL ON public.agency_billing_settings TO service_role;
ALTER TABLE public.agency_billing_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY agency_billing_admin_read ON public.agency_billing_settings FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=agency_billing_settings.org_id AND m.user_id=auth.uid() AND m.role IN ('owner','admin')));

CREATE TABLE public.client_retainers (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  monthly_retainer numeric(14,2) CHECK(monthly_retainer IS NULL OR monthly_retainer >= 0),
  currency text CHECK(currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(org_id,space_id),
  FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
REVOKE ALL ON public.client_retainers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_retainers TO authenticated;
GRANT ALL ON public.client_retainers TO service_role;
ALTER TABLE public.client_retainers ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_retainers_admin_read ON public.client_retainers FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=client_retainers.org_id AND m.user_id=auth.uid() AND m.role IN ('owner','admin')));

CREATE TABLE public.agency_usage_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('analysis','lead_reveal','outreach')),
  period text NOT NULL,
  threshold integer NOT NULL CHECK(threshold IN (80,100)),
  used integer NOT NULL,
  quota_limit integer NOT NULL,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX a2_alert_dedupe_idx ON public.agency_usage_alerts(org_id,coalesce(space_id,'00000000-0000-0000-0000-000000000000'::uuid),kind,period,threshold);
REVOKE ALL ON public.agency_usage_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.agency_usage_alerts TO service_role;
ALTER TABLE public.agency_usage_alerts ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.agency_weekly_briefs (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  week_start date NOT NULL,
  message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(org_id,user_id,week_start),
  FOREIGN KEY(org_id,user_id) REFERENCES public.members(org_id,user_id) ON DELETE CASCADE
);
REVOKE ALL ON public.agency_weekly_briefs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.agency_weekly_briefs TO service_role;
ALTER TABLE public.agency_weekly_briefs ENABLE ROW LEVEL SECURITY;

CREATE INDEX a2_analyses_scope_created ON public.analyses(space_id,created_at) WHERE org_id IS NOT NULL;
CREATE INDEX a2_activities_scope_kind_created ON public.prospect_activities(space_id,kind,created_at) WHERE org_id IS NOT NULL;
CREATE INDEX a2_deals_scope_outcome ON public.deals(space_id,outcome) WHERE org_id IS NOT NULL;
CREATE INDEX a2_artifacts_scope_status ON public.agent_artifacts(space_id,status,user_id) WHERE org_id IS NOT NULL;
CREATE INDEX a2_missions_scope ON public.agent_missions(space_id,id) WHERE org_id IS NOT NULL;
CREATE INDEX a2_tasks_open ON public.tasks(space_id,completed_at,archived_at);

CREATE OR REPLACE FUNCTION public.usage_ledger_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'usage_ledger rows cannot be deleted'; END IF;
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

CREATE OR REPLACE FUNCTION public.reserve_agency_usage(_actor_id uuid,_owner_id uuid,_org_id uuid,_space_id uuid,_kind text,_key text,_period text,_pool_limit integer,_tier text,_ref text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _row public.usage_ledger; _used integer; _pending integer; _client_used integer; _client_limit integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.orgs o WHERE o.id=_org_id AND o.created_by=_owner_id) THEN RAISE EXCEPTION 'Agency owner mismatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=_org_id AND m.user_id=_actor_id AND m.role IN ('owner','admin','manager','member')) THEN RAISE EXCEPTION 'Agency staff access required'; END IF;
  INSERT INTO public.usage_periods(user_id,billing_period,analysis_limit) VALUES(_owner_id,_period,0) ON CONFLICT DO NOTHING;
  SELECT CASE _kind WHEN 'analysis' THEN analyses_used WHEN 'lead_reveal' THEN lead_reveals_used ELSE outreach_used END
    INTO _used FROM public.usage_periods WHERE user_id=_owner_id AND billing_period=_period FOR UPDATE;
  SELECT * INTO _row FROM public.usage_ledger WHERE user_id=_owner_id AND kind=_kind AND idempotency_key=_key;
  IF FOUND THEN RETURN jsonb_build_object('ok',_row.status IN ('pending','succeeded'),'id',_row.id,'status',_row.status,'replay',true); END IF;
  SELECT monthly_limit INTO _client_limit FROM public.client_allowances WHERE org_id=_org_id AND space_id=_space_id AND kind=_kind;
  SELECT coalesce(sum(quantity),0) INTO _pending FROM public.usage_ledger WHERE user_id=_owner_id AND billing_period=_period AND kind=_kind AND status='pending' AND created_at>now()-interval '15 minutes';
  IF _client_limit IS NOT NULL THEN
    SELECT coalesce(sum(quantity),0) INTO _client_used FROM public.usage_ledger WHERE org_id=_org_id AND space_id=_space_id AND billing_period=_period AND kind=_kind AND (status='succeeded' OR (status='pending' AND created_at>now()-interval '15 minutes'));
    IF _client_used>=_client_limit THEN RETURN jsonb_build_object('ok',false,'status','client_over_limit','used',_client_used,'limit',_client_limit); END IF;
  END IF;
  IF _pool_limit IS NOT NULL AND coalesce(_used,0)+_pending>=_pool_limit THEN RETURN jsonb_build_object('ok',false,'status','over_limit','used',coalesce(_used,0),'pending',_pending,'limit',_pool_limit); END IF;
  INSERT INTO public.usage_ledger(user_id,billing_period,kind,idempotency_key,effective_tier,quota_limit,ref_id,org_id,space_id,acted_by)
    VALUES(_owner_id,_period,_kind,_key,_tier,coalesce(_pool_limit,-1),_ref,_org_id,_space_id,_actor_id) RETURNING * INTO _row;
  RETURN jsonb_build_object('ok',true,'id',_row.id,'status','pending','replay',false);
END $$;
REVOKE ALL ON FUNCTION public.reserve_agency_usage(uuid,uuid,uuid,uuid,text,text,text,integer,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_agency_usage(uuid,uuid,uuid,uuid,text,text,text,integer,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.queue_agency_usage_alerts(_ledger_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _row public.usage_ledger; _used integer; _client_used integer; _client record; _t integer;
BEGIN
  SELECT * INTO _row FROM public.usage_ledger WHERE id=_ledger_id;
  IF _row.org_id IS NULL THEN RETURN; END IF;
  SELECT CASE _row.kind WHEN 'analysis' THEN analyses_used WHEN 'lead_reveal' THEN lead_reveals_used ELSE outreach_used END INTO _used
    FROM public.usage_periods WHERE user_id=_row.user_id AND billing_period=_row.billing_period;
  IF _row.quota_limit>0 THEN FOREACH _t IN ARRAY ARRAY[80,100] LOOP
    IF coalesce(_used,0)*100 >= _row.quota_limit*_t THEN
      INSERT INTO public.agency_usage_alerts(org_id,space_id,kind,period,threshold,used,quota_limit) VALUES(_row.org_id,NULL,_row.kind,_row.billing_period,_t,_used,_row.quota_limit) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP; END IF;
  IF _row.space_id IS NOT NULL THEN
    SELECT * INTO _client FROM public.client_allowances WHERE org_id=_row.org_id AND space_id=_row.space_id AND kind=_row.kind AND monthly_limit IS NOT NULL;
    IF FOUND THEN
      SELECT coalesce(sum(quantity),0) INTO _client_used FROM public.usage_ledger WHERE org_id=_row.org_id AND space_id=_row.space_id AND billing_period=_row.billing_period AND kind=_row.kind AND status='succeeded';
      FOREACH _t IN ARRAY ARRAY[_client.alert_at_pct,100] LOOP
        IF _client.monthly_limit>0 AND _client_used*100>=_client.monthly_limit*_t THEN
          INSERT INTO public.agency_usage_alerts(org_id,space_id,kind,period,threshold,used,quota_limit) VALUES(_row.org_id,_row.space_id,_row.kind,_row.billing_period,_t,_client_used,_client.monthly_limit) ON CONFLICT DO NOTHING;
        END IF;
      END LOOP;
    END IF;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.queue_agency_usage_alerts(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_agency_usage_alerts(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.settle_usage(_id uuid,_status text,_reason text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _row public.usage_ledger; _delta integer:=0;
BEGIN
  SELECT * INTO _row FROM public.usage_ledger WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF _row.status=_status THEN RETURN _row.status; END IF;
  UPDATE public.usage_ledger SET status=_status,settled_at=now(),reason=coalesce(_reason,reason) WHERE id=_id;
  IF _status='succeeded' THEN _delta:=_row.quantity; ELSIF _status='refunded' THEN _delta:=-_row.quantity; END IF;
  IF _delta<>0 THEN UPDATE public.usage_periods SET
    analyses_used=CASE WHEN _row.kind='analysis' THEN greatest(0,analyses_used+_delta) ELSE analyses_used END,
    lead_reveals_used=CASE WHEN _row.kind='lead_reveal' THEN greatest(0,lead_reveals_used+_delta) ELSE lead_reveals_used END,
    outreach_used=CASE WHEN _row.kind='outreach' THEN greatest(0,outreach_used+_delta) ELSE outreach_used END
    WHERE user_id=_row.user_id AND billing_period=_row.billing_period; END IF;
  IF _status='succeeded' AND _row.org_id IS NOT NULL THEN PERFORM public.queue_agency_usage_alerts(_id); END IF;
  RETURN _status;
END $$;
REVOKE ALL ON FUNCTION public.settle_usage(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.settle_usage(uuid,text,text) TO service_role;
