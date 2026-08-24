import {analyseImportedSlip} from '../_lib/slipAutopsy.js';
import {database,requireRole} from '../_lib/supabase.js';
import {allowMethods,boundedText,enforceRateLimit,privateResponse,requireJson,sendError} from '../_lib/security.js';
export default async function handler(req,res){
  if(!allowMethods(req,res,['POST']))return;
  privateResponse(res);
  try{
    requireJson(req);
    const profile=await requireRole(req,'owner');
    await enforceRateLimit(req,res,{scope:'autopsy-owner',subject:profile.id,limit:6,windowSeconds:3600});
    const matchesText=boundedText(req.body?.matchesText,'Slip fixtures',{min:3,max:3000});
    const code=boundedText(req.body?.code||'','Booking code',{max:12,pattern:/^[A-Z0-9]*$/});
    const result=await analyseImportedSlip(matchesText);
    const saved=await database('slip_autopsies',{method:'POST',prefer:'return=representation',body:{user_id:profile.id,booking_code:code||null,imported_text:matchesText,report:result.analysis}});
    return res.status(200).json({...result,savedId:saved?.[0]?.id||null});
  }catch(error){return sendError(res,error,'Slip autopsy is temporarily unavailable.')}
}
