import {database,databaseConfigured} from './supabase.js';
import {isWomensFootball,mensFootballOnly} from '../../shared/footballFilters.js';
import {competitionPriorityLabel,competitionTier,isEligiblePredictionCompetition,isSeniorMensCompetition,isSouthAmericanCompetition,isTopFiveCompetition,prioritizeFixtureScan,selectDrawTwenty,selectMemberTwenty} from '../../shared/competitionPolicy.js';

const BASE='https://v3.football.api-sports.io';
const MODEL_VERSION='lx-live-2.0';
const ALLOWED_PROVIDER_PATHS=new Set(['/fixtures','/fixtures/headtohead','/predictions','/odds','/injuries','/teams']);
const FIXTURE_SNAPSHOT_TTL_MS=60*60_000;
const FIXTURE_FUTURE_TTL_MS=12*60*60_000;
const FIXTURE_STALE_TTL_MS=48*60*60_000;
const cache=new Map();
const dailyCache=new Map();
const dailyRuns=new Map();
const favouriteRuns=new Map();
let requestQueue=Promise.resolve();
let lastRequestAt=0;
let quota={limit:null,remaining:null,resetAt:null,exhausted:false};

export const providerConfigured=()=>Boolean(process.env.API_FOOTBALL_KEY?.trim());
export const providerQuota=()=>{
  if(quota.resetAt&&Date.now()>=Date.parse(quota.resetAt))quota={limit:null,remaining:null,resetAt:null,exhausted:false};
  return {...quota};
};

const nextUtcReset=()=>{
  const now=new Date();
  return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString();
};

const quotaError=()=>{
  const error=new Error('API-Football is connected, but the free 100-request daily allowance is exhausted. It resets at 00:00 UTC (1:00 AM Lagos time).');
  error.status=429;
  error.code='DAILY_QUOTA_EXHAUSTED';
  error.resetAt=quota.resetAt||nextUtcReset();
  return error;
};

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pacedFetch=(url,options)=>{
  const configuredPace=Number(process.env.API_FOOTBALL_PACE_MS||6_200);
  const paceMs=Math.min(60_000,Math.max(0,Number.isFinite(configuredPace)?configuredPace:6_200));
  const run=async()=>{
    const remaining=paceMs-(Date.now()-lastRequestAt);
    if(remaining>0)await wait(remaining);
    lastRequestAt=Date.now();
    return fetch(url,options);
  };
  const request=requestQueue.then(run,run);
  requestQueue=request.then(()=>undefined,()=>undefined);
  return request;
};

export async function football(path,params={},ttlMs=60_000){
  if(!ALLOWED_PROVIDER_PATHS.has(path)){const error=new Error('Unsupported football provider route.');error.status=500;throw error}
  if(!providerConfigured()){
    const error=new Error('Live football data is not configured. Add API_FOOTBALL_KEY to the server environment.');
    error.status=503;throw error;
  }
  const query=new URLSearchParams(Object.entries(params).filter(([,v])=>v!==undefined&&v!==null&&v!=='')).toString();
  const url=`${BASE}${path}${query?`?${query}`:''}`;const hit=cache.get(url);
  if(hit&&Date.now()-hit.at<ttlMs)return hit.data;
  if(quota.exhausted&&quota.resetAt&&Date.now()<Date.parse(quota.resetAt)){
    if(hit&&Date.now()-hit.at<24*60*60_000)return hit.data;
    throw quotaError();
  }
  if(quota.resetAt&&Date.now()>=Date.parse(quota.resetAt))quota={limit:null,remaining:null,resetAt:null,exhausted:false};
  try{
    const response=await pacedFetch(url,{headers:{'x-apisports-key':process.env.API_FOOTBALL_KEY},signal:AbortSignal.timeout(25_000)});
    const data=await response.json().catch(()=>({errors:{provider:'Invalid provider response'}}));
    const limitHeader=response.headers.get('x-ratelimit-requests-limit');
    const remainingHeader=response.headers.get('x-ratelimit-requests-remaining');
    const limit=limitHeader==null?NaN:Number(limitHeader);
    const remaining=remainingHeader==null?NaN:Number(remainingHeader);
    if(Number.isFinite(limit)&&limit>0)quota.limit=limit;
    if(Number.isFinite(remaining)&&remaining>=0)quota.remaining=remaining;
    const details=typeof data.errors==='string'?data.errors:JSON.stringify(data.errors||{status:response.status});
    const dailyLimit=/request limit for the day|reached the request limit|daily (?:request )?(?:limit|allowance|quota)|quota.*(?:exhausted|reached)/i.test(details);
    if(dailyLimit||(Number.isFinite(remaining)&&remaining===0)){
      quota={...quota,exhausted:true,resetAt:nextUtcReset()};
      if(hit&&Date.now()-hit.at<24*60*60_000)return hit.data;
      throw quotaError();
    }
    if(!response.ok||Object.keys(data.errors||{}).length){
      console.error('[API-Football]',{status:response.status,path,rateLimited:/rate limit|too many requests/i.test(details)});
      const error=new Error(/rate limit|too many requests/i.test(details)?'The live provider is briefly rate-limited. Try again in about a minute.':'The live provider rejected the request.');
      error.status=502;throw error;
    }
    if(cache.size>=500)cache.delete(cache.keys().next().value);
    cache.set(url,{at:Date.now(),data});return data;
  }catch(error){
    // A slightly old live score is safer than blanking the whole route during a
    // short provider throttle. Fresh data replaces it on the next refresh.
    if(hit&&Date.now()-hit.at<10*60_000)return hit.data;
    throw error;
  }
}

