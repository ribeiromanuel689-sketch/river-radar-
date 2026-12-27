import { and, desc, eq, count, isNull, notLike, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { opportunities, sourceCollectionRuns, sources } from '../db/schema.ts';
import {
  createOpportunityAdmin,
  expireOutdatedOpportunities,
} from '../db/queries.ts';
import { computeContentHash, ensureSystemInitialized } from '../db/seed.ts';
import {
  assessOpportunitySecurity,
  cleanOpportunityText,
  cleanOpportunityTitle,
  isSafeHttpUrl,
} from '../shared/sanitize.ts';
import { inferAreaAndSpecialtiesFromText } from '../shared/constants.ts';
import { safeOutboundFetch } from './security.ts';
import { detectContentLanguage } from './translator.ts';
import { invalidateAllPublicCaches, invalidateOpportunityCaches } from './cache.ts';
import {
  extractImageFromRssBlock,
  extractImageFromWordPressPost,
  fetchOfficialArticleImage,
  sanitizeExtractedImageUrl,
} from './imageExtractor.ts';

export interface CollectionRunSummary {
  sourcesChecked: number;
  itemsEvaluated: number;
  newOpportunitiesAdded: number;
  duplicatesSkipped: number;
  details: Array<{
    sourceName: string;
    status: 'ok' | 'unreachable' | 'no_new_items';
    message: string;
  }>;
}

interface RawCandidateItem {
  title: string;
  description: string;
  institution: string;
  link: string;
  publishedAt: string | null;
  explicitDeadline: string | null;
  explicitLocation?: string;
  explicitModality?: 'Presencial' | 'Online' | 'Híbrido';
  tags?: string[];
  isClosed?: boolean;
  imageUrl?: string | null;
  imageOrigin?: string | null;
}

let activeCollectionPromise: Promise<CollectionRunSummary> | null = null;
let lastCollectionFinishedAt = 0;

export function isAutomatedCollectionRunning(): boolean {
  return activeCollectionPromise !== null;
}

export function getLastCollectionTimestamp(): number {
  return lastCollectionFinishedAt;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"');
}

function stripXmlHtml(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function fetchRichArticleText(url: string): Promise<string | null> {
  if (!isSafeHttpUrl(url) || url.includes('news.google.com')) return null;
  try {
    const { text, contentType } = await safeOutboundFetch(url, {
      timeoutMs: 6000,
      maxBytes: 900 * 1024,
      accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    });
    if (!contentType.includes('html') || !text) return null;
    const articleMatch =
      text.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
      text.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    const scopeHtml = articleMatch ? articleMatch[1] : text;
    const paragraphs = [...scopeHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => cleanOpportunityText(stripXmlHtml(m[1])))
      .filter((p) => p.length >= 65 && !/cookie|política de privacidade|todos os direitos reservados|subscreva/i.test(p))
      .slice(0, 12);
    if (paragraphs.length === 0) return null;
    const combined = paragraphs.join('\n\n').slice(0, 3600).trim();
    return combined.length >= 240 ? combined : null;
  } catch {
    return null;
  }
}

const MONTH_MAP: Record<string, string> = {
  january: '01',
  jan: '01',
  janeiro: '01',
  february: '02',
  feb: '02',
  fevereiro: '02',
  march: '03',
  mar: '03',
  março: '03',
  marco: '03',
  april: '04',
  apr: '04',
  abril: '04',
  may: '05',
  maio: '05',
  june: '06',
  jun: '06',
  junho: '06',
  july: '07',
  jul: '07',
  julho: '07',
  august: '08',
  aug: '08',
  agosto: '08',
  september: '09',
  sep: '09',
  sept: '09',
  setembro: '09',
  october: '10',
  oct: '10',
  outubro: '10',
  november: '11',
  nov: '11',
  novembro: '11',
  december: '12',
  dec: '12',
  dezembro: '12',
};

function toIsoDate(year: number, month: string, day: number): string | null {
  if (year < 2024 || year > 2035 || day < 1 || day > 31) return null;
  const dd = String(day).padStart(2, '0');
  return `${year}-${month}-${dd}`;
}

function extractRealDeadline(text: string): string | null {
  // 1. Explicit ISO date YYYY-MM-DD near deadline keywords
  const isoMatch = text.match(
    /(?:deadline|prazo|until|até|closes?|encerramento|submissão)[^\d\n]{0,30}(202\d-\d{2}-\d{2})/i,
  );
  if (isoMatch) return isoMatch[1];

  // 2. "Month Day(st/nd/rd/th), Year" e.g. "December 31, 2026" or "January 11, 2027"
  const mdyMatch = text.match(
    /(?:deadline|prazo|until|até|closes?|submissão)[^.\n]{0,45}\b([A-Za-zçÇ]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202\d)\b/i,
  );
  if (mdyMatch) {
    const m = MONTH_MAP[mdyMatch[1].toLowerCase()];
    if (m) return toIsoDate(Number(mdyMatch[3]), m, Number(mdyMatch[2]));
  }

  // 3. "Day Month Year" or "Day de Month de Year" e.g. "18 December 2026" / "22 de dezembro de 2026"
  const dmyMatch = text.match(
    /(?:deadline|prazo|until|até|closes?|submissão)[^.\n]{0,45}\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+)?([A-Za-zçÇ]+)(?:\s+de)?\s+(202\d)\b/i,
  );
  if (dmyMatch) {
    const m = MONTH_MAP[dmyMatch[2].toLowerCase()];
    if (m) return toIsoDate(Number(dmyMatch[3]), m, Number(dmyMatch[1]));
  }

  // 4. Devpost range like "Oct 27 - Dec 22, 2026"
  const rangeMatch = text.match(
    /[-–]\s*([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(202\d)\b/i,
  );
  if (rangeMatch) {
    const m = MONTH_MAP[rangeMatch[1].toLowerCase()];
    if (m) return toIsoDate(Number(rangeMatch[3]), m, Number(rangeMatch[2]));
  }

  return null;
}

function parseIsoPubDate(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function isIrrelevantOrRoundup(title: string, description: string, tags: string[]): boolean {
  const lower = `${title} ${description}`.toLowerCase();
  const titleLower = title.toLowerCase();
  const tagLower = tags.map((t) => t.toLowerCase());

  if (tagLower.includes('closed') || tagLower.includes('weekly roundup') || tagLower.includes('list of')) {
    return true;
  }
  if (
    /\b(closed|expired|encerrad[ao]s?|list of top \d+|top \d+\+ scholarships|weekly roundup)\b/i.test(
      title,
    )
  ) {
    return true;
  }
  if (
    /^arquivo de\b/i.test(titleLower) ||
    /página \d+ de \d+/i.test(titleLower) ||
    /^(how many|how to |the digital gender gap|how [a-z]+ rebuilt|why |where the internet stops|every [₦$€£]\d+|getting found on google)/i.test(titleLower) ||
    /\b(câmara municipal de|município de|fundação marítimo|youtube muda regras|vozes de artistas contra imitações|bolsa de luanda|bodiva|bolsa de valores|acções|lucro agregado|taxa de juro|inflação|câmbio|refinaria|bombeiros|futebol|can 2027|acusado de incumprimento|desvio de mais de|tribunal de contas|polícia|detido|assassinato|acidente|faleceu|morreu|eleições|candidato à presidência|corta salário|episode\s+\d+\s*:|chatloopbackoff|iphone|samsung galaxy|ataque hacker|ataque cibernético|cartão de débito|retoma produção|marcação online|vagas de emprego em angola hoje|empresas publicaram|empresas estão a recrutar|recebe distinção|assinala \d+ anos|vai recorrer à inteligência artificial|defende investimento|nigerian banks|salary bill|towering ambitions|collateral rules|where the internet stops|quarterly earnings|profit jump)\b/i.test(
      lower,
    )
  ) {
    return true;
  }
  return false;
}

const RELEVANT_OPPORTUNITY_RE =
  /\b(bolsa|bolsas|scholarship|scholarships|bursary|fellowship|fellowships|estágio|estágios|vagas de estágio|internship|internships|trainee|hackathon|hackathons|formação|formações|training|bootcamp|academia|academy|concurso|concursos|competition|embaixador|embaixadores|ambassador|devfest|workshop|workshops|meetup|meetups|tertúlia|tertúlias|palestra|palestras|conferência|conference|summit|fireside|study jam|gdg|cncf|kubecon|cloud|tech talk|session|summer school|studentship|studentships|developer|software engineer|service desk|candidatura|candidaturas|candidatar-te|inscrição|inscrições|skillsbuild|accelerator|aceleração|grant|grants|investigação científica|cursos online|unitel go|convida jovens|concurso universitário)\b/i;

const IMPORTANT_INFO_RE =
  /\b(inteligência artificial|artificial intelligence|machine learning|deep learning|quantum|computação quântica|cibersegurança|cybersecurity|research|investigação|científico|scientific|science|open[- ]source|gemini|kubernetes|cloud native|neural|biotech|semiconductor|robotics|robótica|educação digital|digital skills|tecnologia educativa|angotic|inagbe|minttics|ggpen|infosi|mescti|inapem|angosat|conecta angola|developer summit|economia digital|plataformas digitais|novas plataformas|transformação digital|startups inscritas|benguela tic|fundaç[ãa]o|universidade|university|startup ecosystem|inovação tecnológica|programação|software architecture|llm|developer tools)\b/i;

function classifyImportantInfoCategory(combinedLower: string): string {
  if (/\b(científ|science|scientific|research|investigação|quantum|quântic|biotech|space|astro|laboratório|laboratory)\b/i.test(combinedLower)) {
    return 'Desenvolvimento Científico';
  }
  if (/\b(educação|education|estudante|student|universit|literacia|curriculum|competências digitais|digital skills)\b/i.test(combinedLower)) {
    return 'Educação e Carreira Digital';
  }
  if (/\b(angotic|ecossistema|ecosystem|startup|comunidade|community|fórum|forum|inagbe|ministério|ministry|regulamento)\b/i.test(combinedLower)) {
    return /\b(aviso|comunicado|regulamento|inagbe|ministério)\b/i.test(combinedLower)
      ? 'Avisos Institucionais'
      : 'Eventos e Ecossistema Tech';
  }
  return 'Avanços Tecnológicos';
}

function classifyCandidate(
  item: RawCandidateItem,
  defaultScope: string,
  sourceName: string,
  itemType: 'opportunity' | 'important_info' = 'opportunity',
) {
  const titleLower = item.title.toLowerCase();
  const combined = `${item.title} ${item.description} ${(item.tags ?? []).join(' ')}`.toLowerCase();

  let category = 'Programas de aprendizagem';
  if (itemType === 'important_info') {
    category = classifyImportantInfoCategory(combined);
  } else if (/(remotive\.com\/remote-jobs)/i.test(item.link)) {
    category = 'Empregos júnior';
  } else if (/\b(bolsa|bolsas|scholarship|scholarships|bursary|fellowship|fellowships|studentship|studentships)\b/i.test(titleLower)) {
    category = 'Bolsas de estudo';
  } else if (/\b(hackathon|hackathons|codegeist|space apps|competition|essay competition|challenge)\b/i.test(combined)) {
    category = 'Hackathons e concursos';
  } else if (/\b(estágio|estágios|internship|internships|trainee|embaixador|ambassador)\b/i.test(combined)) {
    category = 'Estágios profissionais e curriculares';
  } else if (/\b(devfest|meetup|meetups|networking|tertúlia|tertúlias|fireside|community)\b/i.test(combined)) {
    category = 'Meetups, tertúlias e networking';
  } else if (/\b(conferência|conference|workshop|workshops|summit|palestra|palestras|symposium|tech talk|study jam|kubecon)\b/i.test(combined)) {
    category = 'Conferências, palestras e workshops';
  } else if (/\b(startup|empreendedor|entrepreneur|innovation|aceleração|accelerator|incubator)\b/i.test(combined)) {
    category = 'Programas de empreendedorismo e inovação';
  } else if (/\b(formação|formações|training|bootcamp|academy|academia|summer school|skillsbuild|course|courses|curso|cursos)\b/i.test(combined)) {
    category = 'Formações, cursos e academias';
  } else if (/\b(bolsa|bolsas|scholarship|scholarships|bursary|fellowship|fellowships)\b/i.test(combined)) {
    category = 'Bolsas de estudo';
  } else if (/\b(developer|engineer|software|junior|júnior|vaga|recruta)\b/i.test(combined)) {
    category = 'Empregos júnior';
  } else if (/\b(award|awards|prize|grant)\b/i.test(combined)) {
    category = 'Hackathons e concursos';
  }

  let scope = defaultScope;
  if (
    /\b(angola|angolan[oa]s?|luanda|benguela|huambo|lubango|cabinda|huíla|namibe|malanje|uíge|bié|uan|isptec|ucan|inagbe|mescti|inapem|infosi|minttics|ggpen|angosat|unitel|angolacables|angotic|pti\.ao|portal de ti|menosfios|angoemprego|conecta angola)\b/i.test(
      `${combined} ${item.link} ${item.institution}`,
    )
  ) {
    scope = 'Angola';
  } else if (
    /\b(áfrica|africa|african|sadc|southern africa|west africa|east africa|alx|south africa|nigeria|kenya|ghana|uganda|ethiopia)\b/i.test(
      combined,
    )
  ) {
    scope = 'África';
  }

  let modality: 'Presencial' | 'Online' | 'Híbrido' = item.explicitModality ?? 'Online';
  if (!item.explicitModality) {
    if (/\b(remote|online|virtual|remoto|worldwide|qualquer lugar)\b/i.test(combined)) {
      modality = 'Online';
    } else if (/\b(híbrido|hybrid)\b/i.test(combined)) {
      modality = 'Híbrido';
    } else if (/\b(in-person|in person|presencial|luanda|vienna|johannesburg|campus)\b/i.test(combined)) {
      modality = 'Presencial';
    }
  }

  let experienceLevel = 'Todos os níveis';
  if (/\b(beginner|principiante|no experience|sem experiência|students|estudantes|undergraduate|jovens|young)\b/i.test(combined)) {
    experienceLevel = 'Principiante / Sem experiência';
  } else if (/\b(graduate|mba|junior|júnior|early career|entry|trainee|intern|estágio|embaixador|ambassador)\b/i.test(combined)) {
    experienceLevel = 'Estudante / Júnior';
  } else if (/\b(senior|mid-level|pleno|tier iii)\b/i.test(combined)) {
    experienceLevel = 'Intermédio';
  }

  const interests: string[] = [];
  if (/\b(software|programação|programming|developer|code|coding|web|react|python|javascript|full-stack|full stack)\b/i.test(combined)) {
    interests.push('Programação', 'Informática');
  }
  if (/\b(ai|artificial intelligence|inteligência artificial|machine learning|data science|voice ai|agentic)\b/i.test(combined)) {
    interests.push('Inteligência Artificial');
  }
  if (/\b(cyber|cybersecurity|cibersegurança|security|secure)\b/i.test(combined)) {
    interests.push('Cibersegurança');
  }
  if (/\b(network|redes|telecom|cloud|service desk)\b/i.test(combined)) {
    interests.push('Redes de computadores', 'Telecomunicações');
  }
  if (/\b(design|ui|ux|figma)\b/i.test(combined)) {
    interests.push('Design');
  }
  if (/\b(engineer|engenharia)\b/i.test(combined)) {
    interests.push('Engenharia');
  }
  if (/\b(entrepreneur|empreendedor|startup|business|negócio|finance|management|ey)\b/i.test(combined)) {
    interests.push('Empreendedorismo');
  }
  if (interests.length === 0) {
    interests.push('Informática');
  }

  const location =
    item.explicitLocation ||
    (scope === 'Angola'
      ? 'Luanda, Angola'
      : scope === 'África'
        ? 'África (Elegível para países africanos)'
        : 'Internacional / Online');

  const requirements: string[] = [];
  if (/(student|estudante|university|universitário|licenciatura|bachelor)/i.test(combined)) {
    requirements.push('Estudante ou recém-licenciado conforme requisitos da instituição promotora');
  }
  if (/(african|developing countries|países em desenvolvimento|angolan|angolanos)/i.test(combined)) {
    requirements.push('Aberto a candidatos de países africanos / elegíveis na fonte oficial');
  }
  if (requirements.length === 0) {
    requirements.push('Consultar critérios completos de elegibilidade na página oficial');
  }

  const benefits: string[] = [];
  if (/(fully funded|financiada|100%|tuition|propinas|stipend|grant|\$\d|€\d)/i.test(combined)) {
    benefits.push('Apoio financeiro / bolsa ou prémio indicado na publicação oficial');
  }
  if (/(training|mentorship|certificate|certificado|networking)/i.test(combined)) {
    benefits.push('Formação, mentoria ou certificação técnica');
  }
  if (benefits.length === 0) {
    benefits.push('Consultar benefícios detalhados na fonte oficial');
  }

  const cleanTitle = cleanOpportunityTitle(item.title).slice(0, 180);
  const cleanDescription = cleanOpportunityText(item.description);
  const isDescriptionRedundant =
    !cleanDescription ||
    cleanDescription.length < 40 ||
    cleanDescription.toLowerCase().startsWith(cleanTitle.toLowerCase().slice(0, 32));
  const finalDescription = !isDescriptionRedundant
    ? cleanDescription.length > 3600
      ? `${cleanDescription.slice(0, 3597).trim()}...`
      : cleanDescription
    : `Publicação de ${item.institution || sourceName} (${scope}) sobre ${cleanTitle}. Consulte a fonte oficial para aceder aos detalhes completos e ligações de candidatura.`;

  return {
    itemType,
    language: detectContentLanguage(cleanTitle, finalDescription),
    title: cleanTitle,
    description: finalDescription,
    institution: item.institution || sourceName,
    category,
    scope,
    location,
    modality,
    experienceLevel,
    requirements:
      itemType === 'important_info'
        ? ['Informação técnica/académica aberta para consulta e estudo']
        : requirements,
    benefits:
      itemType === 'important_info'
        ? ['Actualização relevante sobre tecnologia, ciência ou ecossistema académico']
        : benefits,
    interests: Array.from(new Set(interests)),
    deadline: item.explicitDeadline || (itemType === 'important_info' ? 'Informativo' : 'Não especificado'),
    publishedAt: item.publishedAt,
  };
}

function extractRssOrAtomEntries(xmlText: string): RawCandidateItem[] {
  const entries: RawCandidateItem[] = [];
  const itemMatches = xmlText.match(/<(item|entry)[\s\S]*?<\/\1>/gi) ?? [];

  for (const block of itemMatches.slice(0, 14)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ??
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(/<(description|summary|content|media:description)[^>]*>([\s\S]*?)<\/\1>/i);
    const fullContentMatch = block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i);
    const authorMatch = block.match(/<author[^>]*>[\s\S]*?<name[^>]*>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i);
    const sourceTagMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
    const dateMatch = block.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/i);
    const tags = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)].map((m) =>
      stripXmlHtml(m[1]),
    );

    const parsedSourceName = stripXmlHtml(sourceTagMatch?.[1] ?? '');
    let rawTitle = stripXmlHtml(titleMatch?.[1] ?? '');
    if (parsedSourceName && rawTitle.endsWith(` - ${parsedSourceName}`)) {
      rawTitle = rawTitle.slice(0, -(` - ${parsedSourceName}`.length)).trim();
    }
    const title = cleanOpportunityTitle(rawTitle);
    const link = stripXmlHtml(linkMatch?.[1] ?? '');
    const rawDescription = stripXmlHtml(descMatch?.[2] ?? '');
    const rawFullText = stripXmlHtml(fullContentMatch?.[1] ?? '') || rawDescription;
    const cleanedExcerpt = cleanOpportunityText(rawDescription);
    const cleanedFull = cleanOpportunityText(rawFullText);
    const description =
      cleanedFull.length > cleanedExcerpt.length + 80
        ? cleanedFull
        : cleanedExcerpt.length >= 160 && !/continue\s+lendo/i.test(rawDescription)
          ? cleanedExcerpt
          : cleanedFull || cleanedExcerpt;
    const pubDate = parseIsoPubDate(stripXmlHtml(dateMatch?.[2] ?? ''));
    const explicitDeadline = extractRealDeadline(`${title}\n${rawDescription}\n${rawFullText}`);
    const imageUrl = isSafeHttpUrl(link) ? extractImageFromRssBlock(block, link) : null;

    if (title && link && isSafeHttpUrl(link)) {
      entries.push({
        title,
        description,
        institution: stripXmlHtml(authorMatch?.[1] ?? '') || parsedSourceName,
        link,
        publishedAt: pubDate,
        explicitDeadline,
        tags,
        isClosed: tags.some((t) => /closed|encerrad/i.test(t)),
        imageUrl,
      });
    }
  }
  return entries;
}

