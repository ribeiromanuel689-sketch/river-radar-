import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as webpush from 'web-push';
import { and, count, desc, eq, isNull, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  liveSessionReminders,
  liveSessions,
  notifications,
  pushDeliveryLogs,
  pushSubscriptions,
  users,
  type UserNotificationPreferences,
} from '../db/schema.ts';
import {
  BROAD_TRAINING_AREAS,
  findTaxonomySpecialty,
  findTaxonomySubarea,
  inferAreaAndSpecialtiesFromText,
  normalizeBroadArea,
} from '../shared/constants.ts';
import { isDeadlineExpired } from './recommendation.ts';
import {
  isPortugueseText,
  resolvePortugueseDisplayText,
  translateNotificationTextToPortuguese,
} from './translator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '../..');
const VAPID_KEY_FILE = path.resolve(WORKSPACE_ROOT, 'private_vapid_keys.json');

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

let cachedVapid: VapidKeyPair | null = null;

function isValidVapidKeyPair(pub: string | undefined, priv: string | undefined): boolean {
  if (!pub || !priv) return false;
  try {
    const pubBytes = Buffer.from(pub.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const privBytes = Buffer.from(priv.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    return pubBytes.length === 65 && privBytes.length === 32;
  } catch {
    return false;
  }
}

function ensureVapidConfigured(): VapidKeyPair {
  if (cachedVapid) return cachedVapid;

  let candidate: VapidKeyPair | null = null;
  const envPub = process.env['VAPID_PUBLIC_KEY']?.trim();
  const envPriv = process.env['VAPID_PRIVATE_KEY']?.trim();

  if (isValidVapidKeyPair(envPub, envPriv)) {
    candidate = { publicKey: envPub!, privateKey: envPriv! };
  } else if (envPub || envPriv) {
    console.warn(
      'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY inválidas no ambiente (não são chaves P-256 Web Push válidas); a usar chave local persistida.',
    );
  }

  if (!candidate && fs.existsSync(VAPID_KEY_FILE)) {
    try {
      const raw = fs.readFileSync(VAPID_KEY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<VapidKeyPair>;
      if (isValidVapidKeyPair(parsed.publicKey, parsed.privateKey)) {
        candidate = { publicKey: parsed.publicKey!, privateKey: parsed.privateKey! };
      }
    } catch {
      // Regenerate valid keypair below
    }
  }

  if (!candidate) {
    const generated = webpush.generateVAPIDKeys();
    candidate = { publicKey: generated.publicKey, privateKey: generated.privateKey };
    fs.writeFileSync(VAPID_KEY_FILE, JSON.stringify(candidate, null, 2), { mode: 0o600 });
  }

  webpush.setVapidDetails(
    'mailto:ribeiromanuel689@gmail.com',
    candidate.publicKey,
    candidate.privateKey,
  );

  cachedVapid = candidate;
  return cachedVapid;
}

export function getPublicVapidKey(): string {
  return ensureVapidConfigured().publicKey;
}

export function isVapidConfigured(): boolean {
  try {
    const pair = ensureVapidConfigured();
    return Boolean(pair.publicKey && pair.privateKey);
  } catch {
    return false;
  }
}

export async function registerPushSubscription(
  userId: number,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent: string,
) {
  const endpoint = sub.endpoint.trim();
  if (!endpoint.startsWith('https://')) {
    throw new Error('Endpoint Push inválido.');
  }
  const res = await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      userAgent: userAgent.slice(0, 200),
      isActive: true,
      lastUsedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: userAgent.slice(0, 200),
        isActive: true,
        lastUsedAt: new Date(),
      },
    })
    .returning();
  return res[0];
}

