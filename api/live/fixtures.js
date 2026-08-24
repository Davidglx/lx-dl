import { compactFixtureSnapshot, fixtureSnapshotFor } from '../_lib/apiFootball.js';
import { requireRole } from '../_lib/supabase.js';
import { allowMethods, enforceRateLimit, matchdayDate, privateResponse, publicResponse, sendError } from '../_lib/security.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    const live = req.query.live === 'true';
    if (req.query.live != null && !['true', 'false'].includes(String(req.query.live))) {
      const error = new Error('Live mode is invalid.'); error.status = 400; throw error;
    }
    let date;
    if (live) {
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'fixtures-live-owner', subject: profile.id, limit: 6, windowSeconds: 600 });
      privateResponse(res);
    } else {
      date = matchdayDate(req.query.date);
      await enforceRateLimit(req, res, { scope: 'fixtures-board-public', limit: 12, windowSeconds: 600 });
      publicResponse(res, 3600, 86400);
    }
    const snapshot = await fixtureSnapshotFor({ date, live });
    return res.status(200).json(compactFixtureSnapshot(snapshot));
  } catch (error) {
    privateResponse(res);
    return sendError(res, error, 'Live fixtures are temporarily unavailable.');
  }
}