export function normalizeFixture(item){
  return {id:String(item.fixture.id),providerId:item.fixture.id,date:item.fixture.date,time:new Date(item.fixture.date).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Africa/Lagos'}),timestamp:item.fixture.timestamp,status:item.fixture.status.short,statusLong:item.fixture.status.long,elapsed:item.fixture.status.elapsed,venue:item.fixture.venue?.name||null,league:item.league.name,leagueId:item.league.id,season:item.league.season,country:item.league.country,leagueLogo:item.league.logo,home:item.teams.home.name,away:item.teams.away.name,homeLogo:item.teams.home.logo,awayLogo:item.teams.away.logo,homeId:item.teams.home.id,awayId:item.teams.away.id,score:{home:item.goals.home,away:item.goals.away},live:['1H','HT','2H','ET','BT','P','SUSP','INT','LIVE'].includes(item.fixture.status.short)};
}

const lagosDay=(offset=0)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+offset*86_400_000));
const fixtureLagosDay=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));

export function buildFixtureWindowPayload(fixtures,windowStart=lagosDay()){
  const fixturesByDate={[windowStart]:[]};
  for(const fixture of fixtures||[]){
    const day=fixtureLagosDay(fixture.date);
    if(fixturesByDate[day])fixturesByDate[day].push(fixture);
  }
  return {windowStart,windowEnd:windowStart,fixturesByDate};
}

const fixtureSnapshotKey=date=>`fixtures:lagos:${date}`;

const readFixtureSnapshot=async cacheKey=>{
  if(!databaseConfigured())return null;
  try{
    const rows=await database(`football_feed_snapshots?cache_key=eq.${encodeURIComponent(cacheKey)}&select=cache_key,fetched_at,expires_at,payload,source&limit=1`);
    const row=rows?.[0];
    if(!row||!row.payload||typeof row.payload!=='object')return null;
    return {fetchedAt:row.fetched_at,expiresAt:row.expires_at,payload:row.payload,source:row.source};
  }catch{return null}
};

const claimFixtureRefresh=async(cacheKey,windowStart)=>{
  if(!databaseConfigured())return true;
  try{
    const result=await database('rpc/lx_claim_fixture_refresh',{method:'POST',body:{p_cache_key:cacheKey,p_window_start:windowStart,p_lease_seconds:55}});
    return result===true||result?.claimed===true;
  }catch{return true}
};

const releaseFixtureRefresh=async cacheKey=>{
  if(!databaseConfigured())return;
  try{await database(`football_feed_snapshots?cache_key=eq.${encodeURIComponent(cacheKey)}`,{method:'PATCH',body:{refreshing_until:null,updated_at:new Date().toISOString()},prefer:'return=minimal'})}catch{}
};

const saveFixtureSnapshot=async(cacheKey,snapshot)=>{
  if(!databaseConfigured())return;
  await database('football_feed_snapshots?on_conflict=cache_key',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{cache_key:cacheKey,fetched_at:snapshot.fetchedAt,expires_at:snapshot.expiresAt,refreshing_until:null,payload:snapshot.payload,source:'api-football-live',updated_at:snapshot.fetchedAt}});
};

const snapshotHasDate=(snapshot,date)=>Array.isArray(snapshot?.payload?.fixturesByDate?.[date]);
const snapshotFresh=(snapshot,windowStart,date)=>snapshotHasDate(snapshot,date)&&snapshot.payload.windowStart===windowStart&&Date.parse(snapshot.expiresAt)>Date.now();
const snapshotUsable=(snapshot,date)=>snapshotHasDate(snapshot,date)&&Date.now()-Date.parse(snapshot.fetchedAt)<FIXTURE_STALE_TTL_MS;
const snapshotResult=(snapshot,date,live,{source,stale=false}={})=>({fixtures:(snapshot.payload.fixturesByDate[date]||[]).filter(fixture=>!live||fixture.live),updatedAt:snapshot.fetchedAt,nextSyncAt:snapshot.expiresAt,source:source||snapshot.source||'supabase-hourly-snapshot',stale});

