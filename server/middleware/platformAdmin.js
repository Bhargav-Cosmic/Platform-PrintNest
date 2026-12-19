import { createHmac, timingSafeEqual } from 'crypto';

export const activeSuperAdminSessions = new Map();
export const revokedSuperAdminSessions = new Set();
export const SUPER_ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function revokeSuperAdminSession(token) {
  if (!token) return;
  activeSuperAdminSessions.delete(token);
  revokedSuperAdminSessions.add(token);
  if (revokedSuperAdminSessions.size > 1000) {
    const oldest = revokedSuperAdminSessions.values().next().value;
    revokedSuperAdminSessions.delete(oldest);
  }
}

export function getSuperAdminToken() {
  return process.env.SUPER_ADMIN_TOKEN || '';
}

export function createSignedSuperAdminSession(ttlMs = SUPER_ADMIN_SESSION_TTL_MS) {
  const secret = getSuperAdminToken();
  const exp = Date.now() + ttlMs;
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({ role: 'super_admin', exp }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  const token = `satok.${payload}.${sig}`;
  activeSuperAdminSessions.set(token, exp);
  return token;
}

function verifySignedSuperAdminSession(token, secret = getSuperAdminToken()) {
  if (!secret || !token || typeof token !== 'string' || !token.startsWith('satok.')) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [, payload, sig] = parts;
  const expectedSig = createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Boolean(parsed?.exp && parsed.exp > Date.now());
  } catch {
    return false;
  }
}

export function matchesSuperAdminToken(supplied, expected = getSuperAdminToken()) {
  if (!expected) return false;
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  return suppliedBuffer.length === expectedBuffer.length
    && timingSafeEqual(suppliedBuffer, expectedBuffer);
}

export function purgeExpiredSuperAdminSessions(now = Date.now()) {
  for (const [token, expiresAt] of activeSuperAdminSessions) {
    if (expiresAt <= now) activeSuperAdminSessions.delete(token);
  }
}

export function requirePlatformAdmin(req, res, next) {
  // Allow login endpoint without prior token
  if (req.path === '/login') return next();

  const configuredToken = getSuperAdminToken();
  if (!configuredToken) {
    return res.status(503).json({ success: false, message: 'Platform administrator access is not configured.' });
  }

  purgeExpiredSuperAdminSessions();
  const authorization = req.get('authorization') || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

  if (!supplied || revokedSuperAdminSessions.has(supplied)) {
    return res.status(401).json({ success: false, message: 'Platform administrator credentials are required.' });
  }

  const sessionExpiresAt = activeSuperAdminSessions.get(supplied);

  if ((sessionExpiresAt && sessionExpiresAt > Date.now()) || verifySignedSuperAdminSession(supplied, configuredToken) || matchesSuperAdminToken(supplied, configuredToken)) {
    return next();
  }

  return res.status(401).json({ success: false, message: 'Invalid platform administrator session.' });
}
