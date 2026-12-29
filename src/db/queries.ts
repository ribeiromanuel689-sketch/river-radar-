import { and, asc, count, desc, eq, gt, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  authSessions,
  categoriesConfig,
  chatMessages,
  liveSessionMessages,
  mediaAssets,
  notifications,
  opportunities,
  opportunityReports,
  opportunitySubmissions,
  partnershipProposals,
  pushSubscriptions,
  savedOpportunities,
  shareIngestLogs,
  sourceCollectionRuns,
  sources,
  systemSettings,
  userDocuments,
  userNotificationStates,
  userOpportunityFeedback,
  users,
  type UserExperienceRecord,
  type UserNotificationPreferences,
  type UserQualificationRecord,
  type UserSkillRecord,
} from './schema.ts';
import { computeContentHash, ensureSystemInitialized } from './seed.ts';
import {
  cleanOpportunityText,
  cleanOpportunityTitle,
  isSafeHttpUrl,
} from '../shared/sanitize.ts';
import {
  detectContentLanguage,
  resolvePortugueseDisplayText,
  translateOpportunityToPortuguese,
} from '../lib/translator.ts';
import {
  dispatchPushAlertsForNewItem,
  doesItemMatchUserNotificationPrefs,
} from '../lib/web-push.ts';
import { evaluateOpportunityMatch, isDeadlineExpired } from '../lib/recommendation.ts';
import {
  BROAD_TRAINING_AREAS,
  inferAreaAndSpecialtiesFromText,
  normalizeBroadArea,
} from '../shared/constants.ts';
import {
  appCache,
  invalidateOpportunityCaches,
  invalidateReferenceCaches,
} from '../lib/cache.ts';
import type { Opportunity, UserProfile } from '../types/riverRadar.ts';

const OWNER_ADMIN_EMAIL = 'ribeiromanuel689@gmail.com';

export function sanitizeUserRecord<T extends typeof users.$inferSelect>(user: T) {
  const {
    passwordHash: _ph,
    failedLoginAttempts: _fla,
    lockedUntil: _lu,
    ...safeUser
  } = user;
  return safeUser;
}

import type { OpportunitySortOrder } from '../types/riverRadar.ts';

export interface OpportunityFilterParams {
  q?: string;
  itemType?: 'opportunity' | 'important_info' | 'all';
  category?: string;
  area?: string;
  specialty?: string;
  scope?: string;
  modality?: string;
  status?: string;
  verification?: string;
  province?: string;
  sort?: OpportunitySortOrder;
  includeSuspicious?: boolean;
  recommendedOnly?: boolean;
  forUser?: UserProfile | null;
  limit?: number;
  offset?: number;
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    await ensureSystemInitialized();
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const normalizedExistingEmail = existing[0].email.trim().toLowerCase();
      const nextEmail =
        email && email.trim() ? email.trim().toLowerCase() : normalizedExistingEmail;
      const shouldBeOwner = nextEmail === OWNER_ADMIN_EMAIL.toLowerCase();
      if (
        nextEmail !== existing[0].email ||
        (shouldBeOwner && (existing[0].role !== 'admin' || !existing[0].securityAccess))
      ) {
        const updated = await db
          .update(users)
          .set({
            email: nextEmail,
            ...(shouldBeOwner ? { role: 'admin', securityAccess: true } : {}),
          })
          .where(eq(users.uid, uid))
          .returning();
        return sanitizeUserRecord(updated[0]);
      }
      return sanitizeUserRecord(existing[0]);
    }

    const totalUsers = await db.select({ total: count() }).from(users);
    const normalizedEmail = email.trim().toLowerCase();
    const isOwner = normalizedEmail === OWNER_ADMIN_EMAIL.toLowerCase();
    const isOwnerOrFirst = isOwner || (totalUsers[0]?.total ?? 0) === 0;

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        authProvider: 'google',
        emailVerified: Boolean(normalizedEmail),
        fullName: (displayName || normalizedEmail.split('@')[0] || 'Estudante River Radar').slice(0, 120),
        role: isOwnerOrFirst ? 'admin' : 'student',
        securityAccess: isOwner,
        primaryArea: BROAD_TRAINING_AREAS[0],
        areasOfInterest: [],
        specialties: [],
        preferredCategories: [],
        interests: [],
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: normalizedEmail },
      })
      .returning();
    return sanitizeUserRecord(inserted[0]);
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Não foi possível sincronizar o perfil do utilizador.', { cause: error });
  }
}

export async function updateUserProfile(
  uid: string,
  payload: {
    fullName?: string;
    bio?: string;
    avatarUrl?: string | null;
    storedAvatarName?: string | null;
    username?: string;
    phone?: string;
    primaryArea?: string;
    specialty?: string;
    areasOfInterest?: string[];
    specialties?: string[];
    preferredCategories?: string[];
    educationLevel?: string;
    institutionName?: string;
    courseName?: string;
    studyStatus?: string;
    province?: string;
    municipality?: string;
    preferredLanguage?: string;
    dataSaverMode?: boolean;
    interests?: string[];
    experiences?: UserExperienceRecord[];
    skills?: UserSkillRecord[];
    qualifications?: UserQualificationRecord[];
    objectives?: string[];
    privacyShareQualifications?: boolean;
    onboardingCompleted?: boolean;
    notifyEmail?: boolean;
    notifyPush?: boolean;
    notificationPreferences?: Partial<UserNotificationPreferences>;
  },
) {
  try {
    const updateData: Record<string, unknown> = {};
    if (typeof payload.fullName === 'string' && payload.fullName.trim()) {
      updateData.fullName = payload.fullName.trim().slice(0, 120);
    }
    if (typeof payload.bio === 'string') {
      updateData.bio = payload.bio.trim().slice(0, 500);
    }
    if (payload.avatarUrl !== undefined) {
      updateData.avatarUrl = payload.avatarUrl ? String(payload.avatarUrl).slice(0, 400) : null;
    }
    if (payload.storedAvatarName !== undefined) {
      updateData.storedAvatarName = payload.storedAvatarName
        ? String(payload.storedAvatarName).slice(0, 200)
        : null;
    }
    if (typeof payload.username === 'string') {
      const cleanUser = payload.username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
      if (cleanUser) updateData.username = cleanUser;
    }
    if (typeof payload.phone === 'string') {
      const cleanPhone = payload.phone.trim().replace(/[^0-9+]/g, '').slice(0, 24);
      updateData.phone = cleanPhone || null;
    }
    if (typeof payload.primaryArea === 'string' && payload.primaryArea.trim()) {
      updateData.primaryArea = normalizeBroadArea(payload.primaryArea);
    }
    if (typeof payload.specialty === 'string') {
      updateData.specialty = payload.specialty.trim().slice(0, 100);
    }
    if (Array.isArray(payload.areasOfInterest)) {
      const cleanedAreas = Array.from(
        new Set(
          payload.areasOfInterest
            .map((a) => normalizeBroadArea(String(a)))
            .filter(Boolean),
        ),
      ).slice(0, 15);
      updateData.areasOfInterest = cleanedAreas;
      if (cleanedAreas.length > 0 && !updateData.primaryArea) {
        updateData.primaryArea = cleanedAreas[0];
      }
    }
    if (Array.isArray(payload.specialties)) {
      updateData.specialties = Array.from(
        new Set(
          payload.specialties.map((s) => String(s).trim().slice(0, 80)).filter(Boolean),
        ),
      ).slice(0, 100);
    }
    if (Array.isArray(payload.preferredCategories)) {
      updateData.preferredCategories = Array.from(
        new Set(
          payload.preferredCategories
            .map((c) => String(c).trim().slice(0, 80))
            .filter(Boolean),
        ),
      ).slice(0, 15);
    }
    if (typeof payload.educationLevel === 'string') {
      updateData.educationLevel = payload.educationLevel;
    }
    if (typeof payload.institutionName === 'string') {
      updateData.institutionName = payload.institutionName.trim().slice(0, 150);
    }
    if (typeof payload.courseName === 'string') {
      updateData.courseName = payload.courseName.trim().slice(0, 150);
    }
    if (typeof payload.studyStatus === 'string') {
      updateData.studyStatus = payload.studyStatus;
    }
    if (typeof payload.province === 'string') {
      updateData.province = payload.province;
    }
    if (typeof payload.municipality === 'string') {
      updateData.municipality = payload.municipality.trim().slice(0, 80);
    }
    if (typeof payload.preferredLanguage === 'string' && payload.preferredLanguage.trim()) {
      updateData.preferredLanguage = payload.preferredLanguage.trim().slice(0, 16);
    }
    if (typeof payload.dataSaverMode === 'boolean') {
      updateData.dataSaverMode = payload.dataSaverMode;
    }
    if (Array.isArray(payload.interests)) {
      updateData.interests = payload.interests.slice(0, 20);
    }
    if (Array.isArray(payload.experiences)) {
      updateData.experiences = payload.experiences
        .filter((item) => item && typeof item.title === 'string')
        .slice(0, 25)
        .map((item) => ({
          id: String(item.id || `exp-${Date.now()}`).slice(0, 64),
          type: String(item.type || '').slice(0, 80),
          title: item.title.trim().slice(0, 120),
          organization: String(item.organization || '').trim().slice(0, 120),
          description: String(item.description || '').trim().slice(0, 500),
        }));
    }
    if (Array.isArray(payload.skills)) {
      updateData.skills = payload.skills
        .filter((item) => item && typeof item.name === 'string')
        .slice(0, 35)
        .map((item) => ({
          name: item.name.trim().slice(0, 80),
          category: String(item.category || '').slice(0, 80),
          level:
            item.level === 'Avançado' || item.level === 'Intermédio'
              ? item.level
              : 'Iniciante',
        }));
    }
    if (Array.isArray(payload.qualifications)) {
      updateData.qualifications = payload.qualifications
        .filter((q) => q && typeof q.title === 'string')
        .slice(0, 25)
        .map((q) => ({
          id: String(q.id || `qual-${Date.now()}`).slice(0, 64),
          type: String(q.type || '').slice(0, 80),
          title: q.title.trim().slice(0, 120),
          issuer: String(q.issuer || '').trim().slice(0, 120),
          url: q.url ? isSafeHttpUrl(q.url) || '' : '',
        }));
    }
    if (Array.isArray(payload.objectives)) {
      updateData.objectives = payload.objectives.slice(0, 15).map((o) => String(o).slice(0, 100));
    }
    if (typeof payload.privacyShareQualifications === 'boolean') {
      updateData.privacyShareQualifications = payload.privacyShareQualifications;
    }
    if (typeof payload.onboardingCompleted === 'boolean') {
      updateData.onboardingCompleted = payload.onboardingCompleted;
    }
    if (typeof payload.notifyEmail === 'boolean') {
      updateData.notifyEmail = payload.notifyEmail;
    }
    if (typeof payload.notifyPush === 'boolean') {
      updateData.notifyPush = payload.notifyPush;
    }
    if (payload.notificationPreferences && typeof payload.notificationPreferences === 'object') {
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      const current = existing[0]?.notificationPreferences ?? {
        opportunities: true,
        importantInfo: true,
        deadlines: true,
        inAppEnabled: true,
        frequency: 'imediata' as const,
        categories: [],
        areas: [],
        subareas: [],
        specialties: [],
        scopes: [],
        modalities: [],
      };
      const np = payload.notificationPreferences;
      const freq =
        np.frequency === 'diaria' || np.frequency === 'semanal' || np.frequency === 'imediata'
          ? np.frequency
          : current.frequency ?? 'imediata';
      updateData.notificationPreferences = {
        opportunities: typeof np.opportunities === 'boolean' ? np.opportunities : current.opportunities,
        importantInfo: typeof np.importantInfo === 'boolean' ? np.importantInfo : current.importantInfo,
        deadlines: typeof np.deadlines === 'boolean' ? np.deadlines : current.deadlines,
        inAppEnabled:
          typeof np.inAppEnabled === 'boolean' ? np.inAppEnabled : current.inAppEnabled ?? true,
        frequency: freq,
        categories: Array.isArray(np.categories)
          ? np.categories.map((c) => String(c).slice(0, 80)).slice(0, 20)
          : current.categories,
        areas: Array.isArray(np.areas)
          ? Array.from(new Set(np.areas.map((a) => normalizeBroadArea(String(a))).filter(Boolean))).slice(0, 15)
          : current.areas ?? [],
        subareas: Array.isArray(np.subareas)
          ? Array.from(new Set(np.subareas.map((s) => String(s).trim().slice(0, 80)).filter(Boolean))).slice(0, 40)
          : current.subareas ?? [],
        specialties: Array.isArray(np.specialties)
          ? Array.from(new Set(np.specialties.map((s) => String(s).trim().slice(0, 80)).filter(Boolean))).slice(0, 100)
          : current.specialties ?? [],
        scopes: Array.isArray(np.scopes)
          ? np.scopes.map((s) => String(s).slice(0, 40)).slice(0, 10)
          : current.scopes ?? [],
        modalities: Array.isArray(np.modalities)
          ? np.modalities.map((m) => String(m).slice(0, 40)).slice(0, 10)
          : current.modalities ?? [],
      };
    }

    if (Object.keys(updateData).length === 0) {
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      return existing[0] ? sanitizeUserRecord(existing[0]) : null;
    }

    const result = await db
      .update(users)
      .set(updateData)
      .where(eq(users.uid, uid))
      .returning();
    return result[0] ? sanitizeUserRecord(result[0]) : null;
  } catch (error) {
    console.error('Failed to update user profile:', error);
    throw new Error('Erro ao atualizar o perfil do utilizador.', { cause: error });
  }
}

