const DEFAULT_PRODUCTION_URL = 'https://printnest-gc3z.onrender.com';

const LOCAL_HOST_RE = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|::1|\[::1\])$/i;

export function isLocalHostname(hostnameOrUrl) {
  const raw = String(hostnameOrUrl || '').trim();
  if (!raw) return true;
  try {
    const parsed = raw.includes('://') ? new URL(raw) : new URL(`http://${raw}`);
    return LOCAL_HOST_RE.test(parsed.hostname);
  } catch {
    const hostOnly = raw.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
    return LOCAL_HOST_RE.test(hostOnly);
  }
}

export function normalizeHttpUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Single environment-validated resolver for the PrintNest public/backend origin.
 * Never returns localhost/127.0.0.1 in production environments.
 */
export function resolvePublicServerUrl(req = null, env = process.env) {
  const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production'
    || Boolean(env.RENDER || env.RENDER_EXTERNAL_URL || env.RENDER_EXTERNAL_HOSTNAME);

  const envCandidates = [
    env.AGENT_PUBLIC_URL,
    env.PUBLIC_APP_URL,
    env.RENDER_EXTERNAL_URL,
    env.WEBHOOK_BASE_URL,
    env.PRODUCTION_URL,
    env.FRONTEND_URL
  ];

  let configuredOrigin = null;
  for (const candidate of envCandidates) {
    const normalized = normalizeHttpUrl(candidate);
    if (normalized) {
      configuredOrigin = normalized;
      break;
    }
  }

  const readHeader = (name) => {
    if (!req) return '';
    if (typeof req.get === 'function') return String(req.get(name) || '');
    return String(req.headers?.[name.toLowerCase()] || '');
  };

  const fwdHost = readHeader('x-forwarded-host').split(',')[0].trim();
  const directHost = readHeader('host').split(',')[0].trim();
  const reqHost = fwdHost || directHost;
  const fwdProto = readHeader('x-forwarded-proto').split(',')[0].trim().toLowerCase();
  const reqProto = (fwdProto === 'https' || fwdProto === 'http') ? fwdProto : (req?.protocol === 'https' ? 'https' : 'http');

  if (isProd) {
    if (configuredOrigin && !isLocalHostname(configuredOrigin)) {
      return configuredOrigin;
    }

    if (reqHost && !isLocalHostname(reqHost)) {
      const safeProto = reqProto === 'http' && fwdProto !== 'http' ? 'https' : reqProto;
      const fromReq = normalizeHttpUrl(`${safeProto}://${reqHost}`);
      if (fromReq && !isLocalHostname(fromReq)) return fromReq;
    }

    const renderHostname = String(env.RENDER_EXTERNAL_HOSTNAME || '').trim();
    if (renderHostname && !isLocalHostname(renderHostname)) {
      const fromRenderHost = normalizeHttpUrl(`https://${renderHostname}`);
      if (fromRenderHost) return fromRenderHost;
    }

    return DEFAULT_PRODUCTION_URL;
  }

  // Local development: prefer local request host (so dev agent talks directly to Express backend)
  if (reqHost) {
    const fromReq = normalizeHttpUrl(`${reqProto}://${reqHost}`);
    if (fromReq) return fromReq;
  }

  if (configuredOrigin) return configuredOrigin;

  return `http://localhost:${env.PORT || 5000}`;
}

export function getCanonicalProductionFallbackUrl() {
  return DEFAULT_PRODUCTION_URL;
}
