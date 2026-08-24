import { providerConfigured } from './_lib/apiFootball.js';
import { openAIConfigured } from './_lib/assistant.js';
import { databaseConfigured } from './_lib/supabase.js';
import { allowMethods, publicResponse } from './_lib/security.js';

export default function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  publicResponse(res, 60, 300);
  res.status(200).json({ ok: true, brand: 'Ginger LX Draw Lab', model: 'lx-poisson-1.0', provider: providerConfigured() ? 'api-football-live' : 'not-configured', persistence: databaseConfigured() ? 'supabase-live' : 'local-only', aiMode: openAIConfigured() ? 'openai' : 'analytical-core' });
}