function buildOpportunityConditions(filters: OpportunityFilterParams) {
  const conditions = [];

  if (filters.q && filters.q.trim()) {
    const term = `%${filters.q.trim()}%`;
    conditions.push(
      or(
        ilike(opportunities.title, term),
        ilike(opportunities.description, term),
        ilike(opportunities.institution, term),
        ilike(opportunities.location, term),
        ilike(opportunities.area, term),
      ),
    );
  }
  if (filters.itemType && filters.itemType !== 'all') {
    conditions.push(eq(opportunities.itemType, filters.itemType));
  }
  if (filters.category && filters.category !== 'Todas') {
    conditions.push(eq(opportunities.category, filters.category));
  }
  if (filters.area && filters.area !== 'Todas') {
    conditions.push(eq(opportunities.area, filters.area));
  }
  if (filters.scope && filters.scope !== 'Todos') {
    conditions.push(eq(opportunities.scope, filters.scope));
  }
  if (filters.modality && filters.modality !== 'Todas') {
    conditions.push(eq(opportunities.modality, filters.modality));
  }
  if (filters.status && filters.status !== 'Todos') {
    conditions.push(eq(opportunities.status, filters.status));
  }
  if (filters.verification && filters.verification !== 'Todas') {
    conditions.push(eq(opportunities.verificationStatus, filters.verification));
  } else if (!filters.includeSuspicious) {
    const todayIso = new Date().toISOString().slice(0, 10);
    conditions.push(
      or(
        eq(opportunities.verificationStatus, 'Confirmada'),
        eq(opportunities.verificationStatus, 'Pendente de verificação'),
      ),
    );
    conditions.push(
      sql`NOT (${opportunities.deadline} ~ '^\\d{4}-\\d{2}-\\d{2}$' AND ${opportunities.deadline} < ${todayIso})`,
    );
  }
  if (filters.province && filters.province !== 'Todas') {
    conditions.push(ilike(opportunities.location, `%${filters.province}%`));
  }

  return conditions;
}

export async function listOpportunitiesPage(filters: OpportunityFilterParams = {}) {
  try {
    await ensureSystemInitialized();
    const safeLimit =
      typeof filters.limit === 'number' && Number.isFinite(filters.limit)
        ? Math.max(1, Math.min(150, Math.floor(filters.limit)))
        : 150;
    const safeOffset =
      typeof filters.offset === 'number' && Number.isFinite(filters.offset)
        ? Math.max(0, Math.floor(filters.offset))
        : 0;

    const conditions = buildOpportunityConditions(filters);
    const sort = filters.sort ?? 'priority';
    const orderByClauses =
      sort === 'newest'
        ? [
            sql`COALESCE(NULLIF(${opportunities.publishedAt}, ''), to_char(${opportunities.createdAt}, 'YYYY-MM-DD')) DESC`,
            desc(opportunities.createdAt),
          ]
        : sort === 'oldest'
          ? [
              sql`COALESCE(NULLIF(${opportunities.publishedAt}, ''), to_char(${opportunities.createdAt}, 'YYYY-MM-DD')) ASC`,
              asc(opportunities.createdAt),
            ]
          : sort === 'deadline'
            ? [
                sql`CASE WHEN ${opportunities.deadline} ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN 0 ELSE 1 END ASC`,
                asc(opportunities.deadline),
                desc(opportunities.createdAt),
              ]
            : [
                sql`CASE ${opportunities.scope} WHEN 'Angola' THEN 1 WHEN 'África' THEN 2 ELSE 3 END`,
                desc(opportunities.featured),
                desc(opportunities.createdAt),
              ];

    const userForPersonalization = filters.forUser ?? null;
    const userHasInterests = Boolean(
      userForPersonalization &&
        ((userForPersonalization.areasOfInterest?.length ?? 0) > 0 ||
          (userForPersonalization.specialties?.length ?? 0) > 0 ||
          (userForPersonalization.preferredCategories?.length ?? 0) > 0 ||
          userForPersonalization.onboardingCompleted),
    );
    const usePersonalizedRanking =
      Boolean(userHasInterests) &&
      filters.itemType === 'opportunity' &&
      !filters.q?.trim() &&
      !filters.includeSuspicious;

    if (usePersonalizedRanking && userForPersonalization) {
      const candidatePool = await db
        .select()
        .from(opportunities)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(...orderByClauses)
        .limit(300);

      const seenKeys = new Set<string>();
      const scored = [];
      for (const row of candidatePool) {
        if (filters.specialty && filters.specialty !== 'Todas') {
          const spLower = filters.specialty.toLowerCase();
          const hasSpec =
            (row.specialties ?? []).some((s) => s.toLowerCase() === spLower) ||
            `${row.title} ${row.description}`.toLowerCase().includes(spLower);
          if (!hasSpec) continue;
        }
        const dedupKey = row.contentHash || row.slug;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const match = evaluateOpportunityMatch(
          userForPersonalization,
          row as unknown as Opportunity,
        );
        if (filters.recommendedOnly && !match.isAreaCompatible) {
          continue;
        }
        scored.push({ row, match });
      }

      if (sort === 'priority') {
        scored.sort((a, b) => {
          const compatDiff = Number(Boolean(b.match.isAreaCompatible)) - Number(Boolean(a.match.isAreaCompatible));
          if (compatDiff !== 0) return compatDiff;
          if (b.match.score !== a.match.score) return b.match.score - a.match.score;
          const scopeRank = (s: string) => (s === 'Angola' ? 1 : s === 'África' ? 2 : 3);
          const sDiff = scopeRank(a.row.scope) - scopeRank(b.row.scope);
          if (sDiff !== 0) return sDiff;
          return b.row.createdAt.getTime() - a.row.createdAt.getTime();
        });
      }

      const paged = scored.slice(safeOffset, safeOffset + safeLimit + 1).map((x) => x.row);
      const hasMore = paged.length > safeLimit;
      const items = hasMore ? paged.slice(0, safeLimit) : paged;
      return {
        items,
        hasMore,
        nextOffset: safeOffset + items.length,
      };
    }

    const rows = await db
      .select()
      .from(opportunities)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(...orderByClauses)
      .limit(safeLimit + 1)
      .offset(safeOffset);

    const filteredRows =
      filters.specialty && filters.specialty !== 'Todas'
        ? rows.filter((row) => {
            const spLower = filters.specialty!.toLowerCase();
            return (
              (row.specialties ?? []).some((s) => s.toLowerCase() === spLower) ||
              `${row.title} ${row.description}`.toLowerCase().includes(spLower)
            );
          })
        : rows;

    const hasMore = filteredRows.length > safeLimit;
    const items = hasMore ? filteredRows.slice(0, safeLimit) : filteredRows;
    return {
      items,
      hasMore,
      nextOffset: safeOffset + items.length,
    };
  } catch (error) {
    console.error('Failed to list opportunities:', error);
    throw new Error('Não foi possível carregar as oportunidades.', { cause: error });
  }
}

