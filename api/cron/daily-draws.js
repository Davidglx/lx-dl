import {dailyDrawTwenty} from '../_lib/apiFootball.js';
import {allowMethods,privateResponse,sendError,validBearerSecret} from '../_lib/security.js';
export default async function handler(req,res){
  if(!allowMethods(req,res,['GET']))return;
  privateResponse(res);
  try{
    if(!process.env.CRON_SECRET||process.env.CRON_SECRET.length<24){const error=new Error('Cron authentication is not configured.');error.status=503;throw error}
    if(!validBearerSecret(req,process.env.CRON_SECRET)){const error=new Error('Unauthorized.');error.status=401;throw error}
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const result=await dailyDrawTwenty(date);
    return res.status(200).json({ok:true,...result});
  }catch(error){return sendError(res,error,'Daily generation failed.')}
}
