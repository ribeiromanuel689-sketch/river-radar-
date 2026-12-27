import crypto from 'crypto';
import { count, eq } from 'drizzle-orm';
import {
  AREA_SPECIALTIES_MAP,
  BROAD_TRAINING_AREAS,
  inferAreaAndSpecialtiesFromText,
  normalizeBroadArea,
  OPPORTUNITY_CATEGORIES,
} from '../shared/constants.ts';
import { db } from './index.ts';
import { categoriesConfig, mediaAssets, opportunities, sources, systemSettings, users } from './schema.ts';
import { detectContentLanguage } from '../lib/translator.ts';

export function computeContentHash(title: string, institution: string): string {
  const normalized = `${title.trim().toLowerCase()}|${institution.trim().toLowerCase()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

const DEFAULT_PUBLIC_SOURCES = [
  {
    name: 'Portal.TI Angola',
    platform: 'API Oficial',
    url: 'https://pti.ao/wp-json/wp/v2/posts?per_page=30',
    regionFocus: 'Angola',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Ciência Angola (MESCTI / Investigação & Bolsas)',
    platform: 'API Oficial',
    url: 'https://ciencia.ao/wp-json/wp/v2/posts?per_page=15',
    regionFocus: 'Angola',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'MINTTICS & Ecossistema Digital Angola',
    platform: 'RSS',
    url: 'https://news.google.com/rss/search?q=(MINTTICS+OR+INFOSI+OR+ANGOTIC+OR+%22Conecta+Angola%22)+(tecnologia+OR+startup+OR+concurso+OR+programa+OR+forma%C3%A7%C3%A3o+OR+plataformas+OR+est%C3%A1gio)+Angola+when:90d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
    regionFocus: 'Angola',
    originType: 'indirect_aggregated',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'GGPEN — Programa Espacial Nacional',
    platform: 'RSS',
    url: 'https://news.google.com/rss/search?q=(GGPEN+OR+%22Angosat-2%22+OR+%22Programa+Espacial+Nacional%22)+Angola+when:120d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
    regionFocus: 'Angola',
    originType: 'indirect_aggregated',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'INAGBE & MESCTI — Bolsas em Angola',
    platform: 'RSS',
    url: 'https://news.google.com/rss/search?q=(INAGBE+OR+MESCTI+OR+%22bolsas+de+estudo%22)+Angola+when:120d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
    regionFocus: 'Angola',
    originType: 'indirect_aggregated',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Universidades & Inovação Angola (ISPTEC, UAN, Unitel, INAPEM)',
    platform: 'RSS',
    url: 'https://news.google.com/rss/search?q=(ISPTEC+OR+UAN+OR+%22Unitel+Go%22+OR+%22Academia+Unitel%22+OR+%22Academia+TIS%22+OR+INAPEM+OR+CMC+OR+%22Angola+Cables%22)+(est%C3%A1gio+OR+bolsa+OR+concurso+OR+hackathon+OR+forma%C3%A7%C3%A3o+OR+academia+OR+programa)+Angola+when:90d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
    regionFocus: 'Angola',
    originType: 'indirect_aggregated',
    credibilityScore: 93,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Empresas & Universidades Angola (UNITEL, BAI, Sonangol, ISPTEC, UCAN, UAN)',
    platform: 'RSS',
    url: 'https://news.google.com/rss/search?q=(UNITEL+OR+Sonangol+OR+BAI+OR+BFA+OR+ISPTEC+OR+UCAN+OR+UAN)+(est%C3%A1gio+OR+bolsa+OR+academia+OR+programa+OR+concurso)+Angola&hl=pt-PT&gl=AO&ceid=AO:pt-150',
    regionFocus: 'Angola',
    originType: 'indirect_aggregated',
    credibilityScore: 93,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'MenosFios Angola',
    platform: 'API Oficial',
    url: 'https://www.menosfios.com/wp-json/wp/v2/posts?per_page=15',
    regionFocus: 'Angola',
    originType: 'official_direct',
    credibilityScore: 92,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'AngoEmprego',
    platform: 'API Oficial',
    url: 'https://www.angoemprego.com/wp-json/wp/v2/posts?per_page=15',
    regionFocus: 'Angola',
    originType: 'official_direct',
    credibilityScore: 89,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'GDG Luanda / Google Developer Groups',
    platform: 'API Oficial',
    url: 'https://gdg.community.dev/api/event_slim/?status=Live',
    regionFocus: 'Angola',
    originType: 'official_direct',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Zindi Africa (IA & Data Science)',
    platform: 'API Oficial',
    url: 'https://api.zindi.africa/v1/competitions?active=true',
    regionFocus: 'África',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Opportunities For Africans',
    platform: 'RSS',
    url: 'https://www.opportunitiesforafricans.com/feed/',
    regionFocus: 'África',
    originType: 'indirect_aggregated',
    credibilityScore: 93,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'AfterSchoolAfrica',
    platform: 'API Oficial',
    url: 'https://www.afterschoolafrica.com/wp-json/wp/v2/posts?per_page=10',
    regionFocus: 'África',
    originType: 'indirect_aggregated',
    credibilityScore: 91,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'ALX Africa',
    platform: 'Website Oficial',
    url: 'https://www.alxafrica.com/wp-json/wp/v2/posts?per_page=8',
    regionFocus: 'África',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Benjamindada Africa Tech',
    platform: 'RSS',
    url: 'https://benjamindada.com/feed/',
    regionFocus: 'África',
    originType: 'official_direct',
    credibilityScore: 90,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Opportunity Desk',
    platform: 'RSS',
    url: 'https://opportunitydesk.org/feed/',
    regionFocus: 'Internacional',
    originType: 'indirect_aggregated',
    credibilityScore: 92,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Devpost Hackathons',
    platform: 'API Oficial',
    url: 'https://devpost.com/api/hackathons?status[]=open',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Scholars4Dev',
    platform: 'RSS',
    url: 'https://www.scholars4dev.com/feed/',
    regionFocus: 'Internacional',
    originType: 'indirect_aggregated',
    credibilityScore: 91,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Remotive Tech',
    platform: 'API Oficial',
    url: 'https://remotive.com/api/remote-jobs?category=software-dev&limit=10',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 92,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'CNCF Community Events & Talks',
    platform: 'API Oficial',
    url: 'https://community.cncf.io/api/event_slim/?status=Live',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Google Developers Blog',
    platform: 'RSS',
    url: 'https://developers.googleblog.com/feeds/posts/default',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'freeCodeCamp — Cursos e Desenvolvimento',
    platform: 'RSS',
    url: 'https://www.freecodecamp.org/news/rss/',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'GitHub Blog — Educação & Open Source',
    platform: 'RSS',
    url: 'https://github.blog/feed/',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 96,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Google for Developers (YouTube Oficial)',
    platform: 'YouTube',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 95,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Microsoft Developer (YouTube Oficial)',
    platform: 'YouTube',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsMica-v34Irf9KVTh6xx-g',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 94,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Disrupt Africa',
    platform: 'RSS',
    url: 'https://disrupt-africa.com/feed/',
    regionFocus: 'África',
    originType: 'official_direct',
    credibilityScore: 91,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'TechCabal',
    platform: 'RSS',
    url: 'https://techcabal.com/feed/',
    regionFocus: 'África',
    originType: 'official_direct',
    credibilityScore: 90,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  {
    name: 'Startupi Eventos & Inovação',
    platform: 'RSS',
    url: 'https://startupi.com.br/feed/',
    regionFocus: 'Internacional',
    originType: 'official_direct',
    credibilityScore: 89,
    status: 'active',
    supportsAutoCollection: true,
    collectionStatus: 'idle',
    lastError: '',
  },
  // Restricted social networks tracked honestly with clear platform API limitations
  {
    name: 'LinkedIn — Vagas & Academias Oficiais',
    platform: 'LinkedIn',
    url: 'https://www.linkedin.com/',
    regionFocus: 'Angola',
    originType: 'restricted_platform',
    credibilityScore: 90,
    status: 'paused',
    supportsAutoCollection: false,
    collectionStatus: 'limited',
    lastError: 'Limitada: requer API oficial/OAuth e aprovação de parceiro LinkedIn.',
  },
  {
    name: 'Facebook — Páginas Académicas e Institucionais',
    platform: 'Facebook',
    url: 'https://www.facebook.com/',
    regionFocus: 'Angola',
    originType: 'restricted_platform',
    credibilityScore: 85,
    status: 'paused',
    supportsAutoCollection: false,
    collectionStatus: 'limited',
    lastError: 'Limitada: requer Meta Graph API oficial e tokens de página autorizados.',
  },
  {
    name: 'Instagram — Programas & Comunidades Tech',
    platform: 'Instagram',
    url: 'https://www.instagram.com/',
    regionFocus: 'Angola',
    originType: 'restricted_platform',
    credibilityScore: 85,
    status: 'paused',
    supportsAutoCollection: false,
    collectionStatus: 'limited',
    lastError: 'Limitada: requer Instagram Graph API oficial e conta comercial autorizada.',
  },
  {
    name: 'X (Twitter) — Ecossistema Tech & Bolsas',
    platform: 'X (Twitter)',
    url: 'https://x.com/',
    regionFocus: 'Internacional',
    originType: 'restricted_platform',
    credibilityScore: 85,
    status: 'paused',
    supportsAutoCollection: false,
    collectionStatus: 'limited',
    lastError: 'Limitada: requer X API v2 paga/autenticada (sem acesso público anónimo).',
  },
];

let initPromise: Promise<void> | null = null;

export async function ensureSystemInitialized(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = runInit().catch((err) => {
    initPromise = null;
    console.error('System initialization failed:', err);
  });
  return initPromise;
}

const ACTIONABLE_OPP_TITLE_RE =
  /\b(bolsa|bolsas|scholarship|scholarships|bursary|fellowship|fellowships|estágio|estágios|internship|internships|trainee|hackathon|hackathons|formação|formações|training|bootcamp|academia|academy|concurso|concursos|competition|challenge|devfest|workshop|workshops|meetup|meetups|summit|jam|vagas?|inscric|candidatura|studentship|grants?|program|programa|award|awards|accelerator|aceleração)\b/i;

const TECH_INFO_RE =
  /\b(ai|artificial intelligence|inteligência artificial|knowledge graphs|database|fabric|sql|gemini|kubernetes|cloud|minttics|edtech|software|cibersegurança|cybersecurity|scientific|científ|research|robot|developer|economia digital|web summit|agent|ontology)\b/i;

async function runInit(): Promise<void> {
  const existingCats = await db.select({ total: count() }).from(categoriesConfig);
  if ((existingCats[0]?.total ?? 0) === 0) {
    const specialtyRows = Object.entries(AREA_SPECIALTIES_MAP).flatMap(([parentArea, specs]) =>
      specs.map((name) => ({
        name,
        kind: 'specialty',
        parentArea,
        isActive: true,
      })),
    );
    await db
      .insert(categoriesConfig)
      .values([
        ...OPPORTUNITY_CATEGORIES.map((name) => ({
          name,
          kind: 'opportunity_category',
          parentArea: null,
          isActive: true,
        })),
        ...BROAD_TRAINING_AREAS.map((name) => ({
          name,
          kind: 'acting_area',
          parentArea: null,
          isActive: true,
        })),
        ...specialtyRows,
      ])
      .onConflictDoNothing();
  }

  const existingSettings = await db.select({ total: count() }).from(systemSettings);
  if ((existingSettings[0]?.total ?? 0) === 0) {
    await db
      .insert(systemSettings)
      .values([
        { key: 'auto_sync_interval_minutes', value: '30' },
        { key: 'auto_sync_enabled', value: 'true' },
        { key: 'require_verification_before_publish', value: 'true' },
      ])
      .onConflictDoNothing();
  }

  const existingHero = await db
    .select({ total: count() })
    .from(mediaAssets)
    .where(eq(mediaAssets.slot, 'home_hero'));

  if ((existingHero[0]?.total ?? 0) === 0) {
    await db.insert(mediaAssets).values({
      slot: 'home_hero',
      opportunityId: null,
      title: 'Estudantes angolanos — Instituto Técnico Lucrécio dos Santos',
      imageUrl: '/images/angola-students-welcome.jpg',
      sourceOrigin:
        'Wikimedia Commons (File:Martiny.jpg — Instituto Técnico Lucrécio dos Santos, Angola)',
      usageRights: 'CC BY-SA 4.0',
      uploadedByEmail: 'sistema@riverradar.ao',
      isActive: true,
    });
  }

  const upgradeAngolaSourcesFlag = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'v3_angola_sources_upgrade'))
    .limit(1);

  if (upgradeAngolaSourcesFlag.length === 0) {
    await db
      .update(sources)
      .set({
        platform: 'API Oficial',
        url: 'https://www.menosfios.com/wp-json/wp/v2/posts?per_page=15',
        credibilityScore: 92,
      })
      .where(eq(sources.url, 'https://www.menosfios.com/feed/'));

    await db
      .update(sources)
      .set({
        platform: 'API Oficial',
        url: 'https://www.angoemprego.com/wp-json/wp/v2/posts?per_page=15',
        credibilityScore: 89,
      })
      .where(eq(sources.url, 'https://www.angoemprego.com/feed/'));

    await db
      .update(sources)
      .set({
        url: 'https://pti.ao/wp-json/wp/v2/posts?per_page=30',
      })
      .where(eq(sources.url, 'https://pti.ao/wp-json/wp/v2/posts?per_page=20'));

    await db
      .update(sources)
      .set({
        url: 'https://news.google.com/rss/search?q=(INAGBE+OR+MESCTI+OR+%22bolsas+de+estudo%22)+Angola+when:120d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
      })
      .where(
        eq(
          sources.url,
          'https://news.google.com/rss/search?q=(INAGBE+OR+MESCTI+OR+%22bolsas+de+estudo%22)+(Angola+OR+candidaturas+OR+concurso+OR+investiga%C3%A7%C3%A3o)+when:90d&hl=pt-PT&gl=AO&ceid=AO:pt-150',
        ),
      );

    await db
      .insert(systemSettings)
      .values({ key: 'v3_angola_sources_upgrade', value: 'done' })
      .onConflictDoNothing();
  }

  const upgradeOriginFlag = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'v4_sources_origin_upgrade'))
    .limit(1);

  if (upgradeOriginFlag.length === 0) {
    for (const def of DEFAULT_PUBLIC_SOURCES) {
      await db
        .update(sources)
        .set({
          originType: def.originType,
          supportsAutoCollection: def.supportsAutoCollection,
        })
        .where(eq(sources.url, def.url));
    }
    await db
      .insert(systemSettings)
      .values({ key: 'v4_sources_origin_upgrade', value: 'done' })
      .onConflictDoNothing();
  }

  const existingSources = await db.select({ url: sources.url }).from(sources);
  const existingUrlSet = new Set(existingSources.map((s) => s.url));
  const missingSources = DEFAULT_PUBLIC_SOURCES.filter((s) => !existingUrlSet.has(s.url));
  if (missingSources.length > 0) {
    await db.insert(sources).values(missingSources);
  }

  const backfillFlag = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'v2_language_and_itemtype_backfill'))
    .limit(1);

  if (backfillFlag.length === 0) {
    const allOpps = await db.select().from(opportunities);
    for (const opp of allOpps) {
      const detectedLang = detectContentLanguage(opp.title, opp.description);
      const isActionableOpp = ACTIONABLE_OPP_TITLE_RE.test(
        `${opp.title} ${opp.category}`,
      );
      const isTechInfo = !isActionableOpp && TECH_INFO_RE.test(`${opp.title} ${opp.description}`);

      const patch: Record<string, unknown> = {};
      if (opp.language !== detectedLang) {
        patch.language = detectedLang;
      }
      if (isTechInfo && opp.itemType !== 'important_info') {
        patch.itemType = 'important_info';
        if (/\b(minttics|ministério|inagbe|angola)\b/i.test(opp.title)) {
          patch.category = 'Avisos Institucionais';
        } else if (/\b(edtech|student|estudante|learning)\b/i.test(`${opp.title} ${opp.description}`)) {
          patch.category = 'Educação e Carreira Digital';
        } else if (/\b(web summit|showcase|ecossistema)\b/i.test(`${opp.title} ${opp.description}`)) {
          patch.category = 'Eventos e Ecossistema Tech';
        } else {
          patch.category = 'Avanços Tecnológicos';
        }
      }
      if (Object.keys(patch).length > 0) {
        await db.update(opportunities).set(patch).where(eq(opportunities.id, opp.id));
      }
    }

    await db
      .insert(systemSettings)
      .values({ key: 'v2_language_and_itemtype_backfill', value: 'done' })
      .onConflictDoNothing();
  }

  const v5Flag = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'v5_broad_areas_and_specialties_backfill'))
    .limit(1);

  if (v5Flag.length === 0) {
    // 1. Sync categories_config with exact 11 broad areas + 51 specialties
    const broadSet = new Set<string>(BROAD_TRAINING_AREAS);
    const allCats = await db.select().from(categoriesConfig);
    for (const c of allCats) {
      if (c.kind === 'acting_area' && !broadSet.has(c.name)) {
        await db.update(categoriesConfig).set({ isActive: false }).where(eq(categoriesConfig.id, c.id));
      }
    }

    const specialtyRows = Object.entries(AREA_SPECIALTIES_MAP).flatMap(([parentArea, specs]) =>
      specs.map((name) => ({
        name,
        kind: 'specialty',
        parentArea,
        isActive: true,
      })),
    );

    await db
      .insert(categoriesConfig)
      .values(
        BROAD_TRAINING_AREAS.map((name) => ({
          name,
          kind: 'acting_area',
          parentArea: null,
          isActive: true,
        })),
      )
      .onConflictDoNothing();

    for (const sp of specialtyRows) {
      await db
        .insert(categoriesConfig)
        .values(sp)
        .onConflictDoUpdate({
          target: categoriesConfig.name,
          set: {
            kind: 'specialty',
            parentArea: sp.parentArea,
            isActive: true,
          },
        });
    }

    // 2. Backfill existing opportunities with structured broad area & specialties
    const allOpps = await db.select().from(opportunities);
    for (const opp of allOpps) {
      if (!opp.area || !(BROAD_TRAINING_AREAS as readonly string[]).includes(opp.area)) {
        const inferred = inferAreaAndSpecialtiesFromText(
          opp.title,
          opp.description,
          opp.category,
          opp.interests ?? [],
        );
        await db
          .update(opportunities)
          .set({
            area: inferred.area,
            specialties:
              Array.isArray(opp.specialties) && opp.specialties.length > 0
                ? opp.specialties
                : inferred.specialties,
          })
          .where(eq(opportunities.id, opp.id));
      }
    }

    // 3. Migrate legacy user acting areas into the 11 broad areas
    const allUsers = await db.select().from(users);
    for (const u of allUsers) {
      const nextPrimary = normalizeBroadArea(u.primaryArea);
      const nextAreas = Array.from(
        new Set(
          (u.areasOfInterest ?? []).map((a) => normalizeBroadArea(a)).filter(Boolean),
        ),
      );
      if (nextAreas.length === 0) nextAreas.push(nextPrimary);
      if (
        nextPrimary !== u.primaryArea ||
        JSON.stringify(nextAreas) !== JSON.stringify(u.areasOfInterest ?? [])
      ) {
        await db
          .update(users)
          .set({ primaryArea: nextPrimary, areasOfInterest: nextAreas })
          .where(eq(users.id, u.id));
      }
    }

    await db
      .insert(systemSettings)
      .values({ key: 'v5_broad_areas_and_specialties_backfill', value: 'done' })
      .onConflictDoNothing();
  }

  const v6Flag = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'v6_promote_legacy_specialty_rows'))
    .limit(1);

  if (v6Flag.length === 0) {
    const specialtyRows = Object.entries(AREA_SPECIALTIES_MAP).flatMap(([parentArea, specs]) =>
      specs.map((name) => ({
        name,
        kind: 'specialty',
        parentArea,
        isActive: true,
      })),
    );
    for (const sp of specialtyRows) {
      await db
        .insert(categoriesConfig)
        .values(sp)
        .onConflictDoUpdate({
          target: categoriesConfig.name,
          set: {
            kind: 'specialty',
            parentArea: sp.parentArea,
            isActive: true,
          },
        });
    }
    await db
      .insert(systemSettings)
      .values({ key: 'v6_promote_legacy_specialty_rows', value: 'done' })
      .onConflictDoNothing();
  }
}