export async function listOpportunities(filters: OpportunityFilterParams = {}) {
  const page = await listOpportunitiesPage(filters);
  return page.items;
}

export async function getOpportunityById(id: number) {
  try {
    await ensureSystemInitialized();
    const rows = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, id))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Failed to get opportunity:', error);
    throw new Error('Erro ao carregar detalhes da oportunidade.', { cause: error });
  }
}

export async function listSources() {
  try {
    const cached = appCache.get<Array<typeof sources.$inferSelect>>('sources:all');
    if (cached) return cached;
    await ensureSystemInitialized();
    const rows = await db.select().from(sources).orderBy(desc(sources.credibilityScore));
    return appCache.set('sources:all', rows, 180_000);
  } catch (error) {
    console.error('Failed to list sources:', error);
    throw new Error('Erro ao carregar fontes monitorizadas.', { cause: error });
  }
}

export async function getSavedOpportunityIds(userId: number) {
  try {
    const rows = await db
      .select({ opportunityId: savedOpportunities.opportunityId })
      .from(savedOpportunities)
      .where(eq(savedOpportunities.userId, userId));
    return rows.map((r) => r.opportunityId);
  } catch (error) {
    console.error('Failed to load saved opportunities:', error);
    throw new Error('Erro ao carregar oportunidades guardadas.', { cause: error });
  }
}

export async function toggleSavedOpportunity(userId: number, opportunityId: number) {
  try {
    const existing = await db
      .select()
      .from(savedOpportunities)
      .where(
        and(
          eq(savedOpportunities.userId, userId),
          eq(savedOpportunities.opportunityId, opportunityId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await db
        .delete(savedOpportunities)
        .where(eq(savedOpportunities.id, existing[0].id));
      return { saved: false };
    }

    await db.insert(savedOpportunities).values({ userId, opportunityId });
    return { saved: true };
  } catch (error) {
    console.error('Failed to toggle saved opportunity:', error);
    throw new Error('Erro ao guardar oportunidade.', { cause: error });
  }
}

export async function listNotificationsForUser(userId: number) {
  try {
    await ensureSystemInitialized();
    const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const userRow = userRows[0] ?? null;

    const rows = await db
      .select({
        id: notifications.id,
        userId: notifications.userId,
        opportunityId: notifications.opportunityId,
        itemType: notifications.itemType,
        title: notifications.title,
        message: notifications.message,
        type: notifications.type,
        notifIsRead: notifications.isRead,
        createdAt: notifications.createdAt,
        stateIsRead: userNotificationStates.isRead,
        stateIsHidden: userNotificationStates.isHidden,
        institution: opportunities.institution,
        category: opportunities.category,
        oppArea: opportunities.area,
        oppSpecialties: opportunities.specialties,
        oppInterests: opportunities.interests,
        scope: opportunities.scope,
        modality: opportunities.modality,
        imageUrl: opportunities.imageUrl,
        sourceUrl: opportunities.sourceUrl,
        deadline: opportunities.deadline,
        verificationStatus: opportunities.verificationStatus,
        opportunityTitle: opportunities.title,
        opportunitySummary: opportunities.description,
        opportunityLanguage: opportunities.language,
        opportunityTranslatedTitlePt: opportunities.translatedTitlePt,
        opportunityTranslatedDescriptionPt: opportunities.translatedDescriptionPt,
      })
      .from(notifications)
      .leftJoin(opportunities, eq(notifications.opportunityId, opportunities.id))
      .leftJoin(
        userNotificationStates,
        and(
          eq(userNotificationStates.notificationId, notifications.id),
          eq(userNotificationStates.userId, userId),
        ),
      )
      .where(or(eq(notifications.userId, userId), isNull(notifications.userId)))
      .orderBy(desc(notifications.createdAt))
      .limit(120);

    const seenOpportunityIds = new Set<number>();
    const filtered = [];

    for (const r of rows) {
      if (r.stateIsHidden) continue;

      if (r.opportunityId) {
        if (seenOpportunityIds.has(r.opportunityId)) continue;
        if (isDeadlineExpired(r.deadline, r.verificationStatus)) continue;
      }

      // Personal direct notifications (e.g. submission review updates) are always kept
      const isGlobalBroadcast = r.userId === null;
      if (isGlobalBroadcast && userRow) {
        const prefCheck = doesItemMatchUserNotificationPrefs(
          userRow,
          {
            id: r.opportunityId ?? r.id,
            itemType: r.itemType === 'important_info' ? 'important_info' : 'opportunity',
            category: r.category ?? '',
            area: r.oppArea ?? '',
            specialties: Array.isArray(r.oppSpecialties) ? r.oppSpecialties : [],
            scope: r.scope ?? 'Angola',
            modality: r.modality ?? 'Online',
            title: r.opportunityTitle ?? r.title,
            description: r.opportunitySummary ?? r.message,
            institution: r.institution ?? '',
            interests: Array.isArray(r.oppInterests) ? r.oppInterests : [],
            deadline: r.deadline ?? '',
            verificationStatus: r.verificationStatus ?? 'Confirmada',
          },
          'in_app',
        );
        if (!prefCheck) continue;
      }

      if (r.opportunityId) {
        seenOpportunityIds.add(r.opportunityId);
      }

      const localizedOpp = resolvePortugueseDisplayText({
        title: r.opportunityTitle ?? r.title,
        description: r.opportunitySummary ?? r.message,
        translatedTitlePt: r.opportunityTranslatedTitlePt,
        translatedDescriptionPt: r.opportunityTranslatedDescriptionPt,
      });

      const localizedMessage =
        localizedOpp.isTranslated &&
        (r.type === 'new_opportunity' || r.type === 'important_info') &&
        r.institution
          ? `${localizedOpp.title} (${r.institution}) — ${r.verificationStatus ?? 'Confirmada'}.`
          : r.message;

      filtered.push({
        id: r.id,
        userId: r.userId,
        opportunityId: r.opportunityId,
        itemType: (r.itemType === 'important_info' ? 'important_info' : 'opportunity') as
          | 'opportunity'
          | 'important_info',
        title: r.title,
        message: localizedMessage,
        type: r.type,
        isRead: r.stateIsRead !== null && r.stateIsRead !== undefined ? r.stateIsRead : r.notifIsRead,
        isHidden: false,
        createdAt: r.createdAt.toISOString(),
        institution: r.institution ?? null,
        category: r.category ?? null,
        scope: r.scope ?? null,
        modality: r.modality ?? null,
        imageUrl: r.imageUrl ?? null,
        sourceUrl: r.sourceUrl ?? null,
        deadline: r.deadline ?? null,
        verificationStatus: r.verificationStatus ?? null,
        language: r.opportunityLanguage ?? null,
        translatedTitlePt: r.opportunityTranslatedTitlePt ?? null,
        translatedDescriptionPt: r.opportunityTranslatedDescriptionPt ?? null,
        opportunityTitle: localizedOpp.title,
        opportunitySummary: localizedOpp.description,
      });

      if (filtered.length >= 50) break;
    }

    return filtered;
  } catch (error) {
    console.error('Failed to list notifications:', error);
    throw new Error('Erro ao carregar notificações.', { cause: error });
  }
}

export async function markNotificationRead(notificationId: number, userId: number) {
  try {
    const existing = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.id, notificationId),
          or(eq(notifications.userId, userId), isNull(notifications.userId)),
        ),
      )
      .limit(1);

    if (existing.length === 0) return null;

    await db
      .insert(userNotificationStates)
      .values({
        userId,
        notificationId,
        isRead: true,
        isHidden: false,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userNotificationStates.userId, userNotificationStates.notificationId],
        set: { isRead: true, updatedAt: new Date() },
      });

    if (existing[0].userId === userId) {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.id, notificationId));
    }

    return { ...existing[0], isRead: true };
  } catch (error) {
    console.error('Failed to mark notification read:', error);
    throw new Error('Erro ao atualizar notificação.', { cause: error });
  }
}

