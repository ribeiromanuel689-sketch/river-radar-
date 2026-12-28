import crypto from 'crypto';
import { Router } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { authSessions, authTokens, users } from '../db/schema.ts';
import { recordSecurityAuditLog, sanitizeUserRecord } from '../db/queries.ts';
import { optionalAuth, type AuthRequest } from '../middleware/auth.ts';
import { BROAD_TRAINING_AREAS, normalizeBroadArea } from '../shared/constants.ts';
import {
  clearSessionCookie,
  createRateLimiter,
  generateOpaqueToken,
  getClientIp,
  hashOpaqueToken,
  hashPasswordArgon2id,
  LOCKOUT_MINUTES,
  MAX_LOGIN_FAILURES,
  normalizeEmail,
  SESSION_TTL_MS,
  setSessionCookie,
  validatePasswordPolicy,
  verifyPasswordArgon2id,
} from '../lib/security.ts';

import { or } from 'drizzle-orm';

function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (!/^\+?\d{9,15}$/.test(cleaned)) return null;
  if (cleaned.startsWith('9') && cleaned.length === 9) {
    return `+244${cleaned}`;
  }
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

function getPgErrorCode(err: unknown): string {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  if (typeof e?.code === 'string') return e.code;
  if (typeof e?.cause?.code === 'string') return e.cause.code;
  return '';
}

function classifyAuthDbError(
  context: string,
  err: unknown,
  fallbackMessage: string,
): { status: number; message: string } {
  const code = getPgErrorCode(err);
  const rawMsg = err instanceof Error ? err.message.slice(0, 160) : 'Unknown error';
  console.error(`[Auth ${context}] failed (code=${code || 'none'}): ${rawMsg}`);

  if (code === '42P01' || code === '42703') {
    return {
      status: 503,
      message:
        'A base de dados ainda não tem o esquema atualizado. Execute a migração (npm run db:push) e tente novamente.',
    };
  }
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === '28P01' ||
    code === '3D000' ||
    code === '57P01' ||
    /no pg_hba|ssl|connection terminated|timeout expired/i.test(rawMsg)
  ) {
    return {
      status: 503,
      message:
        'Não foi possível ligar à base de dados PostgreSQL. Verifique DATABASE_URL e SSL no servidor.',
    };
  }

  return { status: 500, message: fallbackMessage };
}

