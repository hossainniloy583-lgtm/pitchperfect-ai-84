import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AVATAR_LIMITS, activeStatus, displayName } from "./inbox";

export type WorkspacePerson = {
  id: string; name: string; email: string | null; role: string; is_guest: boolean; is_self: boolean;
  title: string | null; timezone: string | null; avatarUrl: string | null;
  status: { emoji: string | null; text: string | null; expiresAt: string | null } | null;
  spaceIds: string[];
};

function checked<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

/**
 * The one people read for an organization, always through the caller's RLS client.
 * Non-guests: every member (members RLS). Guests: members RLS returns only their own row, and
 * workspace_profiles RLS only shows people who share their client space; emails are never returned to guests.
 */
export async function loadPeople(supabase: SupabaseClient<Database>, orgId: string, callerId: string): Promise<WorkspacePerson[]> {
  const [members, spaceRows] = await Promise.all([
    supabase.from("members").select("user_id,email,role").eq("org_id", orgId).limit(2000),
    supabase.from("space_members").select("user_id,space_id").eq("org_id", orgId).limit(5000),
  ]);
  const memberRows = checked(members) ?? [];
  const spaces = checked(spaceRows) ?? [];
  const self = memberRows.find(m => m.user_id === callerId);
  if (!self) return [];
  const guest = self.role === "guest";
  const ids = [...new Set([...memberRows.map(m => m.user_id), ...(guest ? spaces.map(s => s.user_id) : [])])];
  const [profiles, own] = await Promise.all([
    ids.length ? supabase.from("workspace_profiles").select("user_id,display_name,title,timezone,status_emoji,status_text,status_expires_at,avatar_path,avatar_updated_at").in("user_id", ids) : Promise.resolve({ data: [], error: null }),
    supabase.from("profiles").select("full_name").eq("id", callerId).maybeSingle(),
  ]);
  const profileRows = checked(profiles) ?? [];
  // Guests only see people whose profile row is visible to them (shared client space) plus themselves.
  const visible = guest ? ids.filter(id => id === callerId || spaces.some(s => s.user_id === id && spaces.some(mine => mine.user_id === callerId && mine.space_id === s.space_id))) : ids;
  const paths = profileRows.filter(p => p.avatar_path && visible.includes(p.user_id)).map(p => p.avatar_path as string);
  const signed = paths.length ? checked(await supabase.storage.from("profile-avatars").createSignedUrls(paths, AVATAR_LIMITS.signedUrlSeconds)) ?? [] : [];
  const urlFor = (path: string | null) => (path ? signed.find(s => s.path === path && !s.error)?.signedUrl ?? null : null);
  const ownName = checked(own)?.full_name ?? null;
  return visible.map(id => {
    const member = memberRows.find(m => m.user_id === id);
    const profile = profileRows.find(p => p.user_id === id);
    const email = guest ? null : member?.email ?? null;
    const name = displayName({ id, displayName: profile?.display_name ?? null, fullName: id === callerId ? ownName : null, email: guest && id !== callerId ? null : member?.email ?? null });
    return {
      id, name, email, role: member?.role ?? "member", is_guest: (member?.role ?? "member") === "guest", is_self: id === callerId,
      title: profile?.title ?? null, timezone: profile?.timezone ?? null,
      avatarUrl: urlFor(profile?.avatar_path ?? null),
      status: profile ? activeStatus(profile) : null,
      spaceIds: spaces.filter(s => s.user_id === id).map(s => s.space_id),
    };
  });
}
