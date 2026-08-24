import { createHmac, timingSafeEqual } from 'node:crypto';
import { database, databaseConfigured } from './supabase.js';

const EXPOSED_STATUSES = new Set([400, 401, 403, 404, 405, 409, 415, 422, 429]);

function requestError(message, status = 400, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

export function allowMethods(req, res, methods) {
  const allowed = methods.map(method => method.toUpperCase());
  if (allowed.includes(String(req.method || 'GET').toUpperCase())) return true;
  res.setHeader('Allow', allowed.join(', '));
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.status(405).json({ error: 'Method not allowed.' });
  return false;
}

export function requireJson(req) {
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw requestError('Content-Type must be application/json.', 415);
  }
}

export function privateResponse(res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Vary', 'Authorization');
}

export function publicResponse(res, maxAge = 1800, staleSeconds = 3600) {
  res.setHeader('Cache-Control', `public, s-maxage=${maxAge}, stale-while-revalidate=${staleSeconds}`);
}

export function boundedText(value, name, { min = 0, max = 200, pattern } = {}) {
  const text = String(value ?? '').trim();
  if (text.length < min || text.length > max || (pattern && !pattern.test(text))) {
    throw requestError(`${name} is invalid.`, 400);
  }
  return text;
}

export function positiveInteger(value, name = 'Identifier') {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw requestError(`${name} is invalid.`, 400);
  return parsed;
}

function lagosDay(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(Date.now() + offset * 86_400_000));
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function matchdayDate(value, { minOffset = 0, maxOffset = 1 } = {}) {
  const candidate = String(value || lagosDay()).trim();
  const parsed = new Date(`${candidate}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== candidate) {
    throw requestError('Use a valid matchday date.', 400);
  }
  const allowed = new Set();
  for (let offset = minOffset; offset <= maxOffset; offset += 1) allowed.add(lagosDay(offset));
  if (!allowed.has(candidate)) throw requestError('Only the current and next Lagos matchday are available.', 400);
  return candidate;
}

function headerValue(value) {
  return Array.isArray(value) ? value[0] : String(value || '');
}

function requestSubject(req, subject) {
  if (subject) return String(subject);
  const forwarded = headerValue(req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for']);
  return forwarded.split(',')[0].trim().slice(0, 128) || headerValue(req.headers?.['x-real-ip']).slice(0, 128) || 'unknown';
}

export async function enforceRateLimit(req, res, { scope, subject, limit, windowSeconds }) {
  if (!databaseConfigured()) throw requestError('Request protection is temporarily unavailable.', 503);
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw requestError('Request protection is temporarily unavailable.', 503);
  const subjectHash = createHmac('sha256', secret).update(requestSubject(req, subject)).digest('hex');
  let rows;
  try {
    rows = await database('rpc/lx_take_rate_limit', {
      method: 'POST',
      body: { p_scope: scope, p_subject_hash: subjectHash, p_limit: limit, p_window_seconds: windowSeconds },
    });
  } catch {
    throw requestError('Request protection is temporarily unavailable.', 503);
  }
  const result = Array.isArray(rows) ? rows[0] : rows;
  if (!result || typeof result.allowed !== 'boolean') throw requestError('Request protection is temporarily unavailable.', 503);
  res.setHeader('RateLimit-Limit', String(limit));
  res.setHeader('RateLimit-Remaining', String(Math.max(0, Number(result.remaining) || 0)));
  if (result.reset_at) res.setHeader('RateLimit-Reset', String(Math.ceil(new Date(result.reset_at).getTime() / 1000)));
  if (!result.allowed) throw requestError('Too many requests. Try again after the rate-limit window resets.', 429, { resetAt: result.reset_at });
}

export function validBearerSecret(req, secret) {
  if (!secret || secret.length < 24) return false;
  const actual = headerValue(req.headers?.authorization);
  const expected = `Bearer ${secret}`;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function sendError(res, error, fallback = 'Request failed.') {
  const numericStatus = Number(error?.status);
  const status = Number.isInteger(numericStatus) && numericStatus >= 400 && numericStatus <= 599 ? numericStatus : 500;
  if (status >= 500) console.error('[Ginger LX API]', { status, code: error?.code || null, message: error?.message || String(error) });
  const payload = { error: EXPOSED_STATUSES.has(status) ? (error?.message || fallback) : fallback };
  if (error?.code && status < 500) payload.code = error.code;
  if (error?.resetAt && status === 429) payload.resetAt = error.resetAt;
  return res.status(status).json(payload);
}
