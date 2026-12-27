import { isSafeHttpUrl } from '../shared/sanitize.ts';
import { safeOutboundFetch } from './security.ts';

const REJECTED_IMAGE_PATTERNS = [
  /\.svg(?:\?|$)/i,
  /\.ico(?:\?|$)/i,
  /s\.w\.org\/images\/core\/emoji/i,
  /gravatar\.com\/avatar/i,
  /doubleclick\.net/i,
  /facebook\.com\/tr\b/i,
  /google-analytics\.com/i,
  /\/(?:1x1|pixel|spacer|blank)\.(?:gif|png|jpg)/i,
  /favicon(?:-\d+x\d+)?\.(?:png|ico)/i,
  // Google News generic brand icon returned for all news.google.com redirects
  /lh3\.googleusercontent\.com\/J6_coF/i,
  /gstatic\.com\/images\/branding/i,
  /news\.google\.com\/.*logo/i,
];

function decodeSimpleEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#038;/g, '&')
    .replace(/&apos;|&#039;/g, "'")
    .trim();
}

export function sanitizeExtractedImageUrl(
  rawUrl: string | null | undefined,
  baseUrl?: string,
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let candidate = decodeSimpleEntities(rawUrl);
  if (!candidate || candidate.startsWith('data:')) return null;

  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (baseUrl && !/^https?:\/\//i.test(candidate)) {
    try {
      candidate = new URL(candidate, baseUrl).toString();
    } catch {
      return null;
    }
  }

  // Browser CSP enforces img-src 'self' data: https:; upgrade http:// cleanly
  if (/^http:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  const safe = isSafeHttpUrl(candidate);
  if (!safe) return null;

  if (REJECTED_IMAGE_PATTERNS.some((re) => re.test(safe))) {
    return null;
  }

  return safe;
}

export function extractYouTubeVideoId(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0];
      return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts') && parts[1]) {
        return /^[A-Za-z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractYouTubeThumbnail(rawUrl: string | null | undefined): string | null {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) return null;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function extractFirstHtmlImgSrc(html: string | null | undefined, baseUrl?: string): string | null {
  if (!html) return null;
  const imgTags = html.match(/<img\b[^>]*>/gi) ?? [];
  for (const tag of imgTags) {
    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const heightMatch = tag.match(/\bheight=["']?(\d+)/i);
    if (widthMatch && Number(widthMatch[1]) > 0 && Number(widthMatch[1]) < 48) continue;
    if (heightMatch && Number(heightMatch[1]) > 0 && Number(heightMatch[1]) < 48) continue;

    const srcMatch =
      tag.match(/\bdata-src=["']([^"']+)["']/i) ??
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ??
      tag.match(/\bsrc=["']([^"']+)["']/i);
    const sanitized = sanitizeExtractedImageUrl(srcMatch?.[1], baseUrl);
    if (sanitized) return sanitized;
  }
  return null;
}

export function extractImageFromRssBlock(xmlBlock: string, articleUrl?: string): string | null {
  const ytThumb = extractYouTubeThumbnail(articleUrl);
  if (ytThumb) return ytThumb;

  const mediaCandidates: Array<{ url: string; width: number }> = [];

  for (const m of xmlBlock.matchAll(/<media:(?:content|thumbnail)\b[^>]*>/gi)) {
    const tag = m[0];
    const urlMatch = tag.match(/\burl=["']([^"']+)["']/i);
    const mediumMatch = tag.match(/\bmedium=["']([^"']+)["']/i);
    const typeMatch = tag.match(/\btype=["']([^"']+)["']/i);
    if (mediumMatch && mediumMatch[1].toLowerCase() !== 'image') continue;
    if (typeMatch && !typeMatch[1].toLowerCase().startsWith('image/')) continue;
    const widthMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const sanitized = sanitizeExtractedImageUrl(urlMatch?.[1], articleUrl);
    if (sanitized) {
      mediaCandidates.push({ url: sanitized, width: Number(widthMatch?.[1] ?? 0) });
    }
  }

  for (const m of xmlBlock.matchAll(/<enclosure\b[^>]*>/gi)) {
    const tag = m[0];
    const urlMatch = tag.match(/\burl=["']([^"']+)["']/i);
    const typeMatch = tag.match(/\btype=["']([^"']+)["']/i);
    const rawUrl = urlMatch?.[1] ?? '';
    const looksLikeImg =
      (typeMatch && typeMatch[1].toLowerCase().startsWith('image/')) ||
      /\.(jpe?g|png|webp|avif)(?:\?|$)/i.test(rawUrl);
    if (!looksLikeImg) continue;
    const sanitized = sanitizeExtractedImageUrl(rawUrl, articleUrl);
    if (sanitized) {
      mediaCandidates.push({ url: sanitized, width: 400 });
    }
  }

  const itunesImg = xmlBlock.match(/<itunes:image\b[^>]*\bhref=["']([^"']+)["']/i);
  if (itunesImg?.[1]) {
    const sanitized = sanitizeExtractedImageUrl(itunesImg[1], articleUrl);
    if (sanitized) mediaCandidates.push({ url: sanitized, width: 300 });
  }

  if (mediaCandidates.length > 0) {
    mediaCandidates.sort((a, b) => b.width - a.width);
    return mediaCandidates[0].url;
  }

  const contentEncoded = xmlBlock.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i)?.[1];
  const fromContent = extractFirstHtmlImgSrc(decodeSimpleEntities(contentEncoded ?? ''), articleUrl);
  if (fromContent) return fromContent;

  const descBody = xmlBlock.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i)?.[1];
  return extractFirstHtmlImgSrc(decodeSimpleEntities(descBody ?? ''), articleUrl);
}

export function extractImageFromWordPressPost(
  post: {
    link?: string;
    jetpack_featured_media_url?: string;
    excerpt?: { rendered?: string };
    content?: { rendered?: string };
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
  },
  articleUrl?: string,
): string | null {
  const baseUrl = articleUrl || post.link;
  const media = post._embedded?.['wp:featuredmedia']?.[0];
  const embeddedUrl =
    media?.media_details?.sizes?.medium_large?.source_url ||
    media?.media_details?.sizes?.large?.source_url ||
    media?.source_url ||
    media?.media_details?.sizes?.full?.source_url;

  const directCandidates = [
    embeddedUrl,
    post.jetpack_featured_media_url,
    post.yoast_head_json?.og_image?.[0]?.url,
  ];
  for (const cand of directCandidates) {
    const clean = sanitizeExtractedImageUrl(cand, baseUrl);
    if (clean) return clean;
  }

  return (
    extractFirstHtmlImgSrc(post.content?.rendered, baseUrl) ||
    extractFirstHtmlImgSrc(post.excerpt?.rendered, baseUrl)
  );
}

function readMetaContent(html: string, keyNames: string[]): string | null {
  const metaTags = html.match(/<(?:meta|link)\b[^>]*>/gi) ?? [];
  for (const name of keyNames) {
    for (const tag of metaTags) {
      const lowerTag = tag.toLowerCase();
      const hasAttr =
        lowerTag.includes(`property="${name}"`) ||
        lowerTag.includes(`property='${name}'`) ||
        lowerTag.includes(`name="${name}"`) ||
        lowerTag.includes(`name='${name}'`) ||
        lowerTag.includes(`rel="${name}"`) ||
        lowerTag.includes(`rel='${name}'`);
      if (!hasAttr) continue;
      const valMatch =
        tag.match(/\bcontent=["']([^"']+)["']/i) ?? tag.match(/\bhref=["']([^"']+)["']/i);
      if (valMatch?.[1]) return valMatch[1];
    }
  }
  return null;
}

export function extractImageFromHtml(html: string, articleUrl: string): string | null {
  if (!html) return null;
  const candidates = [
    readMetaContent(html, ['og:image:secure_url']),
    readMetaContent(html, ['og:image']),
    readMetaContent(html, ['twitter:image:src', 'twitter:image']),
    readMetaContent(html, ['image_src']),
  ];

  for (const cand of candidates) {
    const clean = sanitizeExtractedImageUrl(cand, articleUrl);
    if (clean) return clean;
  }

  return null;
}

export interface ExtractedArticleImage {
  imageUrl: string;
  imageOrigin: string;
  imageRights: string;
}

export async function fetchOfficialArticleImage(
  articleUrl: string,
): Promise<ExtractedArticleImage | null> {
  const safeUrl = isSafeHttpUrl(articleUrl);
  if (!safeUrl) return null;

  const ytThumb = extractYouTubeThumbnail(safeUrl);
  if (ytThumb) {
    return {
      imageUrl: ytThumb,
      imageOrigin: 'YouTube Oficial',
      imageRights: 'Miniatura oficial da publicação',
    };
  }

  let parsedHost = '';
  try {
    parsedHost = new URL(safeUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }

  // Google News wrapper links do not expose the target publisher's article image reliably
  if (parsedHost === 'news.google.com') {
    return null;
  }

  try {
    const { text, finalUrl } = await safeOutboundFetch(safeUrl, {
      timeoutMs: 4500,
      maxBytes: 350_000,
      maxRedirects: 3,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    });

    const imageUrl = extractImageFromHtml(text, finalUrl);
    if (!imageUrl) return null;

    const finalHost = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
    return {
      imageUrl,
      imageOrigin: finalHost || parsedHost,
      imageRights: 'Imagem oficial associada à publicação na fonte original',
    };
  } catch {
    return null;
  }
}