const waitForFixtureSnapshot=async(cacheKey,windowStart,date)=>{
  for(let attempt=0;attempt<12;attempt+=1){
    await wait(1_000);
    const snapshot=await readFixtureSnapshot(cacheKey);
    if(snapshotFresh(snapshot,windowStart,date))return snapshot;
  }
  return null;
};

export async function fixtureSnapshotFor({date,live=false}={}){
  const today=lagosDay(0);const requestedDate=live?today:(date||today);const cacheKey=fixtureSnapshotKey(requestedDate);const ttlMs=requestedDate===today?FIXTURE_SNAPSHOT_TTL_MS:FIXTURE_FUTURE_TTL_MS;
  let stored=await readFixtureSnapshot(cacheKey);
  if(snapshotFresh(stored,requestedDate,requestedDate))return snapshotResult(stored,requestedDate,live,{source:requestedDate===today?'supabase-hourly-snapshot':'supabase-schedule-snapshot'});

  const claimed=await claimFixtureRefresh(cacheKey,requestedDate);
  if(!claimed){
    if(snapshotUsable(stored,requestedDate))return snapshotResult(stored,requestedDate,live,{source:'supabase-stale-while-refresh',stale:true});
    stored=await waitForFixtureSnapshot(cacheKey,requestedDate,requestedDate);
    if(stored)return snapshotResult(stored,requestedDate,live,{source:'supabase-hourly-snapshot'});
    const error=new Error('The hourly fixture sync is still finishing. Try again shortly.');error.status=503;throw error;
  }

  try{
    // One current-day provider call supplies Radar, Markets, Daily boards and
    // the owner Pulse for an hour. Tomorrow is cached for twelve hours.
    const data=await football('/fixtures',{date:requestedDate,timezone:'Africa/Lagos'},ttlMs);
    const fixtures=mensFootballOnly((data.response||[]).map(normalizeFixture)).filter(isSeniorMensCompetition);
    const fetchedAt=new Date().toISOString();
    const snapshot={fetchedAt,expiresAt:new Date(Date.now()+ttlMs).toISOString(),payload:buildFixtureWindowPayload(fixtures,requestedDate),source:'api-football-live'};
    try{await saveFixtureSnapshot(cacheKey,snapshot)}catch{}
    return snapshotResult(snapshot,requestedDate,live,{source:requestedDate===today?'api-football-hourly-sync':'api-football-schedule-sync'});
  }catch(error){
    await releaseFixtureRefresh(cacheKey);
    if(snapshotUsable(stored,requestedDate))return snapshotResult(stored,requestedDate,live,{source:'supabase-stale-fallback',stale:true});
    throw error;
  }
}

export function compactFixtureSnapshot(snapshot){
  return {...snapshot,fixtures:(snapshot.fixtures||[]).map(fixture=>({id:fixture.id,providerId:fixture.providerId,date:fixture.date,time:fixture.time,timestamp:fixture.timestamp,status:fixture.status,statusLong:fixture.statusLong,elapsed:fixture.elapsed,venue:fixture.venue,league:fixture.league,country:fixture.country,home:fixture.home,away:fixture.away,score:fixture.score,live:fixture.live}))};
}

export async function fixturesFor(options){return (await fixtureSnapshotFor(options)).fixtures}