export function createAuthRouter() {
  const router = Router();
  const authRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 15,
    keyPrefix: 'auth',
  });

  router.post('/register', async (req, res) => {
    const ip = getClientIp(req);
    const limit = authRateLimiter(`reg:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Muitas tentativas de registo. Tente mais tarde.' });
      return;
    }

    try {
      const emailInput = normalizeEmail(req.body?.email);
      const phoneInput = normalizePhone(req.body?.phone);
      const rawContact = typeof req.body?.contact === 'string' ? req.body.contact.trim() : '';
      const resolvedEmail = emailInput ?? (rawContact.includes('@') ? normalizeEmail(rawContact) : null);
      const resolvedPhone = phoneInput ?? (!rawContact.includes('@') ? normalizePhone(rawContact) : null);

      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : null;
      const fullName =
        typeof req.body?.fullName === 'string' && req.body.fullName.trim()
          ? req.body.fullName.trim().slice(0, 120)
          : '';
      const province =
        typeof req.body?.province === 'string' && req.body.province.trim()
          ? req.body.province.trim().slice(0, 60)
          : 'Luanda';
      const municipality =
        typeof req.body?.municipality === 'string'
          ? req.body.municipality.trim().slice(0, 80)
          : '';
      const primaryArea =
        typeof req.body?.primaryArea === 'string' && req.body.primaryArea.trim()
          ? normalizeBroadArea(req.body.primaryArea)
          : BROAD_TRAINING_AREAS[0];
      const specialty =
        typeof req.body?.specialty === 'string' ? req.body.specialty.trim().slice(0, 100) : '';
      const areasOfInterest = Array.isArray(req.body?.areasOfInterest)
        ? (req.body.areasOfInterest as unknown[])
            .map((a) => normalizeBroadArea(String(a)))
            .filter(Boolean)
            .slice(0, 15)
        : [];
      const specialties = Array.isArray(req.body?.specialties)
        ? (req.body.specialties as unknown[])
            .map((s) => String(s).trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 100)
        : [];
      const preferredLanguage =
        typeof req.body?.preferredLanguage === 'string' && req.body.preferredLanguage.trim()
          ? req.body.preferredLanguage.trim().slice(0, 16)
          : 'pt-AO';
      const notifyPush = typeof req.body?.notifyPush === 'boolean' ? req.body.notifyPush : true;
      const notifyEmail = typeof req.body?.notifyEmail === 'boolean' ? req.body.notifyEmail : Boolean(resolvedEmail);

      if (!resolvedEmail && !resolvedPhone) {
        res.status(400).json({ error: 'Indique um e-mail ou número de telefone válido.' });
        return;
      }

      if (confirmPassword !== null && confirmPassword !== password) {
        res.status(400).json({ error: 'As palavras-passe não coincidem.' });
        return;
      }

      const pwdErr = validatePasswordPolicy(password);
      if (pwdErr) {
        res.status(400).json({ error: pwdErr });
        return;
      }

      const storageEmail = resolvedEmail || `tel_${resolvedPhone!.replace(/[^0-9]/g, '')}@phone.riverradar.ao`;
      const baseUsernameSource = (fullName || (resolvedEmail ? resolvedEmail.split('@')[0] : resolvedPhone || 'user'))
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 20);
      const customUsername =
        typeof req.body?.username === 'string' && req.body.username.trim()
          ? req.body.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32)
          : `${baseUsernameSource || 'talento'}${Math.floor(100 + Math.random() * 899)}`;

      const existing = await db
        .select()
        .from(users)
        .where(
          resolvedPhone
            ? or(eq(users.email, storageEmail), eq(users.phone, resolvedPhone))
            : eq(users.email, storageEmail),
        )
        .limit(1);

      if (existing.length > 0) {
        await recordSecurityAuditLog(
          { uid: 'anonymous', email: storageEmail },
          'REGISTER_CONFLICT_REDACTED',
          'auth',
          ip,
          'Tentativa de registo com contacto já existente (resposta genérica).',
        );
        res.status(200).json({
          message:
            'Se os dados indicados estiverem disponíveis, a conta foi registada ou requer validação. Caso já tenha conta, utilize Iniciar Sessão ou Recuperar palavra-passe.',
        });
        return;
      }

      const passwordHash = await hashPasswordArgon2id(password);
      const uid = `rr_${crypto.randomUUID()}`;
      const hasOnboardingFields = Boolean(req.body?.completedWizard);
      const userInsertValues = {
        uid,
        email: storageEmail,
        username: customUsername,
        phone: resolvedPhone,
        passwordHash,
        authProvider: 'password' as const,
        emailVerified: false,
        fullName: fullName || (resolvedEmail ? resolvedEmail.split('@')[0] : resolvedPhone || 'Estudante River Radar'),
        role: 'student' as const,
        primaryArea,
        specialty,
        areasOfInterest,
        specialties,
        province,
        municipality,
        preferredLanguage,
        notifyPush,
        notifyEmail,
        onboardingCompleted: hasOnboardingFields,
        interests: areasOfInterest,
      };

      let inserted;
      try {
        inserted = await db.insert(users).values(userInsertValues).returning();
      } catch (insertErr) {
        if (getPgErrorCode(insertErr) === '23505') {
          const fallbackUsername = `${baseUsernameSource || 'talento'}${crypto.randomInt(10000, 99999)}`;
          inserted = await db
            .insert(users)
            .values({ ...userInsertValues, username: fallbackUsername })
            .returning();
        } else {
          throw insertErr;
        }
      }

      const createdUser = inserted[0];

      if (resolvedEmail) {
        const rawVerifyToken = `rv_${generateOpaqueToken(24)}`;
        await db.insert(authTokens).values({
          userId: createdUser.id,
          purpose: 'verify_email',
          tokenHash: hashOpaqueToken(rawVerifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });
      }

      const rawSession = `rr_${generateOpaqueToken(32)}`;
      await db.insert(authSessions).values({
        userId: createdUser.id,
        tokenHash: hashOpaqueToken(rawSession),
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        ipAddress: ip,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      });

      setSessionCookie(req, res, rawSession);
      await recordSecurityAuditLog(
        { uid: createdUser.uid, email: createdUser.email },
        'STUDENT_REGISTERED',
        'user',
        String(createdUser.id),
        'Registo seguro concluído com Argon2id.',
      );

      res.status(201).json({
        user: sanitizeUserRecord(createdUser),
        sessionToken: rawSession,
        emailVerificationRequired: Boolean(resolvedEmail),
        message: 'Conta criada com segurança.',
      });
    } catch (err) {
      const classified = classifyAuthDbError(
        'register',
        err,
        'Não foi possível concluir o registo neste momento.',
      );
      res.status(classified.status).json({ error: classified.message });
    }
  });

  router.post('/login', async (req, res) => {
    const ip = getClientIp(req);
    const limit = authRateLimiter(`login:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        error: 'Demasiadas tentativas de acesso. Aguarde antes de tentar novamente.',
      });
      return;
    }

    const genericFailMsg = 'Credenciais inválidas ou conta temporariamente indisponível.';

    try {
      const rawIdentifier =
        typeof req.body?.identifier === 'string'
          ? req.body.identifier.trim()
          : typeof req.body?.email === 'string'
            ? req.body.email.trim()
            : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rememberMe = Boolean(req.body?.rememberMe);
      if (!rawIdentifier || !password) {
        res.status(400).json({ error: 'Preencha o e-mail/utilizador e a palavra-passe.' });
        return;
      }

      const normalizedEmail = normalizeEmail(rawIdentifier);
      const normalizedPhone = normalizePhone(rawIdentifier);
      const normalizedUsername = rawIdentifier.toLowerCase().replace(/^@/, '');

      const found = await db
        .select()
        .from(users)
        .where(
          normalizedEmail
            ? eq(users.email, normalizedEmail)
            : normalizedPhone
              ? or(eq(users.phone, normalizedPhone), eq(users.username, normalizedUsername))
              : eq(users.username, normalizedUsername),
        )
        .limit(1);
      if (found.length === 0) {
        await recordSecurityAuditLog(
          { uid: 'anonymous', email: rawIdentifier.slice(0, 80) },
          'AUTH_LOGIN_FAILED',
          'auth',
          ip,
          'Tentativa de login falhada (conta inexistente — erro genérico devolvido).',
        );
        res.status(401).json({ error: genericFailMsg });
        return;
      }

      const account = found[0];
      if (account.lockedUntil && account.lockedUntil > new Date()) {
        await recordSecurityAuditLog(
          { uid: account.uid, email: account.email },
          'AUTH_LOCKED_ATTEMPT',
          'user',
          String(account.id),
          `Tentativa de login durante bloqueio temporário (${ip}).`,
        );
        res.status(401).json({ error: genericFailMsg });
        return;
      }

      const valid = await verifyPasswordArgon2id(account.passwordHash, password);
      if (!valid) {
        const nextFailures = (account.failedLoginAttempts ?? 0) + 1;
        const shouldLock = nextFailures >= MAX_LOGIN_FAILURES;
        await db
          .update(users)
          .set({
            failedLoginAttempts: nextFailures,
            lockedUntil: shouldLock
              ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
              : null,
          })
          .where(eq(users.id, account.id));

        await recordSecurityAuditLog(
          { uid: account.uid, email: account.email },
          shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
          'user',
          String(account.id),
          shouldLock
            ? `Conta bloqueada por ${LOCKOUT_MINUTES} min após ${nextFailures} falhas (${ip}).`
            : `Falha de palavra-passe (${nextFailures}/${MAX_LOGIN_FAILURES}) a partir de ${ip}.`,
        );
        res.status(401).json({ error: genericFailMsg });
        return;
      }

      await db
        .update(users)
        .set({ failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, account.id));

      const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : SESSION_TTL_MS;
      const rawSession = `rr_${generateOpaqueToken(32)}`;
      await db.insert(authSessions).values({
        userId: account.id,
        tokenHash: hashOpaqueToken(rawSession),
        expiresAt: new Date(Date.now() + ttlMs),
        ipAddress: ip,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
      });

      setSessionCookie(req, res, rawSession);
      res.json({
        user: sanitizeUserRecord(account),
        sessionToken: rawSession,
      });
    } catch (err) {
      const classified = classifyAuthDbError(
        'login',
        err,
        'Erro ao processar início de sessão.',
      );
      res.status(classified.status).json({ error: classified.message });
    }
  });

  router.post('/logout', optionalAuth, async (req: AuthRequest, res) => {
    try {
      if (req.user?.sessionId) {
        await db
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(eq(authSessions.id, req.user.sessionId));
      }
      clearSessionCookie(req, res);
      res.json({ success: true });
    } catch {
      clearSessionCookie(req, res);
      res.json({ success: true });
    }
  });

  router.post('/forgot-password', async (req, res) => {
    const ip = getClientIp(req);
    const limit = authRateLimiter(`forgot:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Demasiados pedidos de recuperação. Aguarde.' });
      return;
    }

    const genericMsg =
      'Se o endereço existir com acesso por palavra-passe, foi emitido um código temporário de recuperação.';

    try {
      const email = normalizeEmail(req.body?.email);
      if (!email) {
        res.status(400).json({ error: 'Indique um endereço de e-mail válido.' });
        return;
      }

      const found = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (found.length > 0 && found[0].authProvider === 'password') {
        const rawReset = `rp_${generateOpaqueToken(24)}`;
        await db.insert(authTokens).values({
          userId: found[0].id,
          purpose: 'reset_password',
          tokenHash: hashOpaqueToken(rawReset),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        });
        await recordSecurityAuditLog(
          { uid: found[0].uid, email: found[0].email },
          'PASSWORD_RESET_REQUESTED',
          'user',
          String(found[0].id),
          `Pedido de recuperação de palavra-passe registado (${ip}).`,
        );
      }

      res.json({ message: genericMsg });
    } catch {
      res.json({ message: genericMsg });
    }
  });

  router.post('/reset-password', async (req, res) => {
    const ip = getClientIp(req);
    const limit = authRateLimiter(`reset:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Demasiadas tentativas. Tente mais tarde.' });
      return;
    }

    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!token) {
        res.status(400).json({ error: 'Código de recuperação inválido ou expirado.' });
        return;
      }
      const pwdErr = validatePasswordPolicy(newPassword);
      if (pwdErr) {
        res.status(400).json({ error: pwdErr });
        return;
      }

      const tokenHash = hashOpaqueToken(token);
      const rows = await db
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, tokenHash),
            eq(authTokens.purpose, 'reset_password'),
            isNull(authTokens.usedAt),
            gt(authTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (rows.length === 0) {
        res.status(400).json({ error: 'Código de recuperação inválido ou expirado.' });
        return;
      }

      const tokenRow = rows[0];
      const newHash = await hashPasswordArgon2id(newPassword);
      await db
        .update(users)
        .set({ passwordHash: newHash, failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, tokenRow.userId));

      await db
        .update(authTokens)
        .set({ usedAt: new Date() })
        .where(eq(authTokens.id, tokenRow.id));

      await db
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, tokenRow.userId), isNull(authSessions.revokedAt)));

      await recordSecurityAuditLog(
        { uid: `user:${tokenRow.userId}`, email: 'conta-utilizador' },
        'PASSWORD_RESET_COMPLETED',
        'user',
        String(tokenRow.userId),
        'Palavra-passe redefinida com Argon2id e sessões anteriores revogadas.',
      );

      res.json({ message: 'Palavra-passe atualizada com segurança. Pode iniciar sessão.' });
    } catch (err) {
      const classified = classifyAuthDbError(
        'reset-password',
        err,
        'Erro ao redefinir palavra-passe.',
      );
      res.status(classified.status).json({ error: classified.message });
    }
  });

  router.post('/verify-email', async (req, res) => {
    const ip = getClientIp(req);
    const limit = authRateLimiter(`verify:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Demasiados pedidos. Tente mais tarde.' });
      return;
    }

    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) {
        res.status(400).json({ error: 'Token de verificação inválido ou expirado.' });
        return;
      }
      const rows = await db
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, hashOpaqueToken(token)),
            eq(authTokens.purpose, 'verify_email'),
            isNull(authTokens.usedAt),
            gt(authTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (rows.length === 0) {
        res.status(400).json({ error: 'Token de verificação inválido ou expirado.' });
        return;
      }

      await db
        .update(users)
        .set({ emailVerified: true })
        .where(eq(users.id, rows[0].userId));

      await db
        .update(authTokens)
        .set({ usedAt: new Date() })
        .where(eq(authTokens.id, rows[0].id));

      res.json({ verified: true, message: 'E-mail confirmado com sucesso.' });
    } catch (err) {
      const classified = classifyAuthDbError(
        'verify-email',
        err,
        'Erro ao validar o e-mail.',
      );
      res.status(classified.status).json({ error: classified.message });
    }
  });

  return router;
}
