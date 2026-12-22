const LAST_SHOP_STORAGE_KEY = 'printme_last_shop_slug';

/**
 * Remember the last explicitly visited customer shop slug (excluding fallback defaults).
 */
export function saveLastShopSlug(slug) {
  const clean = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!clean) return;
  try {
    localStorage.setItem(LAST_SHOP_STORAGE_KEY, clean);
  } catch (_) {}
}

export function getLastShopSlug() {
  try {
    return String(localStorage.getItem(LAST_SHOP_STORAGE_KEY) || '').trim();
  } catch (_) {
    return '';
  }
}

export function parseShopSlugFromInput(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return '';
  try {
    if (/^https?:\/\//i.test(text)) {
      const parsed = new URL(text);
      const m = parsed.pathname.match(/\/(?:shop|s)\/([^/?#]+)/i);
      if (m?.[1]) return decodeURIComponent(m[1]).trim();
    }
  } catch (_) {}
  const pathMatch = text.match(/\/(?:shop|s)\/([^/?#]+)/i);
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]).trim();
  const slugCandidate = text.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
  return slugCandidate;
}
