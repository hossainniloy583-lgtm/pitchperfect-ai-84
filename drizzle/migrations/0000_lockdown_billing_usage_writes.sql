-- Ensure client roles cannot write billing or usage data directly
REVOKE INSERT, UPDATE, DELETE ON public.subscriptions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.usage_periods FROM anon, authenticated;

-- Make the deny-by-default intent explicit with locked write policies.
-- No authenticated/anon role can ever satisfy these; only the service role
-- (which bypasses RLS) may write.
CREATE POLICY "subscriptions no client insert"
  ON public.subscriptions FOR INSERT TO authenticated, anon
  WITH CHECK (false);

CREATE POLICY "subscriptions no client update"
  ON public.subscriptions FOR UPDATE TO authenticated, anon
  USING (false) WITH CHECK (false);

CREATE POLICY "subscriptions no client delete"
  ON public.subscriptions FOR DELETE TO authenticated, anon
  USING (false);

CREATE POLICY "usage_periods no client insert"
  ON public.usage_periods FOR INSERT TO authenticated, anon
  WITH CHECK (false);

CREATE POLICY "usage_periods no client update"
  ON public.usage_periods FOR UPDATE TO authenticated, anon
  USING (false) WITH CHECK (false);

CREATE POLICY "usage_periods no client delete"
  ON public.usage_periods FOR DELETE TO authenticated, anon
  USING (false);