const number=value=>Number.parseFloat(String(value||'0').replace('%',''))||0;
const nullableNumber=value=>{const parsed=Number.parseFloat(String(value??'').replace('%',''));return Number.isFinite(parsed)?parsed:null};
const recentTeamProfile=team=>{
  const results=String(team?.league?.form||'').replace(/[^WDL]/gi,'').toUpperCase().slice(-5).split('');
  const draws=results.filter(result=>result==='D').length;
  return {
    results,
    draws,
    drawRate:results.length?Math.round(draws/results.length*100):null,
    formRating:nullableNumber(team?.last_5?.form),
    attackRating:nullableNumber(team?.last_5?.att),
    defenceRating:nullableNumber(team?.last_5?.def),
    goalsForAverage:nullableNumber(team?.last_5?.goals?.for?.average),
    goalsAgainstAverage:nullableNumber(team?.last_5?.goals?.against?.average),
  };
};
const predictionHeadToHead=items=>{
  const completed=(items||[]).filter(item=>['FT','AET','PEN'].includes(item.fixture?.status?.short)&&Number.isFinite(item.goals?.home)&&Number.isFinite(item.goals?.away));
  const draws=completed.filter(item=>item.goals.home===item.goals.away).length;
  return {sampleSize:completed.length,draws,drawRate:completed.length?Math.round(draws/completed.length*100):null};
};
export async function predictionFor(fixtureId){
  if(!Number.isSafeInteger(Number(fixtureId))||Number(fixtureId)<=0){const error=new Error('Fixture identifier is invalid.');error.status=400;throw error}
  const data=await football('/predictions',{fixture:fixtureId},60*60_000);const item=data.response[0];
  if(!item)return null;const percent=item.predictions.percent;
  return {fixtureId:String(fixtureId),probabilities:{home:number(percent.home),draw:number(percent.draw),away:number(percent.away)},advice:item.predictions.advice,winner:item.predictions.winner?.name||null,winOrDraw:item.predictions.win_or_draw,underOver:item.predictions.under_over,goals:{home:item.predictions.goals.home,away:item.predictions.goals.away},comparison:item.comparison,teamProfiles:{home:recentTeamProfile(item.teams?.home),away:recentTeamProfile(item.teams?.away)},headToHead:predictionHeadToHead(item.h2h)};
}

export async function marketAnalysis(fixtureId){
  if(!Number.isSafeInteger(Number(fixtureId))||Number(fixtureId)<=0){const error=new Error('Fixture identifier is invalid.');error.status=400;throw error}
  const [prediction,odds,injuries]=await Promise.all([
    predictionFor(fixtureId),football('/odds',{fixture:fixtureId},30*60_000).catch(()=>({response:[]})),football('/injuries',{fixture:fixtureId},4*60*60_000).catch(()=>({response:[]}))
  ]);
  const bookmaker=odds.response?.[0]?.bookmakers?.[0];
  const markets=(bookmaker?.bets||[]).slice(0,18).map(b=>({id:b.id,name:b.name,values:b.values.map(v=>({selection:v.value,odd:v.odd}))}));
  return {prediction,bookmaker:bookmaker?.name||null,markets,injuries:(injuries.response||[]).map(x=>({player:x.player.name,team:x.team.name,type:x.player.type,reason:x.player.reason}))};
}

export function marketAnalysisForRole(result,role){
  if(role==='owner')return result;
  const prediction=result.prediction?{...result.prediction,probabilities:{home:result.prediction.probabilities.home,away:result.prediction.probabilities.away},advice:/draw/i.test(result.prediction.advice||'')?'LX Member view exposes only non-draw outcomes.':result.prediction.advice}:null;
  const markets=(result.markets||[]).map(market=>({...market,values:market.values.filter(value=>!/draw/i.test(value.selection))})).filter(market=>market.values.length);
  return {...result,prediction,markets,access:'member-non-draw'};
}

const cleanTeamQuery=value=>String(value||'').trim();
const normalizedTeam=value=>cleanTeamQuery(value).toLocaleLowerCase('en').replace(/[^a-z0-9]/g,'');
export function resolveTeam(results,query){
  const teams=(results||[]).map(item=>item.team).filter(team=>team&&!isWomensFootball(team));
  const wanted=normalizedTeam(query);
  return teams.find(team=>normalizedTeam(team.name)===wanted)||teams[0]||null;
}

export function summarizeHeadToHead(items){
  const matches=(items||[]).filter(x=>['FT','AET','PEN'].includes(x.fixture?.status?.short)&&Number.isFinite(x.goals?.home)&&Number.isFinite(x.goals?.away)).sort((a,b)=>b.fixture.timestamp-a.fixture.timestamp).slice(0,12);
  const draws=matches.filter(x=>x.goals.home===x.goals.away).length,total=matches.length;
  return {matches,draws,total,drawRate:total?Math.round(draws/total*100):null};
}

export async function teamVersus(homeQuery,awayQuery){
  const homeName=cleanTeamQuery(homeQuery),awayName=cleanTeamQuery(awayQuery);
  if(homeName.length<3||awayName.length<3){const error=new Error('Enter at least three letters for both club names.');error.status=400;throw error}
  if(homeName.length>80||awayName.length>80){const error=new Error('Club names must be 80 characters or fewer.');error.status=400;throw error}
  if(isWomensFootball(homeName)||isWomensFootball(awayName)){const error=new Error('Ginger LX is configured for men’s football only.');error.status=400;throw error}
  if(normalizedTeam(homeName)===normalizedTeam(awayName)){const error=new Error('Choose two different clubs for LX Versus.');error.status=400;throw error}
  const [homeSearch,awaySearch]=await Promise.all([football('/teams',{search:homeName},24*60*60_000),football('/teams',{search:awayName},24*60*60_000)]);
  const home=resolveTeam(homeSearch.response,homeName),away=resolveTeam(awaySearch.response,awayName);
  if(!home||!away){const error=new Error('One or both teams could not be found. Use the full club names.');error.status=404;throw error}
  // API-Football's free tier rejects the `last` parameter. Fetch the permitted
  // head-to-head feed and cap the sample locally instead.
  const h2h=await football('/fixtures/headtohead',{h2h:`${home.id}-${away.id}`},6*60*60_000);
  const summary=summarizeHeadToHead(h2h.response);
  return {home:{id:home.id,name:home.name,logo:home.logo,country:home.country},away:{id:away.id,name:away.name,logo:away.logo,country:away.country},sampleSize:summary.total,draws:summary.draws,drawRate:summary.drawRate,recent:summary.matches.map(normalizeFixture),cachedForHours:24};
}

