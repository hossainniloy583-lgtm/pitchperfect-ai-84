ALTER TABLE public.agent_runner_config ADD COLUMN IF NOT EXISTS url text NOT NULL DEFAULT 'https://project--54bdd14a-6512-4239-a928-f05d3735fcbf.lovable.app/api/public/agents-runner';

CREATE OR REPLACE FUNCTION public.wake_agent_runner()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, net AS $$
DECLARE c record;
BEGIN
  SELECT url, token INTO c FROM public.agent_runner_config WHERE id = 1;
  IF c IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(url := c.url, headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || c.token), body := '{}'::jsonb, timeout_milliseconds := 60000);
END $$;
REVOKE ALL ON FUNCTION public.wake_agent_runner() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wake_agent_runner() TO service_role;

CREATE OR REPLACE FUNCTION public.agent_mission_wake_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'running' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'running') THEN
    PERFORM public.wake_agent_runner();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.agent_mission_wake_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS agent_missions_wake ON public.agent_missions;
CREATE TRIGGER agent_missions_wake AFTER INSERT OR UPDATE OF status ON public.agent_missions
FOR EACH ROW EXECUTE FUNCTION public.agent_mission_wake_trigger();