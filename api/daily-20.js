import {dailyMemberTwenty} from './_lib/apiFootball.js';
import {authenticatedProfile} from './_lib/supabase.js';
import {allowMethods,enforceRateLimit,matchdayDate,privateResponse,sendError} from './_lib/security.js';

export default async function handler(req,res){
  if(!allowMethods(req,res,['GET']))return;
  privateResponse(res);
  try{
    const profile=await authenticatedProfile(req);
    await enforceRateLimit(req,res,{scope:'daily-member',subject:profile.id,limit:30,windowSeconds:3600});
    return res.status(200).json(await dailyMemberTwenty(matchdayDate(req.query.date)));
  }catch(error){return sendError(res,error,'Daily picks are temporarily unavailable.')}
}
