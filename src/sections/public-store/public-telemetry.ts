import type { StorefrontTelemetryEventInput } from 'src/api/firestore/storefront-analytics';

// ----------------------------------------------------------------------

const FLUSH_DELAY_MS = 3000;
const MAX_BATCH_SIZE = 10;
const SESSION_KEY_PREFIX = 'erp:sf:session:';

type TelemetrySender = (
  slug: string,
  events: StorefrontTelemetryEventInput[]
) => Promise<unknown>;

async function defaultSender(
  slug: string,
  events: StorefrontTelemetryEventInput[]
): Promise<unknown> {
  const { trackStorefrontEventsCf } = await import('src/api/firestore/storefront-analytics');
  return trackStorefrontEventsCf(slug, events);
}

let sender: TelemetrySender = defaultSender;
const queuesBySlug = new Map<string, StorefrontTelemetryEventInput[]>();
const timersBySlug = new Map<string, ReturnType<typeof setTimeout>>();
const seenDailySessions = new Set<string>();
let lifecycleListenersBound = false;

function getLocalDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function consumeNewDailySessionFlag(slug: string): boolean {
  const key = `${SESSION_KEY_PREFIX}${slug}:${getLocalDateKey()}`;
  if (seenDailySessions.has(key)) {
    return false;
  }

  if (typeof window !== 'undefined') {
    try {
      if (window.sessionStorage.getItem(key) === '1') {
        seenDailySessions.add(key);
        return false;
      }
      window.sessionStorage.setItem(key, '1');
    } catch {
      // ignore private mode / storage quota errors, rely on in-memory Set
    }
  }

  seenDailySessions.add(key);
  return true;
}

function ensureLifecycleListeners(): void {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;

  const onHide = () => {
    flushStorefrontTelemetry();
  };

  try {
    window.addEventListener('pagehide', onHide);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          flushStorefrontTelemetry();
        }
      });
    }
  } catch {
    // ignore environments without DOM listeners
  }
}

function clearTimer(slug: string): void {
  const existing = timersBySlug.get(slug);
  if (existing !== undefined) {
    clearTimeout(existing);
    timersBySlug.delete(slug);
  }
}

function flushSlug(slug: string): void {
  clearTimer(slug);
  const events = queuesBySlug.get(slug);
  if (!events || events.length === 0) return;

  const batch = events.splice(0, 50);
  if (events.length === 0) {
    queuesBySlug.delete(slug);
  }

  try {
    const maybePromise = sender(slug, batch);
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => undefined);
    }
  } catch {
    // never block or crash storefront UX
  }
}

function enqueue(slug: string, event: StorefrontTelemetryEventInput): void {
  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!normalizedSlug) return;

  ensureLifecycleListeners();

  let list = queuesBySlug.get(normalizedSlug);
  if (!list) {
    list = [];
    queuesBySlug.set(normalizedSlug, list);
  }
  list.push(event);

  if (list.length >= MAX_BATCH_SIZE) {
    flushSlug(normalizedSlug);
    return;
  }

  if (!timersBySlug.has(normalizedSlug)) {
    const timer = setTimeout(() => {
      flushSlug(normalizedSlug);
    }, FLUSH_DELAY_MS);
    timersBySlug.set(normalizedSlug, timer);
  }
}

// ----------------------------------------------------------------------

export function trackMenuView(slug: string): void {
  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!normalizedSlug) return;
  const isNewSession = consumeNewDailySessionFlag(normalizedSlug);
  enqueue(normalizedSlug, { type: 'menu_view', isNewSession });
}

export function trackProductView(slug: string, productId: string): void {
  const pid = String(productId || '').trim();
  if (!slug || !pid) return;
  enqueue(slug, { type: 'product_view', productId: pid });
}

export function trackAddToCart(slug: string, productId: string, qty = 1): void {
  const pid = String(productId || '').trim();
  if (!slug || !pid) return;
  const safeQty = Number.isFinite(qty) ? Math.max(1, Math.min(99, Math.floor(qty))) : 1;
  enqueue(slug, { type: 'add_to_cart', productId: pid, qty: safeQty });
}

export function trackCheckoutStart(slug: string): void {
  if (!slug) return;
  enqueue(slug, { type: 'checkout_start' });
}

export function flushStorefrontTelemetry(slug?: string): void {
  if (slug) {
    flushSlug(slug.trim().toLowerCase());
    return;
  }
  Array.from(queuesBySlug.keys()).forEach((s) => flushSlug(s));
}

export function setStorefrontTelemetrySender(nextSender: TelemetrySender): void {
  sender = nextSender;
}

export function resetStorefrontTelemetryForTests(): void {
  timersBySlug.forEach((timer) => clearTimeout(timer));
  timersBySlug.clear();
  queuesBySlug.clear();
  seenDailySessions.clear();
  sender = defaultSender;
}
