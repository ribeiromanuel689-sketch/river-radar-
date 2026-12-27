import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { pushSubscriptions, users } from '../db/schema.ts';
import {
  createUserDocument,
  deleteUserDocument,
  getOrCreateUser,
  getSavedOpportunityIds,
  getUserDocumentById,
  getUserFeedbackFilters,
  hideNotificationForUser,
  listNotificationsForUser,
  listUserDocuments,
  markAllNotificationsRead,
  markNotificationRead,
  recordSecurityAuditLog,
  toggleSavedOpportunity,
  updateUserProfile,
} from '../db/queries.ts';
import { validateCertificateBuffer } from '../lib/security.ts';
import {
  getPublicVapidKey,
  registerPushSubscription,
  sendPushNotificationPayload,
  unregisterPushSubscription,
} from '../lib/web-push.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { QUALIFICATION_TYPES } from '../shared/constants.ts';

export function createStudentRouter(privateUploadsDir: string) {
  const router = Router();

  function resolveConfinedUploadPath(storedName: string): string {
    const safeBase = path.basename(storedName);
    const resolved = path.resolve(privateUploadsDir, safeBase);
    if (!resolved.startsWith(privateUploadsDir + path.sep)) {
      throw new Error('Caminho de ficheiro inválido.');
    }
    return resolved;
  }

  router.get('/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );
      const [savedIds, feedbackFilters] = await Promise.all([
        getSavedOpportunityIds(user.id),
        getUserFeedbackFilters(user.id),
      ]);
      res.json({
        user,
        savedIds,
        hiddenSources: feedbackFilters.hiddenSourcesDetailed,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar perfil.' });
    }
  });

  router.patch('/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const safePatch = {
        fullName: typeof body['fullName'] === 'string' ? body['fullName'] : undefined,
        bio: typeof body['bio'] === 'string' ? body['bio'] : undefined,
        username: typeof body['username'] === 'string' ? body['username'] : undefined,
        phone: typeof body['phone'] === 'string' ? body['phone'] : undefined,
        primaryArea: typeof body['primaryArea'] === 'string' ? body['primaryArea'] : undefined,
        specialty: typeof body['specialty'] === 'string' ? body['specialty'] : undefined,
        areasOfInterest: Array.isArray(body['areasOfInterest'])
          ? (body['areasOfInterest'] as string[])
          : undefined,
        specialties: Array.isArray(body['specialties'])
          ? (body['specialties'] as string[])
          : undefined,
        preferredCategories: Array.isArray(body['preferredCategories'])
          ? (body['preferredCategories'] as string[])
          : undefined,
        educationLevel:
          typeof body['educationLevel'] === 'string' ? body['educationLevel'] : undefined,
        institutionName:
          typeof body['institutionName'] === 'string' ? body['institutionName'] : undefined,
        courseName: typeof body['courseName'] === 'string' ? body['courseName'] : undefined,
        studyStatus: typeof body['studyStatus'] === 'string' ? body['studyStatus'] : undefined,
        province: typeof body['province'] === 'string' ? body['province'] : undefined,
        municipality: typeof body['municipality'] === 'string' ? body['municipality'] : undefined,
        preferredLanguage:
          typeof body['preferredLanguage'] === 'string' ? body['preferredLanguage'] : undefined,
        dataSaverMode:
          typeof body['dataSaverMode'] === 'boolean' ? body['dataSaverMode'] : undefined,
        interests: Array.isArray(body['interests']) ? (body['interests'] as string[]) : undefined,
        experiences: Array.isArray(body['experiences']) ? body['experiences'] : undefined,
        skills: Array.isArray(body['skills']) ? body['skills'] : undefined,
        qualifications: Array.isArray(body['qualifications']) ? body['qualifications'] : undefined,
        objectives: Array.isArray(body['objectives'])
          ? (body['objectives'] as string[])
          : undefined,
        privacyShareQualifications:
          typeof body['privacyShareQualifications'] === 'boolean'
            ? body['privacyShareQualifications']
            : undefined,
        onboardingCompleted:
          typeof body['onboardingCompleted'] === 'boolean'
            ? body['onboardingCompleted']
            : undefined,
        notifyEmail: typeof body['notifyEmail'] === 'boolean' ? body['notifyEmail'] : undefined,
        notifyPush: typeof body['notifyPush'] === 'boolean' ? body['notifyPush'] : undefined,
        notificationPreferences:
          body['notificationPreferences'] && typeof body['notificationPreferences'] === 'object'
            ? (body['notificationPreferences'] as Record<string, unknown>)
            : undefined,
      };
      const updated = await updateUserProfile(req.user!.uid, safePatch);
      res.json({ user: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar perfil.' });
    }
  });

  router.post('/me/avatar', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const base64Content =
        typeof req.body?.base64Content === 'string' ? req.body.base64Content : '';
      if (!base64Content.trim()) {
        res.status(400).json({ error: 'Selecione uma imagem PNG, JPG ou WebP.' });
        return;
      }
      const rawBase64 = base64Content.includes(',') ? base64Content.split(',')[1] : base64Content;
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'A fotografia de perfil deve ter até 2 MB.' });
        return;
      }

      const isPng =
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47;
      const isJpeg =
        buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      const isWebp =
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP';

      const ext = isPng ? '.png' : isJpeg ? '.jpg' : isWebp ? '.webp' : null;
      if (!ext) {
        res.status(400).json({ error: 'Formato inválido. Utilize uma imagem PNG, JPG ou WebP.' });
        return;
      }

      const storedName = `avatar_${user.id}_${crypto.randomUUID()}${ext}`;
      const targetPath = resolveConfinedUploadPath(storedName);
      fs.writeFileSync(targetPath, buffer, { mode: 0o600 });

      // Remove previous avatar file safely
      const oldRows = await db
        .select({ storedAvatarName: users.storedAvatarName })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      if (oldRows[0]?.storedAvatarName) {
        try {
          const oldPath = resolveConfinedUploadPath(oldRows[0].storedAvatarName);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // ignore cleanup failure
        }
      }

      const avatarUrl = `/api/avatars/${user.id}?v=${Date.now()}`;
      const updated = await updateUserProfile(user.uid, {
        avatarUrl,
        storedAvatarName: storedName,
      });
      res.json({ user: updated, avatarUrl });
    } catch {
      res.status(500).json({ error: 'Não foi possível guardar a fotografia de perfil.' });
    }
  });

  router.delete('/me/avatar', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const oldRows = await db
        .select({ storedAvatarName: users.storedAvatarName })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      if (oldRows[0]?.storedAvatarName) {
        try {
          const oldPath = resolveConfinedUploadPath(oldRows[0].storedAvatarName);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // ignore
        }
      }
      const updated = await updateUserProfile(user.uid, {
        avatarUrl: null,
        storedAvatarName: null,
      });
      res.json({ user: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao remover fotografia de perfil.' });
    }
  });

  router.get('/avatars/:userId', async (req, res) => {
    try {
      const userId = Number(req.params['userId']);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const rows = await db
        .select({ storedAvatarName: users.storedAvatarName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      const storedName = rows[0]?.storedAvatarName;
      if (!storedName) {
        res.status(404).end();
        return;
      }
      const targetPath = resolveConfinedUploadPath(storedName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).end();
        return;
      }
      const mime = storedName.endsWith('.png')
        ? 'image/png'
        : storedName.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(targetPath);
    } catch {
      res.status(404).end();
    }
  });

  router.get('/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const docs = await listUserDocuments(user.id);
      res.json({
        documents: docs.map((d) => ({
          id: d.id,
          title: d.title,
          docType: d.docType,
          originalName: d.originalName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          createdAt: d.createdAt,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao listar documentos.' });
    }
  });

  router.post('/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
      const docType =
        typeof req.body?.docType === 'string' &&
        (QUALIFICATION_TYPES as readonly string[]).includes(req.body.docType)
          ? req.body.docType
          : 'Certificados de formação';
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
      const base64Content =
        typeof req.body?.base64Content === 'string' ? req.body.base64Content : '';

      if (!title || !fileName || !base64Content) {
        res.status(400).json({ error: 'Indique o título e selecione um ficheiro PDF, PNG ou JPG.' });
        return;
      }

      const rawBase64 = base64Content.includes(',')
        ? base64Content.split(',')[1]
        : base64Content;
      const buffer = Buffer.from(rawBase64, 'base64');
      const validated = validateCertificateBuffer(buffer, fileName);

      const storedName = `doc_${user.id}_${crypto.randomUUID()}${validated.extension}`;
      const targetPath = resolveConfinedUploadPath(storedName);
      fs.writeFileSync(targetPath, buffer, { mode: 0o600 });

      const created = await createUserDocument({
        userId: user.id,
        title,
        docType,
        originalName: validated.safeOriginalName,
        storedName,
        mimeType: validated.mimeType,
        sizeBytes: buffer.length,
        sha256: validated.sha256,
      });

      res.status(201).json({
        document: {
          id: created.id,
          title: created.title,
          docType: created.docType,
          originalName: created.originalName,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          createdAt: created.createdAt,
        },
      });
    } catch (error) {
      const safeMsg =
        error instanceof Error && error.message.includes('Formato')
          ? error.message
          : error instanceof Error && error.message.includes('2 MB')
            ? error.message
            : 'Não foi possível guardar o documento.';
      res.status(400).json({ error: safeMsg });
    }
  });

  router.get('/documents/:id/download', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const currentUser = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );
      const doc = await getUserDocumentById(id);
      if (!doc) {
        res.status(404).json({ error: 'Documento não encontrado.' });
        return;
      }

      const isOwner = doc.userId === currentUser.id;
      const isAdmin = currentUser.role === 'admin';
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Acesso negado a este documento privado.' });
        return;
      }

      if (!isOwner && isAdmin) {
        await recordSecurityAuditLog(
          { uid: currentUser.uid, email: currentUser.email },
          'ADMIN_ACCESS_DOCUMENT',
          'user_document',
          String(doc.id),
          `Administrador acedeu ao documento privado #${doc.id} do utilizador #${doc.userId}.`,
        );
      }

      const targetPath = resolveConfinedUploadPath(doc.storedName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Ficheiro indisponível no armazenamento privado.' });
        return;
      }

      res.setHeader('Content-Type', doc.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${doc.originalName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(targetPath);
    } catch {
      res.status(500).json({ error: 'Erro ao descarregar documento.' });
    }
  });

  router.delete('/documents/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const deleted = await deleteUserDocument(id, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Documento não encontrado ou sem permissão.' });
        return;
      }
      try {
        const targetPath = resolveConfinedUploadPath(deleted.storedName);
        if (fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
      } catch {
        // Ignore file unlink failure after DB deletion
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover documento.' });
    }
  });

  router.post('/saved/:opportunityId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const oppId = Number(req.params['opportunityId']);
      if (!Number.isInteger(oppId) || oppId <= 0) {
        res.status(400).json({ error: 'Identificador de oportunidade inválido.' });
        return;
      }
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );
      const result = await toggleSavedOpportunity(user.id, oppId);
      const savedIds = await getSavedOpportunityIds(user.id);
      res.json({ ...result, savedIds });
    } catch {
      res.status(500).json({ error: 'Erro ao guardar oportunidade.' });
    }
  });

  router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );
      const rows = await listNotificationsForUser(user.id);
      res.json({ notifications: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar notificações.' });
    }
  });

  router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const updated = await markNotificationRead(id, user.id);
      if (!updated) {
        res.status(404).json({ error: 'Notificação não encontrada ou sem permissão.' });
        return;
      }
      res.json({ notification: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar notificação.' });
    }
  });

  router.patch('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(
        req.user!.uid,
        req.user!.email ?? '',
        req.user!.name,
      );
      await markAllNotificationsRead(user.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar notificações.' });
    }
  });

  router.patch('/notifications/:id/hide', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const hidden = await hideNotificationForUser(id, user.id);
      if (!hidden) {
        res.status(404).json({ error: 'Notificação não encontrada ou sem permissão.' });
        return;
      }
      res.json(hidden);
    } catch {
      res.status(500).json({ error: 'Erro ao ocultar notificação.' });
    }
  });

  // Web Push Subscriptions & Testing
  router.get('/push/public-key', requireAuth, (_req, res) => {
    try {
      res.json({ publicKey: getPublicVapidKey() });
    } catch {
      res.status(500).json({ error: 'Chave Web Push indisponível.' });
    }
  });

  router.post('/push/subscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sub = req.body?.subscription as
        | { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
        | undefined;
      if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
        res.status(400).json({ error: 'Subscrição Push incompleta ou inválida.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      await registerPushSubscription(
        user.id,
        { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        String(req.headers['user-agent'] || ''),
      );
      await updateUserProfile(user.uid, { notifyPush: true });
      res.status(201).json({ subscribed: true });
    } catch {
      res.status(400).json({ error: 'Não foi possível registar este dispositivo para notificações Push.' });
    }
  });

  router.post('/push/unsubscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      if (endpoint) {
        await unregisterPushSubscription(user.id, endpoint);
      }
      res.json({ subscribed: false });
    } catch {
      res.status(500).json({ error: 'Erro ao desativar subscrição Push.' });
    }
  });

  router.post('/push/test', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const subs = await db
        .select()
        .from(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.isActive, true)));

      if (subs.length === 0) {
        res.status(400).json({ error: 'Nenhum dispositivo ativo registado para Push.' });
        return;
      }

      let sent = 0;
      let failed = 0;
      let expired = 0;
      const results: Array<{ subscriptionId: number; status: string; httpStatus: number | null; errorMessage: string }> = [];

      for (const s of subs) {
        const result = await sendPushNotificationPayload(
          { id: s.id, userId: user.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth },
          {
            title: 'River Radar · Alerta ativo',
            body: 'Receberá notificações deste género sempre que surgirem oportunidades e informações importantes para si.',
            url: '/',
            tag: `rr-test-alert-${Date.now()}`,
          },
        );
        if (result.status === 'sent') sent += 1;
        else if (result.status === 'expired') expired += 1;
        else if (result.status === 'failed') failed += 1;
        results.push({
          subscriptionId: s.id,
          status: result.status,
          httpStatus: result.httpStatus,
          errorMessage: result.errorMessage,
        });
      }

      const message =
        sent > 0
          ? `Alerta de teste confirmado pelo servidor Push (${sent} de ${subs.length} subscrição(ões)).`
          : `Falha na entrega Push (${failed} erro(s), ${expired} subscrição(ões) expirada(s)). Reative as notificações diretamente no Chrome.`;

      res.json({ sent, total: subs.length, failed, expired, results, message });
    } catch {
      res.status(500).json({ error: 'Erro ao enviar notificação Push de teste.' });
    }
  });

  return router;
}
