import test from 'node:test';
import assert from 'node:assert/strict';
import {matchImportedFixtures,parseSlipMatches} from '../api/_lib/slipAutopsy.js';

test('real slip import parses one fixture per line',()=>{
  const matches=parseSlipMatches('1. Arsenal vs Chelsea | Draw\nEverton versus Fulham');
  assert.deepEqual(matches.map(x=>[x.home,x.away]),[['Arsenal','Chelsea'],['Everton','Fulham']]);
});

test('real slip import rejects malformed lines instead of seeding matches',()=>{
  assert.throws(()=>parseSlipMatches('THIS IS ONLY A CODE'),/Line 1/);
});

test('real slip import matches licensed fixture identities',()=>{
  const imported=parseSlipMatches('Arsenal vs Chelsea');
  const fixture={id:'99',providerId:99,home:'Arsenal',away:'Chelsea'};
  const result=matchImportedFixtures(imported,[fixture]);
  assert.equal(result.matches[0],fixture);
  assert.deepEqual(result.unmatched,[]);
});
