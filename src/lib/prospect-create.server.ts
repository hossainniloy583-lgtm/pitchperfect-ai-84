import type {SupabaseClient} from "@supabase/supabase-js";
import type {Database} from "@/integrations/supabase/types";
import {companyKey,normalizeName} from "./lead-quality";
import {findDuplicate} from "./routines";
import {scopedInsertValues,type Scope} from "./rover-scope";
import {normalizeProspectFields} from "./prospect-taxonomy";
export type ProspectInput={business_name:string;industry:string;country?:string|undefined;city?:string|undefined;website?:string|undefined;instagram?:string|undefined;facebook?:string|undefined;linkedin?:string|undefined;notes?:string|undefined};
/** Shared persistence boundary for human creation and guarded Team creation. */
export async function persistProspect(db:SupabaseClient<Database>,userId:string,data:ProspectInput,missionId?:string,scope:Scope={kind:"personal"}){
 data=normalizeProspectFields(data);
 if(missionId&&scope.kind!=="personal")throw new Error("Team-created prospects are personal in A1.");
 if(!data.business_name.trim()||!data.industry.trim())throw new Error("Business name and industry are required.");
 if(missionId){
   const {data:existing,error}=await db.from("prospects").select("id,business_name,city,website").eq("user_id",userId).is("org_id", null);
   if(error)throw new Error("Could not check existing prospects.");
   const duplicate=findDuplicate(existing??[],data);if(duplicate)return {id:duplicate.id,created:false};
   const website=data.website||null;
   const {data:result,error:err}=await db.rpc("save_team_prospect",{_user:userId,_mission:missionId,_name:data.business_name,_industry:data.industry,_website:website??"",_city:data.city??"",_country:data.country??"",_key:companyKey({company_name:data.business_name,company_website:website,city:data.city??null}),_namekey:normalizeName(data.business_name),_citykey:normalizeName(data.city)});
   if(err)throw new Error("Could not save this prospect.");return result as {id?:string;created:boolean;capped?:boolean};
 }
 const {data:row,error}=await db.from("prospects").insert({...scopedInsertValues(scope,userId),business_name:data.business_name.trim().slice(0,200),industry:data.industry,country:data.country||null,city:data.city?.trim()||null,website:data.website||null,instagram:data.instagram||null,facebook:data.facebook||null,linkedin:data.linkedin||null,notes:data.notes?.slice(0,2000)||null}).select().single();
 if(error)throw new Error("Could not save this prospect.");return row;
}