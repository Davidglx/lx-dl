import {database,requireRole} from '../_lib/supabase.js';
import {allowMethods,enforceRateLimit,privateResponse,sendError} from '../_lib/security.js';
export default async function handler(req,res){
  if(!allowMethods(req,res,['GET']))return;
  privateResponse(res);
  try{
    const profile=await requireRole(req,'owner');
    await enforceRateLimit(req,res,{scope:'autopsy-latest-owner',subject:profile.id,limit:60,windowSeconds:3600});
    const rows=await database(`slip_autopsies?user_id=eq.${encodeURIComponent(profile.id)}&select=id,booking_code,imported_text,report,created_at&order=created_at.desc&limit=1`);
    const row=rows?.[0];
    return res.status(200).json(row?{id:row.id,code:row.booking_code||'',matchesText:row.imported_text,analysis:row.report,createdAt:row.created_at}:null);
  }catch(error){return sendError(res,error,'Saved autopsy is temporarily unavailable.')}
}