async function fetchCandidatesFromSourceWithRetry(src: {
  name: string;
  url: string;
  platform: string;
}): Promise<RawCandidateItem[]> {
  try {
    return await fetchCandidatesFromSource(src);
  } catch (firstErr) {
    await new Promise((resolve) => setTimeout(resolve, 650));
    try {
      return await fetchCandidatesFromSource(src);
    } catch {
      throw firstErr;
    }
  }
}

async function fetchCandidatesFromSource(src: {
  name: string;
  url: string;
  platform: string;
}): Promise<RawCandidateItem[]> {
  let targetUrl = src.url;
  if (targetUrl.includes('/wp-json/wp/v2/posts') && !targetUrl.includes('_embed')) {
    targetUrl = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}_embed=1`;
  }

  const { text, contentType } = await safeOutboundFetch(targetUrl, {
    timeoutMs: 9000,
    maxBytes: 4 * 1024 * 1024,
    maxRedirects: 3,
  });

  // 0. Zindi Africa Active Data Science & AI Competitions API
  if (src.url.includes('api.zindi.africa/v1/competitions')) {
    const json = JSON.parse(text) as {
      data?: Array<{
        id?: string;
        title?: string;
        subtitle?: string;
        end_time?: string;
        reward?: string;
        image?: string;
        organization?: { name?: string };
      }>;
    };
    return (json.data ?? [])
      .filter((c) => c.id && c.title)
      .slice(0, 6)
      .map((c) => ({
        title: c.title!,
        description: `${c.subtitle || 'Competição de Ciência de Dados e Inteligência Artificial na plataforma Zindi Africa.'}${c.reward ? ` Prémio: ${c.reward}.` : ''}`,
        institution: c.organization?.name || 'Zindi Africa',
        link: `https://zindi.africa/competitions/${c.id}`,
        publishedAt: new Date().toISOString().slice(0, 10),
        explicitDeadline: parseIsoPubDate(c.end_time),
        explicitLocation: 'África / Online',
        explicitModality: 'Online',
        tags: ['hackathon', 'ai', 'competition', 'africa'],
        imageUrl: sanitizeExtractedImageUrl(c.image),
        imageOrigin: 'zindi.africa',
      }));
  }

  // 1. Devpost Hackathons JSON API
  if (src.url.includes('devpost.com/api/hackathons')) {
    const json = JSON.parse(text) as {
      hackathons?: Array<{
        title?: string;
        url?: string;
        open_state?: string;
        thumbnail_url?: string;
        displayed_location?: { location?: string };
        submission_period_dates?: string;
        organization_name?: string;
        themes?: Array<{ name?: string }>;
      }>;
    };
    return (json.hackathons ?? [])
      .filter((h) => h.open_state === 'open' && h.title && h.url)
      .slice(0, 6)
      .map((h) => ({
        title: h.title!,
        description: `Hackathon aberto para submissões (${h.submission_period_dates || 'Em curso'}). Temas: ${(h.themes ?? []).map((t) => t.name).filter(Boolean).join(', ') || 'Tecnologia e Inovação'}.`,
        institution: h.organization_name || 'Devpost Hackathon',
        link: h.url!,
        publishedAt: new Date().toISOString().slice(0, 10),
        explicitDeadline: extractRealDeadline(h.submission_period_dates || ''),
        explicitLocation: h.displayed_location?.location || 'Online',
        explicitModality:
          h.displayed_location?.location?.toLowerCase() === 'online' ? 'Online' : 'Híbrido',
        tags: ['hackathon', ...(h.themes ?? []).map((t) => t.name ?? '')],
        imageUrl: sanitizeExtractedImageUrl(h.thumbnail_url, h.url),
        imageOrigin: 'devpost.com',
      }));
  }

  // 2. GDG Luanda / Google Developer Groups & CNCF Bevy Events API
  if (
    src.url.includes('gdg.community.dev/api/') ||
    src.url.includes('community.cncf.io/api/')
  ) {
    const isCncf = src.url.includes('community.cncf.io');
    const json = JSON.parse(text) as {
      results?: Array<{
        id?: number;
        title?: string;
        chapter_title?: string;
        description_short?: string;
        start_date?: string;
        end_date?: string;
        audience_type?: string;
        static_url?: string;
        is_virtual_event?: boolean;
        cropped_banner_url?: string;
        banner?: string;
        cropped_picture_url?: string;
        picture?: string | { url?: string };
      }>;
    };
    const results = json.results ?? [];
    const prioritized = results.filter((e) =>
      /angola|luanda|benguela|huambo|lubango|africa|áfrica|nigeria|kenya|ghana|south africa|mozambique|cabo verde|portugal|brasil|brazil/i.test(
        `${e.chapter_title ?? ''} ${e.title ?? ''} ${e.description_short ?? ''}`,
      ),
    );
    const selected = (prioritized.length >= 6 ? prioritized : [...prioritized, ...results]).slice(0, 16);
    const seenIds = new Set<string>();
    return selected
      .filter((e) => {
        if (!e.title) return false;
        const key = String(e.id ?? e.title);
        if (seenIds.has(key)) return false;
        seenIds.add(key);
        return true;
      })
      .map((e) => {
        const eventPic =
          e.cropped_banner_url ||
          e.banner ||
          e.cropped_picture_url ||
          (typeof e.picture === 'string' ? e.picture : e.picture?.url);
        return {
          title: e.title!,
          description: stripXmlHtml(
            e.description_short ||
              `Actividade e encontro comunitário organizado por ${e.chapter_title || (isCncf ? 'Cloud Native Computing Foundation' : 'Google Developer Groups')}.`,
          ),
          institution: e.chapter_title || (isCncf ? 'CNCF Community' : 'Google Developer Groups'),
          link:
            e.static_url ||
            (isCncf
              ? `https://community.cncf.io/events/details/${e.id}/`
              : `https://gdg.community.dev/events/details/${e.id}/`),
          publishedAt: parseIsoPubDate(e.start_date),
          explicitDeadline: parseIsoPubDate(e.end_date || e.start_date),
          explicitLocation: /luanda/i.test(e.chapter_title || '')
            ? 'Luanda, Angola'
            : e.is_virtual_event
              ? 'Online'
              : e.chapter_title || (isCncf ? 'CNCF Online / Global' : 'Comunidade GDG'),
          explicitModality: e.is_virtual_event ? 'Online' : 'Presencial',
          tags: [
            isCncf ? 'cncf' : 'gdg',
            'meetup',
            'workshop',
            isCncf ? 'cloud' : 'google',
            e.chapter_title ?? '',
          ],
          imageUrl: sanitizeExtractedImageUrl(eventPic),
          imageOrigin: isCncf ? 'community.cncf.io' : 'gdg.community.dev',
        };
      });
  }

  // 3. Remotive Remote Jobs API
  if (src.url.includes('remotive.com/api/remote-jobs')) {
    const json = JSON.parse(text) as {
      jobs?: Array<{
        title?: string;
        company_name?: string;
        company_logo?: string;
        company_logo_url?: string;
        url?: string;
        publication_date?: string;
        candidate_required_location?: string;
        description?: string;
        tags?: string[];
      }>;
    };
    return (json.jobs ?? [])
      .filter((j) => {
        if (!j.title || !j.url) return false;
        const loc = (j.candidate_required_location ?? '').toLowerCase();
        const eligible =
          loc.includes('worldwide') || loc.includes('anywhere') || loc.includes('africa') || loc.includes('emea');
        const tech = /(developer|engineer|software|frontend|backend|react|python|data|qa|devops|support|junior)/i.test(
          j.title,
        );
        return eligible && tech;
      })
      .slice(0, 4)
      .map((j) => ({
        title: j.title!,
        description: stripXmlHtml(j.description || `Vaga tecnológica remota (${j.candidate_required_location || 'Worldwide'}).`),
        institution: (j.company_name || 'Empresa Remota').trim(),
        link: j.url!,
        publishedAt: parseIsoPubDate(j.publication_date),
        explicitDeadline: null,
        explicitLocation: `Remoto (${j.candidate_required_location || 'Worldwide'})`,
        explicitModality: 'Online',
        tags: ['developer', 'software', ...(j.tags ?? [])],
        imageUrl: sanitizeExtractedImageUrl(j.company_logo_url || j.company_logo),
        imageOrigin: 'remotive.com',
      }));
  }

  // 4. WordPress REST API JSON (/wp-json/wp/v2/posts)
  if (contentType.includes('application/json') || text.trim().startsWith('[')) {
    const posts = JSON.parse(text) as Array<{
      date?: string;
      link?: string;
      title?: { rendered?: string };
      excerpt?: { rendered?: string };
      content?: { rendered?: string };
      jetpack_featured_media_url?: string;
      yoast_head_json?: { og_image?: Array<{ url?: string }> };
      _embedded?: {
        'wp:featuredmedia'?: Array<{
          source_url?: string;
          media_details?: {
            sizes?: {
              large?: { source_url?: string };
              medium_large?: { source_url?: string };
              full?: { source_url?: string };
            };
          };
        }>;
      };
    }>;
    if (Array.isArray(posts)) {
      return posts
        .filter((p) => p.title?.rendered && p.link)
        .slice(0, 30)
        .map((p) => {
          const title = stripXmlHtml(p.title?.rendered ?? '');
          const excerpt = stripXmlHtml(p.excerpt?.rendered ?? '');
          const fullContent = stripXmlHtml(p.content?.rendered ?? '');
          const wpImage = extractImageFromWordPressPost(p, p.link);
          return {
            title,
            description:
              fullContent.length > excerpt.length + 80 ? fullContent : excerpt || fullContent,
            institution: '',
            link: p.link!,
            publishedAt: parseIsoPubDate(p.date),
            explicitDeadline: extractRealDeadline(`${title}\n${excerpt}\n${fullContent}`),
            tags: [],
            imageUrl: wpImage,
            imageOrigin: wpImage && p.link ? new URL(p.link).hostname.replace(/^www\./, '') : null,
          };
        });
    }
  }

  // 5. Standard RSS / Atom XML
  return extractRssOrAtomEntries(text);
}