export async function unregisterPushSubscription(userId: number, endpoint: string) {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export interface PushSendResult {
  status: 'sent' | 'expired' | 'failed' | 'skipped';
  httpStatus: number | null;
  errorMessage: string;
}

async function logPushDelivery(entry: {
  userId: number | null;
  subscriptionId: number | null;
  opportunityId: number | null;
  title: string;
  status: string;
  httpStatus: number | null;
  errorMessage: string;
}) {
  try {
    await db.insert(pushDeliveryLogs).values({
      userId: entry.userId,
      subscriptionId: entry.subscriptionId,
      opportunityId: entry.opportunityId,
      title: entry.title.slice(0, 200),
      status: entry.status,
      httpStatus: entry.httpStatus,
      errorMessage: entry.errorMessage.slice(0, 300),
    });
  } catch (err) {
    console.error('Failed to persist push delivery log:', err);
  }
}

export async function sendPushNotificationPayload(
  subscription: { id: number; userId?: number | null; endpoint: string; p256dh: string; auth: string },
  payload: {
    title: string;
    body: string;
    url: string;
    tag?: string;
    image?: string | null;
    institution?: string;
    category?: string;
    opportunityId?: number | null;
  },
): Promise<PushSendResult> {
  // Duplicate delivery guard per (subscription, opportunity)
  if (payload.opportunityId) {
    const alreadySent = await db
      .select({ id: pushDeliveryLogs.id })
      .from(pushDeliveryLogs)
      .where(
        and(
          eq(pushDeliveryLogs.subscriptionId, subscription.id),
          eq(pushDeliveryLogs.opportunityId, payload.opportunityId),
          eq(pushDeliveryLogs.status, 'sent'),
        ),
      )
      .limit(1);
    if (alreadySent.length > 0) {
      return {
        status: 'skipped',
        httpStatus: null,
        errorMessage: 'Notificação já entregue anteriormente para este dispositivo.',
      };
    }
  }

  try {
    ensureVapidConfigured();
    const response = await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url,
        tag: payload.tag || 'river-radar-alert',
        image: payload.image ?? null,
        institution: payload.institution ?? '',
        category: payload.category ?? '',
        opportunityId: payload.opportunityId ?? null,
        icon: '/pwa-192x192.png',
        badge: '/notification-badge.png',
      }),
      { TTL: 60 * 60 * 12 },
    );

    const httpStatus = response?.statusCode ?? 201;
    await db
      .update(pushSubscriptions)
      .set({ lastUsedAt: new Date() })
      .where(eq(pushSubscriptions.id, subscription.id));

    await logPushDelivery({
      userId: subscription.userId ?? null,
      subscriptionId: subscription.id,
      opportunityId: payload.opportunityId ?? null,
      title: payload.title,
      status: 'sent',
      httpStatus,
      errorMessage: '',
    });

    return { status: 'sent', httpStatus, errorMessage: '' };
  } catch (err: unknown) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    const message =
      err instanceof Error ? err.message : 'Falha de comunicação com o serviço Push do navegador.';

    if (statusCode === 404 || statusCode === 410) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
      await logPushDelivery({
        userId: subscription.userId ?? null,
        subscriptionId: null,
        opportunityId: payload.opportunityId ?? null,
        title: payload.title,
        status: 'expired',
        httpStatus: statusCode,
        errorMessage: 'Subscrição expirada ou revogada pelo navegador (HTTP 404/410).',
      });
      return {
        status: 'expired',
        httpStatus: statusCode,
        errorMessage: 'Subscrição expirada ou revogada pelo navegador.',
      };
    }

    await logPushDelivery({
      userId: subscription.userId ?? null,
      subscriptionId: subscription.id,
      opportunityId: payload.opportunityId ?? null,
      title: payload.title,
      status: 'failed',
      httpStatus: statusCode || null,
      errorMessage: message,
    });
    return { status: 'failed', httpStatus: statusCode || null, errorMessage: message };
  }
}

const CATEGORY_KEYWORD_MAP: Record<string, RegExp> = {
  Bolsas: /\b(bolsa|scholarship|fellowship|mérito|inagbe)\b/i,
  'Bolsas de estudo': /\b(bolsa|scholarship|fellowship|mérito|inagbe)\b/i,
  Estágios: /\b(estágio|intern|internship|trainee|curricular)\b/i,
  'Estágios curriculares': /\b(estágio|curricular|intern|internship)\b/i,
  'Estágios profissionais': /\b(estágio|profissional|trainee|intern|internship)\b/i,
  Empregos: /\b(emprego|vaga|job|recrutamento|júnior)\b/i,
  'Empregos & Trainees': /\b(emprego|vaga|job|recrutamento|júnior|trainee)\b/i,
  Concursos: /\b(concurso|hackathon|desafio|competição|challenge|prémio)\b/i,
  'Concursos & Prémios': /\b(concurso|prémio|award|competição|desafio)\b/i,
  'Hackathons & Desafios': /\b(hackathon|challenge|desafio|competição|code)\b/i,
  Eventos: /\b(evento|conferência|palestra|workshop|meetup|summit|tertúlia)\b/i,
  'Conferências & Palestras': /\b(conferência|palestra|summit|symposium|seminário|talk)\b/i,
  'Workshops & Seminários': /\b(workshop|seminário|oficina|sessão prática)\b/i,
  'Meetups & Networking': /\b(meetup|networking|tertúlia|comunidade|devfest)\b/i,
  Atividades: /\b(atividade|actividade|voluntariado|aprendizagem|bootcamp)\b/i,
  'Voluntariado & Programas Juvenis': /\b(voluntariado|juvenil|jovem|liderança|youth)\b/i,
  Formações: /\b(formação|curso|academia|training|certificação)\b/i,
  'Formações & Cursos': /\b(formação|curso|academia|training|online course)\b/i,
  'Bootcamps intensivos': /\b(bootcamp|intensiv|imersão|academia)\b/i,
  'Empreendedorismo & Incubação': /\b(empreendedor|startup|incubação|aceleradora|negócio)\b/i,
  'Investigação & Mobilidade Académica': /\b(investigação|research|mobilidade|intercâmbio|fellowship|phd|mestrado)\b/i,
  'Certificações Técnicas': /\b(certificação|certificado|cisco|aws|azure|google cloud|oracle|microsoft)\b/i,
};

