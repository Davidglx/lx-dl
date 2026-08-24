import { teamVersus } from './_lib/apiFootball.js';
import { requireRole } from './_lib/supabase.js';
import { allowMethods, boundedText, enforceRateLimit, privateResponse, sendError } from './_lib/security.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  privateResponse(res);
  try {
    const profile = await requireRole(req, 'owner');
    await enforceRateLimit(req, res, { scope: 'versus-owner', subject: profile.id, limit: 10, windowSeconds: 3600 });
    const home = boundedText(req.query.home, 'Home club', { min: 3, max: 80 });
    const away = boundedText(req.query.away, 'Away club', { min: 3, max: 80 });
    return res.status(200).json(await teamVersus(home, away));
  } catch (error) {
    return sendError(res, error, 'LX Versus is temporarily unavailable.');
  }
}