export async function markAllNotificationsRead(userId: number) {
  try {
    const visibleRows = await db
      .select({ id: notifications.id, userId: notifications.userId })
      .from(notifications)
      .where(or(eq(notifications.userId, userId), isNull(notifications.userId)))
      .orderBy(desc(notifications.createdAt))
      .limit(100);

    for (const row of visibleRows) {
      await db
        .insert(userNotificationStates)
        .values({
          userId,
          notificationId: row.id,
          isRead: true,
          isHidden: false,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userNotificationStates.userId, userNotificationStates.notificationId],
          set: { isRead: true, updatedAt: new Date() },
        });
    }

    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, userId));
    return { success: true };
  } catch (error) {
    console.error('Failed to mark all notifications read:', error);
    throw new Error('Erro ao atualizar notificações.', { cause: error });
  }
}

export async function hideNotificationForUser(notificationId: number, userId: number) {
  try {
    const existing = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.id, notificationId),
          or(eq(notifications.userId, userId), isNull(notifications.userId)),
        ),
      )
      .limit(1);

    if (existing.length === 0) return null;

    await db
      .insert(userNotificationStates)
      .values({
        userId,
        notificationId,
        isRead: true,
        isHidden: true,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userNotificationStates.userId, userNotificationStates.notificationId],
        set: { isRead: true, isHidden: true, updatedAt: new Date() },
      });

    return { hidden: true, notificationId };
  } catch (error) {
    console.error('Failed to hide notification:', error);
    throw new Error('Erro ao ocultar notificação.', { cause: error });
  }
}

export async function createOpportunityAdmin(
  payload: {
    itemType?: 'opportunity' | 'important_info';
    title: string;
    description: string;
    institution: string;
    category: string;
    area?: string;
    specialties?: string[];
    scope: string;
    location: string;
    latitude?: number | null;
    longitude?: number | null;
    modality: string;
    experienceLevel?: string;
    requirements: string[];
    benefits: string[];
    interests: string[];
    deadline: string;
    publishedAt?: string | null;
    verificationStatus: string;
    sourceId?: number | null;
    sourceUrl: string;
    sourceChannel: string;
    language?: string;
    imageUrl?: string | null;
    imageOrigin?: string | null;
    imageRights?: string | null;
    featured?: boolean;
  },
  actor: { uid: string; email: string },
) {
  try {
    const contentHash = computeContentHash(payload.title, payload.institution);
    const duplicate = await db
      .select({ id: opportunities.id, title: opportunities.title })
      .from(opportunities)
      .where(eq(opportunities.contentHash, contentHash))
      .limit(1);

    if (duplicate.length > 0) {
      throw new Error(
        `Publicação duplicada detetada: "${duplicate[0].title}" já existe na base de dados.`,
      );
    }

    const slugBase = payload.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    const slug = `${slugBase}-${Date.now().toString(36)}`;

    const safeSourceUrl = isSafeHttpUrl(payload.sourceUrl);
    if (!safeSourceUrl) {
      throw new Error('Ligação oficial inválida. Apenas endereços HTTP/HTTPS válidos são aceites.');
    }

    const cleanTitle = cleanOpportunityTitle(payload.title);
    const cleanDescription = cleanOpportunityText(payload.description);
    const itemType = payload.itemType === 'important_info' ? 'important_info' : 'opportunity';
    const detectedLanguage =
      payload.language && ['pt', 'en', 'fr', 'es'].includes(payload.language)
        ? payload.language
        : detectContentLanguage(cleanTitle, cleanDescription);

    const inferredTax = inferAreaAndSpecialtiesFromText(
      cleanTitle,
      cleanDescription,
      payload.category,
      payload.interests ?? [],
    );
    const resolvedArea =
      payload.area && payload.area.trim()
        ? normalizeBroadArea(payload.area)
        : inferredTax.area;
    const resolvedSpecialties =
      Array.isArray(payload.specialties) && payload.specialties.length > 0
        ? payload.specialties.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
        : inferredTax.specialties;

    // Automatically translate foreign-language items into Portuguese BEFORE saving & sending notifications
    let translatedFields: {
      titlePt: string;
      descriptionPt: string;
      requirementsPt: string[];
      benefitsPt: string[];
    } | null = null;
    if (detectedLanguage !== 'pt' && process.env['GEMINI_API_KEY']) {
      try {
        translatedFields = await translateOpportunityToPortuguese({
          title: cleanTitle,
          description: cleanDescription,
          requirements: payload.requirements ?? [],
          benefits: payload.benefits ?? [],
        });
      } catch (translateErr) {
        console.warn(
          'Auto-translation skipped during creation (will retry in background):',
          translateErr instanceof Error ? translateErr.message : translateErr,
        );
      }
    }

    const created = await db
      .insert(opportunities)
      .values({
        itemType,
        title: cleanTitle,
        slug,
        description: cleanDescription,
        institution: payload.institution.trim(),
        category: payload.category,
        area: resolvedArea,
        specialties: resolvedSpecialties,
        scope: payload.scope,
        location: payload.location.trim(),
        latitude: payload.latitude ?? null,
        longitude: payload.longitude ?? null,
        modality: payload.modality,
        experienceLevel: payload.experienceLevel ?? 'Todos os níveis',
        requirements: payload.requirements,
        benefits: payload.benefits,
        interests: payload.interests,
        deadline: payload.deadline,
        publishedAt: payload.publishedAt ?? null,
        lastVerifiedAt: new Date(),
        status:
          payload.verificationStatus === 'Expirada'
            ? 'Expirada'
            : payload.verificationStatus === 'Suspeita ou rejeitada'
              ? 'Suspeita ou rejeitada'
              : payload.verificationStatus,
        verificationStatus: payload.verificationStatus,
        sourceId: payload.sourceId ?? null,
        sourceUrl: safeSourceUrl,
        sourceChannel: payload.sourceChannel,
        contentHash,
        language: detectedLanguage,
        translatedTitlePt: translatedFields?.titlePt ?? null,
        translatedDescriptionPt: translatedFields?.descriptionPt ?? null,
        translatedRequirementsPt: translatedFields?.requirementsPt ?? [],
        translatedBenefitsPt: translatedFields?.benefitsPt ?? [],
        translatedAt: translatedFields ? new Date() : null,
        imageUrl: payload.imageUrl
          ? /^\/(?:api\/submissions\/\d+\/image|images\/[a-zA-Z0-9._-]+)$/.test(payload.imageUrl.trim())
            ? payload.imageUrl.trim()
            : isSafeHttpUrl(payload.imageUrl) || null
          : null,
        imageOrigin: payload.imageOrigin ?? null,
        imageRights: payload.imageRights ?? null,
        featured: Boolean(payload.featured),
      })
      .returning();

    const opp = created[0];
    const displayPt = resolvePortugueseDisplayText({
      title: opp.title,
      description: opp.description,
      translatedTitlePt: opp.translatedTitlePt,
      translatedDescriptionPt: opp.translatedDescriptionPt,
    });

    await db.insert(notifications).values({
      userId: null,
      opportunityId: opp.id,
      title:
        itemType === 'important_info'
          ? `Informação importante: ${opp.category}`
          : `Nova oportunidade: ${opp.category}`,
      message: `${displayPt.title} (${opp.institution}) — ${opp.verificationStatus}.`,
      type: itemType === 'important_info' ? 'important_info' : 'new_opportunity',
      itemType,
    });

    void dispatchPushAlertsForNewItem({
      id: opp.id,
      itemType: opp.itemType,
      title: opp.title,
      description: opp.description,
      language: opp.language,
      translatedTitlePt: opp.translatedTitlePt,
      translatedDescriptionPt: opp.translatedDescriptionPt,
      institution: opp.institution,
      category: opp.category,
      area: opp.area,
      specialties: opp.specialties,
      scope: opp.scope,
      modality: opp.modality,
      imageUrl: opp.imageUrl,
      interests: opp.interests,
      deadline: opp.deadline,
      verificationStatus: opp.verificationStatus,
    });

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: itemType === 'important_info' ? 'CREATE_IMPORTANT_INFO' : 'CREATE_OPPORTUNITY',
      targetType: 'opportunity',
      targetId: String(opp.id),
      details: `Registou "${opp.title}" (${opp.verificationStatus})`,
    });

    invalidateOpportunityCaches();
    return opp;
  } catch (error) {
    console.error('Admin create opportunity failed:', error);
    if (error instanceof Error && error.message.includes('duplicada')) {
      throw error;
    }
    throw new Error('Erro ao registar nova oportunidade.', { cause: error });
  }
}

