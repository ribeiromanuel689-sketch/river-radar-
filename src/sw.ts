// Custom River Radar Service Worker (PWA Offline Caching + Outside-the-App Web Push)
export {};

interface ManifestEntry {
  url: string;
  revision: string | null;
}

interface PushPayloadData {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  image?: string | null;
  institution?: string;
  category?: string;
  opportunityId?: number | null;
  liveSessionId?: number | null;
}

interface SwWindowClient {
  url: string;
  focused?: boolean;
  focus?: () => Promise<SwWindowClient>;
  navigate?: (url: string) => Promise<SwWindowClient>;
  postMessage?: (message: unknown) => void;
}

interface SwExtendableEvent {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwPushEvent extends SwExtendableEvent {
  data?: {
    json: () => PushPayloadData;
    text: () => string;
  } | null;
}

interface SwNotificationClickEvent extends SwExtendableEvent {
  notification: Notification & {
    data?: { url?: string; opportunityId?: number | null; liveSessionId?: number | null };
  };
}

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith: (response: Promise<Response> | Response) => void;
}

interface SwGlobalScope {
  location: Location;
  skipWaiting: () => Promise<void>;
  clients: {
    claim: () => Promise<void>;
    matchAll: (opts?: { type?: string; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  registration: {
    showNotification: (
      title: string,
      options?: NotificationOptions & { vibrate?: number[]; image?: string },
    ) => Promise<void>;
  };
  addEventListener: (type: string, listener: (event: unknown) => void) => void;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<ManifestEntry | string>;
  }
}

const sw = globalThis as unknown as SwGlobalScope;
const PRECACHE_NAME = 'river-radar-precache-v6';
const RUNTIME_NAME = 'river-radar-runtime-v6';

// Replaced automatically by vite-plugin-pwa injectManifest at build time
const WB_MANIFEST = self.__WB_MANIFEST ?? [];

sw.addEventListener('install', (rawEvent) => {
  const event = rawEvent as SwExtendableEvent;
  const urlsToCache = Array.from(
    new Set(
      WB_MANIFEST.map((entry) => (typeof entry === 'string' ? entry : entry.url)).filter(Boolean),
    ),
  );

  event.waitUntil(
    caches
      .open(PRECACHE_NAME)
      .then((cache) => (urlsToCache.length > 0 ? cache.addAll(urlsToCache) : undefined))
      .catch(() => undefined)
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener('activate', (rawEvent) => {
  const event = rawEvent as SwExtendableEvent;
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== PRECACHE_NAME && k !== RUNTIME_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (rawEvent) => {
  const event = rawEvent as SwFetchEvent;
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;

  // Never cache API, Vite dev modules, or TypeScript source files
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname === '/sw.js' ||
    url.pathname.endsWith('.ts') ||
    url.pathname.endsWith('.tsx')
  ) {
    return;
  }

  // Network-first for HTML navigations with cached fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(RUNTIME_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          const root = await caches.match('/index.html');
          return root || Response.error();
        }),
    );
    return;
  }

  // Cache-first only for hashed build assets and static icons/fonts/images
  const isCacheableStatic =
    url.pathname.startsWith('/assets/') ||
    /\.(?:png|jpg|jpeg|webp|avif|svg|ico|woff|woff2|webmanifest)$/i.test(url.pathname);
  if (!isCacheableStatic) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(RUNTIME_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
        }
        return res;
      });
    }),
  );
});

// Real Outside-the-App Web Push Notification Listener
sw.addEventListener('push', (rawEvent) => {
  const event = rawEvent as SwPushEvent;
  let payload: PushPayloadData = {
    title: 'River Radar',
    body: 'Nova atualização disponível para o seu perfil.',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const targetUrl =
    payload.url ||
    (payload.liveSessionId
      ? `/?view=hub&liveSessionId=${payload.liveSessionId}`
      : payload.opportunityId
        ? `/?opportunityId=${payload.opportunityId}`
        : '/');

  const richImage =
    typeof payload.image === 'string' &&
    (payload.image.startsWith('https://') || payload.image.startsWith('http://') || payload.image.startsWith('/'))
      ? payload.image
      : undefined;

  event.waitUntil(
    sw.registration.showNotification(payload.title || 'River Radar', {
      body: payload.body || 'Nova oportunidade ou informação importante.',
      icon: '/pwa-192x192.png',
      badge: '/notification-badge.png',
      ...(richImage ? { image: richImage } : {}),
      tag: payload.tag || 'river-radar-alert',
      data: {
        url: targetUrl,
        opportunityId: payload.opportunityId ?? null,
        liveSessionId: payload.liveSessionId ?? null,
      },
    }),
  );
});

sw.addEventListener('notificationclick', (rawEvent) => {
  const event = rawEvent as SwNotificationClickEvent;
  event.notification.close();

  const data = event.notification.data ?? {};
  const rawTarget =
    data.url ||
    (data.liveSessionId
      ? `/?view=hub&liveSessionId=${data.liveSessionId}`
      : data.opportunityId
        ? `/?opportunityId=${data.opportunityId}`
        : '/');
  const targetUrl = new URL(rawTarget, sw.location.origin).href;

  event.waitUntil(
    sw.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(sw.location.origin)) {
            if (client.postMessage) {
              client.postMessage({
                type: 'RR_NOTIFICATION_CLICK',
                url: rawTarget,
                opportunityId: data.opportunityId ?? null,
                liveSessionId: data.liveSessionId ?? null,
              });
            }
            if (client.focus) {
              return client.focus();
            }
            if (client.navigate) {
              return client.navigate(targetUrl).catch(() => undefined);
            }
          }
        }
        return sw.clients.openWindow(targetUrl);
      }),
  );
});
