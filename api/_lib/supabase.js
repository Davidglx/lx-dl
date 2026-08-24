const serverKey=()=>process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
export const databaseConfigured=()=>Boolean(process.env.SUPABASE_URL&&serverKey());
export async function database(path,{method='GET',body,prefer}={}){
  const key=serverKey();
  if(!databaseConfigured()){const error=new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY.');error.status=503;throw error}
  const response=await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`,{method,headers:{apikey:key,authorization:`Bearer ${key}`,'content-type':'application/json',...(prefer?{prefer}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12_000)});
  const text=await response.text();
  if(!response.ok){console.error('[Supabase REST]',{status:response.status,path:String(path).split('?')[0]});const error=new Error('The data service rejected the request.');error.status=502;throw error}
  if(!text)return null;
  try{return JSON.parse(text)}catch{const error=new Error('The data service returned an invalid response.');error.status=502;throw error}
}

export async function authenticatedProfile(req){
  if(!databaseConfigured()){const error=new Error('Account access is unavailable because Supabase is not configured.');error.status=503;throw error}
  const authorization=req.headers?.authorization||'';
  if(typeof authorization!=='string'||authorization.length>4096||!/^Bearer [A-Za-z0-9._-]+$/.test(authorization)){const error=new Error('Sign in to access this feature.');error.status=401;throw error}
  const key=serverKey();
  const authResponse=await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`,{headers:{apikey:key,authorization},signal:AbortSignal.timeout(10_000)});
  if(!authResponse.ok){const error=new Error('Your session has expired. Sign in again.');error.status=401;throw error}
  const user=await authResponse.json();
  const rows=await database(`profiles?id=eq.${encodeURIComponent(user.id)}&select=id,display_name,role`);
  const profile=rows?.[0];
  if(!profile){const error=new Error('Your LX account profile is not ready yet. Sign out and sign in again.');error.status=403;throw error}
  return {...profile,email:user.email};
}

export async function requireRole(req,role){
  const profile=await authenticatedProfile(req);
  if(profile.role!==role){const error=new Error(`This feature is reserved for ${role==='owner'?'Boss LX':'authorized'} accounts.`);error.status=403;throw error}
  return profile;
}
