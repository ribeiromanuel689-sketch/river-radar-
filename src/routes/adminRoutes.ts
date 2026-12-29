import { Router } from 'express';
import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  authSessions,
  liveSessions,
  notifications,
  opportunities,
  opportunitySubmissions,
  partnershipProposals,
  users,
} from '../db/schema.ts';
import { SUBMISSION_STATUSES } from '../shared/constants.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';
import {
  createCategoryConfigAdmin,
  createOpportunityAdmin,
  createSourceAdmin,
  deleteMediaAssetAdmin,
  deleteOpportunityAdmin,
  expireOutdatedOpportunities,
  getAdminOverview,
  getAdminUserDetails,
  listAuditLogsAdmin,
  listOpportunityReportsAdmin,
  listOpportunities,
  listSourceCollectionRunsAdmin,
  listSystemSettings,
  listUsersAdmin,
  recordSecurityAuditLog,
  toggleCategoryConfigAdmin,
  updateOpportunityAdmin,
  updateOpportunityReportStatusAdmin,
  updateSourceAdmin,
  updateSystemSettingAdmin,
  updateUserRoleAdmin,
  updateUserSecurityAccessAdmin,
  upsertMediaAssetAdmin,
} from '../db/queries.ts';
import { runAutomatedCollection } from '../lib/collector.ts';
import { invalidateOpportunityCaches } from '../lib/cache.ts';
import { analyzeRawOpportunityText } from '../lib/gemini-analyzer.ts';
import {
  dispatchLiveSessionPushAlerts,
  getPushDiagnosticsAdmin,
  sendBroadcastPushNotification,
  sendPushToUser,
} from '../lib/web-push.ts';
import { broadcastLiveSessionEvent } from '../lib/ws-chat.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { requireAdmin, requireSecurityAdmin } from '../middleware/guards.ts';