const averageKnown=values=>{const known=values.filter(value=>Number.isFinite(value));return known.length?known.reduce((sum,value)=>sum+value,0)/known.length:null};
const clamp=value=>Math.max(0,Math.min(100,value));
const credibleDrawCompetition=fixture=>isEligiblePredictionCompetition(fixture);

export function assessDrawCandidate(fixture,prediction){
  const p=prediction.probabilities;
  const homeProfile=prediction.teamProfiles?.home||recentTeamProfile(null);
  const awayProfile=prediction.teamProfiles?.away||recentTeamProfile(null);
  const recentDrawRate=averageKnown([homeProfile.drawRate,awayProfile.drawRate]);
  const h2hDrawRate=prediction.headToHead?.drawRate;
  const habitualDrawScore=Math.round(averageKnown([
    Number.isFinite(recentDrawRate)?recentDrawRate:null,
    Number.isFinite(h2hDrawRate)?h2hDrawRate:null,
  ])??clamp(p.draw*2));
  const balanceScore=clamp(100-Math.abs(p.home-p.away)*1.7);
  const expectedTotal=averageKnown([homeProfile.goalsForAverage,awayProfile.goalsForAverage]);
  const lowGoalScore=Number.isFinite(expectedTotal)?clamp(100-Math.max(0,expectedTotal-1.5)*42):50;
  const drawStrength=clamp(p.draw*2.2);
  const tension=Math.round(.5*drawStrength+.2*balanceScore+.2*habitualDrawScore+.1*lowGoalScore);
  const homeForm=homeProfile.results.join('')||'NO FORM';
  const awayForm=awayProfile.results.join('')||'NO FORM';
  const advice=habitualDrawScore>=40
    ? `Recurring draw evidence: ${homeProfile.draws} and ${awayProfile.draws} draws across the teams’ recorded last-five form.`
    : p.draw>=35
      ? 'The provider draw share and balanced match-up keep this fixture high on the LX board.'
      : 'Balanced outcome pressure qualifies this fixture, but final lineups still matter.';
  return {...fixture,probabilities:p,draw:p.draw,tension,habitualDrawScore,balanceScore:Math.round(balanceScore),lowGoalScore:Math.round(lowGoalScore),expectedTotal:Number.isFinite(expectedTotal)?Number(expectedTotal.toFixed(2)):null,teamProfiles:{home:homeProfile,away:awayProfile},headToHead:prediction.headToHead||{sampleSize:0,draws:0,drawRate:null},signal:tension>=62?'Strong':tension>=53?'Watch':'Fragile',advice,providerAdvice:prediction.advice,formLine:`${homeForm} · ${awayForm}`};
}

const isoDay=value=>new Date(value).toISOString().slice(0,10);
const dayShift=(date,days)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10)};
const finishedStatus=new Set(['FT','AET','PEN']);

async function recentTeamMatches(teamId,teamName,beforeDate){
  if(!teamId)return [];
  const data=await football('/fixtures',{team:teamId,from:dayShift(beforeDate,-240),to:dayShift(beforeDate,-1),timezone:'Africa/Lagos'},12*60*60_000);
  return mensFootballOnly((data.response||[]).map(normalizeFixture))
    .filter(match=>finishedStatus.has(match.status)&&match.score.home!=null&&match.score.away!=null)
    .sort((a,b)=>b.timestamp-a.timestamp)
    .slice(0,5)
    .map(match=>{
      const atHome=String(match.homeId)===String(teamId);
      const scored=atHome?match.score.home:match.score.away;
      const conceded=atHome?match.score.away:match.score.home;
      return {id:match.id,date:isoDay(match.date),league:match.league,opponent:atHome?match.away:match.home,venue:atHome?'H':'A',scored,conceded,result:scored===conceded?'D':scored>conceded?'W':'L',score:`${scored}-${conceded}`,team:teamName};
    });
}

