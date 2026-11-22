const DEVELOPMENT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function parseTrustedOrigins(value, production = false) {
  const configured = String(value || '').split(',').map(origin => origin.trim()).filter(Boolean);
  const origins = configured.length ? configured : (production ? [] : DEVELOPMENT_ORIGINS);
  return new Set(origins.filter(origin => origin !== '*'));
}

export function isTrustedOrigin(origin, trustedOrigins) {
  return !origin || trustedOrigins.has(origin);
}
