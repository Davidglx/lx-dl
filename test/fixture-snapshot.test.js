import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFixtureWindowPayload, compactFixtureSnapshot } from '../api/_lib/apiFootball.js';

test('hourly fixture snapshot keeps only the requested Lagos matchday',()=>{
  const payload=buildFixtureWindowPayload([
    {id:'1',date:'2026-08-22T22:30:00.000Z'},
    {id:'2',date:'2026-08-22T23:30:00.000Z'},
    {id:'3',date:'2026-08-24T01:00:00.000Z'},
  ],'2026-08-22');
  assert.equal(payload.windowStart,'2026-08-22');
  assert.equal(payload.windowEnd,'2026-08-22');
  assert.deepEqual(payload.fixturesByDate['2026-08-22'].map(item=>item.id),['1']);
  assert.equal(payload.fixturesByDate['2026-08-23'],undefined);
});

test('public fixture snapshots omit provider-only identifiers and logos',()=>{
  const compact=compactFixtureSnapshot({source:'cache',fixtures:[{id:'1',providerId:1,date:'2026-08-22T12:00:00Z',time:'13:00',timestamp:1,status:'NS',statusLong:'Not Started',elapsed:null,venue:'LX Ground',league:'Premier League',country:'England',home:'Ginger',away:'LX',score:{home:null,away:null},live:false,homeId:10,awayId:11,homeLogo:'secret-heavy-url',leagueLogo:'secret-heavy-url'}]});
  assert.equal(compact.fixtures[0].providerId,1);
  assert.equal(compact.fixtures[0].homeId,undefined);
  assert.equal(compact.fixtures[0].homeLogo,undefined);
  assert.equal(compact.fixtures[0].leagueLogo,undefined);
});
