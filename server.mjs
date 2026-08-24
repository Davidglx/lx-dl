import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseImportedSlip } from './api/_lib/slipAutopsy.js';
import { analyticalAnswer, openAIAnswer, openAIConfigured } from './api/_lib/assistant.js';
import { compactFixtureSnapshot, dailyDrawTwenty, dailyMemberTwenty, fixtureSnapshotFor, fixturesFor, marketAnalysis, marketAnalysisForRole, providerConfigured, providerQuota, teamVersus } from './api/_lib/apiFootball.js';
import { authenticatedProfile, database, databaseConfigured, requireRole } from './api/_lib/supabase.js';
import { boundedText, enforceRateLimit, matchdayDate, positiveInteger } from './api/_lib/security.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const distRoot = path.resolve(root, 'dist');
const port = process.env.PORT || 4173;
const browserSecurityHeaders = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

function writeHeaders(res, extra = {}) {
  for (const [key, value] of Object.entries({ ...browserSecurityHeaders, ...extra })) res.setHeader(key, value);
}

function json(res, status, data, extra = {}) {
  writeHeaders(res, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store, max-age=0', ...extra });
  res.statusCode = status;
  res.end(JSON.stringify(data));
}

function methodAllowed(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('allow', methods.join(', '));
  json(res, 405, { error: 'Method not allowed.' });
  return false;
}

function body(req, maxBytes = 65_536) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      const error = new Error('Content-Type must be application/json.'); error.status = 415; reject(error); return;
    }
    let source = '';
    let bytes = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) tooLarge = true;
      else source += chunk;
    });
    req.on('end', () => {
      if (tooLarge) { const error = new Error('Request body is too large.'); error.status = 413; reject(error); return; }
      try { resolve(source ? JSON.parse(source) : {}); }
      catch { const error = new Error('Request body must contain valid JSON.'); error.status = 400; reject(error); }
    });
    req.on('error', reject);
  });
}

function publicError(error) {
  const status = Number.isInteger(Number(error?.status)) ? Number(error.status) : 500;
  if (status >= 500) console.error('[Ginger LX local API]', { status, code: error?.code || null, message: error?.message || String(error) });
  return {
    status,
    payload: {
      error: status < 500 ? (error?.message || 'Request failed.') : 'The requested service is temporarily unavailable.',
      ...(status === 429 && error?.code ? { code: error.code } : {}),
      ...(status === 429 && error?.resetAt ? { resetAt: error.resetAt } : {}),
    },
  };
}

const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'], ['.woff2', 'font/woff2'],
]);

