import {isWomensFootball} from './footballFilters.js';

const tidy=value=>String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const competitionText=fixture=>tidy(`${fixture?.country||''} ${fixture?.league||fixture?.competition||''}`);
const leagueText=fixture=>tidy(fixture?.league||fixture?.competition||'');
const countryText=fixture=>tidy(fixture?.country||'');
const teamText=fixture=>tidy(`${fixture?.home||fixture?.home_team||''} ${fixture?.away||fixture?.away_team||''}`);

const EXCLUDED=/(?:^| )(?:friendly|friendlies|club friendly|all star|youth|academy|development|reserve|reserves|amateur|regional|u ?(?:17|18|19|20|21|23))(?: |$)/;
const DEVELOPMENT_TEAM=/(?:^| )(?:academy|reserves?|u ?(?:17|18|19|20|21|23)|ii|iii|b|2)(?: |$)/;
const CONTINENTAL_ELITE=/(?:uefa champions league|uefa europa league|uefa conference league|champions league|europa league|conference league|(?:copa|conmebol) libertadores|(?:copa|conmebol) sudamericana|recopa sudamericana)/;
const SOUTH_AMERICAN_COUNTRIES=new Set(['argentina','brazil','chile','colombia','uruguay','paraguay','ecuador','peru','bolivia','venezuela']);
const SOUTH_AMERICAN_MAJOR=/(?:serie a|serie b|liga profesional|primera division|primera a|division profesional|liga pro|liga 1|apertura|clausura|copa do brasil|copa argentina|(?:copa|conmebol) libertadores|(?:copa|conmebol) sudamericana|recopa sudamericana)/;
const ELITE_OTHER=/(?:eredivisie|primeira liga|jupiler pro league|pro league|scottish premiership|championship|major league soccer|liga mx|super lig|super league|bundesliga|superliga|eliteserien|allsvenskan|j1 league|k league 1|saudi pro league)/;
const ESTABLISHED_FALLBACK=/(?:premier league|premiership|first division|division 1|liga i|ekstraklasa|fortuna liga|h league|a league|israeli premier league|premier division|superettan|veikkausliiga|1 liga|2 bundesliga|serie b|ligue 2|segunda division|segunda liga)/;

export function isTopFiveCompetition(fixture){
  const country=countryText(fixture),league=leagueText(fixture);
  return (country==='england'&&league==='premier league')
    ||(country==='spain'&&league==='la liga')
    ||(country==='italy'&&league==='serie a')
    ||(country==='germany'&&league==='bundesliga')
    ||(country==='france'&&league==='ligue 1');
}

export function isSouthAmericanCompetition(fixture){
  const league=leagueText(fixture),country=countryText(fixture);
  if(/(?:copa|conmebol) libertadores|(?:copa|conmebol) sudamericana|recopa sudamericana/.test(league))return true;
  return SOUTH_AMERICAN_COUNTRIES.has(country)&&SOUTH_AMERICAN_MAJOR.test(league);
}

export function competitionTier(fixture){
  if(!fixture||isWomensFootball(fixture)||EXCLUDED.test(competitionText(fixture)))return 99;
  if(isTopFiveCompetition(fixture))return 1;
  if(isSouthAmericanCompetition(fixture)||CONTINENTAL_ELITE.test(leagueText(fixture))||ELITE_OTHER.test(leagueText(fixture)))return 2;
  if(ESTABLISHED_FALLBACK.test(leagueText(fixture)))return 3;
  return 99;
}

export const isSeniorMensCompetition=fixture=>Boolean(fixture)&&!isWomensFootball(fixture)&&!EXCLUDED.test(competitionText(fixture))&&!DEVELOPMENT_TEAM.test(teamText(fixture));

export const isEligiblePredictionCompetition=fixture=>competitionTier(fixture)<99;

export function competitionPriorityLabel(fixture){
  if(isTopFiveCompetition(fixture))return 'TOP FIVE';
  if(isSouthAmericanCompetition(fixture))return 'SOUTH AMERICA';
  return competitionTier(fixture)===2?'ELITE LEAGUE':'ESTABLISHED';
}

const roundRobinByCompetition=fixtures=>{
  const groups=new Map();
  [...fixtures].sort((a,b)=>(a.timestamp||0)-(b.timestamp||0)).forEach(fixture=>{
    const key=`${countryText(fixture)}:${leagueText(fixture)}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(fixture);
  });
  const queues=[...groups.values()],result=[];
  while(queues.some(queue=>queue.length))for(const queue of queues)if(queue.length)result.push(queue.shift());
  return result;
};

export function prioritizeFixtureScan(fixtures,limit=32){
  const eligible=(fixtures||[]).filter(isEligiblePredictionCompetition);
  const top=roundRobinByCompetition(eligible.filter(isTopFiveCompetition));
  const south=roundRobinByCompetition(eligible.filter(fixture=>!isTopFiveCompetition(fixture)&&isSouthAmericanCompetition(fixture)));
  const otherElite=roundRobinByCompetition(eligible.filter(fixture=>competitionTier(fixture)===2&&!isSouthAmericanCompetition(fixture)));
  const fallback=roundRobinByCompetition(eligible.filter(fixture=>competitionTier(fixture)===3));
  const take=(queue,count,result)=>result.push(...queue.splice(0,Math.max(0,count)));
  const result=[];
  take(top,Math.ceil(limit*.625),result);
  take(south,Math.ceil(limit*.25),result);
  take(otherElite,limit-result.length,result);
  for(const queue of [top,south,otherElite,fallback])take(queue,limit-result.length,result);
  return result.slice(0,limit);
}

const drawOrder=(a,b)=>(b.tension||0)-(a.tension||0)||(b.habitualDrawScore||0)-(a.habitualDrawScore||0);

export function selectDrawTwenty(candidates,limit=20){
  const ranked=(candidates||[]).filter(isEligiblePredictionCompetition).sort(drawOrder);
  const selected=[];
  const ids=new Set();
  const add=candidate=>{const id=String(candidate.id??candidate.providerId);if(ids.has(id)||selected.length>=limit)return;ids.add(id);selected.push(candidate)};
  ranked.filter(isSouthAmericanCompetition).slice(0,Math.min(5,limit)).forEach(add);
  ranked.forEach(add);
  return selected.sort(drawOrder).map(candidate=>({...candidate,competitionTier:competitionTier(candidate),priorityLabel:competitionPriorityLabel(candidate)}));
}

export function selectMemberTwenty(picks,limit=20){
  const ranked=(picks||[]).filter(pick=>isEligiblePredictionCompetition(pick)&&!isSouthAmericanCompetition(pick)).sort((a,b)=>competitionTier(a)-competitionTier(b)||(b.confidence||0)-(a.confidence||0));
  return ranked.slice(0,limit).map(pick=>({...pick,competitionTier:competitionTier(pick),priorityLabel:competitionPriorityLabel(pick)}));
}
