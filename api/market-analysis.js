import { marketAnalysis, marketAnalysisForRole } from './_lib/apiFootball.js';
import { authenticatedProfile } from './_lib/supabase.js';
import { allowMethods, enforceRateLimit, positiveInteger, privateResponse, sendError } from './_lib/security.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  privateResponse(res);
  try {
    const profile = await authenticatedProfile(req);
    await enforceRateLimit(req, res, { scope: 'market-member', subject: profile.id, limit: 20, windowSeconds: 3600 });
    const fixtureId = positiveInteger(req.query.fixture, 'Fixture identifier');
    return res.status(200).json(marketAnalysisForRole(await marketAnalysis(fixtureId), profile.role));
  } catch (error) {
    return sendError(res, error, 'Market intelligence is temporarily unavailable.');
  }
}
