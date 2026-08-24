const teams = {
  Everton:{attack:1.13,defence:1.18,form:0.48}, 'Crystal Palace':{attack:1.16,defence:1.17,form:0.51},
  Torino:{attack:1.05,defence:1.02,form:0.50}, Udinese:{attack:1.02,defence:1.12,form:0.46},
  Nantes:{attack:1.03,defence:1.24,form:0.43}, Auxerre:{attack:1.26,defence:1.31,form:0.55},
  Brighton:{attack:1.54,defence:1.37,form:0.55}, Fulham:{attack:1.39,defence:1.31,form:0.52},
  Getafe:{attack:0.97,defence:0.98,form:0.49}, Osasuna:{attack:1.04,defence:1.08,form:0.48},
  'Mainz 05':{attack:1.34,defence:1.27,form:0.54}, Augsburg:{attack:1.31,defence:1.48,form:0.47},
  Utrecht:{attack:1.62,defence:1.30,form:0.57}, Twente:{attack:1.56,defence:1.12,form:0.60}
};

const factorial = n => n < 2 ? 1 : n * factorial(n-1);
const poisson = (k,l) => Math.exp(-l) * Math.pow(l,k) / factorial(k);
const pct = n => Math.round(n*1000)/10;

export function predict(match){
  const h=teams[match.home]||{attack:1.25,defence:1.25,form:.5};
  const a=teams[match.away]||{attack:1.2,defence:1.3,form:.5};
  const homeXg=Math.max(.35,(h.attack+a.defence)/2+0.13);
  const awayXg=Math.max(.3,(a.attack+h.defence)/2-0.08);
  let home=0,draw=0,away=0,best={p:0,h:0,a:0};
  for(let i=0;i<=6;i++) for(let j=0;j<=6;j++){
    const p=poisson(i,homeXg)*poisson(j,awayXg);
    if(i>j)home+=p; else if(i===j)draw+=p; else away+=p;
    if(p>best.p)best={p,h:i,a:j};
  }
  const symmetry=1-Math.min(1,Math.abs(h.form-a.form));
  const goalPressure=Math.min(1,(homeXg+awayXg)/3.4);
  const strengthGap=Math.min(1,Math.abs(homeXg-awayXg)/1.5);
  const tension=Math.round(100*(.42*draw+.24*symmetry+.2*(1-goalPressure)+.14*(1-strengthGap)));
  const signal=tension>=65?'Strong':tension>=55?'Watch':'Fragile';
  return {...match,probabilities:{home:pct(home),draw:pct(draw),away:pct(away)},draw:Math.round(pct(draw)),tension,signal,
    expectedGoals:{home:+homeXg.toFixed(2),away:+awayXg.toFixed(2)},likelyScore:`${best.h} — ${best.a}`,
    factors:[`Form symmetry ${Math.round(symmetry*100)}%`,`Goal expectancy ${(homeXg+awayXg).toFixed(2)}`,`Strength gap ${Math.abs(homeXg-awayXg).toFixed(2)}`],
    dataQuality:teams[match.home]&&teams[match.away]?'HIGH':'LIMITED',modelVersion:'lx-poisson-1.0'};
}

export function analyseSlip(matches){
  const analysed=matches.map(predict).sort((a,b)=>b.tension-a.tension);
  const overall=Math.round(analysed.reduce((s,m)=>s+m.tension,0)/Math.max(1,analysed.length));
  const weak=analysed.at(-1); const without=analysed.filter(x=>x!==weak);
  const revised=without.length?Math.round(without.reduce((s,m)=>s+m.tension,0)/without.length):overall;
  return {matches:analysed,overall,weakLink:weak?{id:weak.id,fixture:`${weak.home} vs ${weak.away}`,impact:Math.max(0,revised-overall),revisedScore:revised}:null,
    summary:{strong:analysed.filter(x=>x.signal==='Strong').length,possible:analysed.filter(x=>x.signal==='Watch').length,weak:analysed.filter(x=>x.signal==='Fragile').length},
    generatedAt:new Date().toISOString(),calibration:{method:'Poisson score matrix + draw-tension ranking',status:'development baseline'}};
}
