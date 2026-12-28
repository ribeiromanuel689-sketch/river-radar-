import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { authSessions, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { hashOpaqueToken, parseCookies, SESSION_COOKIE_NAME } from '../lib/security.ts';

export interface AuthenticatedPrincipal {
  uid: string;
  email: string;
  name?: string;
  authMethod: 'firebase' | 'cookie' | 'bearer';
  sessionId?: number;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedPrincipal;
}

async function resolveSessionToken(
  rawToken: string,
  method: 'cookie' | 'bearer',
): Promise<AuthenticatedPrincipal | null> {
  const tokenHash = hashOpaqueToken(rawToken);
  const rows = await db
    .select({
      sessionId: authSessions.id,
      uid: users.uid,
      email: users.email,
      fullName: users.fullName,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(
      and(
        eq(authSessions.tokenHash, tokenHash),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;
  return {
    uid: rows[0].uid,
    email: rows[0].email,
    name: rows[0].fullName,
    authMethod: method,
    sessionId: rows[0].sessionId,
  };
}

async function resolvePrincipalFromRequest(req: Request): Promise<AuthenticatedPrincipal | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      if (token.startsWith('rr_')) {
        return resolveSessionToken(token, 'bearer');
      }
      const decoded = await adminAuth.verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: decoded.email ?? '',
        name: decoded.name,
        authMethod: 'firebase',
      };
    }
  }

  const cookies = parseCookies(req);
  const sessionCookie = cookies[SESSION_COOKIE_NAME];
  if (sessionCookie && sessionCookie.startsWith('rr_')) {
    return resolveSessionToken(sessionCookie, 'cookie');
  }

  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const principal = await resolvePrincipalFromRequest(req);
    if (!principal) {
      res.status(401).json({ error: 'Sessão em falta ou expirada. Inicie sessão para continuar.' });
      return;
    }

    // CSRF protection for cookie-authenticated state-changing requests
    if (
      principal.authMethod === 'cookie' &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
    ) {
      const origin = req.headers.origin;
      const rawHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
      const host = rawHost.split(',')[0]?.trim() || '';
      const customHeader = req.headers['x-requested-with'];
      let originMatches = false;
      if (origin && host) {
        try {
          originMatches = new URL(origin).host === host;
        } catch {
          originMatches = false;
        }
      }
      if (!originMatches && customHeader !== 'RiverRadar') {
        res.status(403).json({ error: 'Pedido bloqueado pela proteção CSRF.' });
        return;
      }
    }

    req.user = principal;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Volte a iniciar sessão.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const principal = await resolvePrincipalFromRequest(req);
    if (principal) {
      req.user = principal;
    }
  } catch {
    // Ignore invalid optional token and continue as guest
  }
  next();
};