export interface NotifiableItemCandidate {
  id: number;
  itemType: string;
  category: string;
  area?: string;
  specialties?: string[];
  scope: string;
  modality: string;
  title: string;
  description: string;
  institution: string;
  interests?: string[];
  deadline?: string;
  verificationStatus?: string;
}

export interface NotificationPrefUserInput {
  notifyPush?: boolean;
  onboardingCompleted?: boolean;
  primaryArea?: string;
  specialty?: string;
  areasOfInterest?: string[];
  specialties?: string[];
  preferredCategories?: string[];
  interests?: string[];
  notificationPreferences?: UserNotificationPreferences | null;
}

/**
 * Returns notification taxonomy priority:
 * 3 = Especialidade/Ofício exato
 * 2 = Subárea (explícita ou derivada das especialidades escolhidas)
 * 1 = Grande Área
 * 0 = Sem correspondência
 */
export function getNotificationMatchPriority(
  userRow: NotificationPrefUserInput,
  item: NotifiableItemCandidate,
): 0 | 1 | 2 | 3 {
  const prefs = userRow.notificationPreferences;
  const prefAreas = Array.isArray(prefs?.areas) ? prefs.areas : [];
  const prefSubareas = Array.isArray(prefs?.subareas) ? prefs.subareas : [];
  const prefSpecialties = Array.isArray(prefs?.specialties) ? prefs.specialties : [];

  const userAreas = Array.from(
    new Set(
      (prefAreas.length > 0
        ? prefAreas
        : [...(userRow.areasOfInterest ?? []), ...(userRow.primaryArea ? [userRow.primaryArea] : [])]
      )
        .filter(Boolean)
        .map((a) => normalizeBroadArea(a))
        .filter((a) => (BROAD_TRAINING_AREAS as readonly string[]).includes(a)),
    ),
  );

  const userSpecialties = Array.from(
    new Set(
      (prefSpecialties.length > 0
        ? prefSpecialties
        : [...(userRow.specialties ?? []), userRow.specialty ?? '', ...(userRow.interests ?? [])]
      )
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );

  if (userAreas.length === 0 && prefSubareas.length === 0 && userSpecialties.length === 0) {
    return 1;
  }

  const inferred =
    item.area && (BROAD_TRAINING_AREAS as readonly string[]).includes(item.area)
      ? { area: item.area, specialties: item.specialties ?? [] }
      : inferAreaAndSpecialtiesFromText(
          item.title,
          item.description,
          item.category,
          item.interests ?? [],
        );

  const itemSpecsAll = [...(item.specialties ?? []), ...inferred.specialties, ...(item.interests ?? [])]
    .map((s) => s.trim())
    .filter(Boolean);
  const itemText = `${item.title} ${item.description} ${item.category} ${inferred.area} ${itemSpecsAll.join(' ')}`.toLowerCase();

  const itemCanonicalSpecIds = new Set(
    itemSpecsAll.map((s) => findTaxonomySpecialty(s)?.id).filter((id): id is string => Boolean(id)),
  );
  const itemSubareaIds = new Set(
    itemSpecsAll
      .map((s) => findTaxonomySpecialty(s)?.subareaId)
      .filter((id): id is string => Boolean(id)),
  );

  // Priority 3: Especialidade / Ofício exato
  const matchesSpecialty = userSpecialties.some((spec) => {
    const lower = spec.toLowerCase();
    const specTax = findTaxonomySpecialty(spec);
    return (
      itemSpecsAll.some((s) => s.toLowerCase() === lower) ||
      (specTax ? itemCanonicalSpecIds.has(specTax.id) : false) ||
      itemText.includes(lower) ||
      (specTax ? itemText.includes(specTax.label.toLowerCase()) : false)
    );
  });
  if (matchesSpecialty) return 3;

  // Priority 2: Subárea (explicit or derived from selected specialties)
  const userSubareaIds = new Set<string>();
  for (const subLabel of prefSubareas) {
    const subTax = findTaxonomySubarea(subLabel);
    if (subTax) userSubareaIds.add(subTax.id);
  }
  for (const spec of userSpecialties) {
    const specTax = findTaxonomySpecialty(spec);
    if (specTax) userSubareaIds.add(specTax.subareaId);
  }
  const matchesSubarea =
    Array.from(userSubareaIds).some((id) => itemSubareaIds.has(id)) ||
    prefSubareas.some((lbl) => itemText.includes(lbl.toLowerCase()));
  if (matchesSubarea) return 2;

  // Priority 1: Grande Área
  const matchesArea = userAreas.some((area) => area.toLowerCase() === inferred.area.toLowerCase());
  if (matchesArea) return 1;

  return 0;
}

export function doesItemMatchUserNotificationPrefs(
  userRow: NotificationPrefUserInput,
  item: NotifiableItemCandidate,
  channel: 'push' | 'in_app' = 'push',
): boolean {
  if (isDeadlineExpired(item.deadline, item.verificationStatus)) {
    return false;
  }

  const prefs = userRow.notificationPreferences;
  const effective = {
    inAppEnabled: prefs?.inAppEnabled ?? true,
    opportunities: prefs?.opportunities ?? true,
    importantInfo: prefs?.importantInfo ?? true,
    deadlines: prefs?.deadlines ?? true,
    frequency: prefs?.frequency ?? 'imediata',
    categories: Array.isArray(prefs?.categories) ? prefs.categories : [],
    areas: Array.isArray(prefs?.areas) ? prefs.areas : [],
    subareas: Array.isArray(prefs?.subareas) ? prefs.subareas : [],
    specialties: Array.isArray(prefs?.specialties) ? prefs.specialties : [],
    scopes: Array.isArray(prefs?.scopes) ? prefs.scopes : [],
    modalities: Array.isArray(prefs?.modalities) ? prefs.modalities : [],
  };

  if (channel === 'push' && userRow.notifyPush === false) {
    return false;
  }
  if (channel === 'in_app' && effective.inAppEnabled === false) {
    return false;
  }
  // For digest frequencies ('diaria' / 'semanal'), do not fire immediate individual push notifications
  if (channel === 'push' && effective.frequency !== 'imediata') {
    return false;
  }

  if (item.itemType === 'important_info') {
    if (!effective.importantInfo) return false;
  } else {
    if (!effective.opportunities) return false;
  }

  // Filter by selected opportunity types (either notificationPreferences.categories or profile preferredCategories)
  const wantedCategories =
    effective.categories.length > 0
      ? effective.categories
      : Array.isArray(userRow.preferredCategories)
        ? userRow.preferredCategories
        : [];

  if (wantedCategories.length > 0 && item.itemType !== 'important_info') {
    const matchesCategory = wantedCategories.some((cat) => {
      if (item.category.toLowerCase() === cat.toLowerCase()) return true;
      if (item.category.toLowerCase().includes(cat.toLowerCase())) return true;
      const re = CATEGORY_KEYWORD_MAP[cat];
      return re ? re.test(`${item.category} ${item.title}`) : false;
    });
    if (!matchesCategory) return false;
  }

  if (effective.scopes.length > 0 && !effective.scopes.includes(item.scope)) {
    return false;
  }
  if (effective.modalities.length > 0 && !effective.modalities.includes(item.modality)) {
    return false;
  }

  return getNotificationMatchPriority(userRow, item) > 0;
}

export async function dispatchPushAlertsForNewItem(item: {
  id: number;
  itemType: string;
  title: string;
  description?: string;
  language?: string | null;
  translatedTitlePt?: string | null;
  translatedDescriptionPt?: string | null;
  institution: string;
  category: string;
  area?: string;
  specialties?: string[];
  scope?: string;
  modality?: string;
  imageUrl?: string | null;
  interests?: string[];
  deadline?: string;
  verificationStatus: string;
}) {
  if (isDeadlineExpired(item.deadline, item.verificationStatus)) {
    return { sent: 0, failed: 0 };
  }

  try {
    const rows = await db
      .select({
        subId: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
        user: users,
      })
      .from(pushSubscriptions)
      .innerJoin(users, eq(pushSubscriptions.userId, users.id))
      .where(and(eq(pushSubscriptions.isActive, true), eq(users.notifyPush, true)));

    if (rows.length === 0) return { sent: 0, failed: 0 };

    // Always resolve Portuguese display text before delivering push notification to mobile devices
    let display = resolvePortugueseDisplayText({
      title: item.title,
      description: item.description,
      translatedTitlePt: item.translatedTitlePt,
      translatedDescriptionPt: item.translatedDescriptionPt,
    });

    const needsTranslation =
      !display.isTranslated &&
      ((item.language && item.language !== 'pt') ||
        !isPortugueseText(item.title, item.description || ''));

    if (needsTranslation) {
      const translated = await translateNotificationTextToPortuguese({
        title: item.title,
        body: (item.description || '').slice(0, 600),
      });
      display = {
        title: translated.titlePt,
        description: translated.bodyPt,
        isTranslated: translated.titlePt !== item.title || translated.bodyPt !== (item.description || ''),
      };
    }

    const isInfo = item.itemType === 'important_info';
    const title = isInfo
      ? `River Radar · ${item.category}`
      : `${item.category}: ${display.title.slice(0, 72)}`;
    const summarySnippet = (display.description || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const body = summarySnippet
      ? `${item.institution} — ${summarySnippet}`
      : `${display.title} (${item.institution})`;
    const url = `/?opportunityId=${item.id}`;

    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      const matches = doesItemMatchUserNotificationPrefs(
        row.user,
        {
          id: item.id,
          itemType: item.itemType,
          category: item.category,
          area: item.area,
          specialties: item.specialties,
          scope: item.scope || 'Angola',
          modality: item.modality || 'Online',
          title: item.title,
          description: item.description || '',
          institution: item.institution,
          interests: item.interests,
          deadline: item.deadline,
          verificationStatus: item.verificationStatus,
        },
        'push',
      );
      if (!matches) continue;

      const outcome = await sendPushNotificationPayload(
        {
          id: row.subId,
          userId: row.user.id,
          endpoint: row.endpoint,
          p256dh: row.p256dh,
          auth: row.auth,
        },
        {
          title,
          body,
          url,
          tag: `rr-item-${item.id}`,
          image: item.imageUrl ?? null,
          institution: item.institution,
          category: item.category,
          opportunityId: item.id,
        },
      );
      if (outcome.status === 'sent') sent += 1;
      else if (outcome.status === 'failed') failed += 1;
    }

    return { sent, failed };
  } catch (err) {
    console.error('Web push dispatch skipped:', err);
    return { sent: 0, failed: 0 };
  }
}

export async function sendBroadcastPushNotification(payload: {
  title: string;
  body: string;
  opportunityId?: number | null;
  url?: string;
}) {
  const subs = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .innerJoin(users, eq(pushSubscriptions.userId, users.id))
    .where(and(eq(pushSubscriptions.isActive, true), eq(users.notifyPush, true)));

  if (subs.length === 0) {
    return {
      sent: 0,
      failed: 0,
      expired: 0,
      total: 0,
      message: 'Nenhum dispositivo subscrito para Push neste momento.',
    };
  }

  const localized = isPortugueseText(payload.title, payload.body)
    ? { titlePt: payload.title, bodyPt: payload.body }
    : await translateNotificationTextToPortuguese({ title: payload.title, body: payload.body });

  let sent = 0;
  let failed = 0;
  let expired = 0;
  for (const sub of subs) {
    const res = await sendPushNotificationPayload(sub, {
      title: localized.titlePt,
      body: localized.bodyPt,
      url: payload.url || (payload.opportunityId ? `/?opportunityId=${payload.opportunityId}` : '/'),
      tag: payload.opportunityId ? `rr-opp-${payload.opportunityId}` : `rr-broadcast-${Date.now()}`,
      opportunityId: payload.opportunityId ?? null,
    });
    if (res.status === 'sent') sent += 1;
    else if (res.status === 'expired') expired += 1;
    else if (res.status === 'failed') failed += 1;
  }

  return {
    sent,
    failed,
    expired,
    total: subs.length,
    message:
      sent > 0
        ? `Push enviado com sucesso para ${sent} de ${subs.length} subscrição(ões) ativa(s).`
        : `Nenhuma entrega bem-sucedida (${failed} falha(s), ${expired} expirada(s)).`,
  };
}

export async function sendPushToUser(
  userId: number,
  payload: {
    title: string;
    body: string;
    url: string;
    tag?: string;
    opportunityId?: number | null;
  },
) {
  try {
    const subs = await db
      .select({
        id: pushSubscriptions.id,
        userId: pushSubscriptions.userId,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .innerJoin(users, eq(pushSubscriptions.userId, users.id))
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.isActive, true),
          eq(users.notifyPush, true),
        ),
      );
    let sent = 0;
    for (const sub of subs) {
      const outcome = await sendPushNotificationPayload(sub, payload);
      if (outcome.status === 'sent') sent += 1;
    }
    return sent;
  } catch (err) {
    console.error('sendPushToUser error:', err);
    return 0;
  }
}