export async function updateOpportunityAdmin(
  id: number,
  updates: {
    itemType?: string;
    title?: string;
    description?: string;
    institution?: string;
    category?: string;
    area?: string;
    specialties?: string[];
    scope?: string;
    location?: string;
    modality?: string;
    experienceLevel?: string;
    requirements?: string[];
    benefits?: string[];
    deadline?: string;
    sourceUrl?: string;
    status?: string;
    verificationStatus?: string;
    featured?: boolean;
    imageUrl?: string | null;
    imageOrigin?: string | null;
    imageRights?: string | null;
  },
  actor: { uid: string; email: string },
) {
  try {
    const safeUpdates: Record<string, unknown> = { lastVerifiedAt: new Date() };
    if (updates.itemType === 'opportunity' || updates.itemType === 'important_info') {
      safeUpdates.itemType = updates.itemType;
    }
    if (typeof updates.title === 'string' && updates.title.trim()) {
      safeUpdates.title = cleanOpportunityTitle(updates.title);
    }
    if (typeof updates.description === 'string' && updates.description.trim()) {
      safeUpdates.description = cleanOpportunityText(updates.description);
    }
    if (typeof updates.institution === 'string' && updates.institution.trim()) {
      safeUpdates.institution = updates.institution.trim().slice(0, 180);
    }
    if (typeof updates.category === 'string' && updates.category.trim()) {
      safeUpdates.category = updates.category.trim().slice(0, 120);
    }
    if (typeof updates.area === 'string' && updates.area.trim()) {
      safeUpdates.area = normalizeBroadArea(updates.area);
    }
    if (Array.isArray(updates.specialties)) {
      safeUpdates.specialties = Array.from(
        new Set(updates.specialties.map((s) => String(s).trim().slice(0, 80)).filter(Boolean)),
      ).slice(0, 20);
    }
    if (typeof updates.scope === 'string' && ['Angola', 'África', 'Internacional'].includes(updates.scope)) {
      safeUpdates.scope = updates.scope;
    }
    if (typeof updates.location === 'string' && updates.location.trim()) {
      safeUpdates.location = updates.location.trim().slice(0, 160);
    }
    if (typeof updates.modality === 'string' && ['Presencial', 'Online', 'Híbrido'].includes(updates.modality)) {
      safeUpdates.modality = updates.modality;
    }
    if (typeof updates.experienceLevel === 'string' && updates.experienceLevel.trim()) {
      safeUpdates.experienceLevel = updates.experienceLevel.trim().slice(0, 80);
    }
    if (Array.isArray(updates.requirements)) {
      safeUpdates.requirements = updates.requirements.map((r) => String(r).trim().slice(0, 240)).filter(Boolean).slice(0, 25);
    }
    if (Array.isArray(updates.benefits)) {
      safeUpdates.benefits = updates.benefits.map((b) => String(b).trim().slice(0, 240)).filter(Boolean).slice(0, 25);
    }
    if (typeof updates.deadline === 'string' && updates.deadline.trim()) {
      safeUpdates.deadline = updates.deadline.trim().slice(0, 60);
    }
    if (typeof updates.sourceUrl === 'string' && updates.sourceUrl.trim()) {
      const safeUrl = isSafeHttpUrl(updates.sourceUrl);
      if (safeUrl) safeUpdates.sourceUrl = safeUrl;
    }

    const allowedStatuses = new Set([
      'Confirmada',
      'Pendente de verificação',
      'Expirada',
      'Suspeita ou rejeitada',
    ]);
    if (typeof updates.status === 'string' && allowedStatuses.has(updates.status)) {
      safeUpdates.status = updates.status;
    }
    if (
      typeof updates.verificationStatus === 'string' &&
      allowedStatuses.has(updates.verificationStatus)
    ) {
      safeUpdates.verificationStatus = updates.verificationStatus;
    }
    if (typeof updates.featured === 'boolean') {
      safeUpdates.featured = updates.featured;
    }
    if (updates.imageUrl !== undefined) {
      safeUpdates.imageUrl = updates.imageUrl
        ? /^\/(?:api\/submissions\/\d+\/image|images\/[a-zA-Z0-9._-]+)$/.test(updates.imageUrl.trim())
          ? updates.imageUrl.trim()
          : isSafeHttpUrl(updates.imageUrl) || null
        : null;
    }
    if (typeof updates.imageOrigin === 'string') {
      safeUpdates.imageOrigin = updates.imageOrigin.trim().slice(0, 200);
    }
    if (typeof updates.imageRights === 'string') {
      safeUpdates.imageRights = updates.imageRights.trim().slice(0, 200);
    }

    const res = await db
      .update(opportunities)
      .set(safeUpdates)
      .where(eq(opportunities.id, id))
      .returning();

    if (res.length === 0) return null;

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPDATE_OPPORTUNITY',
      targetType: 'opportunity',
      targetId: String(id),
      details: `Atualizou oportunidade #${id}`,
    });

    invalidateOpportunityCaches();
    return res[0];
  } catch (error) {
    console.error('Admin update opportunity failed:', error);
    throw new Error('Erro ao atualizar oportunidade.', { cause: error });
  }
}

export async function deleteOpportunityAdmin(
  id: number,
  actor: { uid: string; email: string },
) {
  try {
    const deleted = await db
      .delete(opportunities)
      .where(eq(opportunities.id, id))
      .returning();

    if (deleted.length > 0) {
      await db.insert(auditLogs).values({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'DELETE_OPPORTUNITY',
        targetType: 'opportunity',
        targetId: String(id),
        details: `Removeu "${deleted[0].title}"`,
      });
      invalidateOpportunityCaches();
    }
    return deleted[0] ?? null;
  } catch (error) {
    console.error('Admin delete opportunity failed:', error);
    throw new Error('Erro ao remover oportunidade.', { cause: error });
  }
}

export async function expireOutdatedOpportunities(actor: { uid: string; email: string }) {
  try {
    const all = await db.select().from(opportunities);
    const todayIso = new Date().toISOString().slice(0, 10);
    let updatedCount = 0;

    for (const opp of all) {
      if (
        /^\d{4}-\d{2}-\d{2}$/.test(opp.deadline) &&
        opp.deadline < todayIso &&
        opp.verificationStatus !== 'Expirada'
      ) {
        await db
          .update(opportunities)
          .set({
            status: 'Expirada',
            verificationStatus: 'Expirada',
            lastVerifiedAt: new Date(),
          })
          .where(eq(opportunities.id, opp.id));
        updatedCount += 1;
      }
    }

    if (updatedCount > 0) {
      await db.insert(auditLogs).values({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'EXPIRE_OUTDATED',
        targetType: 'opportunity',
        targetId: 'batch',
        details: `Marcou ${updatedCount} oportunidade(s) com prazo ultrapassado como Expirada`,
      });
    }

    return { expiredCount: updatedCount };
  } catch (error) {
    console.error('Expire outdated opportunities failed:', error);
    throw new Error('Erro ao verificar prazos expirados.', { cause: error });
  }
}

export async function createSourceAdmin(
  payload: {
    name: string;
    platform: string;
    url: string;
    regionFocus: string;
    credibilityScore: number;
  },
  actor: { uid: string; email: string },
) {
  try {
    const safeUrl = isSafeHttpUrl(payload.url);
    if (!safeUrl) {
      throw new Error('URL da fonte inválido. Utilize apenas endereços públicos HTTP ou HTTPS.');
    }

    const restrictedPlatforms = new Set(['LinkedIn', 'Facebook', 'Instagram', 'X (Twitter)']);
    const isRestricted = restrictedPlatforms.has(payload.platform);
    const isAggregated =
      !isRestricted &&
      (safeUrl.includes('news.google.com') ||
        safeUrl.includes('opportunitiesforafricans') ||
        safeUrl.includes('afterschoolafrica') ||
        safeUrl.includes('opportunitydesk') ||
        safeUrl.includes('scholars4dev'));

    const res = await db
      .insert(sources)
      .values({
        name: payload.name.trim(),
        platform: payload.platform,
        url: safeUrl,
        regionFocus: payload.regionFocus,
        originType: isRestricted
          ? 'restricted_platform'
          : isAggregated
            ? 'indirect_aggregated'
            : 'official_direct',
        supportsAutoCollection: !isRestricted,
        collectionStatus: isRestricted ? 'limited' : 'idle',
        lastError: isRestricted
          ? 'Limitada: requer API oficial/OAuth da plataforma.'
          : '',
        credibilityScore: Math.max(0, Math.min(100, payload.credibilityScore)),
        status: isRestricted ? 'paused' : payload.credibilityScore < 80 ? 'flagged' : 'active',
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'CREATE_SOURCE',
      targetType: 'source',
      targetId: String(res[0].id),
      details: `Adicionou fonte "${res[0].name}" (${res[0].platform})`,
    });

    invalidateReferenceCaches();
    return res[0];
  } catch (error) {
    console.error('Create source failed:', error);
    throw new Error('Erro ao adicionar fonte.', { cause: error });
  }
}

