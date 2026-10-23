CREATE OR REPLACE FUNCTION public.wake_agent_runner() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
-- Managed /api/public/team-background schedule now owns progression with a lease and cooldown.
-- No immediate self-invocation: avoids stale published runners and unbounded recursive chains.
RETURN;
END $$;
COMMENT ON FUNCTION public.wake_agent_runner() IS 'Compatibility no-op; managed team-background schedule owns bounded mission progression.';