export async function dispatchLiveSessionPushAlerts(
  session: { id: number; title: string; speaker: string; institution: string },
  mode: 'started' | 'reminder',
) {
  try {
    const reminders = await db
      .select({
        reminderId: liveSessionReminders.id,
        userId: liveSessionReminders.userId,
        notifiedAt: liveSessionReminders.notifiedAt,
      })
      .from(liveSessionReminders)
      .where(eq(liveSessionReminders.sessionId, session.id));

    const title =
      mode === 'started'
        ? `Em Direto Agora · ${session.title.slice(0, 65)}`
        : `Lembrete: palestra em breve`;
    const body =
      mode === 'started'
        ? `${session.speaker || session.institution} iniciou a transmissão no Hub River Radar. Clique para entrar na sala.`
        : `"${session.title}" começa em breve. Clique para abrir o Hub.`;
    const url = `/?view=hub&liveSessionId=${session.id}`;

    let sent = 0;
    for (const rem of reminders) {
      if (mode === 'reminder' && rem.notifiedAt) continue;
      await db.insert(notifications).values({
        userId: rem.userId,
        opportunityId: null,
        title,
        message: body,
        type: mode === 'started' ? 'live_started' : 'live_reminder',
        itemType: 'important_info',
      });
      sent += await sendPushToUser(rem.userId, {
        title,
        body,
        url,
        tag: `rr-live-${mode}-${session.id}`,
      });
      if (mode === 'reminder') {
        await db
          .update(liveSessionReminders)
          .set({ notifiedAt: new Date() })
          .where(eq(liveSessionReminders.id, rem.reminderId));
      }
    }
    return sent;
  } catch (err) {
    console.error('dispatchLiveSessionPushAlerts error:', err);
    return 0;
  }
}