const recentMatchStats=matches=>{
  const count=matches.length||1;
  return {played:matches.length,wins:matches.filter(match=>match.result==='W').length,draws:matches.filter(match=>match.result==='D').length,losses:matches.filter(match=>match.result==='L').length,goalsFor:Number((matches.reduce((sum,match)=>sum+match.scored,0)/count).toFixed(2)),goalsAgainst:Number((matches.reduce((sum,match)=>sum+match.conceded,0)/count).toFixed(2)),cleanSheets:matches.filter(match=>match.conceded===0).length};
};
const sameLeague=(left,right)=>String(left||'').toLowerCase().replace(/[^a-z0-9]/g,'')===String(right||'').toLowerCase().replace(/[^a-z0-9]/g,'');

async function enrichFavouriteFour(result){
  const key=result.date;
  if(favouriteRuns.has(key))return favouriteRuns.get(key);
  const run=(async()=>{
    const favourites=[];
    for(const [index,candidate] of result.candidates.slice(0,4).entries()){
      let homeMatches=candidate.recentMatches?.home||[],awayMatches=candidate.recentMatches?.away||[];
      if(!homeMatches.length&&!awayMatches.length){
        homeMatches=await recentTeamMatches(candidate.homeId,candidate.home,result.date).catch(()=>[]);
        awayMatches=await recentTeamMatches(candidate.awayId,candidate.away,result.date).catch(()=>[]);
      }
      const homeStats=recentMatchStats(homeMatches),awayStats=recentMatchStats(awayMatches);
      const actualRates=[homeStats,awayStats].filter(stats=>stats.played).map(stats=>stats.draws/stats.played*100);
      const actualRecentDrawRate=averageKnown(actualRates);
      const leagueMatches=[...homeMatches,...awayMatches].filter(match=>sameLeague(match.league,candidate.league));
      const leagueDrawRate=leagueMatches.length?Math.round(leagueMatches.filter(match=>match.result==='D').length/leagueMatches.length*100):null;
      const habitualDrawScore=Math.round(averageKnown([candidate.habitualDrawScore,actualRecentDrawRate,leagueDrawRate])??candidate.habitualDrawScore);
      const tension=Math.round(.5*clamp(candidate.draw*2.2)+.2*candidate.balanceScore+.2*habitualDrawScore+.1*candidate.lowGoalScore);
      favourites.push({...candidate,favouriteRank:index+1,tension,habitualDrawScore,actualRecentDrawRate:Number.isFinite(actualRecentDrawRate)?Math.round(actualRecentDrawRate):null,leagueDrawRate,leagueSample:leagueMatches.length,recentMatches:{home:homeMatches,away:awayMatches},recentStats:{home:homeStats,away:awayStats}});
    }
    favourites.sort((a,b)=>b.tension-a.tension||b.habitualDrawScore-a.habitualDrawScore).forEach((candidate,index)=>{candidate.favouriteRank=index+1});
    const favouriteIds=new Set(favourites.map(candidate=>String(candidate.id)));
    const candidates=[...favourites,...result.candidates.filter(candidate=>!favouriteIds.has(String(candidate.id)))];
    const enriched={...result,candidates,favourites};
    dailyCache.set(result.date,enriched);
    await storeDaily(enriched);
    return enriched;
  })().finally(()=>favouriteRuns.delete(key));
  favouriteRuns.set(key,run);
  return run;
}

const coverageFor=(matches,scan=[])=>({
  topFive:(matches||[]).filter(isTopFiveCompetition).length,
  southAmerica:(matches||[]).filter(isSouthAmericanCompetition).length,
  elite:(matches||[]).filter(match=>competitionTier(match)===2).length,
  scannedTopFive:(scan||[]).filter(isTopFiveCompetition).length,
  scannedSouthAmerica:(scan||[]).filter(isSouthAmericanCompetition).length,
});

