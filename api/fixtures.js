import { compactFixtureSnapshot, fixtureSnapshotFor } from './_lib/apiFootball.js';
import { allowMethods, enforceRateLimit, matchdayDate, privateResponse, publicResponse, sendError } from './_lib/security.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const date = matchdayDate(req.query.date);
    await enforceRateLimit(req, res, { scope: 'fixtures-public', limit: 12, windowSeconds: 600 });
    publicResponse(res, 3600, 86400);
    const snapshot = await fixtureSnapshotFor({ date });
    return res.status(200).json(compactFixtureSnapshot(snapshot));
  } catch (error) {
    privateResponse(res);
    return sendError(res, error, 'Fixtures are temporarily unavailable.');
  }
}
