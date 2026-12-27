import { Router } from 'express';
import {
  createOpportunityReport,
  getOpportunityById,
  getOrCreateUser,
  getUserFeedbackFilters,
  listCategoriesConfig,
  listMediaAssets,
  listOpportunitiesPage,
  listSources,
  recordSecurityAuditLog,
  recordUserFeedback,
  removeHiddenSourceFeedback,
  saveOpportunityTranslation,
} from '../db/queries.ts';
import { appCache, invalidateOpportunityCaches } from '../lib/cache.ts';
import {
  getLastCollectionTimestamp,
  isAutomatedCollectionRunning,
  runAutomatedCollection,
} from '../lib/collector.ts';
import { evaluateOpportunityMatch } from '../lib/recommendation.ts';
import { createRateLimiter, getClientIp } from '../lib/security.ts';
import { translateOpportunityToPortuguese } from '../lib/translator.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { REPORT_REASONS } from '../shared/constants.ts';
import type { Opportunity, UserProfile } from '../types/riverRadar.ts';

const DEFAULT_FEED_PARAMS = {
  q: undefined,
  itemType: 'opportunity' as const,
  category: undefined,
  scope: undefined,
  modality: undefined,
  status: undefined,
  verification: undefined,
  province: undefined,
  sort: 'priority' as const,
  includeSuspicious: false,
  limit: 16,
  offset: 0,
};

export async function prewarmPublicOpportunityCache(): Promise<void> {
  try {
    const [page] = await Promise.all([
      listOpportunitiesPage(DEFAULT_FEED_PARAMS),
      listMediaAssets(),
      listCategoriesConfig(),
      listSources(),
    ]);
    const recommendations = page.items.map((opp) =>
      evaluateOpportunityMatch(null, opp as unknown as Opportunity),
    );
    appCache.set(
      `opps:${JSON.stringify(DEFAULT_FEED_PARAMS)}`,
      {
        opportunities: page.items,
        recommendations,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        syncedAt: new Date().toISOString(),
      },
      120_000,
    );
  } catch (err) {
    console.warn('Prewarm opportunity cache skipped:', err);
  }
}