export async function listSourceCollectionRunsAdmin(limit = 50) {
  try {
    return await db
      .select()
      .from(sourceCollectionRuns)
      .orderBy(desc(sourceCollectionRuns.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('List source collection runs failed:', error);
    throw new Error('Erro ao carregar histórico de recolhas.', { cause: error });
  }
}

export async function updateSourceAdmin(
  id: number,
  updates: { status?: string; credibilityScore?: number },
  actor: { uid: string; email: string },
) {
  try {
    const safeUpdates: Record<string, unknown> = { lastCheckedAt: new Date() };
    if (updates.status === 'active' || updates.status === 'paused' || updates.status === 'flagged') {
      safeUpdates.status = updates.status;
    }
    if (typeof updates.credibilityScore === 'number' && Number.isFinite(updates.credibilityScore)) {
      safeUpdates.credibilityScore = Math.max(0, Math.min(100, Math.round(updates.credibilityScore)));
    }

    const res = await db
      .update(sources)
      .set(safeUpdates)
      .where(eq(sources.id, id))
      .returning();

    if (res.length > 0 && actor.uid !== 'system-scheduler') {
      await db.insert(auditLogs).values({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'UPDATE_SOURCE',
        targetType: 'source',
        targetId: String(id),
        details: `Atualizou fonte "${res[0].name}"`,
      });
    }
    invalidateReferenceCaches();
    return res[0] ?? null;
  } catch (error) {
    console.error('Update source failed:', error);
    throw new Error('Erro ao atualizar fonte.', { cause: error });
  }
}

export async function listMediaAssets() {
  try {
    const cached = appCache.get<Array<typeof mediaAssets.$inferSelect>>('media:active');
    if (cached) return cached;
    await ensureSystemInitialized();
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.isActive, true))
      .orderBy(desc(mediaAssets.createdAt));
    return appCache.set('media:active', rows, 300_000);
  } catch (error) {
    console.error('List media assets failed:', error);
    throw new Error('Erro ao carregar imagens registadas.', { cause: error });
  }
}

export async function upsertMediaAssetAdmin(
  payload: {
    slot: 'home_hero' | 'opportunity_cover' | 'institutional_banner';
    opportunityId?: number | null;
    title: string;
    imageUrl: string;
    sourceOrigin: string;
    usageRights: string;
  },
  actor: { uid: string; email: string },
) {
  try {
    const trimmedImg = payload.imageUrl.trim();
    const isLocalAsset = /^\/images\/[a-zA-Z0-9._-]+$/.test(trimmedImg);
    const isSafeRasterDataUri = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(
      trimmedImg,
    );
    const safeUrl =
      isLocalAsset || isSafeRasterDataUri ? trimmedImg : isSafeHttpUrl(trimmedImg);
    if (!safeUrl) {
      throw new Error('Endereço de imagem inválido. Utilize apenas URLs públicas HTTPS/HTTP ou imagens PNG/JPG/WEBP.');
    }

    if (payload.slot === 'home_hero') {
      await db
        .update(mediaAssets)
        .set({ isActive: false })
        .where(eq(mediaAssets.slot, 'home_hero'));
    }

    const inserted = await db
      .insert(mediaAssets)
      .values({
        slot: payload.slot,
        opportunityId: payload.opportunityId ?? null,
        title: payload.title.trim().slice(0, 180),
        imageUrl: safeUrl,
        sourceOrigin: payload.sourceOrigin.trim().slice(0, 200),
        usageRights: payload.usageRights.trim().slice(0, 200),
        uploadedByEmail: actor.email,
        isActive: true,
      })
      .returning();

    if (payload.slot === 'opportunity_cover' && payload.opportunityId) {
      await db
        .update(opportunities)
        .set({
          imageUrl: safeUrl,
          imageOrigin: payload.sourceOrigin.trim().slice(0, 200),
          imageRights: payload.usageRights.trim().slice(0, 200),
        })
        .where(eq(opportunities.id, payload.opportunityId));
    }

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPSERT_MEDIA_ASSET',
      targetType: 'media',
      targetId: String(inserted[0].id),
      details: `Registou imagem "${inserted[0].title}" (${inserted[0].slot}) com origem "${inserted[0].sourceOrigin}"`,
    });

    invalidateReferenceCaches();
    invalidateOpportunityCaches();
    return inserted[0];
  } catch (error) {
    console.error('Upsert media asset failed:', error);
    throw new Error('Erro ao guardar imagem oficial.', { cause: error });
  }
}

export async function deleteMediaAssetAdmin(
  id: number,
  actor: { uid: string; email: string },
) {
  try {
    const existing = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .limit(1);

    if (existing.length === 0) return null;

    if (existing[0].opportunityId) {
      await db
        .update(opportunities)
        .set({ imageUrl: null, imageOrigin: null, imageRights: null })
        .where(eq(opportunities.id, existing[0].opportunityId));
    }

    await db.delete(mediaAssets).where(eq(mediaAssets.id, id));

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'DELETE_MEDIA_ASSET',
      targetType: 'media',
      targetId: String(id),
      details: `Removeu imagem "${existing[0].title}"`,
    });

    invalidateReferenceCaches();
    invalidateOpportunityCaches();
    return existing[0];
  } catch (error) {
    console.error('Delete media asset failed:', error);
    throw new Error('Erro ao remover imagem.', { cause: error });
  }
}

export async function listCategoriesConfig() {
  try {
    const cached = appCache.get<Array<typeof categoriesConfig.$inferSelect>>('categories:all');
    if (cached) return cached;
    await ensureSystemInitialized();
    const rows = await db.select().from(categoriesConfig).orderBy(categoriesConfig.id);
    return appCache.set('categories:all', rows, 300_000);
  } catch (error) {
    console.error('List categories failed:', error);
    throw new Error('Erro ao carregar categorias.', { cause: error });
  }
}

export async function toggleCategoryConfigAdmin(
  id: number,
  isActive: boolean,
  actor: { uid: string; email: string },
) {
  try {
    const res = await db
      .update(categoriesConfig)
      .set({ isActive })
      .where(eq(categoriesConfig.id, id))
      .returning();

    if (res.length > 0) {
      await db.insert(auditLogs).values({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'TOGGLE_CATEGORY',
        targetType: 'category',
        targetId: String(id),
        details: `${isActive ? 'Ativou' : 'Desativou'} "${res[0].name}"`,
      });
    }
    invalidateReferenceCaches();
    return res[0] ?? null;
  } catch (error) {
    console.error('Toggle category failed:', error);
    throw new Error('Erro ao atualizar categoria.', { cause: error });
  }
}

export async function createCategoryConfigAdmin(
  name: string,
  kind: 'opportunity_category' | 'acting_area' | 'specialty',
  actor: { uid: string; email: string },
  parentArea?: string | null,
) {
  try {
    const res = await db
      .insert(categoriesConfig)
      .values({
        name: name.trim(),
        kind,
        parentArea: kind === 'specialty' && parentArea ? parentArea.trim() : null,
        isActive: true,
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'CREATE_CATEGORY',
      targetType: 'category',
      targetId: String(res[0].id),
      details: `Criou "${res[0].name}" (${kind}${parentArea ? ` · ${parentArea}` : ''})`,
    });

    invalidateReferenceCaches();
    return res[0];
  } catch (error) {
    console.error('Create category failed:', error);
    throw new Error('Erro ao criar categoria.', { cause: error });
  }
}

export async function listSystemSettings() {
  try {
    await ensureSystemInitialized();
    return await db.select().from(systemSettings);
  } catch (error) {
    console.error('List settings failed:', error);
    throw new Error('Erro ao carregar configurações.', { cause: error });
  }
}

export async function updateSystemSettingAdmin(
  key: string,
  value: string,
  actor: { uid: string; email: string },
) {
  try {
    const res = await db
      .insert(systemSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value, updatedAt: new Date() },
      })
      .returning();

    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPDATE_SETTING',
      targetType: 'setting',
      targetId: key,
      details: `Definiu ${key} = ${value}`,
    });

    return res[0];
  } catch (error) {
    console.error('Update setting failed:', error);
    throw new Error('Erro ao atualizar configuração.', { cause: error });
  }
}

export async function listUsersAdmin() {
  try {
    const rows = await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);
    return rows.map(sanitizeUserRecord);
  } catch (error) {
    console.error('List users failed:', error);
    throw new Error('Erro ao carregar utilizadores.', { cause: error });
  }
}

export async function updateUserRoleAdmin(
  id: number,
  role: 'student' | 'admin',
  actor: { uid: string; email: string },
) {
  try {
    const target = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (target.length === 0) return null;

    if (target[0].uid === actor.uid) {
      throw new Error('Não é permitido alterar a própria função administrativa.');
    }
    if (
      target[0].email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase() &&
      role !== 'admin'
    ) {
      throw new Error('A conta principal de administração não pode ser despromovida.');
    }

    const res = await db
      .update(users)
      .set({
        role,
        // Revoke security clearance automatically when demoted to student
        ...(role !== 'admin' ? { securityAccess: false } : {}),
      })
      .where(eq(users.id, id))
      .returning();

    if (res.length > 0) {
      await db.insert(auditLogs).values({
        actorUid: actor.uid,
        actorEmail: actor.email,
        action: 'UPDATE_USER_ROLE',
        targetType: 'user',
        targetId: String(id),
        details: `Alterou função de ${res[0].email} para ${role}`,
      });
    }
    return res[0] ? sanitizeUserRecord(res[0]) : null;
  } catch (error) {
    console.error('Update user role failed:', error);
    if (error instanceof Error && error.message.includes('Não é permitido')) {
      throw error;
    }
    if (error instanceof Error && error.message.includes('despromovida')) {
      throw error;
    }
    throw new Error('Erro ao atualizar função do utilizador.', { cause: error });
  }
}

