const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'ow.ly',
  'is.gd',
]);

const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
];

export function isPrivateOrInternalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;

  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata'
  ) {
    return true;
  }

  // IPv6 ULA / link-local / mapped loopback or private IPv4
  if (
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('::ffff:127.') ||
    lower.startsWith('::ffff:10.') ||
    lower.startsWith('::ffff:192.168.') ||
    lower.startsWith('::ffff:169.254.') ||
    /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(lower)
  ) {
    return true;
  }

  // IPv4 literal checks (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 100.64.0.0/10)
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    const c = Number(ipv4Match[3]);
    const d = Number(ipv4Match[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  // Reject dangerous schemes immediately
  if (/^(javascript|data|vbscript|file|ftp|blob):/i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (isPrivateOrInternalHost(parsed.hostname)) {
      return null;
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      return null;
    }

    for (const key of TRACKING_PARAMS) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isShortenedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return SHORTENER_HOSTS.has(parsed.hostname.toLowerCase().replace(/^www\./, ''));
  } catch {
    return false;
  }
}

export function assessOpportunitySecurity(
  title: string,
  description: string,
  sourceUrl: string,
): { safe: boolean; suspicious: boolean; reason?: string } {
  const safeUrl = isSafeHttpUrl(sourceUrl);
  if (!safeUrl) {
    return {
      safe: false,
      suspicious: true,
      reason: 'Ligação externa inválida ou protocolo inseguro bloqueado.',
    };
  }

  const combined = `${title} ${description}`.toLowerCase();

  if (/<script|onerror=|onload=|javascript:/i.test(combined)) {
    return {
      safe: false,
      suspicious: true,
      reason: 'Conteúdo potencialmente malicioso detetado e bloqueado.',
    };
  }

  const scamSignals = [
    'western union',
    'moneygram',
    'envie dinheiro',
    'send money to apply',
    'processing fee required',
    'taxa de inscrição via transferência',
    'pague para ser contratado',
    'pay to apply',
    'gift card',
  ];

  if (scamSignals.some((sig) => combined.includes(sig))) {
    return {
      safe: true,
      suspicious: true,
      reason: 'Sinalizada por conter pedidos financeiros incompatíveis com candidaturas oficiais.',
    };
  }

  if (isShortenedUrl(safeUrl)) {
    return {
      safe: true,
      suspicious: true,
      reason: 'Ligação encurtada sem destino transparente.',
    };
  }

  return { safe: true, suspicious: false };
}

export function cleanOpportunityTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/^\s*(?:urgente|breaking|hot|novo|atualização|atenção)\s*[:\-–]\s*/i, '')
    .replace(/\[\s*(?:…|\.\.\.)\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanOpportunityText(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = raw
    // Normalize Windows/Mac newlines first
    .replace(/\r\n?/g, '\n')
    // Strip emojis & feed icons
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    // Strip WordPress / RSS "The post ... first appeared on ..." boilerplate (full or truncated)
    .replace(/\bThe post\b[\s\S]*?(?:first appeared on|appeared first on)\s+(?:[^.\n]|\.[a-z]{2,})+\.?/gi, ' ')
    .replace(/\b(?:The pos|first appeared on|appeared first on)\b[\s\S]*$/gi, '')
    // Strip Portuguese/English "Continue Lendo ..." / "Read more" / "Click here" boilerplate
    .replace(/Continue\s+Lendo\s*["“]?[^"”]*["”]?/gi, ' ')
    .replace(/\b(?:Read more|Leia mais|Saiba mais aqui|Veja mais|Click here(?: to apply)?|Apply now)\s*[»>→]*\s*/gi, ' ')
    // Strip newsletter/group/promo spam lines
    .replace(/\b(?:Subscribe to our newsletter|Join our (?:WhatsApp|Telegram)[^.]*|Follow us on[^.]*)\.?/gi, ' ')
    // Strip noisy radar headers & boilerplate labels
    .replace(/📊?\s*RADAR DE OPORTUNIDADES\s*[-–]?\s*\d{2}\/\d{2}\/\d{4}/gi, ' ')
    .replace(/\bBrief description:\s*/gi, '')
    .replace(/\bHost Institution\(s\):\s*[^.]*$/gi, '')
    .replace(/\bWhat you[’']ll do\s*(?:\.\.\.|…)?\s*$/gi, '')
    .replace(/\[\s*(?:…|\.\.\.)\s*\]/g, '')
    // Preserve paragraph breaks while tidying inline whitespace
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .split('\n\n')
    .map((para) => para.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter((para) => para.length > 0)
    .join('\n\n')
    .trim();

  // If text ends with an awkward half-cut word + "...", trim cleanly back to last full sentence or word
  if (text.endsWith('...') && text.length > 80) {
    const withoutEllipsis = text.slice(0, -3).trim();
    const lastPeriod = withoutEllipsis.lastIndexOf('.');
    if (lastPeriod > withoutEllipsis.length * 0.55) {
      text = withoutEllipsis.slice(0, lastPeriod + 1).trim();
    } else {
      text = `${withoutEllipsis}...`;
    }
  }

  return text;
}

/**
 * Builds the canonical River Radar link for sharing opportunities/news externally.
 * External shares must always direct recipients to River Radar first (never the raw source URL).
 */
export function buildRiverRadarShareUrl(
  opportunityId: number | null | undefined,
  options?: { itemType?: 'opportunity' | 'important_info' | string | null; liveSessionId?: number | null },
): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://river-radar.onrender.com';

  if (options?.liveSessionId && Number.isInteger(options.liveSessionId) && options.liveSessionId > 0) {
    return `${origin}/?view=hub&liveSessionId=${options.liveSessionId}`;
  }

  if (opportunityId && Number.isInteger(opportunityId) && opportunityId > 0) {
    const viewParam = options?.itemType === 'important_info' ? 'view=important-info&' : '';
    return `${origin}/?${viewParam}opportunityId=${opportunityId}`;
  }

  return origin;
}