export function createOpportunityRouter() {
  const router = Router();
  const syncRateLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    maxRequests: 6,
    keyPrefix: 'sync',
  });
  const translateRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    keyPrefix: 'translate',
  });

  router.get('/opportunities', optionalAuth, async (req: AuthRequest, res) => {
    try {
      let currentUser: UserProfile | null = null;
      let feedbackFilters = {
        hiddenOpportunityIds: [] as number[],
        hiddenSourceIds: [] as number[],
        hiddenSourceLabels: [] as string[],
      };

      if (req.user) {
        const u = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
        currentUser = u as unknown as UserProfile;
        feedbackFilters = await getUserFeedbackFilters(u.id);
      }

      const includeSuspicious =
        req.query['includeSuspicious'] === 'true' && currentUser?.role === 'admin';

      const rawItemType = typeof req.query['itemType'] === 'string' ? req.query['itemType'] : 'all';
      const itemType =
        rawItemType === 'opportunity' || rawItemType === 'important_info' ? rawItemType : 'all';

      const rawLimit = typeof req.query['limit'] === 'string' ? Number(req.query['limit']) : NaN;
      const limit = Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(150, Math.floor(rawLimit)))
        : 150;
      const rawOffset = typeof req.query['offset'] === 'string' ? Number(req.query['offset']) : NaN;
      const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

      const rawSort = typeof req.query['sort'] === 'string' ? req.query['sort'] : 'priority';
      const sort =
        rawSort === 'newest' || rawSort === 'oldest' || rawSort === 'deadline'
          ? rawSort
          : ('priority' as const);

      const recommendedOnly = req.query['recommendedOnly'] === 'true';

      const filterParams = {
        q: typeof req.query['q'] === 'string' ? req.query['q'].slice(0, 120) : undefined,
        itemType,
        category:
          typeof req.query['category'] === 'string' ? req.query['category'].slice(0, 80) : undefined,
        area:
          typeof req.query['area'] === 'string' ? req.query['area'].slice(0, 100) : undefined,
        specialty:
          typeof req.query['specialty'] === 'string' ? req.query['specialty'].slice(0, 80) : undefined,
        scope: typeof req.query['scope'] === 'string' ? req.query['scope'].slice(0, 40) : undefined,
        modality:
          typeof req.query['modality'] === 'string' ? req.query['modality'].slice(0, 40) : undefined,
        status: typeof req.query['status'] === 'string' ? req.query['status'].slice(0, 40) : undefined,
        verification:
          typeof req.query['verification'] === 'string'
            ? req.query['verification'].slice(0, 40)
            : undefined,
        province:
          typeof req.query['province'] === 'string' ? req.query['province'].slice(0, 60) : undefined,
        sort,
        includeSuspicious,
        recommendedOnly,
        limit,
        offset,
      } as const;

      const canUseAnonCache = !currentUser && !includeSuspicious && !filterParams.area && !filterParams.specialty;
      const cacheKey = canUseAnonCache ? `opps:${JSON.stringify(filterParams)}` : '';

      if (canUseAnonCache) {
        const cachedPayload = appCache.get<{
          opportunities: unknown[];
          recommendations: unknown[];
          hasMore: boolean;
          nextOffset: number;
          syncedAt: string;
        }>(cacheKey);
        if (cachedPayload) {
          res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
          res.json({
            ...cachedPayload,
            isCollecting: isAutomatedCollectionRunning(),
          });
          return;
        }
      }

      const page = await listOpportunitiesPage({
        ...filterParams,
        forUser: currentUser,
      });
      const rows = page.items;

      const hiddenOppSet = new Set(feedbackFilters.hiddenOpportunityIds);
      const hiddenSrcIdSet = new Set(feedbackFilters.hiddenSourceIds);
      const hiddenSrcLabelSet = new Set(feedbackFilters.hiddenSourceLabels);

      const visibleRows = includeSuspicious
        ? rows
        : rows.filter((opp) => {
            if (hiddenOppSet.has(opp.id)) return false;
            if (opp.sourceId && hiddenSrcIdSet.has(opp.sourceId)) return false;
            if (hiddenSrcLabelSet.has(opp.institution.trim().toLowerCase())) return false;
            return true;
          });

      const recommendations = visibleRows.map((opp) =>
        evaluateOpportunityMatch(currentUser, opp as unknown as Opportunity),
      );

      const payload = {
        opportunities: visibleRows,
        recommendations,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        syncedAt: new Date().toISOString(),
      };

      if (canUseAnonCache) {
        appCache.set(cacheKey, payload, 120_000);
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=180');
      } else {
        res.setHeader('Cache-Control', 'private, max-age=10');
      }

      res.json({
        ...payload,
        isCollecting: isAutomatedCollectionRunning(),
      });
    } catch {
      res.status(500).json({ error: 'Não foi possível carregar as oportunidades.' });
    }
  });

  router.post('/sync', optionalAuth, async (req: AuthRequest, res) => {
    const ip = getClientIp(req);
    const limit = syncRateLimiter(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        error: 'Sincronização limitada por segurança. Tente novamente dentro de minutos.',
      });
      return;
    }

    try {
      const now = Date.now();
      const twoMinutesMs = 2 * 60 * 1000;
      if (now - getLastCollectionTimestamp() < twoMinutesMs && !isAutomatedCollectionRunning()) {
        res.json({
          triggered: false,
          isCollecting: false,
          message: 'Sincronização recente já concluída.',
        });
        return;
      }
      const actor = req.user
        ? { uid: req.user.uid, email: req.user.email || 'utilizador@riverradar.ao' }
        : { uid: 'auto-sync', email: 'sistema@riverradar.ao' };

      if (req.query['background'] === 'true') {
        void runAutomatedCollection(actor, { skipRecentMinutes: 10 });
        res.status(202).json({
          triggered: true,
          isCollecting: true,
          background: true,
          message: 'Sincronização iniciada em segundo plano.',
        });
        return;
      }

      const summary = await runAutomatedCollection(actor, { skipRecentMinutes: 5 });
      invalidateOpportunityCaches();
      res.json({
        triggered: true,
        isCollecting: false,
        summary,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao sincronizar oportunidades.' });
    }
  });

  router.get('/opportunities/:id', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const item = await getOpportunityById(id);
      if (!item) {
        res.status(404).json({ error: 'Oportunidade não encontrada.' });
        return;
      }
      if (item.verificationStatus === 'Suspeita ou rejeitada') {
        let isAdmin = false;
        if (req.user) {
          const u = await getOrCreateUser(req.user.uid, req.user.email, req.user.name);
          isAdmin = u.role === 'admin';
        }
        if (!isAdmin) {
          res.status(404).json({ error: 'Oportunidade não encontrada.' });
          return;
        }
      }
      res.json({ opportunity: item });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar oportunidade.' });
    }
  });

  router.post('/opportunities/:id/translate', optionalAuth, async (req: AuthRequest, res) => {
    const ip = getClientIp(req);
    const limit = translateRateLimiter(req.user?.uid || ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Limite temporário de traduções atingido. Aguarde alguns segundos.' });
      return;
    }

    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const item = await getOpportunityById(id);
      if (!item) {
        res.status(404).json({ error: 'Publicação não encontrada.' });
        return;
      }

      if (item.translatedTitlePt && item.translatedDescriptionPt) {
        res.json({ opportunity: item, cached: true });
        return;
      }

      const translated = await translateOpportunityToPortuguese({
        title: item.title,
        description: item.description,
        requirements: item.requirements ?? [],
        benefits: item.benefits ?? [],
      });

      const updated = await saveOpportunityTranslation(item.id, translated);
      res.json({ opportunity: updated ?? item, cached: false });
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (status === 503 || status === 429 || isTimeout) {
        res.status(503).json({
          error: 'O serviço de tradução está temporariamente sobrecarregado. Tente novamente dentro de instantes.',
        });
        return;
      }
      res.status(500).json({ error: 'Não foi possível traduzir esta publicação neste momento.' });
    }
  });

  router.post('/opportunities/:id/feedback', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const feedbackType =
        req.body?.feedbackType === 'hide_source' ? 'hide_source' : 'not_interested';

      const opp = await getOpportunityById(id);
      if (!opp) {
        res.status(404).json({ error: 'Publicação não encontrada.' });
        return;
      }

      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const record = await recordUserFeedback(user.id, {
        opportunityId: opp.id,
        sourceId: opp.sourceId,
        sourceLabel: opp.institution,
        feedbackType,
      });

      res.status(201).json({
        feedback: record,
        message:
          feedbackType === 'hide_source'
            ? `Publicações de "${opp.institution}" ocultadas do seu feed.`
            : 'Publicação ocultada com base na sua preferência.',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao registar preferência de conteúdo.' });
    }
  });

  router.delete('/feedback/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const deleted = await removeHiddenSourceFeedback(user.id, id);
      if (!deleted) {
        res.status(404).json({ error: 'Preferência não encontrada.' });
        return;
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao restaurar fonte oculta.' });
    }
  });

  router.post('/opportunities/:id/report', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';
      if (!rawReason) {
        res.status(400).json({ error: 'Selecione o motivo da denúncia.' });
        return;
      }
      const allowedReason = (REPORT_REASONS as readonly string[]).includes(rawReason)
        ? rawReason
        : rawReason.slice(0, 120);

      const opp = await getOpportunityById(id);
      if (!opp) {
        res.status(404).json({ error: 'Publicação não encontrada.' });
        return;
      }

      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const report = await createOpportunityReport(opp.id, user.id, allowedReason, details);

      await recordSecurityAuditLog(
        { uid: user.uid, email: user.email },
        'OPPORTUNITY_REPORTED',
        'opportunity',
        String(opp.id),
        `Denunciou "${opp.title}" (${allowedReason})`,
      );

      res.status(201).json({
        report,
        message: 'Denúncia enviada à equipa de moderação do River Radar. Obrigado por ajudar a manter a plataforma segura.',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao registar denúncia.' });
    }
  });

  router.get('/sources', async (_req, res) => {
    try {
      const rows = await listSources();
      res.setHeader('Cache-Control', 'public, max-age=45, stale-while-revalidate=180');
      res.json({ sources: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao listar fontes.' });
    }
  });

  router.get('/media', async (_req, res) => {
    try {
      const assets = await listMediaAssets();
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json({ media: assets });
    } catch {
      res.status(500).json({ error: 'Erro ao listar imagens.' });
    }
  });

  router.get('/categories', async (_req, res) => {
    try {
      const cats = await listCategoriesConfig();
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.json({ categories: cats });
    } catch {
      res.status(500).json({ error: 'Erro ao listar categorias.' });
    }
  });

  return router;
}