async function generateDailyDrawTwenty(date){
  const fixtures=await fixturesFor({date});
  const upcoming=fixtures.filter(x=>['NS','TBD'].includes(x.status)&&!isWomensFootball(x)&&isEligiblePredictionCompetition(x));
  const configuredLimit=Number(process.env.LX_DAILY_SCAN_LIMIT||32);
  const limit=Math.min(Math.max(1,Number.isFinite(configuredLimit)?Math.floor(configuredLimit):32),40,upcoming.length);
  const scanPool=prioritizeFixtureScan(upcoming,limit);
  const predictions=[];
  for(const fixture of scanPool){
    const prediction=await predictionFor(fixture.providerId).catch(error=>{if(error.code==='DAILY_QUOTA_EXHAUSTED')throw error;return null});
    predictions.push({fixture,prediction});
  }
  const assessed=predictions.filter(x=>x.prediction&&x.prediction.advice!=='No predictions available');
  const candidates=selectDrawTwenty(assessed.map(x=>assessDrawCandidate(x.fixture,x.prediction)).filter(x=>x.draw>=25&&credibleDrawCompetition(x)),20).map((candidate,index)=>({...candidate,favouriteRank:index<4?index+1:null}));
  const memberPicks=selectMemberTwenty(assessed.map(({fixture,prediction})=>{
    const p=prediction.probabilities;
    const homeSide=p.home>=p.away;
    const sideProbability=homeSide?p.home:p.away;
    const total=String(prediction.underOver||'').trim();
    const totalNumber=Number.parseFloat(total.replace(/[^0-9.]/g,''));
    const useSide=sideProbability>=45&&sideProbability>=p.draw+5;
    const market=useSide?'1X2':Number.isFinite(totalNumber)?'TOTAL GOALS':'1X2';
    const selection=useSide?(homeSide?'HOME WIN':'AWAY WIN'):Number.isFinite(totalNumber)?`${total.startsWith('+')?'OVER':'UNDER'} ${totalNumber} GOALS`:(homeSide?'HOME WIN':'AWAY WIN');
    const confidence=Math.round(useSide?sideProbability:Math.max(sideProbability,100-p.draw));
    const advice=/draw/i.test(prediction.advice||'')?`Provider data supports the ${selection.toLowerCase()} profile for this fixture.`:(prediction.advice||'Provider-backed matchday selection.');
    return {...fixture,market,selection,confidence,probabilities:{home:p.home,away:p.away},advice};
  }).filter(pick=>pick.confidence>=50),20);
  return {date,scanned:predictions.length,totalFixtures:fixtures.length,eligibleFixtures:upcoming.length,candidates,favourites:candidates.slice(0,4),memberPicks,regionalCoverage:coverageFor(candidates,scanPool),generatedAt:new Date().toISOString(),complete:predictions.length===upcoming.length,frozen:true,source:'api-football-live',modelVersion:MODEL_VERSION,selectionPolicy:'top-five-south-america-v2',menOnly:true};
}

const pickTime=kickoff=>new Date(kickoff).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Africa/Lagos'});
const storedDailyResult=(run,picks,memberPicks)=>{
  const candidates=mensFootballOnly((picks||[]).map(row=>({id:String(row.fixture_id),providerId:Number(row.fixture_id),date:row.kickoff,time:pickTime(row.kickoff),timestamp:Math.floor(new Date(row.kickoff).getTime()/1000),status:'NS',statusLong:'Scheduled',league:row.league,country:row.country,home:row.home_team,away:row.away_team,draw:Number(row.draw_probability),tension:Number(row.lx_tension),signal:row.signal,advice:row.provider_advice||'Daily LX draw profile.',providerAdvice:row.provider_advice||null,...(row.details&&typeof row.details==='object'?row.details:{})}))).filter(credibleDrawCompetition).map(candidate=>({...candidate,competitionTier:competitionTier(candidate),priorityLabel:competitionPriorityLabel(candidate)}));
  const memberSelections=mensFootballOnly((memberPicks||[]).map(row=>{const pick={id:String(row.fixture_id),providerId:Number(row.fixture_id),date:row.kickoff,time:pickTime(row.kickoff),timestamp:Math.floor(new Date(row.kickoff).getTime()/1000),status:'NS',statusLong:'Scheduled',league:row.league,country:row.country,home:row.home_team,away:row.away_team,market:row.market,selection:row.selection,confidence:Number(row.confidence),probabilities:{home:Number(row.home_probability),away:Number(row.away_probability)},advice:row.provider_advice||'Provider-backed matchday selection.'};return {...pick,competitionTier:competitionTier(pick),priorityLabel:competitionPriorityLabel(pick)}})).filter(pick=>isEligiblePredictionCompetition(pick)&&!isSouthAmericanCompetition(pick));
  const rankedFavourites=candidates.slice(0,4).map((candidate,index)=>({...candidate,favouriteRank:index+1}));
  return {
    date:run.run_date,
    scanned:run.scanned_fixtures,
    totalFixtures:run.total_fixtures,
    eligibleFixtures:candidates.length+Math.max(0,run.scanned_fixtures-candidates.length),
    generatedAt:run.generated_at,
    complete:run.complete_scan,
    frozen:true,
    source:'supabase-daily-snapshot',
    candidates,
    favourites:rankedFavourites.length?rankedFavourites:candidates.slice(0,4),
    memberPicks:memberSelections,
    regionalCoverage:coverageFor(candidates),
    modelVersion:run.model_version,
    menOnly:true,
  };
};