export async function updateUserSecurityAccessAdmin(
  id: number,
  securityAccess: boolean,
  actor: { uid: string; email: string },
) {
  const target = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (target.length === 0) return null;

  if (target[0].role !== 'admin') {
    throw new Error('Apenas utilizadores com função de administrador podem receber acesso à área SEGURANÇA.');
  }
  if (target[0].uid === actor.uid) {
    throw new Error('Não é permitido alterar a sua própria permissão de segurança.');
  }
  if (
    target[0].email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase() &&
    !securityAccess
  ) {
    throw new Error('A permissão de segurança da conta principal não pode ser revogada.');
  }

  const res = await db
    .update(users)
    .set({ securityAccess })
    .where(eq(users.id, id))
    .returning();

  if (res.length > 0) {
    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: securityAccess ? 'GRANT_SECURITY_ACCESS' : 'REVOKE_SECURITY_ACCESS',
      targetType: 'user',
      targetId: String(id),
      details: `${securityAccess ? 'Concedeu' : 'Revogou'} acesso exclusivo à área SEGURANÇA para ${res[0].email}`,
    });
  }

  return res[0] ? sanitizeUserRecord(res[0]) : null;
}

export async function getAdminUserDetails(userId: number) {
  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (userRows.length === 0) return null;

  const targetUser = userRows[0];
  const now = new Date();

  const [
    savedCountRes,
    submissionsCountRes,
    sharesCountRes,
    reportsCountRes,
    feedbackCountRes,
    partnershipsCountRes,
    notifCountRes,
    unreadNotifCountRes,
    chatCountRes,
    liveMsgCountRes,
    sessionsCountRes,
    pushDevicesCountRes,
    savedList,
    submissionsList,
    sharesList,
    reportsList,
    feedbackList,
    partnershipsList,
    auditList,
  ] = await Promise.all([
    db.select({ total: count() }).from(savedOpportunities).where(eq(savedOpportunities.userId, userId)),
    db.select({ total: count() }).from(opportunitySubmissions).where(eq(opportunitySubmissions.userId, userId)),
    db.select({ total: count() }).from(shareIngestLogs).where(eq(shareIngestLogs.userId, userId)),
    db.select({ total: count() }).from(opportunityReports).where(eq(opportunityReports.userId, userId)),
    db.select({ total: count() }).from(userOpportunityFeedback).where(eq(userOpportunityFeedback.userId, userId)),
    db.select({ total: count() }).from(partnershipProposals).where(eq(partnershipProposals.userId, userId)),
    db.select({ total: count() }).from(notifications).where(eq(notifications.userId, userId)),
    db
      .select({ total: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false))),
    db.select({ total: count() }).from(chatMessages).where(eq(chatMessages.senderId, userId)),
    db.select({ total: count() }).from(liveSessionMessages).where(eq(liveSessionMessages.userId, userId)),
    db
      .select({ total: count() })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.userId, userId),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, now),
        ),
      ),
    db
      .select({ total: count() })
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.isActive, true))),
    db
      .select({
        id: opportunities.id,
        title: opportunities.title,
        institution: opportunities.institution,
        category: opportunities.category,
        scope: opportunities.scope,
        itemType: opportunities.itemType,
        savedAt: savedOpportunities.createdAt,
      })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(savedOpportunities.opportunityId, opportunities.id))
      .where(eq(savedOpportunities.userId, userId))
      .orderBy(desc(savedOpportunities.createdAt))
      .limit(25),
    db
      .select({
        id: opportunitySubmissions.id,
        title: opportunitySubmissions.title,
        institution: opportunitySubmissions.institution,
        category: opportunitySubmissions.category,
        itemType: opportunitySubmissions.itemType,
        status: opportunitySubmissions.status,
        officialUrl: opportunitySubmissions.officialUrl,
        createdAt: opportunitySubmissions.createdAt,
      })
      .from(opportunitySubmissions)
      .where(eq(opportunitySubmissions.userId, userId))
      .orderBy(desc(opportunitySubmissions.createdAt))
      .limit(25),
    db
      .select({
        id: shareIngestLogs.id,
        sourceChannel: shareIngestLogs.sourceChannel,
        sharedTitle: shareIngestLogs.sharedTitle,
        sharedUrl: shareIngestLogs.sharedUrl,
        status: shareIngestLogs.status,
        submissionId: shareIngestLogs.submissionId,
        createdAt: shareIngestLogs.createdAt,
      })
      .from(shareIngestLogs)
      .where(eq(shareIngestLogs.userId, userId))
      .orderBy(desc(shareIngestLogs.createdAt))
      .limit(25),
    db
      .select({
        id: opportunityReports.id,
        opportunityId: opportunityReports.opportunityId,
        opportunityTitle: opportunities.title,
        reason: opportunityReports.reason,
        details: opportunityReports.details,
        status: opportunityReports.status,
        createdAt: opportunityReports.createdAt,
      })
      .from(opportunityReports)
      .innerJoin(opportunities, eq(opportunityReports.opportunityId, opportunities.id))
      .where(eq(opportunityReports.userId, userId))
      .orderBy(desc(opportunityReports.createdAt))
      .limit(20),
    db
      .select({
        id: userOpportunityFeedback.id,
        feedbackType: userOpportunityFeedback.feedbackType,
        opportunityId: userOpportunityFeedback.opportunityId,
        opportunityTitle: opportunities.title,
        sourceLabel: userOpportunityFeedback.sourceLabel,
        createdAt: userOpportunityFeedback.createdAt,
      })
      .from(userOpportunityFeedback)
      .leftJoin(opportunities, eq(userOpportunityFeedback.opportunityId, opportunities.id))
      .where(eq(userOpportunityFeedback.userId, userId))
      .orderBy(desc(userOpportunityFeedback.createdAt))
      .limit(20),
    db
      .select({
        id: partnershipProposals.id,
        organizationName: partnershipProposals.organizationName,
        partnershipType: partnershipProposals.partnershipType,
        status: partnershipProposals.status,
        createdAt: partnershipProposals.createdAt,
      })
      .from(partnershipProposals)
      .where(eq(partnershipProposals.userId, userId))
      .orderBy(desc(partnershipProposals.createdAt))
      .limit(15),
    db
      .select()
      .from(auditLogs)
      .where(
        or(
          eq(auditLogs.actorUid, targetUser.uid),
          and(eq(auditLogs.targetType, 'user'), eq(auditLogs.targetId, String(userId))),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(30),
  ]);

  const safeUser = sanitizeUserRecord(targetUser);
  // Also redact internal-only storage path names from admin overview response
  const { storedAvatarName: _san, ...permittedUser } = safeUser;

  return {
    user: {
      ...permittedUser,
      // Respect user privacy choice for qualification details when listing permitted data
      qualifications: permittedUser.privacyShareQualifications ? permittedUser.qualifications : [],
    },
    metrics: {
      savedCount: savedCountRes[0]?.total ?? 0,
      submissionsCount: submissionsCountRes[0]?.total ?? 0,
      sharesCount: sharesCountRes[0]?.total ?? 0,
      reportsCount: reportsCountRes[0]?.total ?? 0,
      feedbackCount: feedbackCountRes[0]?.total ?? 0,
      partnershipsCount: partnershipsCountRes[0]?.total ?? 0,
      notificationsCount: notifCountRes[0]?.total ?? 0,
      unreadNotificationsCount: unreadNotifCountRes[0]?.total ?? 0,
      chatMessagesCount: chatCountRes[0]?.total ?? 0,
      liveMessagesCount: liveMsgCountRes[0]?.total ?? 0,
      activeSessionsCount: sessionsCountRes[0]?.total ?? 0,
      pushDevicesCount: pushDevicesCountRes[0]?.total ?? 0,
    },
    savedOpportunities: savedList.map((row) => ({
      ...row,
      savedAt: row.savedAt.toISOString(),
    })),
    submissions: submissionsList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    shares: sharesList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    reports: reportsList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    feedback: feedbackList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    partnerships: partnershipsList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    auditLogs: auditList.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

export async function recordSecurityAuditLog(
  actor: { uid: string; email: string },
  action: string,
  targetType: string,
  targetId: string,
  details: string,
) {
  try {
    await db.insert(auditLogs).values({
      actorUid: actor.uid.slice(0, 120),
      actorEmail: actor.email.slice(0, 200),
      action: action.slice(0, 80),
      targetType: targetType.slice(0, 60),
      targetId: targetId.slice(0, 80),
      details: details.slice(0, 400),
    });
  } catch (err) {
    console.error('Security audit log insert failed:', err);
  }
}

export async function listUserDocuments(userId: number) {
  return db
    .select()
    .from(userDocuments)
    .where(eq(userDocuments.userId, userId))
    .orderBy(desc(userDocuments.createdAt));
}

export async function createUserDocument(payload: {
  userId: number;
  title: string;
  docType: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}) {
  const res = await db.insert(userDocuments).values(payload).returning();
  return res[0];
}

export async function getUserDocumentById(docId: number) {
  const rows = await db
    .select()
    .from(userDocuments)
    .where(eq(userDocuments.id, docId))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteUserDocument(docId: number, userId: number) {
  const res = await db
    .delete(userDocuments)
    .where(and(eq(userDocuments.id, docId), eq(userDocuments.userId, userId)))
    .returning();
  return res[0] ?? null;
}

export async function saveOpportunityTranslation(
  id: number,
  translated: {
    titlePt: string;
    descriptionPt: string;
    requirementsPt: string[];
    benefitsPt: string[];
  },
) {
  const res = await db
    .update(opportunities)
    .set({
      translatedTitlePt: translated.titlePt,
      translatedDescriptionPt: translated.descriptionPt,
      translatedRequirementsPt: translated.requirementsPt,
      translatedBenefitsPt: translated.benefitsPt,
      translatedAt: new Date(),
    })
    .where(eq(opportunities.id, id))
    .returning();
  invalidateOpportunityCaches();
  return res[0] ?? null;
}

let isBackfillingTranslations = false;

export async function backfillUntranslatedOpportunities(batchSize = 5): Promise<number> {
  if (isBackfillingTranslations || !process.env['GEMINI_API_KEY']) {
    return 0;
  }
  isBackfillingTranslations = true;
  let translatedCount = 0;
  try {
    const candidates = await db
      .select()
      .from(opportunities)
      .where(
        and(
          isNull(opportunities.translatedTitlePt),
          ne(opportunities.language, 'pt'),
          ne(opportunities.verificationStatus, 'Suspeita ou rejeitada'),
        ),
      )
      .orderBy(desc(opportunities.createdAt))
      .limit(Math.max(1, Math.min(batchSize, 12)));

    for (const item of candidates) {
      if (isDeadlineExpired(item.deadline, item.verificationStatus)) continue;
      try {
        const translated = await translateOpportunityToPortuguese({
          title: item.title,
          description: item.description,
          requirements: item.requirements ?? [],
          benefits: item.benefits ?? [],
        });
        await saveOpportunityTranslation(item.id, translated);
        await db
          .update(notifications)
          .set({
            message: `${translated.titlePt} (${item.institution}) — ${item.verificationStatus}.`,
          })
          .where(
            and(
              eq(notifications.opportunityId, item.id),
              or(eq(notifications.type, 'new_opportunity'), eq(notifications.type, 'important_info')),
            ),
          );
        translatedCount += 1;
        // Polite delay to avoid spiking rate limits
        await new Promise((resolve) => setTimeout(resolve, 650));
      } catch (err) {
        console.warn(
          `Background translation deferred for opportunity #${item.id}:`,
          err instanceof Error ? err.message : err,
        );
        // Stop current batch on quota/rate errors so next cycle retries cleanly
        break;
      }
    }
    return translatedCount;
  } catch (err) {
    console.error('Backfill untranslated opportunities failed:', err);
    return translatedCount;
  } finally {
    isBackfillingTranslations = false;
  }
}

export async function recordUserFeedback(
  userId: number,
  payload: {
    opportunityId?: number | null;
    sourceId?: number | null;
    sourceLabel?: string;
    feedbackType: 'not_interested' | 'hide_source';
  },
) {
  const existing = await db
    .select()
    .from(userOpportunityFeedback)
    .where(
      and(
        eq(userOpportunityFeedback.userId, userId),
        eq(userOpportunityFeedback.feedbackType, payload.feedbackType),
        payload.feedbackType === 'not_interested' && payload.opportunityId
          ? eq(userOpportunityFeedback.opportunityId, payload.opportunityId)
          : payload.sourceId
            ? eq(userOpportunityFeedback.sourceId, payload.sourceId)
            : eq(userOpportunityFeedback.sourceLabel, payload.sourceLabel || ''),
      ),
    )
    .limit(1);

  if (existing.length > 0) return existing[0];

  const inserted = await db
    .insert(userOpportunityFeedback)
    .values({
      userId,
      opportunityId: payload.opportunityId ?? null,
      sourceId: payload.sourceId ?? null,
      sourceLabel: (payload.sourceLabel || '').trim().slice(0, 160),
      feedbackType: payload.feedbackType,
    })
    .returning();
  return inserted[0];
}

export async function getUserFeedbackFilters(userId: number) {
  const rows = await db
    .select()
    .from(userOpportunityFeedback)
    .where(eq(userOpportunityFeedback.userId, userId))
    .orderBy(desc(userOpportunityFeedback.createdAt));

  const hiddenOpportunityIds = rows
    .filter((r) => r.feedbackType === 'not_interested' && r.opportunityId)
    .map((r) => r.opportunityId!);

  const hiddenSourceEntries = rows.filter((r) => r.feedbackType === 'hide_source');
  const hiddenSourceIds = hiddenSourceEntries
    .filter((r) => r.sourceId !== null)
    .map((r) => r.sourceId!);
  const hiddenSourceLabels = hiddenSourceEntries
    .map((r) => r.sourceLabel.trim().toLowerCase())
    .filter(Boolean);

  return {
    hiddenOpportunityIds,
    hiddenSourceIds,
    hiddenSourceLabels,
    hiddenSourcesDetailed: hiddenSourceEntries.map((r) => ({
      id: r.id,
      sourceId: r.sourceId,
      sourceLabel: r.sourceLabel || 'Fonte oculta',
      createdAt: r.createdAt,
    })),
  };
}

export async function removeHiddenSourceFeedback(userId: number, feedbackId: number) {
  const deleted = await db
    .delete(userOpportunityFeedback)
    .where(
      and(
        eq(userOpportunityFeedback.id, feedbackId),
        eq(userOpportunityFeedback.userId, userId),
        eq(userOpportunityFeedback.feedbackType, 'hide_source'),
      ),
    )
    .returning();
  return deleted[0] ?? null;
}

export async function createOpportunityReport(
  opportunityId: number,
  userId: number,
  reason: string,
  details: string,
) {
  const inserted = await db
    .insert(opportunityReports)
    .values({
      opportunityId,
      userId,
      reason: reason.trim().slice(0, 120),
      details: details.trim().slice(0, 600),
      status: 'Pendente',
    })
    .returning();
  return inserted[0];
}

export async function listOpportunityReportsAdmin() {
  const rows = await db
    .select({
      id: opportunityReports.id,
      opportunityId: opportunityReports.opportunityId,
      reason: opportunityReports.reason,
      details: opportunityReports.details,
      status: opportunityReports.status,
      reviewedByEmail: opportunityReports.reviewedByEmail,
      reviewedAt: opportunityReports.reviewedAt,
      createdAt: opportunityReports.createdAt,
      opportunityTitle: opportunities.title,
      opportunityInstitution: opportunities.institution,
      reporterEmail: users.email,
    })
    .from(opportunityReports)
    .innerJoin(opportunities, eq(opportunityReports.opportunityId, opportunities.id))
    .innerJoin(users, eq(opportunityReports.userId, users.id))
    .orderBy(desc(opportunityReports.createdAt))
    .limit(100);
  return rows;
}

export async function updateOpportunityReportStatusAdmin(
  reportId: number,
  status: 'Pendente' | 'Em análise' | 'Resolvida' | 'Rejeitada',
  actor: { uid: string; email: string },
) {
  const updated = await db
    .update(opportunityReports)
    .set({
      status,
      reviewedByEmail: actor.email,
      reviewedAt: new Date(),
    })
    .where(eq(opportunityReports.id, reportId))
    .returning();

  if (updated.length > 0) {
    await db.insert(auditLogs).values({
      actorUid: actor.uid,
      actorEmail: actor.email,
      action: 'UPDATE_OPPORTUNITY_REPORT',
      targetType: 'opportunity_report',
      targetId: String(reportId),
      details: `Atualizou denúncia #${reportId} para estado: ${status}`,
    });
  }
  return updated[0] ?? null;
}

export async function listAuditLogsAdmin() {
  try {
    return await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(60);
  } catch (error) {
    console.error('List audit logs failed:', error);
    throw new Error('Erro ao carregar registos de auditoria.', { cause: error });
  }
}

export async function getAdminOverview() {
  try {
    await ensureSystemInitialized();
    const [oppRows, sourceRows, userRows, logRows, mediaRows, reportRows] = await Promise.all([
      db.select().from(opportunities),
      db.select().from(sources),
      db.select({ total: count() }).from(users),
      db.select({ total: count() }).from(auditLogs),
      db.select({ total: count() }).from(mediaAssets),
      db
        .select({ total: count() })
        .from(opportunityReports)
        .where(eq(opportunityReports.status, 'Pendente')),
    ]);

    return {
      totalOpportunities: oppRows.length,
      confirmedOpportunities: oppRows.filter((o) => o.verificationStatus === 'Confirmada')
        .length,
      pendingOpportunities: oppRows.filter(
        (o) => o.verificationStatus === 'Pendente de verificação',
      ).length,
      suspiciousOrExpired: oppRows.filter(
        (o) =>
          o.verificationStatus === 'Suspeita ou rejeitada' ||
          o.verificationStatus === 'Expirada' ||
          o.status === 'Expirada',
      ).length,
      importantInfoCount: oppRows.filter((o) => o.itemType === 'important_info').length,
      pendingReports: reportRows[0]?.total ?? 0,
      totalSources: sourceRows.length,
      activeSources: sourceRows.filter((s) => s.status === 'active').length,
      totalUsers: userRows[0]?.total ?? 0,
      totalAuditLogs: logRows[0]?.total ?? 0,
      totalMediaAssets: mediaRows[0]?.total ?? 0,
    };
  } catch (error) {
    console.error('Get admin overview failed:', error);
    throw new Error('Erro ao carregar métricas administrativas.', { cause: error });
  }
}