http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, 'http://localhost');
    const pathname = requestUrl.pathname;

    if (pathname === '/api/health') {
      if (!methodAllowed(req, res, ['GET'])) return;
      return json(res, 200, { ok: true, brand: 'Ginger LX Draw Lab', model: 'lx-poisson-1.0', provider: providerConfigured() ? 'api-football-live' : 'not-configured', providerQuota: providerQuota(), persistence: databaseConfigured() ? 'supabase-live' : 'local-only', aiMode: openAIConfigured() ? 'openai' : 'analytical-core' }, { 'cache-control': 'public, max-age=30' });
    }
    if (pathname === '/api/fixtures') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const date = matchdayDate(requestUrl.searchParams.get('date'));
      await enforceRateLimit(req, res, { scope: 'fixtures-public', limit: 12, windowSeconds: 600 });
      return json(res, 200, compactFixtureSnapshot(await fixtureSnapshotFor({ date })), { 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400' });
    }
    if (pathname === '/api/live/fixtures') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const liveValue = requestUrl.searchParams.get('live');
      if (liveValue != null && !['true', 'false'].includes(liveValue)) { const error = new Error('Live mode is invalid.'); error.status = 400; throw error; }
      const live = liveValue === 'true';
      let date;
      if (live) {
        const profile = await requireRole(req, 'owner');
        await enforceRateLimit(req, res, { scope: 'fixtures-live-owner', subject: profile.id, limit: 6, windowSeconds: 600 });
      } else {
        date = matchdayDate(requestUrl.searchParams.get('date'));
        await enforceRateLimit(req, res, { scope: 'fixtures-board-public', limit: 12, windowSeconds: 600 });
      }
      return json(res, 200, compactFixtureSnapshot(await fixtureSnapshotFor({ date, live })), live ? {} : { 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400' });
    }
    if (pathname === '/api/market-analysis') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const profile = await authenticatedProfile(req);
      await enforceRateLimit(req, res, { scope: 'market-member', subject: profile.id, limit: 20, windowSeconds: 3600 });
      const result = await marketAnalysis(positiveInteger(requestUrl.searchParams.get('fixture'), 'Fixture identifier'));
      return json(res, 200, marketAnalysisForRole(result, profile.role));
    }
    if (pathname === '/api/draw-20') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'draw-owner', subject: profile.id, limit: 10, windowSeconds: 3600 });
      return json(res, 200, await dailyDrawTwenty(matchdayDate(requestUrl.searchParams.get('date'))));
    }
    if (pathname === '/api/daily-20') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const profile = await authenticatedProfile(req);
      await enforceRateLimit(req, res, { scope: 'daily-member', subject: profile.id, limit: 30, windowSeconds: 3600 });
      return json(res, 200, await dailyMemberTwenty(matchdayDate(requestUrl.searchParams.get('date'))));
    }
    if (pathname === '/api/versus') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'versus-owner', subject: profile.id, limit: 10, windowSeconds: 3600 });
      return json(res, 200, await teamVersus(boundedText(requestUrl.searchParams.get('home'), 'Home club', { min: 3, max: 80 }), boundedText(requestUrl.searchParams.get('away'), 'Away club', { min: 3, max: 80 })));
    }
    if (pathname === '/api/slips/analyse') {
      if (!methodAllowed(req, res, ['POST'])) return;
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'autopsy-owner', subject: profile.id, limit: 6, windowSeconds: 3600 });
      const payload = await body(req);
      const matchesText = boundedText(payload.matchesText, 'Slip fixtures', { min: 3, max: 3000 });
      const code = boundedText(payload.code || '', 'Booking code', { max: 12, pattern: /^[A-Z0-9]*$/ });
      const result = await analyseImportedSlip(matchesText);
      const saved = await database('slip_autopsies', { method: 'POST', prefer: 'return=representation', body: { user_id: profile.id, booking_code: code || null, imported_text: matchesText, report: result.analysis } });
      return json(res, 200, { ...result, savedId: saved?.[0]?.id || null });
    }
    if (pathname === '/api/slips/latest') {
      if (!methodAllowed(req, res, ['GET'])) return;
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'autopsy-latest-owner', subject: profile.id, limit: 60, windowSeconds: 3600 });
      const rows = await database(`slip_autopsies?user_id=eq.${encodeURIComponent(profile.id)}&select=id,booking_code,imported_text,report,created_at&order=created_at.desc&limit=1`);
      const row = rows?.[0];
      return json(res, 200, row ? { id: row.id, code: row.booking_code || '', matchesText: row.imported_text, analysis: row.report, createdAt: row.created_at } : null);
    }
    if (pathname === '/api/explain') {
      if (!methodAllowed(req, res, ['POST'])) return;
      const profile = await requireRole(req, 'owner');
      await enforceRateLimit(req, res, { scope: 'analyst-owner', subject: profile.id, limit: 30, windowSeconds: 600 });
      const payload = await body(req);
      const question = boundedText(payload.question, 'Question', { min: 1, max: 600 });
      const analysis = payload.analysis;
      const history = Array.isArray(payload.history) ? payload.history : [];
      if (!analysis?.matches?.length) return json(res, 200, { answer: 'Run a slip autopsy first. I will not invent an answer without model evidence.', grounded: false, mode: openAIConfigured() ? 'openai' : 'analytical-core' });
      if (!Array.isArray(analysis.matches) || analysis.matches.length > 20 || JSON.stringify(analysis).length > 50_000) { const error = new Error('Analysis payload is invalid.'); error.status = 400; throw error; }
      if (openAIConfigured()) {
        try { const ai = await openAIAnswer(question, analysis, history); return json(res, 200, { answer: ai.answer, grounded: true, mode: 'openai', model: ai.model }); }
        catch { return json(res, 200, { answer: analyticalAnswer(question, analysis), grounded: true, mode: 'analytical-core-fallback', warning: 'OpenAI is unavailable, so LX used its no-cost evidence engine.' }); }
      }
      return json(res, 200, { answer: analyticalAnswer(question, analysis), grounded: true, mode: 'analytical-core' });
    }

    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'API route not found.' });

    let relative;
    try { relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)); }
    catch { return json(res, 400, { error: 'Invalid path.' }); }
    if (relative.split('/').some(segment => segment.startsWith('.'))) return json(res, 404, { error: 'Not found.' });
    let file = path.resolve(distRoot, relative);
    if (file !== distRoot && !file.startsWith(`${distRoot}${path.sep}`)) return json(res, 404, { error: 'Not found.' });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distRoot, 'index.html');
    const ext = path.extname(file).toLowerCase();
    if (!contentTypes.has(ext)) return json(res, 404, { error: 'Not found.' });
    writeHeaders(res, { 'content-type': contentTypes.get(ext), 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    const safe = publicError(error);
    json(res, safe.status, safe.payload);
  }
}).listen(port, () => console.log(`Ginger LX Draw Lab running at http://localhost:${port}`));