export function createAdminRouter() {
  const router = Router();

  router.get('/overview', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const overview = await getAdminOverview();
      res.json({ overview });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar painel administrativo.' });
    }
  });

  router.get('/security-summary', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const [activeSess, lockedUsers, blockedOpps, totalAudits] = await Promise.all([
        db
          .select({ total: count() })
          .from(authSessions)
          .where(and(isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date()))),
        db
          .select({ total: count() })
          .from(users)
          .where(gt(users.lockedUntil, new Date())),
        db
          .select({ total: count() })
          .from(opportunities)
          .where(eq(opportunities.verificationStatus, 'Suspeita ou rejeitada')),
        db.select({ total: count() }).from(auditLogs),
      ]);

      res.json({
        securitySummary: {
          activeSessions: activeSess[0]?.total ?? 0,
          lockedAccounts: lockedUsers[0]?.total ?? 0,
          suspiciousBlocked: blockedOpps[0]?.total ?? 0,
          auditEventsCount: totalAudits[0]?.total ?? 0,
        },
      });
    } catch {
      res.status(500).json({ error: 'Erro ao obter métricas de segurança.' });
    }
  });

  router.post('/collect', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const summary = await runAutomatedCollection({
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ summary });
    } catch {
      res.status(500).json({ error: 'Erro na recolha automatizada.' });
    }
  });

  router.post('/verify-expired', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const result = await expireOutdatedOpportunities({
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      invalidateOpportunityCaches();
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Erro ao verificar prazos.' });
    }
  });

  router.post('/analyze', requireAuth, requireAdmin, async (req, res) => {
    try {
      const { rawText, sourceUrl, sourceChannel } = req.body ?? {};
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 20) {
        res.status(400).json({
          error: 'Insira o texto oficial da publicação (mínimo 20 caracteres) para análise.',
        });
        return;
      }
      const existing = await listOpportunities({ includeSuspicious: true });
      const analysis = await analyzeRawOpportunityText(
        rawText,
        typeof sourceUrl === 'string' && sourceUrl ? sourceUrl : '',
        typeof sourceChannel === 'string' && sourceChannel ? sourceChannel : 'Website Oficial',
        existing.map((o) => ({
          id: o.id,
          title: o.title,
          institution: o.institution,
          contentHash: o.contentHash,
        })),
      );
      res.json({ analysis });
    } catch {
      res.status(500).json({ error: 'Erro ao analisar publicação com o motor inteligente.' });
    }
  });

  router.post('/opportunities', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const created = await createOpportunityAdmin(req.body, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.status(201).json({ opportunity: created });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('duplicada') || error.message.includes('Ligação'))
          ? error.message
          : 'Erro ao criar oportunidade.';
      res.status(400).json({ error: msg });
    }
  });

  router.patch('/opportunities/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const updated = await updateOpportunityAdmin(id, req.body ?? {}, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (!updated) {
        res.status(404).json({ error: 'Oportunidade não encontrada.' });
        return;
      }
      res.json({ opportunity: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar oportunidade.' });
    }
  });

  router.delete('/opportunities/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      await deleteOpportunityAdmin(id, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover oportunidade.' });
    }
  });

  router.get('/reports', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const reports = await listOpportunityReportsAdmin();
      res.json({ reports });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar denúncias.' });
    }
  });

  router.patch('/reports/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const allowedStatuses = new Set(['Pendente', 'Em análise', 'Resolvida', 'Rejeitada']);
      const status =
        typeof req.body?.status === 'string' && allowedStatuses.has(req.body.status)
          ? (req.body.status as 'Pendente' | 'Em análise' | 'Resolvida' | 'Rejeitada')
          : null;
      if (!status) {
        res.status(400).json({ error: 'Estado de moderação inválido.' });
        return;
      }
      const updated = await updateOpportunityReportStatusAdmin(id, status, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (!updated) {
        res.status(404).json({ error: 'Denúncia não encontrada.' });
        return;
      }
      res.json({ report: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar denúncia.' });
    }
  });

  router.post('/sources', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const source = await createSourceAdmin(req.body, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.status(201).json({ source });
    } catch (error) {
      const msg =
        error instanceof Error && error.message.includes('URL')
          ? error.message
          : 'Erro ao criar fonte.';
      res.status(400).json({ error: msg });
    }
  });

  router.patch('/sources/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const source = await updateSourceAdmin(id, req.body ?? {}, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ source });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar fonte.' });
    }
  });

  router.post('/media', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { slot, opportunityId, title, imageUrl, sourceOrigin, usageRights } = req.body ?? {};
      if (!title || !imageUrl || !sourceOrigin || !usageRights) {
        res.status(400).json({
          error:
            'Indique título, imagem/URL, origem legítima e direitos de utilização antes de guardar.',
        });
        return;
      }
      const asset = await upsertMediaAssetAdmin(
        {
          slot: slot || 'home_hero',
          opportunityId: opportunityId ? Number(opportunityId) : null,
          title,
          imageUrl,
          sourceOrigin,
          usageRights,
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(201).json({ asset });
    } catch {
      res.status(400).json({ error: 'Erro ao guardar imagem oficial.' });
    }
  });

  router.delete('/media/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      await deleteMediaAssetAdmin(id, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover imagem.' });
    }
  });

  router.post('/categories', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { name, kind, parentArea } = req.body ?? {};
      if (!name || typeof name !== 'string') {
        res.status(400).json({ error: 'Nome da categoria obrigatório.' });
        return;
      }
      const resolvedKind =
        kind === 'acting_area'
          ? 'acting_area'
          : kind === 'specialty'
            ? 'specialty'
            : 'opportunity_category';
      const cat = await createCategoryConfigAdmin(
        name,
        resolvedKind,
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        typeof parentArea === 'string' ? parentArea : null,
      );
      res.status(201).json({ category: cat });
    } catch {
      res.status(400).json({ error: 'Erro ao criar categoria.' });
    }
  });

  router.patch('/categories/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const isActive = Boolean(req.body?.isActive);
      const cat = await toggleCategoryConfigAdmin(id, isActive, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ category: cat });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar categoria.' });
    }
  });

  router.get('/settings', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const settings = await listSystemSettings();
      res.json({ settings });
    } catch {
      res.status(500).json({ error: 'Erro ao listar configurações.' });
    }
  });

  router.patch('/settings', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { key, value } = req.body ?? {};
      if (!key || typeof key !== 'string' || typeof value !== 'string') {
        res.status(400).json({ error: 'Chave e valor obrigatórios.' });
        return;
      }
      const setting = await updateSystemSettingAdmin(key.slice(0, 80), value.slice(0, 200), {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.json({ setting });
    } catch {
      res.status(500).json({ error: 'Erro ao guardar configuração.' });
    }
  });

  router.get('/users', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await listUsersAdmin();
      res.json({ users: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao listar utilizadores.' });
    }
  });

  router.get('/users/:id/details', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador de utilizador inválido.' });
        return;
      }

      const details = await getAdminUserDetails(id);
      if (!details) {
        res.status(404).json({ error: 'Utilizador não encontrado.' });
        return;
      }

      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'ADMIN_VIEW_USER_DETAILS',
        'user',
        String(id),
        `Consultou ficha detalhada e interações de ${details.user.email}`,
      );

      res.json(details);
    } catch {
      res.status(500).json({ error: 'Erro ao carregar detalhes do utilizador.' });
    }
  });

  router.patch('/users/:id/role', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const role = req.body?.role === 'admin' ? 'admin' : 'student';
      const user = await updateUserRoleAdmin(id, role, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (!user) {
        res.status(404).json({ error: 'Utilizador não encontrado.' });
        return;
      }
      res.json({ user });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('Não é permitido') || error.message.includes('despromovida'))
          ? error.message
          : 'Erro ao atualizar função.';
      res.status(400).json({ error: msg });
    }
  });

  router.get('/audit-logs', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const logs = await listAuditLogsAdmin();
      res.json({ logs });
    } catch {
      res.status(500).json({ error: 'Erro ao listar registos de auditoria.' });
    }
  });

  router.get('/collection-runs', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const runs = await listSourceCollectionRunsAdmin(60);
      res.json({ runs });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar histórico de recolhas.' });
    }
  });

  router.get('/push-diagnostics', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const diagnostics = await getPushDiagnosticsAdmin();
      res.json({ diagnostics });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar diagnóstico de notificações Push.' });
    }
  });

  router.post('/push/broadcast', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
      const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 260) : '';
      const opportunityId =
        req.body?.opportunityId && Number.isInteger(Number(req.body.opportunityId))
          ? Number(req.body.opportunityId)
          : null;

      if (!title || !body) {
        res.status(400).json({ error: 'Indique título e mensagem para enviar o aviso Push.' });
        return;
      }

      const result = await sendBroadcastPushNotification({ title, body, opportunityId });
      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'ADMIN_PUSH_BROADCAST',
        'push_notifications',
        opportunityId ? String(opportunityId) : 'broadcast',
        `Enviou aviso Push "${title}" (${result.sent}/${result.total} entregues, ${result.failed} falhas)`,
      );
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Erro ao processar envio Push administrativo.' });
    }
  });

  router.patch(
    '/users/:id/security-access',
    requireAuth,
    requireAdmin,
    requireSecurityAdmin,
    async (req: AuthRequest, res) => {
      try {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Identificador inválido.' });
          return;
        }
        const securityAccess = Boolean(req.body?.securityAccess);
        const user = await updateUserSecurityAccessAdmin(id, securityAccess, {
          uid: req.user!.uid,
          email: req.user!.email ?? '',
        });
        if (!user) {
          res.status(404).json({ error: 'Utilizador não encontrado.' });
          return;
        }
        res.json({ user });
      } catch (error) {
        const msg =
          error instanceof Error &&
          (error.message.includes('Apenas utilizadores') ||
            error.message.includes('Não é permitido') ||
            error.message.includes('revogada'))
            ? error.message
            : 'Erro ao atualizar permissão de segurança.';
        res.status(400).json({ error: msg });
      }
    },
  );

  router.get('/submissions', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: opportunitySubmissions.id,
          userId: opportunitySubmissions.userId,
          itemType: opportunitySubmissions.itemType,
          category: opportunitySubmissions.category,
          title: opportunitySubmissions.title,
          area: opportunitySubmissions.area,
          description: opportunitySubmissions.description,
          institution: opportunitySubmissions.institution,
          officialUrl: opportunitySubmissions.officialUrl,
          deadline: opportunitySubmissions.deadline,
          location: opportunitySubmissions.location,
          scope: opportunitySubmissions.scope,
          modality: opportunitySubmissions.modality,
          imageUrl: opportunitySubmissions.imageUrl,
          supportDocumentName: opportunitySubmissions.supportDocumentName,
          status: opportunitySubmissions.status,
          adminNotes: opportunitySubmissions.adminNotes,
          publishedOpportunityId: opportunitySubmissions.publishedOpportunityId,
          reviewedByEmail: opportunitySubmissions.reviewedByEmail,
          reviewedAt: opportunitySubmissions.reviewedAt,
          createdAt: opportunitySubmissions.createdAt,
          updatedAt: opportunitySubmissions.updatedAt,
          submitterName: users.fullName,
          submitterEmail: users.email,
        })
        .from(opportunitySubmissions)
        .leftJoin(users, eq(opportunitySubmissions.userId, users.id))
        .orderBy(desc(opportunitySubmissions.createdAt))
        .limit(120);

      res.json({ submissions: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao listar submissões da comunidade.' });
    }
  });

  router.patch('/submissions/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      const statusRaw = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const isValidStatus = (SUBMISSION_STATUSES as readonly string[]).includes(statusRaw);
      if (!isValidStatus) {
        res.status(400).json({ error: 'Estado de submissão inválido.' });
        return;
      }

      const adminNotes =
        typeof req.body?.adminNotes === 'string' ? req.body.adminNotes.trim().slice(0, 600) : '';

      const existing = await db
        .select()
        .from(opportunitySubmissions)
        .where(eq(opportunitySubmissions.id, id))
        .limit(1);

      if (existing.length === 0) {
        res.status(404).json({ error: 'Submissão não encontrada.' });
        return;
      }

      const sub = existing[0];
      let publishedOpportunityId = sub.publishedOpportunityId;

      if (statusRaw === 'Publicado' && !publishedOpportunityId) {
        const opp = await createOpportunityAdmin(
          {
            itemType: sub.itemType === 'important_info' ? 'important_info' : 'opportunity',
            title: sub.title,
            description: sub.description,
            institution: sub.institution,
            category: sub.category,
            area: sub.area || undefined,
            scope: sub.scope,
            location: sub.location,
            modality: sub.modality,
            experienceLevel: 'Todos os níveis',
            requirements: [],
            benefits: [],
            interests: sub.area ? [sub.area] : [],
            deadline: sub.deadline || 'Aberto',
            verificationStatus: 'Confirmada',
            sourceUrl: sub.officialUrl,
            sourceChannel: 'Submissão Comunitária Validada',
            imageUrl: sub.imageUrl || null,
            imageOrigin: sub.imageUrl ? 'Submissão comunitária validada' : null,
            imageRights: sub.imageUrl ? 'Autorizado para divulgação no River Radar' : null,
            featured: false,
          },
          { uid: req.user!.uid, email: req.user!.email ?? '' },
        );
        publishedOpportunityId = opp.id;
      }

      const [updated] = await db
        .update(opportunitySubmissions)
        .set({
          status: statusRaw,
          adminNotes,
          publishedOpportunityId,
          reviewedByEmail: req.user!.email ?? 'admin',
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(opportunitySubmissions.id, id))
        .returning();

      const notifTitle = `Submissão atualizada: ${statusRaw}`;
      const notifMessage =
        statusRaw === 'Publicado'
          ? `"${sub.title}" foi validada e publicada no River Radar.`
          : `"${sub.title}" passou para o estado "${statusRaw}".${adminNotes ? ` Nota: ${adminNotes}` : ''}`;

      await db.insert(notifications).values({
        userId: sub.userId,
        opportunityId: publishedOpportunityId ?? null,
        title: notifTitle,
        message: notifMessage,
        type: 'submission_update',
        itemType: sub.itemType === 'important_info' ? 'important_info' : 'opportunity',
      });

      void sendPushToUser(sub.userId, {
        title: notifTitle,
        body: notifMessage.slice(0, 180),
        url: publishedOpportunityId ? `/?opportunityId=${publishedOpportunityId}` : '/?view=hub',
        tag: `rr-sub-${id}-${statusRaw}`,
        opportunityId: publishedOpportunityId ?? null,
      });

      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'MODERATE_SUBMISSION',
        'opportunity_submission',
        String(id),
        `Atualizou submissão "${sub.title}" para "${statusRaw}"`,
      );

      res.json({ submission: updated });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('duplicada') || error.message.includes('Ligação'))
          ? error.message
          : 'Erro ao moderar submissão.';
      res.status(400).json({ error: msg });
    }
  });

  router.get('/partnerships', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(partnershipProposals)
        .orderBy(desc(partnershipProposals.createdAt))
        .limit(120);
      res.json({ partnerships: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao listar propostas de parceria.' });
    }
  });

  router.patch('/partnerships/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }

      const statusRaw = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const allowed = new Set(['Recebido', 'Em análise', 'Aprovado', 'Recusado']);
      if (!allowed.has(statusRaw)) {
        res.status(400).json({ error: 'Estado de parceria inválido.' });
        return;
      }

      const adminNotes =
        typeof req.body?.adminNotes === 'string' ? req.body.adminNotes.trim().slice(0, 600) : '';

      const [updated] = await db
        .update(partnershipProposals)
        .set({
          status: statusRaw,
          adminNotes,
          reviewedByEmail: req.user!.email ?? 'admin',
        })
        .where(eq(partnershipProposals.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Proposta de parceria não encontrada.' });
        return;
      }

      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'MODERATE_PARTNERSHIP',
        'partnership_proposal',
        String(id),
        `Atualizou parceria "${updated.organizationName}" para "${statusRaw}"`,
      );

      res.json({ partnership: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar proposta de parceria.' });
    }
  });

  // =========================================================================
  // PALESTRAS & ATIVIDADES EM DIRETO (ADMIN)
  // =========================================================================

  router.get('/live-sessions', requireAuth, requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(liveSessions)
        .orderBy(desc(liveSessions.createdAt))
        .limit(80);
      res.json({ sessions: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao listar palestras ao vivo.' });
    }
  });

  router.post('/live-sessions', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
      if (title.length < 4) {
        res.status(400).json({ error: 'Indique um título para a palestra ou atividade.' });
        return;
      }
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 1200) : '';
      const speaker =
        typeof req.body?.speaker === 'string' ? req.body.speaker.trim().slice(0, 120) : '';
      const institution =
        typeof req.body?.institution === 'string' && req.body.institution.trim()
          ? req.body.institution.trim().slice(0, 120)
          : 'River Radar';
      const area =
        typeof req.body?.area === 'string' && req.body.area.trim()
          ? req.body.area.trim().slice(0, 100)
          : 'Ciências Exatas, Engenharias e Tecnologia';
      const rawUrl = typeof req.body?.streamUrl === 'string' ? req.body.streamUrl.trim() : '';
      const streamUrl = rawUrl ? isSafeHttpUrl(rawUrl) || '' : '';
      const mediaType: 'video' | 'audio' = req.body?.mediaType === 'audio' ? 'audio' : 'video';
      const status: 'live' | 'scheduled' | 'ended' =
        req.body?.status === 'live'
          ? 'live'
          : req.body?.status === 'ended'
            ? 'ended'
            : 'scheduled';
      const scheduledAt =
        typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
          ? new Date(req.body.scheduledAt)
          : null;

      const [created] = await db
        .insert(liveSessions)
        .values({
          title,
          description,
          speaker,
          institution,
          area,
          streamUrl,
          mediaType,
          status,
          scheduledAt: scheduledAt && !Number.isNaN(scheduledAt.getTime()) ? scheduledAt : null,
          startedAt: status === 'live' ? new Date() : null,
          endedAt: status === 'ended' ? new Date() : null,
        })
        .returning();

      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'CREATE_LIVE_SESSION',
        'live_session',
        String(created.id),
        `Criou palestra "${created.title}" (${created.status})`,
      );

      res.status(201).json({ session: created });
    } catch {
      res.status(500).json({ error: 'Erro ao criar palestra ao vivo.' });
    }
  });

  router.patch('/live-sessions/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const existingRows = await db
        .select()
        .from(liveSessions)
        .where(eq(liveSessions.id, id))
        .limit(1);
      if (existingRows.length === 0) {
        res.status(404).json({ error: 'Palestra não encontrada.' });
        return;
      }
      const existing = existingRows[0];
      const nextStatus: 'live' | 'scheduled' | 'ended' =
        req.body?.status === 'live' || req.body?.status === 'scheduled' || req.body?.status === 'ended'
          ? req.body.status
          : (existing.status as 'live' | 'scheduled' | 'ended');

      const rawUrl = typeof req.body?.streamUrl === 'string' ? req.body.streamUrl.trim() : undefined;
      const streamUrl =
        rawUrl !== undefined ? (rawUrl ? isSafeHttpUrl(rawUrl) || existing.streamUrl : '') : existing.streamUrl;

      const [updated] = await db
        .update(liveSessions)
        .set({
          title:
            typeof req.body?.title === 'string' && req.body.title.trim()
              ? req.body.title.trim().slice(0, 160)
              : existing.title,
          description:
            typeof req.body?.description === 'string'
              ? req.body.description.trim().slice(0, 1200)
              : existing.description,
          speaker:
            typeof req.body?.speaker === 'string'
              ? req.body.speaker.trim().slice(0, 120)
              : existing.speaker,
          streamUrl,
          mediaType:
            req.body?.mediaType === 'audio' || req.body?.mediaType === 'video'
              ? req.body.mediaType
              : existing.mediaType,
          status: nextStatus,
          startedAt:
            nextStatus === 'live' && existing.status !== 'live' ? new Date() : existing.startedAt,
          endedAt: nextStatus === 'ended' ? new Date() : existing.endedAt,
        })
        .where(eq(liveSessions.id, id))
        .returning();

      broadcastLiveSessionEvent(id, {
        type: 'live:status',
        sessionId: id,
        status: updated.status,
      });

      if (nextStatus === 'live' && existing.status !== 'live') {
        void dispatchLiveSessionPushAlerts(updated, 'started');
      }

      res.json({ session: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar palestra ao vivo.' });
    }
  });

  router.delete('/live-sessions/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const deleted = await db
        .delete(liveSessions)
        .where(eq(liveSessions.id, id))
        .returning();
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Palestra não encontrada.' });
        return;
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover palestra.' });
    }
  });

  return router;
}
