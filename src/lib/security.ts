import argon2 from 'argon2';
import crypto from 'crypto';
import dns from 'dns/promises';
import type { Request, Response } from 'express';
import { isPrivateOrInternalHost, isSafeHttpUrl } from '../shared/sanitize.ts';

export const SESSION_COOKIE_NAME = 'rr_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const MAX_LOGIN_FAILURES = 5;
export const LOCKOUT_MINUTES = 15;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export async function hashPasswordArgon2id(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPasswordArgon2id(
  storedHash: string | null | undefined,
  candidatePassword: string,
): Promise<boolean> {
  if (!storedHash || !candidatePassword) return false;
  try {
    return await argon2.verify(storedHash, candidatePassword);
  } catch {
    return false;
  }
}

export function validatePasswordPolicy(password: string): string | null {
  if (typeof password !== 'string') return 'Palavra-passe inválida.';
  if (password.length < 8) {
    return 'A palavra-passe deve ter pelo menos 8 caracteres.';
  }
  if (password.length > 128) {
    return 'A palavra-passe não pode exceder 128 caracteres.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'A palavra-passe deve conter letras e pelo menos um número.';
  }
  return null;
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env['NODE_ENV'] === 'production';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];

  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env['NODE_ENV'] === 'production';

  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// Sliding-window in-memory rate limiter
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, number[]>();

  // Periodic cleanup to prevent unbounded memory growth
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [k, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }, Math.max(30_000, options.windowMs));
  cleanup.unref();

  return (identifier: string): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const key = `${options.keyPrefix}:${identifier}`;
    const existing = (buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (existing.length >= options.maxRequests) {
      const oldest = existing[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      buckets.set(key, existing);
      return { allowed: false, retryAfterSec };
    }
    existing.push(now);
    buckets.set(key, existing);
    return { allowed: true, retryAfterSec: 0 };
  };
}

// SSRF DNS resolution guard + hop-by-hop redirect validation + max size cap
export async function assertPublicDestinationUrl(rawUrl: string): Promise<string> {
  const safeUrl = isSafeHttpUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('URL rejeitado pela política de segurança.');
  }

  const parsed = new URL(safeUrl);
  if (isPrivateOrInternalHost(parsed.hostname)) {
    throw new Error('Endereço interno ou privado bloqueado.');
  }

  // Resolve DNS records and reject private/loopback/metadata IPs
  try {
    const records = await dns.lookup(parsed.hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new Error('Não foi possível resolver o domínio.');
    }
    for (const rec of records) {
      if (isPrivateOrInternalHost(rec.address)) {
        throw new Error('Destino DNS resolve para rede interna ou reservada.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('rede interna')) {
      throw err;
    }
    throw new Error('Falha na verificação DNS do endereço externo.', { cause: err });
  }

  return safeUrl;
}

const ALLOWED_FETCH_CONTENT_TYPES = [
  'application/json',
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
  'text/xml',
  'text/plain',
  'text/html',
];

export async function safeOutboundFetch(
  initialUrl: string,
  options: {
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    accept?: string;
  } = {},
): Promise<{ text: string; contentType: string; finalUrl: string }> {
  const timeoutMs = options.timeoutMs ?? 9000;
  const maxBytes = options.maxBytes ?? 3 * 1024 * 1024; // 3 MB strict cap
  const maxRedirects = options.maxRedirects ?? 3;

  let currentUrl = await assertPublicDestinationUrl(initialUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'RiverRadarBot/1.0 (+public-authorized-feed-reader)',
          Accept:
            options.accept ??
            'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === maxRedirects) {
          throw new Error('Redireccionamento bloqueado ou excessivo.');
        }
        const resolvedNext = new URL(location, currentUrl).toString();
        currentUrl = await assertPublicDestinationUrl(resolvedNext);
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const rawCt = (res.headers.get('content-type') || '').toLowerCase();
      const baseCt = rawCt.split(';')[0].trim();
      if (baseCt && !ALLOWED_FETCH_CONTENT_TYPES.some((allowed) => baseCt.includes(allowed))) {
        throw new Error(`Tipo de conteúdo não autorizado: ${baseCt}`);
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error('Resposta excede o tamanho máximo permitido.');
      }

      if (!res.body) {
        return { text: '', contentType: rawCt, finalUrl: currentUrl };
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel();
            throw new Error('Resposta excede o limite seguro de leitura.');
          }
          chunks.push(value);
        }
      }

      const combined = Buffer.concat(chunks);
      return {
        text: combined.toString('utf8'),
        contentType: rawCt,
        finalUrl: currentUrl,
      };
    }

    throw new Error('Limite de redireccionamentos excedido.');
  } finally {
    clearTimeout(timer);
  }
}

