# Phase 5 — Structured agency memory and client workspaces

## 1. What exists today (from the code)
- **Settings > My Services**: a chip picker. Saving it deletes every saved service and recreates the names only. **Defect:** this wipes any description, pricing or proof typed in Agency AI context.
- **Settings > Agency AI context**: free-text service cards (name, description, ideal customer, problems, pricing, proof) plus 22 text fields stored on the profile. Saving also deletes and recreates the services.
- **Onboarding**: also deletes and recreates services.
- **Knowledge (Business Brain)**: confirmed facts, scoped to the company or one client workspace. Already separated per client.
- **Client workspaces**: exist for prospects, tasks and facts, all owned by one account. Services have no client scope.
- **Recommendations**: the analysis prompt says "recommend the user's services whenever possible" and allows services outside the list, marked `outside_user_services`. **This fails the release gate** "recommends only offered services".
- **Team roles**: none. Each account is a single person.

## 2. Scope
1. **Versioned offer cards** (new `offers` table, additive). Fields: title, description, deliverables, typical price range, scope exclusions, target customer, disqualifiers, qualifiers, results that may be cited (each with an optional proof link), tone, region, example call to action, approval phrases. Each card has a status (draft from template / confirmed / archived), a version number, and a scope: company-wide or one client workspace. Edits create a new version; old versions stay readable.
2. **Soft migration**: copy each existing service into a confirmed company-wide offer card. Old rows and profile fields are **not changed or deleted**. Existing screens keep working.
3. **Fix the wipe defect**: the chip picker and onboarding only add or remove names. They no longer delete details.
4. **Setup wizard** on a new "Offers" tab in Settings: pick a template (design, video, SEO, web development, B2B consulting) or start blank, step through the guided fields, see a completion meter per card, or skip. Templates arrive as **drafts** and are never used until you press Confirm.
5. **Client service catalogues**: a workspace switcher on the Offers tab. A client's catalogue = company cards + that client's cards. Analysis, outreach and Rover Team for a prospect see only offers for that prospect's client.
6. **Recommend only offered services**: the analysis gets only confirmed offers in scope. Any recommendation not matching one is removed server-side and shown as an "Idea outside your offers" note, not a recommendation. With zero confirmed offers, Rover says so instead of inventing one.
7. **Client confidentiality**: all offer reads and writes happen on the server, checked against your account and the selected client. Database rules block reading another account's offers.

## 3. Needs your decision — team roles
The contract asks for owner/admin/member/viewer for up to three people with client-level access. Today every record belongs to one person, so real teammates would mean changing who can see prospects, notes, missions and credits across the whole app. That is a permissions change, so I'm **not doing it in this phase** unless you approve. My proposal: build it as its own phase, switched off by default. This phase stays single-owner, with every query scoped to a client so roles can be added later without redoing the work.

## 4. Rollback
Additive only: a new table plus a copy of existing services. To roll back, stop reading the `offers` table. Old services and fields stay untouched, so the old screens work as before.

## 5. Tests
- Unit: template draft can't be used before Confirm; versioning; completion meter; filter that removes unoffered recommendations; scope merge (company + client A never includes client B).
- Database: a different account can't read your offers (rolled-back test as another user).
- Migration check: count of old services = count of copied offers; old rows match byte for byte.
- Browser: wizard, skip, switching clients, and one analysis showing only offered services. Not run if AI credits are still out.

## Technical details
- Migration `0016_offers`: `public.offers` (id, user_id, workspace_id null = company, lineage_id, version, status, fields jsonb with schema_version, source_service_id, timestamps), unique (lineage_id, version), grants for authenticated/service_role, owner-only RLS (select only; writes through server functions with the service role after ownership + workspace ownership checks). Backfill `INSERT ... SELECT` from `user_services`.
- New `src/lib/offers.ts` (schema, templates, completion, scope merge, recommendation filter; client-safe, tested) and `src/lib/offers.functions.ts`.
- `analysis.functions.ts`, `ai.server.ts` prompt, `claim-check.server.ts` proof lookup, and agents context read offers via one `loadOffersForProspect` helper; fall back to legacy `user_services` only if no offers exist.
- `profile.functions.ts`: replace delete-all with name-level add/remove.
- Settings: new Offers tab; other tabs unchanged. Knowledge page unchanged.
