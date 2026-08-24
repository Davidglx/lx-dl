import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTeam,summarizeHeadToHead} from '../api/_lib/apiFootball.js';

test('LX Versus prefers an exact provider team identity',()=>{
  const result=resolveTeam([
    {team:{id:2,name:'Arsenal Women'}},
    {team:{id:1,name:'Arsenal'}},
  ],' arsenal ');
  assert.equal(result.id,1);
});

test('LX Versus calculates draws only from completed head-to-head matches',()=>{
  const fixture=(id,status,home,away,timestamp)=>({fixture:{id,status:{short:status},timestamp},goals:{home,away}});
  const summary=summarizeHeadToHead([
    fixture(1,'FT',1,1,100),
    fixture(2,'FT',2,0,200),
    fixture(3,'NS',null,null,300),
  ]);
  assert.equal(summary.total,2);
  assert.equal(summary.draws,1);
  assert.equal(summary.drawRate,50);
});

test('LX Versus does not invent a percentage without completed history',()=>{
  const summary=summarizeHeadToHead([]);
  assert.equal(summary.drawRate,null);
});