export interface ValidatedUpload {
  extension: '.pdf' | '.png' | '.jpg';
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  safeOriginalName: string;
  sha256: string;
}

export function validateCertificateBuffer(
  buffer: Buffer,
  originalName: string,
): ValidatedUpload {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Ficheiro vazio.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('O ficheiro excede o limite máximo de 2 MB.');
  }

  const baseName = originalName
    .replace(/^.*[\\/]/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);

  const lower = baseName.toLowerCase();

  // Check magic bytes regardless of claimed MIME type
  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  if (isPdf && lower.endsWith('.pdf')) {
    return {
      extension: '.pdf',
      mimeType: 'application/pdf',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }
  if (isPng && lower.endsWith('.png')) {
    return {
      extension: '.png',
      mimeType: 'image/png',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }
  if (isJpeg && (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))) {
    return {
      extension: '.jpg',
      mimeType: 'image/jpeg',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }

  throw new Error(
    'Formato ou assinatura de ficheiro não permitida. Apenas PDF, PNG ou JPG válidos até 2 MB são aceites.',
  );
}

export const MAX_TECH_DOC_BYTES = 4 * 1024 * 1024; // 4 MB

export interface ValidatedTechDocument {
  extension: '.pdf' | '.png' | '.jpg' | '.md' | '.txt';
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'text/markdown' | 'text/plain';
  safeOriginalName: string;
  sha256: string;
}

export function validateTechDocumentBuffer(
  buffer: Buffer,
  originalName: string,
): ValidatedTechDocument {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Ficheiro técnico vazio.');
  }
  if (buffer.length > MAX_TECH_DOC_BYTES) {
    throw new Error('O documento técnico excede o limite máximo de 4 MB.');
  }

  const baseName = originalName
    .replace(/^.*[\\/]/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 100);
  const lower = baseName.toLowerCase();

  if (lower.endsWith('.md') || lower.endsWith('.txt')) {
    const textPreview = buffer.toString('utf8');
    if (textPreview.includes('\u0000')) {
      throw new Error('Ficheiro de texto contém bytes binários inválidos.');
    }
    if (/<\s*(script|iframe|object|embed|svg)\b/i.test(textPreview)) {
      throw new Error('Documento de texto contém marcação potencialmente perigosa.');
    }
    return {
      extension: lower.endsWith('.md') ? '.md' : '.txt',
      mimeType: lower.endsWith('.md') ? 'text/markdown' : 'text/plain',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }

  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  if (isPdf && lower.endsWith('.pdf')) {
    return {
      extension: '.pdf',
      mimeType: 'application/pdf',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }
  if (isPng && lower.endsWith('.png')) {
    return {
      extension: '.png',
      mimeType: 'image/png',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }
  if (isJpeg && (lower.endsWith('.jpg') || lower.endsWith('.jpeg'))) {
    return {
      extension: '.jpg',
      mimeType: 'image/jpeg',
      safeOriginalName: baseName,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  }

  throw new Error(
    'Formato não suportado. Apenas PDF, PNG, JPG, MD ou TXT válidos até 4 MB são aceites.',
  );
}
