import {createFileRoute} from "@tanstack/react-router";
import {authenticateCronRequest} from "@/integrations/supabase/cron-auth";
export const Route=createFileRoute("/api/public/routines-runner")({server:{handlers:{POST:async({request})=>{const denied=await authenticateCronRequest(request);if(denied)return denied;const {runRoutines,runDailyBriefs}=await import("@/lib/routines.server");const routines=await runRoutines();const briefs=await runDailyBriefs();
// Workspace briefs ride the same cron-secured schedule; a failure there never blocks routines.
const {runWorkspaceBriefs}=await import("@/lib/workspace-brief.server");const workspaceBriefs=await runWorkspaceBriefs().catch(()=>({sent:0,error:true}));
const {runWeeklyAgencyBriefs}=await import("@/lib/agency-weekly.server");const agencyWeeklyBriefs=await runWeeklyAgencyBriefs().catch(()=>({sent:0,error:true}));
const {runClientReportDrafts}=await import("@/lib/client-reports.server");const clientReports=await runClientReportDrafts().catch(()=>({drafted:0,error:true}));
const {supabaseAdmin}=await import("@/integrations/supabase/client.server");const {runScheduledHubSpotSyncs}=await import("@/lib/hubspot-sync.server");const hubspot=await runScheduledHubSpotSyncs(supabaseAdmin,{clientId:process.env["HUBSPOT_CLIENT_ID"],clientSecret:process.env["HUBSPOT_CLIENT_SECRET"],encryptionKey:process.env["HUBSPOT_TOKEN_ENCRYPTION_KEY"]}).catch(()=>({synced:0,skipped:0,error:true}));
return Response.json({ok:true,routines,briefs,workspaceBriefs,agencyWeeklyBriefs,clientReports,hubspot});}}}});
