import {analyticalAnswer,openAIAnswer,openAIConfigured} from './_lib/assistant.js';
import {requireRole} from './_lib/supabase.js';
import {allowMethods,boundedText,enforceRateLimit,privateResponse,requireJson,sendError} from './_lib/security.js';
export default async function handler(req,res){
  if(!allowMethods(req,res,['POST']))return;
  privateResponse(res);
  try{
    requireJson(req);
    const profile=await requireRole(req,'owner');
    await enforceRateLimit(req,res,{scope:'analyst-owner',subject:profile.id,limit:30,windowSeconds:600});
    const question=boundedText(req.body?.question,'Question',{min:1,max:600});
    const analysis=req.body?.analysis;
    const history=Array.isArray(req.body?.history)?req.body.history:[];
    if(!analysis?.matches?.length)return res.status(200).json({answer:'Run a slip autopsy first. I will not invent an answer without model evidence.',grounded:false,mode:openAIConfigured()?'openai':'analytical-core'});
    if(!Array.isArray(analysis.matches)||analysis.matches.length>20||JSON.stringify(analysis).length>50_000){const error=new Error('Analysis payload is invalid.');error.status=400;throw error}
    if(openAIConfigured()){const ai=await openAIAnswer(question,analysis,history);return res.status(200).json({answer:ai.answer,grounded:true,mode:'openai',model:ai.model})}
    return res.status(200).json({answer:analyticalAnswer(question,analysis),grounded:true,mode:'analytical-core'});
  }catch(error){return sendError(res,error,'LX Analyst is temporarily unavailable.')}
}
