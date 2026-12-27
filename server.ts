import fs from 'fs';
import http from 'http';
import compression from 'compression';
import { transformSync } from 'esbuild';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { ensureRealOpportunitiesPopulated, runAutomatedCollection } from './src/lib/collector.ts';
import { createRateLimiter, getClientIp } from './src/lib/security.ts';
import { dispatchDueLiveSessionReminders } from './src/lib/web-push.ts';
import { attachChatWebSocketServer } from './src/lib/ws-chat.ts';
import { createAdminRouter } from './src/routes/adminRoutes.ts';
import { createAuthRouter } from './src/routes/authRoutes.ts';
import { createCommunityRouter } from './src/routes/communityRoutes.ts';
import {
  createOpportunityRouter,
  prewarmPublicOpportunityCache,
} from './src/routes/opportunityRoutes.ts';
import { createSecurityRouter } from './src/routes/securityRoutes.ts';
import { createStudentRouter } from './src/routes/studentRoutes.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRIVATE_UPLOADS_DIR = path.resolve(__dirname, 'private_uploads');
fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true, mode: 0o700 });

function getAllowedCorsOrigins(req: express.Request): Set<string> {
  const origins = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://aistudio.google.com',
  ]);
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
  if (host) {
    origins.add(`https://${host}`);
    origins.add(`http://${host}`);
  }
  const appUrl = process.env['APP_URL'];
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed env var
    }
  }
  return origins;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: '7mb' }));

  const generalApiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 180,
    keyPrefix: 'api',
  });

  // Security headers, CSP & Strict CORS
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const scriptSrc = isProd
      ? "script-src 'self' https://apis.google.com https://www.gstatic.com"
      : "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com";

    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: https:",
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "connect-src 'self' ws: wss: https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
        "media-src 'self' https: blob:",
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com",
        "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );

    const origin = req.headers.origin;
    if (origin) {
      const allowedOrigins = getAllowedCorsOrigins(req);
      if (allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ error: 'Origem não autorizada pela política CORS.' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.path.startsWith('/api/')) {
      const ip = getClientIp(req);
      const check = generalApiLimiter(ip);
      if (!check.allowed) {
        res.setHeader('Retry-After', String(check.retryAfterSec));
        res.status(429).json({ error: 'Demasiados pedidos. Aguarde alguns segundos.' });
        return;
      }
    }

    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'ok', service: 'river-radar', timestamp: new Date().toISOString() });
  });

  // Domain Routers
  app.use('/api/auth', createAuthRouter());
  app.use('/api', createOpportunityRouter());
  app.use('/api', createStudentRouter(PRIVATE_UPLOADS_DIR));
  app.use('/api', createCommunityRouter(PRIVATE_UPLOADS_DIR));
  app.use('/api/admin/security', createSecurityRouter());
  app.use('/api/admin', createAdminRouter());

  if (!isProd) {
    app.get('/sw.js', (_req, res) => {
      try {
        const swSourcePath = path.resolve(__dirname, 'src', 'sw.ts');
        const rawSource = fs.readFileSync(swSourcePath, 'utf8');
        const compiled = transformSync(rawSource, {
          loader: 'ts',
          format: 'iife',
          target: 'es2020',
          define: { 'self.__WB_MANIFEST': '[]' },
        });
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Service-Worker-Allowed', '/');
        res.send(compiled.code);
      } catch (err) {
        console.error('Failed to compile /sw.js in dev:', err);
        res.status(500).type('text/plain').send('Service Worker compile error');
      }
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        id: '/',
        name: 'River Radar',
        short_name: 'River Radar',
        description:
          'Informação que antecipa oportunidades — Plataforma inteligente de oportunidades académicas e tecnológicas em Angola, África e no mundo.',
        theme_color: '#123D65',
        background_color: '#FFFFFF',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        share_target: {
          action: '/?share-target=1',
          method: 'GET',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
          },
        },
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });

    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        immutable: true,
        maxAge: '1y',
      }),
    );
    app.use(
      '/src/assets',
      express.static(path.join(distPath, 'src/assets'), {
        maxAge: '7d',
      }),
    );
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Service-Worker-Allowed', '/');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Real-time background monitoring loop (runs every 10 min when active sources exist)
  setInterval(async () => {
    try {
      await runAutomatedCollection(undefined, { skipRecentMinutes: 8 });
    } catch (err) {
      console.error('Background collection cycle error:', err);
    }
  }, 10 * 60 * 1000);

  // Check scheduled live lectures starting soon and send reminder push alerts every minute
  setInterval(async () => {
    try {
      await dispatchDueLiveSessionReminders();
    } catch (err) {
      console.error('Live reminder check error:', err);
    }
  }, 60 * 1000);

  const httpServer = http.createServer(app);
  attachChatWebSocketServer(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`River Radar server listening on http://0.0.0.0:${PORT}`);
    void ensureRealOpportunitiesPopulated()
      .then(() => prewarmPublicOpportunityCache())
      .catch((err) => console.error('Startup warm-up failed:', err));
  });
}

startServer();