export async function runAutomatedCollection(
  actor: { uid: string; email: string } = {
    uid: 'system-scheduler',
    email: 'sistema@riverradar.ao',
  },
  options: { skipRecentMinutes?: number } = {},
): Promise<CollectionRunSummary> {
  if (activeCollectionPromise) {
    return activeCollectionPromise;
  }

  activeCollectionPromise = executeCollection(actor, options).finally(() => {
    lastCollectionFinishedAt = Date.now();
    activeCollectionPromise = null;
    invalidateAllPublicCaches();
  });
  return activeCollectionPromise;
}

async function executeCollection(
  actor: { uid: string; email: string },
  options: { skipRecentMinutes?: number } = {},
): Promise<CollectionRunSummary> {
  await ensureSystemInitialized();
  await expireOutdatedOpportunities(actor);

  const rawActiveSources = await db
    .select()
    .from(sources)
    .where(eq(sources.status, 'active'));

  const scopeRank = (region: string) =>
    region === 'Angola' ? 1 : region === 'África' ? 2 : 3;
  const activeSources = [...rawActiveSources].sort(
    (a, b) => scopeRank(a.regionFocus) - scopeRank(b.regionFocus),
  );

  const summary: CollectionRunSummary = {
    sourcesChecked: activeSources.length,
    itemsEvaluated: 0,
    newOpportunitiesAdded: 0,
    duplicatesSkipped: 0,
    details: [],
  };

  if (activeSources.length === 0) {
    return summary;
  }

  const existingRows = await db
    .select({
      contentHash: opportunities.contentHash,
      sourceUrl: opportunities.sourceUrl,
      title: opportunities.title,
    })
    .from(opportunities);
  const existingHashes = new Set(existingRows.map((o) => o.contentHash));
  const existingUrls = new Set(existingRows.map((o) => o.sourceUrl));
  const existingNormalizedTitles = new Set(
    existingRows.map((o) =>
      o.title
        .toLowerCase()
        .replace(/^the\s+/i, '')
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 34),
    ),
  );
  const todayIso = new Date().toISOString().slice(0, 10);
  const skipRecentMs =
    typeof options.skipRecentMinutes === 'number' && options.skipRecentMinutes > 0
      ? options.skipRecentMinutes * 60 * 1000
      : 0;
  const nowMs = Date.now();

  // Pre-fetch eligible remote feeds with bounded concurrency (5 at a time)
  const prefetchedCandidates = new Map<
    number,
    { candidates?: RawCandidateItem[]; error?: unknown; skippedRecent?: boolean }
  >();
  const eligibleToFetch = activeSources.filter((src) => {
    if (src.supportsAutoCollection === false) return false;
    if (
      skipRecentMs > 0 &&
      src.lastSuccessAt &&
      nowMs - new Date(src.lastSuccessAt).getTime() < skipRecentMs
    ) {
      prefetchedCandidates.set(src.id, { skippedRecent: true });
      return false;
    }
    return true;
  });

  const BATCH_SIZE = 5;
  for (let i = 0; i < eligibleToFetch.length; i += BATCH_SIZE) {
    const batch = eligibleToFetch.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (src) => {
        try {
          const candidates = await fetchCandidatesFromSourceWithRetry(src);
          prefetchedCandidates.set(src.id, { candidates });
        } catch (error) {
          prefetchedCandidates.set(src.id, { error });
        }
      }),
    );
  }

  for (const src of activeSources) {
    const startedAt = Date.now();
    if (src.supportsAutoCollection === false) {
      await db
        .update(sources)
        .set({
          collectionStatus: 'limited',
          lastCheckedAt: new Date(),
        })
        .where(eq(sources.id, src.id));
      await db.insert(sourceCollectionRuns).values({
        sourceId: src.id,
        sourceName: src.name,
        originType: src.originType || 'restricted_platform',
        status: 'limited',
        itemsEvaluated: 0,
        itemsAdded: 0,
        duplicatesSkipped: 0,
        errorMessage: src.lastError || 'Requer API oficial/OAuth da plataforma.',
        durationMs: Date.now() - startedAt,
      });
      summary.details.push({
        sourceName: src.name,
        status: 'no_new_items',
        message: 'Recolha automática limitada (requer API oficial/OAuth).',
      });
      continue;
    }

    const prefetched = prefetchedCandidates.get(src.id);
    if (prefetched?.skippedRecent) {
      summary.details.push({
        sourceName: src.name,
        status: 'no_new_items',
        message: 'Fonte verificada recentemente (cache de recolha ativa).',
      });
      continue;
    }

    let sourceEvaluated = 0;
    let sourceDuplicates = 0;
    try {
      if (prefetched?.error) {
        throw prefetched.error;
      }
      const candidates = prefetched?.candidates ?? (await fetchCandidatesFromSourceWithRetry(src));

      if (candidates.length === 0) {
        await db
          .update(sources)
          .set({
            lastCheckedAt: new Date(),
            lastSuccessAt: new Date(),
            collectionStatus: 'no_new_items',
            lastError: '',
            consecutiveFailures: 0,
          })
          .where(eq(sources.id, src.id));

        await db.insert(sourceCollectionRuns).values({
          sourceId: src.id,
          sourceName: src.name,
          originType: src.originType || 'official_direct',
          status: 'no_new_items',
          itemsEvaluated: 0,
          itemsAdded: 0,
          duplicatesSkipped: 0,
          errorMessage: '',
          durationMs: Date.now() - startedAt,
        });

        summary.details.push({
          sourceName: src.name,
          status: 'no_new_items',
          message: 'Nenhuma entrada estruturada encontrada nesta verificação.',
        });
        continue;
      }

      let addedForSource = 0;
      let addedImportantForSource = 0;

      for (const candidate of candidates) {
        summary.itemsEvaluated += 1;
        sourceEvaluated += 1;

        if (candidate.isClosed) continue;
        if (isIrrelevantOrRoundup(candidate.title, candidate.description, candidate.tags ?? [])) {
          continue;
        }
        const combined = `${candidate.title} ${candidate.description} ${(candidate.tags ?? []).join(' ')}`;
        const isOpportunity = RELEVANT_OPPORTUNITY_RE.test(combined);
        const maxImportantForSource = src.regionFocus === 'Angola' ? 5 : 2;
        const isCredibleImportantInfo =
          !isOpportunity &&
          src.credibilityScore >= 90 &&
          IMPORTANT_INFO_RE.test(combined) &&
          addedImportantForSource < maxImportantForSource;

        if (!isOpportunity && !isCredibleImportantInfo) {
          continue;
        }

        const itemType: 'opportunity' | 'important_info' = isOpportunity
          ? 'opportunity'
          : 'important_info';

        // Strict active-only check: skip anything whose real deadline has already passed
        if (
          candidate.explicitDeadline &&
          /^\d{4}-\d{2}-\d{2}$/.test(candidate.explicitDeadline) &&
          candidate.explicitDeadline < todayIso
        ) {
          continue;
        }

        const effectiveDefaultScope =
          src.url.includes('gdg.community.dev') || src.url.includes('news.google.com')
            ? 'Internacional'
            : src.regionFocus;
        const classified = classifyCandidate(
          candidate,
          effectiveDefaultScope,
          src.name,
          itemType,
        );
        if (src.url.includes('news.google.com') && src.regionFocus === 'Angola' && classified.scope !== 'Angola') {
          continue;
        }
        const safeCandidateUrl = isSafeHttpUrl(candidate.link);
        if (!safeCandidateUrl) {
          continue;
        }
        const securityCheck = assessOpportunitySecurity(
          classified.title,
          classified.description,
          safeCandidateUrl,
        );
        if (!securityCheck.safe) {
          continue;
        }

        const contentHash = computeContentHash(classified.title, classified.institution);
        const normalizedTitleKey = classified.title
          .toLowerCase()
          .replace(/^the\s+/i, '')
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 34);

        if (
          existingHashes.has(contentHash) ||
          existingUrls.has(safeCandidateUrl) ||
          existingNormalizedTitles.has(normalizedTitleKey)
        ) {
          summary.duplicatesSkipped += 1;
          sourceDuplicates += 1;
          continue;
        }

        let resolvedImageUrl = sanitizeExtractedImageUrl(candidate.imageUrl, safeCandidateUrl);
        let resolvedImageOrigin = candidate.imageOrigin || null;
        let resolvedImageRights = resolvedImageUrl
          ? 'Imagem oficial associada à publicação na fonte original'
          : null;

        if (!resolvedImageUrl) {
          const og = await fetchOfficialArticleImage(safeCandidateUrl);
          if (og) {
            resolvedImageUrl = og.imageUrl;
            resolvedImageOrigin = og.imageOrigin;
            resolvedImageRights = og.imageRights;
          }
        } else if (!resolvedImageOrigin) {
          try {
            resolvedImageOrigin = new URL(safeCandidateUrl).hostname.replace(/^www\./, '');
          } catch {
            resolvedImageOrigin = src.name;
          }
        }

        // Enrich short informative/news entries with full multi-paragraph readable body
        if (
          (classified.itemType === 'important_info' || classified.description.length < 480) &&
          classified.description.length < 680
        ) {
          const richBody = await fetchRichArticleText(safeCandidateUrl);
          if (richBody && richBody.length > classified.description.length + 120) {
            classified.description = richBody;
          }
        }

        const inferredTax = inferAreaAndSpecialtiesFromText(
          classified.title,
          classified.description,
          classified.category,
          classified.interests,
        );

        const created = await createOpportunityAdmin(
          {
            itemType: classified.itemType,
            language: classified.language,
            title: classified.title,
            description: classified.description,
            institution: classified.institution,
            category: classified.category,
            area: inferredTax.area,
            specialties: inferredTax.specialties,
            scope: classified.scope,
            location: classified.location,
            modality: classified.modality,
            experienceLevel: classified.experienceLevel,
            requirements: classified.requirements,
            benefits: classified.benefits,
            interests: classified.interests,
            deadline: classified.deadline,
            publishedAt: classified.publishedAt,
            verificationStatus: securityCheck.suspicious
              ? 'Suspeita ou rejeitada'
              : src.platform === 'API Oficial' && src.credibilityScore >= 95
                ? 'Confirmada'
                : 'Pendente de verificação',
            sourceId: src.id,
            sourceUrl: safeCandidateUrl,
            sourceChannel: src.platform,
            imageUrl: resolvedImageUrl,
            imageOrigin: resolvedImageOrigin,
            imageRights: resolvedImageRights,
            featured: !securityCheck.suspicious && classified.scope === 'Angola',
          },
          actor,
        );

        existingHashes.add(created.contentHash);
        existingUrls.add(created.sourceUrl);
        existingNormalizedTitles.add(normalizedTitleKey);
        addedForSource += 1;
        if (itemType === 'important_info') {
          addedImportantForSource += 1;
        }
        summary.newOpportunitiesAdded += 1;

        const maxPerSource =
          src.regionFocus === 'Angola' ? 12 : src.platform === 'API Oficial' ? 6 : 4;
        if (addedForSource >= maxPerSource) break;
      }

      const runStatus = addedForSource > 0 ? 'ok' : 'no_new_items';
      await db
        .update(sources)
        .set({
          itemsCollected: src.itemsCollected + addedForSource,
          lastCheckedAt: new Date(),
          lastSuccessAt: new Date(),
          collectionStatus: runStatus,
          lastError: '',
          consecutiveFailures: 0,
        })
        .where(eq(sources.id, src.id));

      await db.insert(sourceCollectionRuns).values({
        sourceId: src.id,
        sourceName: src.name,
        originType: src.originType || 'official_direct',
        status: runStatus,
        itemsEvaluated: sourceEvaluated,
        itemsAdded: addedForSource,
        duplicatesSkipped: sourceDuplicates,
        errorMessage: '',
        durationMs: Date.now() - startedAt,
      });

      summary.details.push({
        sourceName: src.name,
        status: runStatus,
        message:
          addedForSource > 0
            ? `${addedForSource} nova(s) oportunidade(s) real(is) recolhida(s) e validada(s).`
            : 'Sem novas oportunidades válidas nesta verificação.',
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Fonte inacessível no momento.';
      await db
        .update(sources)
        .set({
          lastCheckedAt: new Date(),
          collectionStatus: 'error',
          lastError: errMsg.slice(0, 300),
          consecutiveFailures: (src.consecutiveFailures ?? 0) + 1,
        })
        .where(eq(sources.id, src.id));

      await db.insert(sourceCollectionRuns).values({
        sourceId: src.id,
        sourceName: src.name,
        originType: src.originType || 'official_direct',
        status: 'unreachable',
        itemsEvaluated: sourceEvaluated,
        itemsAdded: 0,
        duplicatesSkipped: sourceDuplicates,
        errorMessage: errMsg.slice(0, 300),
        durationMs: Date.now() - startedAt,
      });

      summary.details.push({
        sourceName: src.name,
        status: 'unreachable',
        message: `Não foi possível aceder à fonte (${errMsg}).`,
      });
    }
  }

  return summary;
}

