const DEVELOPMENT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5000',
  'http://127.0.0.1:5000'
];

export function parseTrustedOrigins(value, production = false) {
  const configured = String(value || '')
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const origins = configured.length ? configured : (production ? [] : DEVELOPMENT_ORIGINS);
  return new Set(origins.filter(origin => origin !== '*'));
}

export function isTrustedOrigin(origin, trustedOrigins) {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '');

  if (trustedOrigins && trustedOrigins.has(normalized)) {
    return true;
  }

  // Allow Render deployed external URL if set in environment
  if (process.env.RENDER_EXTERNAL_URL) {
    const renderUrl = process.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, '');
    if (normalized === renderUrl) return true;
  }

  // Allow Render hostname if set in environment
  if (process.env.RENDER_EXTERNAL_HOSTNAME) {
    const hostHttp = `http://${process.env.RENDER_EXTERNAL_HOSTNAME}`.replace(/\/+$/, '');
    const hostHttps = `https://${process.env.RENDER_EXTERNAL_HOSTNAME}`.replace(/\/+$/, '');
    if (normalized === hostHttp || normalized === hostHttps) return true;
  }

  // Allow printme / printnest onrender.com hostnames and printtme.in custom domain
  if (/^https:\/\/(printme|printnest)(-[a-z0-9]+)?\.onrender\.com$/i.test(normalized)) {
    return true;
  }
  if (/^https:\/\/(www\.)?printtme\.in$/i.test(normalized)) {
    return true;
  }

  return false;
}

