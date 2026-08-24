import test from 'node:test';
import assert from 'node:assert/strict';
import { isWomensFootball, mensFootballOnly } from '../shared/footballFilters.js';
import { assessDrawCandidate } from '../api/_lib/apiFootball.js';

test('women’s football is excluded across common provider naming styles', () => {
  const excluded = [
    { league: "Women's Super League", home: 'Arsenal Women', away: 'Chelsea Women' },
    { league: 'Liga MX Femenil', home: 'Pumas', away: 'America' },
    { league: 'NWSL', home: 'Gotham FC', away: 'Angel City' },
    { league: 'Bundesliga Frauen', home: 'Bayern W', away: 'Essen W' },
    { league: 'Liga F', home: 'Barcelona', away: 'Madrid CFF' },
  ];
  excluded.forEach(fixture => assert.equal(isWomensFootball(fixture), true));
  assert.equal(isWomensFootball({ league: 'TT Premier Football League', home: 'W Connection', away: 'Police FC' }), false);
  assert.deepEqual(mensFootballOnly([...excluded, { id: 7, league: 'Premier League', home: 'Arsenal', away: 'Chelsea' }]).map(item => item.id), [7]);
});

test('draw assessment rewards recurring recent and head-to-head draws', () => {
  const fixture = { id: '1', providerId: 1, home: 'Alpha', away: 'Beta', league: 'Premier Division' };
  const baseline = { probabilities: { home: 33, draw: 34, away: 33 }, advice: 'Balanced', teamProfiles: { home: { results: ['W','W','L','W','L'], draws: 0, drawRate: 0, goalsForAverage: 1.5 }, away: { results: ['W','L','W','L','W'], draws: 0, drawRate: 0, goalsForAverage: 1.4 } }, headToHead: { sampleSize: 4, draws: 0, drawRate: 0 } };
  const habitual = { ...baseline, teamProfiles: { home: { ...baseline.teamProfiles.home, results: ['D','W','D','L','D'], draws: 3, drawRate: 60 }, away: { ...baseline.teamProfiles.away, results: ['D','D','W','L','D'], draws: 3, drawRate: 60 } }, headToHead: { sampleSize: 4, draws: 2, drawRate: 50 } };
  const weak = assessDrawCandidate(fixture, baseline);
  const strong = assessDrawCandidate(fixture, habitual);
  assert.equal(strong.habitualDrawScore, 55);
  assert.ok(strong.tension > weak.tension);
  assert.match(strong.formLine, /DWDLD|DDWLD/);
});
