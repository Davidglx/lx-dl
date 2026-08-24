import {fixturesFor,predictionFor} from './apiFootball.js';

const normalized=value=>String(value||'').toLocaleLowerCase('en').replace(/[^a-z0-9]/g,'');
const lagosDate=offset=>{const date=new Date(Date.now()+offset*86400000);return new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(date)};

export function parseSlipMatches(text){
  const source=String(text||'');
  if(source.length>3000){const error=new Error('Slip input must be 3,000 characters or fewer.');error.status=400;throw error}
  const lines=source.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(!lines.length){const error=new Error('Paste at least one fixture using “Home Team vs Away Team”.');error.status=400;throw error}
  if(lines.length>20){const error=new Error('The free-plan autopsy accepts up to 20 fixtures at a time.');error.status=400;throw error}
  return lines.map((line,index)=>{
    const fixturePart=line.replace(/^\s*\d+[.)-]?\s*/,'').split('|')[0].trim();
    const teams=fixturePart.split(/\s+(?:vs?\.?|versus)\s+/i).map(value=>value.trim()).filter(Boolean);
    if(teams.length!==2){const error=new Error(`Line ${index+1} is not understood. Use “Home Team vs Away Team”.`);error.status=400;throw error}
    if(teams.some(team=>team.length<2||team.length>100)){const error=new Error(`Line ${index+1} contains an invalid team name.`);error.status=400;throw error}
    return {home:teams[0],away:teams[1],sourceLine:line};
  });
}

export function matchImportedFixtures(imported,fixtures){
  const unmatched=[];
  const matches=imported.map(item=>{
    const home=normalized(item.home),away=normalized(item.away);
    const fixture=fixtures.find(candidate=>normalized(candidate.home)===home&&normalized(candidate.away)===away);
    if(!fixture)unmatched.push(`${item.home} vs ${item.away}`);
    return fixture||null;
  }).filter(Boolean);
  return {matches,unmatched};
}

const percent=value=>Number.parseFloat(String(value||'0').replace('%',''))||0;
const comparisonFactor=(label,value)=>value?`${label}: ${value.home||'—'} home / ${value.away||'—'} away`:null;

function providerReport(fixtures,predictions){
  const matches=fixtures.map((fixture,index)=>{
    const prediction=predictions[index];
    if(!prediction)return null;
    const p=prediction.probabilities;
    const balance=100-Math.abs(p.home-p.away);
    const tension=Math.round(.68*p.draw+.32*balance);
    const factors=[
      `Licensed provider draw probability ${p.draw}%`,
      comparisonFactor('Recent form',prediction.comparison?.form),
      comparisonFactor('Goal profile',prediction.comparison?.goals),
      prediction.advice?`Provider advice: ${prediction.advice}`:null,
    ].filter(Boolean).slice(0,4);
    return {...fixture,probabilities:p,draw:p.draw,tension,signal:tension>=58?'Strong':tension>=50?'Watch':'Fragile',expectedGoals:{home:prediction.goals?.home||'—',away:prediction.goals?.away||'—'},likelyScore:'Provider goal bands',factors,dataQuality:'LICENSED LIVE',modelVersion:'lx-provider-autopsy-1.0'};
  }).filter(Boolean).sort((a,b)=>b.tension-a.tension);
  if(!matches.length){const error=new Error('The provider returned no prediction coverage for those fixtures.');error.status=422;throw error}
  const overall=Math.round(matches.reduce((sum,match)=>sum+match.tension,0)/matches.length);
  const weak=matches.at(-1);const without=matches.slice(0,-1);
  const revised=without.length?Math.round(without.reduce((sum,match)=>sum+match.tension,0)/without.length):overall;
  return {matches,overall,weakLink:{id:weak.id,fixture:`${weak.home} vs ${weak.away}`,impact:Math.max(0,revised-overall),revisedScore:revised},summary:{strong:matches.filter(x=>x.signal==='Strong').length,possible:matches.filter(x=>x.signal==='Watch').length,weak:matches.filter(x=>x.signal==='Fragile').length},generatedAt:new Date().toISOString(),calibration:{method:'API-Football prediction probabilities + LX draw-tension ranking',status:'licensed provider evidence'}};
}

export async function analyseImportedSlip(matchesText){
  const imported=parseSlipMatches(matchesText);
  const boards=await Promise.all([fixturesFor({date:lagosDate(0)}),fixturesFor({date:lagosDate(1)})]);
  const resolved=matchImportedFixtures(imported,boards.flat());
  if(resolved.unmatched.length){const error=new Error(`Could not match: ${resolved.unmatched.join('; ')}. Use the full provider team names and fixtures scheduled today or tomorrow.`);error.status=422;throw error}
  const predictions=await Promise.all(resolved.matches.map(fixture=>predictionFor(fixture.providerId)));
  return {provider:'api-football-live',imported:imported.length,matches:resolved.matches,analysis:providerReport(resolved.matches,predictions)};
}
