CREATE OR REPLACE FUNCTION public.agency_client_cards()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH memberships AS (
    SELECT m.org_id, m.role
    FROM public.members m
    WHERE m.user_id = auth.uid() AND m.role <> 'guest'
    ORDER BY m.org_id
    LIMIT 20
  ), accessible AS (
    SELECT s.*, m.role
    FROM memberships m
    JOIN public.spaces s ON s.org_id = m.org_id AND s.kind = 'client'
    WHERE public.rover_scope_readable(s.org_id, s.id)
    ORDER BY s.org_id, s.name
    LIMIT 500
  ), prospect_stats AS (
    SELECT p.org_id, p.space_id, count(*)::integer AS prospects, max(p.updated_at) AS last_activity
    FROM public.prospects p
    JOIN accessible a ON a.org_id = p.org_id AND a.id = p.space_id
    GROUP BY p.org_id, p.space_id
  ), deal_stats AS (
    SELECT d.org_id, d.space_id,
      count(*) FILTER (WHERE d.outcome = 'open')::integer AS open_deals,
      max(d.updated_at) AS last_activity
    FROM public.deals d
    JOIN accessible a ON a.org_id = d.org_id AND a.id = d.space_id
    GROUP BY d.org_id, d.space_id
  ), activity_stats AS (
    SELECT pa.org_id, pa.space_id,
      count(*) FILTER (WHERE pa.kind = 'meeting' AND pa.created_at >= date_trunc('month', now()))::integer AS meetings,
      max(pa.created_at) AS last_activity
    FROM public.prospect_activities pa
    JOIN accessible a ON a.org_id = pa.org_id AND a.id = pa.space_id
    GROUP BY pa.org_id, pa.space_id
  ), clients AS (
    SELECT a.org_id, jsonb_build_object(
      'id', a.id,
      'orgId', a.org_id,
      'name', a.name,
      'color', a.brand_color,
      'logoPath', a.brand_logo_path,
      'archivedAt', a.archived_at,
      'target', a.target_meetings_per_month,
      'prospects', coalesce(ps.prospects, 0),
      'openDeals', coalesce(ds.open_deals, 0),
      'meetings', coalesce(acts.meetings, 0),
      'lastActivity', greatest(ps.last_activity, ds.last_activity, acts.last_activity),
      'staff', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', x.user_id, 'name', x.name, 'avatarPath', x.avatar_path
        ) ORDER BY x.name, x.user_id)
        FROM (
          SELECT sm.user_id,
            coalesce(nullif(btrim(wp.display_name), ''), nullif(btrim(CASE WHEN sm.user_id = auth.uid() THEN pr.full_name END), ''), nullif(split_part(mem.email, '@', 1), ''), 'Member ' || left(sm.user_id::text, 6)) AS name,
            wp.avatar_path
          FROM public.space_members sm
          JOIN public.members mem ON mem.org_id = sm.org_id AND mem.user_id = sm.user_id AND mem.role <> 'guest'
          LEFT JOIN public.workspace_profiles wp ON wp.user_id = sm.user_id
          LEFT JOIN public.profiles pr ON pr.id = auth.uid()
          WHERE sm.org_id = a.org_id AND sm.space_id = a.id
          ORDER BY sm.user_id
          LIMIT 8
        ) x
      ), '[]'::jsonb)
    ) AS card
    FROM accessible a
    LEFT JOIN prospect_stats ps ON ps.org_id = a.org_id AND ps.space_id = a.id
    LEFT JOIN deal_stats ds ON ds.org_id = a.org_id AND ds.space_id = a.id
    LEFT JOIN activity_stats acts ON acts.org_id = a.org_id AND acts.space_id = a.id
    ORDER BY a.org_id, a.name
  ), organizations AS (
    SELECT o.id, o.name, o.brand_color, o.brand_logo_path, m.role,
      coalesce((SELECT c.card FROM clients c WHERE c.org_id = o.id), NULL) AS ignored,
      coalesce((SELECT jsonb_agg(c.card ORDER BY c.card->>'name') FROM clients c WHERE c.org_id = o.id), '[]'::jsonb) AS clients,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'id', mem.user_id,
          'name', coalesce(nullif(btrim(wp.display_name), ''), nullif(btrim(CASE WHEN mem.user_id = auth.uid() THEN pr.full_name END), ''), nullif(split_part(mem.email, '@', 1), ''), 'Member ' || left(mem.user_id::text, 6)),
          'avatarPath', wp.avatar_path,
          'role', mem.role
        ) ORDER BY mem.user_id)
        FROM public.members mem
        LEFT JOIN public.workspace_profiles wp ON wp.user_id = mem.user_id
        LEFT JOIN public.profiles pr ON pr.id = auth.uid()
        WHERE mem.org_id = o.id AND mem.role <> 'guest'
      ), '[]'::jsonb) AS staff
    FROM memberships m
    JOIN public.orgs o ON o.id = m.org_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'name', o.name, 'role', o.role, 'color', o.brand_color,
    'logoPath', o.brand_logo_path, 'clients', o.clients, 'staff', o.staff
  ) ORDER BY o.name), '[]'::jsonb)
  FROM organizations o;
$$;
REVOKE ALL ON FUNCTION public.agency_client_cards() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agency_client_cards() TO authenticated, service_role;