export async function enrichMissingOpportunityImages(limit = 160): Promise<{
  checked: number;
  updated: number;
}> {
  const candidates = await db
    .select({
      id: opportunities.id,
      sourceId: opportunities.sourceId,
      sourceUrl: opportunities.sourceUrl,
      title: opportunities.title,
    })
    .from(opportunities)
    .where(and(isNull(opportunities.imageUrl), notLike(opportunities.sourceUrl, '%news.google.com%')))
    .orderBy(
      sql`CASE ${opportunities.scope} WHEN 'Angola' THEN 1 WHEN 'África' THEN 2 ELSE 3 END`,
      desc(opportunities.createdAt),
    )
    .limit(limit);

  if (candidates.length === 0) {
    return { checked: 0, updated: 0 };
  }

  // First build a lookup map of link -> official image from structured feeds (WP _embed, Zindi, Devpost, GDG, CNCF, Remotive)
  const structuredUrlToImage = new Map<string, { imageUrl: string; imageOrigin: string }>();
  const sourceIds = Array.from(
    new Set(candidates.map((c) => c.sourceId).filter((id): id is number => typeof id === 'number')),
  );
  if (sourceIds.length > 0) {
    const activeSources = await db.select().from(sources);
    const matchingSources = activeSources.filter(
      (s) =>
        sourceIds.includes(s.id) &&
        (s.url.includes('/wp-json/') ||
          s.url.includes('api.zindi.africa') ||
          s.url.includes('devpost.com/api/') ||
          s.url.includes('gdg.community.dev/api/') ||
          s.url.includes('community.cncf.io/api/') ||
          s.url.includes('remotive.com/api/') ||
          s.url.includes('/feed') ||
          s.url.includes('/rss')),
    );

    const FEED_BATCH = 4;
    for (let i = 0; i < matchingSources.length; i += FEED_BATCH) {
      const slice = matchingSources.slice(i, i + FEED_BATCH);
      await Promise.all(
        slice.map(async (src) => {
          try {
            const items = await fetchCandidatesFromSource(src);
            for (const item of items) {
              if (item.link && item.imageUrl) {
                const origin = item.imageOrigin || new URL(item.link).hostname.replace(/^www\./, '');
                structuredUrlToImage.set(item.link, { imageUrl: item.imageUrl, imageOrigin: origin });
                structuredUrlToImage.set(item.link.replace(/\/+$/, ''), {
                  imageUrl: item.imageUrl,
                  imageOrigin: origin,
                });
              }
            }
          } catch {
            // Fall back to direct article OpenGraph fetch below
          }
        }),
      );
    }
  }

  let updated = 0;
  const BATCH = 6;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async (row) => {
        const directMatch =
          structuredUrlToImage.get(row.sourceUrl) ??
          structuredUrlToImage.get(row.sourceUrl.replace(/\/+$/, ''));

        const resolved = directMatch
          ? {
              imageUrl: directMatch.imageUrl,
              imageOrigin: directMatch.imageOrigin,
              imageRights: 'Imagem oficial associada à publicação na fonte original',
            }
          : await fetchOfficialArticleImage(row.sourceUrl);

        if (resolved?.imageUrl) {
          await db
            .update(opportunities)
            .set({
              imageUrl: resolved.imageUrl,
              imageOrigin: resolved.imageOrigin,
              imageRights: resolved.imageRights,
            })
            .where(eq(opportunities.id, row.id));
          updated += 1;
        }
      }),
    );
  }

  if (updated > 0) {
    invalidateOpportunityCaches();
  }

  return { checked: candidates.length, updated };
}

export async function ensureRealOpportunitiesPopulated(): Promise<void> {
  try {
    await ensureSystemInitialized();
    const totalRes = await db.select({ total: count() }).from(opportunities);
    const total = totalRes[0]?.total ?? 0;
    if (total === 0) {
      await runAutomatedCollection();
    }
  } catch (err) {
    console.error('Initial real-opportunity collection failed:', err);
  }
}
