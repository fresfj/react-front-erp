import type { OrderUtmAttribution } from 'src/api/firestore/online-orders';

// ----------------------------------------------------------------------

const STORAGE_PREFIX = 'onlineStore:utm:v1:';
const MAX_FIELD_LEN = 120;

function cleanValue(raw: string | null | undefined, lower = true): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MAX_FIELD_LEN);
  if (!cleaned) return undefined;
  return lower ? cleaned.toLowerCase() : cleaned;
}

function getStorage(): Storage | null {
  try {
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch {
    return null;
  }
  return null;
}

function extractExternalReferrerHost(referrer?: string, currentHost?: string): string | undefined {
  if (!referrer) return undefined;
  try {
    const url = new URL(referrer);
    const host = url.hostname.toLowerCase();
    if (!host) return undefined;
    if (currentHost && host === currentHost.toLowerCase()) return undefined;
    return host.slice(0, MAX_FIELD_LEN);
  } catch {
    return undefined;
  }
}

export function parseUtmFromSearch(search: string): OrderUtmAttribution | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const source = cleanValue(params.get('utm_source'));
  const medium = cleanValue(params.get('utm_medium'));
  const campaign = cleanValue(params.get('utm_campaign'));
  const content = cleanValue(params.get('utm_content'));
  const term = cleanValue(params.get('utm_term'));

  if (!source && !medium && !campaign && !content && !term) {
    return null;
  }

  return {
    ...(source ? { source } : {}),
    ...(medium ? { medium } : {}),
    ...(campaign ? { campaign } : {}),
    ...(content ? { content } : {}),
    ...(term ? { term } : {}),
  };
}

export function readStoredUtm(slug: string): OrderUtmAttribution | undefined {
  if (!slug) return undefined;
  const storage = getStorage();
  if (!storage) return undefined;
  try {
    const raw = storage.getItem(`${STORAGE_PREFIX}${slug}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as OrderUtmAttribution;
    if (!parsed || typeof parsed !== 'object') return undefined;
    const hasAny = Boolean(
      parsed.source || parsed.medium || parsed.campaign || parsed.content || parsed.term || parsed.referrer
    );
    return hasAny ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function captureUtmFromSearch(
  slug: string,
  search: string,
  referrer?: string,
  currentHost?: string
): OrderUtmAttribution | null {
  if (!slug) return null;
  const storage = getStorage();
  const parsed = parseUtmFromSearch(search);
  const extRef = extractExternalReferrerHost(referrer, currentHost);

  if (parsed) {
    const next: OrderUtmAttribution = {
      ...parsed,
      ...(extRef ? { referrer: extRef } : {}),
    };
    if (storage) {
      try {
        storage.setItem(`${STORAGE_PREFIX}${slug}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota/private mode errors
      }
    }
    return next;
  }

  const existing = readStoredUtm(slug);
  if (existing) return existing;

  if (extRef) {
    const next: OrderUtmAttribution = { referrer: extRef };
    if (storage) {
      try {
        storage.setItem(`${STORAGE_PREFIX}${slug}`, JSON.stringify(next));
      } catch {
        // Ignore storage quota/private mode errors
      }
    }
    return next;
  }

  return null;
}

export function buildSampleUtmUrl(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanSlug = encodeURIComponent(slug.trim());
  return `${cleanOrigin}/p/${cleanSlug}?utm_source=instagram&utm_medium=bio&utm_campaign=cardapio`;
}