export async function dispatchDueLiveSessionReminders(): Promise<number> {
  try {
    const soon = new Date(Date.now() + 15 * 60 * 1000);
    const dueSessions = await db
      .select()
      .from(liveSessions)
      .where(
        and(
          eq(liveSessions.status, 'scheduled'),
          lte(liveSessions.scheduledAt, soon),
        ),
      );
    let total = 0;
    for (const session of dueSessions) {
      if (!session.scheduledAt) continue;
      const pending = await db
        .select({ id: liveSessionReminders.id })
        .from(liveSessionReminders)
        .where(
          and(
            eq(liveSessionReminders.sessionId, session.id),
            isNull(liveSessionReminders.notifiedAt),
          ),
        )
        .limit(1);
      if (pending.length > 0) {
        total += await dispatchLiveSessionPushAlerts(session, 'reminder');
      }
    }
    return total;
  } catch (err) {
    console.error('dispatchDueLiveSessionReminders error:', err);
    return 0;
  }
}

export async function getPushDiagnosticsAdmin() {
  const [activeSubsRows, usersPushRows, recentLogs] = await Promise.all([
    db
      .select({ total: count() })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.isActive, true)),
    db
      .select({ total: count() })
      .from(users)
      .where(eq(users.notifyPush, true)),
    db
      .select()
      .from(pushDeliveryLogs)
      .orderBy(desc(pushDeliveryLogs.createdAt))
      .limit(30),
  ]);

  return {
    vapidConfigured: isVapidConfigured(),
    activeSubscriptionsCount: activeSubsRows[0]?.total ?? 0,
    usersWithPushEnabled: usersPushRows[0]?.total ?? 0,
    recentLogs,
  };
}
