import {dailyDrawTwenty} from './_lib/apiFootball.js';
import {requireRole} from './_lib/supabase.js';
import {allowMethods,enforceRateLimit,matchdayDate,privateResponse,sendError} from './_lib/security.js';

export default async function handler(req,res){
  if(!allowMethods(req,res,['GET']))return;
  privateResponse(res);
  try{
    const profile=await requireRole(req,'owner');
    await enforceRateLimit(req,res,{scope:'draw-owner',subject:profile.id,limit:10,windowSeconds:3600});
    return res.status(200).json(await dailyDrawTwenty(matchdayDate(req.query.date)));
  }catch(error){return sendError(res,error,'The private draw board is temporarily unavailable.')}
}