async function loadStoredDaily(date){
  if(!databaseConfigured())return null;
  const runs=await database(`daily_draw_runs?run_date=eq.${encodeURIComponent(date)}&select=run_date,generated_at,total_fixtures,scanned_fixtures,complete_scan,model_version&limit=1`);
  if(!runs?.length)return null;
  if(runs[0].model_version!==MODEL_VERSION)return null;
  const picks=await database(`daily_draw_picks?run_date=eq.${encodeURIComponent(date)}&select=fixture_id,rank,league,country,home_team,away_team,kickoff,draw_probability,lx_tension,signal,provider_advice,details&order=rank.asc`);
  const memberPicks=await database(`daily_member_picks?run_date=eq.${encodeURIComponent(date)}&select=fixture_id,rank,league,country,home_team,away_team,kickoff,market,selection,confidence,home_probability,away_probability,provider_advice&order=rank.asc`);
  return storedDailyResult(runs[0],picks,memberPicks);
}

async function storeDaily(result){
  if(!databaseConfigured())return;
  const safeCandidates=mensFootballOnly(result.candidates);
  const safeMemberPicks=mensFootballOnly(result.memberPicks);
  await database('daily_draw_runs?on_conflict=run_date',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{run_date:result.date,generated_at:result.generatedAt,total_fixtures:result.totalFixtures,scanned_fixtures:result.scanned,complete_scan:result.complete,model_version:MODEL_VERSION}});
  await database(`daily_draw_picks?run_date=eq.${encodeURIComponent(result.date)}`,{method:'DELETE',prefer:'return=minimal'});
  await database(`daily_member_picks?run_date=eq.${encodeURIComponent(result.date)}`,{method:'DELETE',prefer:'return=minimal'});
  if(safeCandidates.length)await database('daily_draw_picks?on_conflict=run_date,fixture_id',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:safeCandidates.map((x,rank)=>({run_date:result.date,fixture_id:x.providerId,rank:rank+1,league:x.league,country:x.country,home_team:x.home,away_team:x.away,kickoff:x.date,draw_probability:x.draw,lx_tension:x.tension,signal:x.signal,provider_advice:x.advice,model_version:MODEL_VERSION,details:{homeId:x.homeId,awayId:x.awayId,homeLogo:x.homeLogo,awayLogo:x.awayLogo,probabilities:x.probabilities,habitualDrawScore:x.habitualDrawScore,balanceScore:x.balanceScore,lowGoalScore:x.lowGoalScore,expectedTotal:x.expectedTotal,teamProfiles:x.teamProfiles,headToHead:x.headToHead,formLine:x.formLine,favouriteRank:x.favouriteRank,competitionTier:x.competitionTier,priorityLabel:x.priorityLabel}}))});
  if(safeMemberPicks.length)await database('daily_member_picks?on_conflict=run_date,fixture_id',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:safeMemberPicks.map((x,rank)=>({run_date:result.date,fixture_id:x.providerId,rank:rank+1,league:x.league,country:x.country,home_team:x.home,away_team:x.away,kickoff:x.date,market:x.market,selection:x.selection,confidence:x.confidence,home_probability:x.probabilities.home,away_probability:x.probabilities.away,provider_advice:x.advice,model_version:MODEL_VERSION}))});
}

export async function dailyDrawTwelve(date,{includeFavouriteHistory=false}={}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date))){const error=new Error('Use a valid matchday date.');error.status=400;throw error}
  let result=dailyCache.get(date);
  if(!result){
    if(dailyRuns.has(date))result=await dailyRuns.get(date);
    else{
      const run=(async()=>{
        const stored=await loadStoredDaily(date);
        if(stored){dailyCache.set(date,stored);return stored}
        const generated=await generateDailyDrawTwenty(date);
        dailyCache.set(date,generated);
        await storeDaily(generated);
        return generated;
      })().finally(()=>dailyRuns.delete(date));
      dailyRuns.set(date,run);
      result=await run;
    }
  }
  return includeFavouriteHistory?enrichFavouriteFour(result):result;
}

export async function dailyMemberFifteen(date){
  const result=await dailyDrawTwelve(date);
  return {date:result.date,scanned:result.scanned,totalFixtures:result.totalFixtures,eligibleFixtures:result.eligibleFixtures,picks:result.memberPicks||[],regionalCoverage:result.regionalCoverage,generatedAt:result.generatedAt,frozen:true,source:result.source,selectionPolicy:result.selectionPolicy||'top-five-south-america-v2'};
}

// Current names. Legacy exports remain so old bookmarks and deployments continue to work.
export const dailyDrawTwenty=(date)=>dailyDrawTwelve(date);
export const dailyMemberTwenty=(date)=>dailyMemberFifteen(date);
