import { timingSafeEqual } from 'crypto';

export const activeSuperAdminSessions = new Map();
export const SUPER_ADMIN_SESSION_TTL_MS = 15 * 60 * 1000;

export function getSuperAdminToken() {
  return process.env.SUPER_ADMIN_TOKEN || '';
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

  if (!supplied) {
    return res.status(401).json({ success: false, message: 'Platform administrator credentials are required.' });
  }

  const sessionExpiresAt = activeSuperAdminSessions.get(supplied);

  if ((sessionExpiresAt && sessionExpiresAt > Date.now()) || matchesSuperAdminToken(supplied, configuredToken)) {
    return next();
  }

  return res.status(401).json({ success: false, message: 'Invalid platform administrator session.' });
}
