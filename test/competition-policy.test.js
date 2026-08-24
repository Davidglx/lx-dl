import test from 'node:test';
import assert from 'node:assert/strict';
import {competitionPriorityLabel,competitionTier,isEligiblePredictionCompetition,isSeniorMensCompetition,isSouthAmericanCompetition,isTopFiveCompetition,prioritizeFixtureScan,selectDrawTwenty,selectMemberTwenty} from '../shared/competitionPolicy.js';

const fixture=(id,country,league,extra={})=>({id:String(id),providerId:id,country,league,home:`Home ${id}`,away:`Away ${id}`,timestamp:id,...extra});

test('competition policy recognises top-five and major South American football',()=>{
  assert.equal(isTopFiveCompetition(fixture(1,'England','Premier League')),true);
  assert.equal(competitionTier(fixture(1,'England','Premier League')),1);
  assert.equal(isSouthAmericanCompetition(fixture(2,'Brazil','Serie A')),true);
  assert.equal(competitionPriorityLabel(fixture(2,'Brazil','Serie A')),'SOUTH AMERICA');
  assert.equal(isSouthAmericanCompetition(fixture(3,'World','CONMEBOL Libertadores')),true);
});

test('prediction boards reject women, youth, reserve and friendly competitions',()=>{
  const rejected=[
    fixture(1,'England',"Women's Super League"),
    fixture(2,'World','Club Friendlies'),
    fixture(3,'England','U21 Premier League'),
    fixture(4,'Argentina','Reserve League'),
    fixture(6,'England','EFL Trophy',{home:'Arsenal U21'}),
    fixture(7,'Italy','Serie C',{away:'Atalanta II'}),
    fixture(8,'Spain','Primera Federacion',{home:'Real Madrid B'}),
  ];
  rejected.forEach(match=>assert.equal(isEligiblePredictionCompetition(match),false));
  rejected.forEach(match=>assert.equal(isSeniorMensCompetition(match),false));
  assert.equal(isSeniorMensCompetition(fixture(5,'Nigeria','Professional Football League')),true);
});

test('daily scan protects slots for top-five and South American matches',()=>{
  const matches=[];
  for(let index=1;index<=20;index++)matches.push(fixture(index,'England','Premier League'));
  for(let index=21;index<=30;index++)matches.push(fixture(index,'Brazil','Serie A'));
  for(let index=31;index<=45;index++)matches.push(fixture(index,'Netherlands','Eredivisie'));
  const selected=prioritizeFixtureScan(matches,20);
  assert.equal(selected.filter(isTopFiveCompetition).length,13);
  assert.equal(selected.filter(isSouthAmericanCompetition).length,5);
  assert.equal(selected.length,20);
});

test('Draw 20 reserves qualified South American ideas while Daily 20 excludes South America',()=>{
  const draws=[];
  for(let index=1;index<=24;index++)draws.push({...fixture(index,'Netherlands','Eredivisie'),tension:100-index,habitualDrawScore:40});
  for(let index=25;index<=30;index++)draws.push({...fixture(index,'Argentina','Liga Profesional Argentina'),tension:52,habitualDrawScore:45});
  const drawBoard=selectDrawTwenty(draws,20);
  assert.equal(drawBoard.length,20);
  assert.equal(drawBoard.filter(isSouthAmericanCompetition).length,5);

  const daily=selectMemberTwenty([
    {...fixture(1,'Netherlands','Eredivisie'),confidence:99},
    {...fixture(2,'England','Premier League'),confidence:52},
    {...fixture(3,'Brazil','Serie A'),confidence:80},
  ],20);
  assert.deepEqual(daily.map(pick=>pick.id),['2','1']);
  assert.equal(daily.some(isSouthAmericanCompetition),false);
});
//test