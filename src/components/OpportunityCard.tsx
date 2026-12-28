import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Languages,
  Loader2,
  MapPin,
  MoreVertical,
  Share2,
  ShieldAlert,
  ThumbsDown,
  X,
} from 'lucide-react';
import { REPORT_REASONS } from '../shared/constants.ts';
import {
  cleanOpportunityText,
  cleanOpportunityTitle,
  isSafeHttpUrl,
} from '../shared/sanitize.ts';
import type { Opportunity, RecommendationMatch } from '../types/riverRadar.ts';

interface OpportunityCardProps {
  opportunity: Opportunity;
  variant?: 'featured' | 'compact' | 'list';
  animationIndex?: number;
  dataSaverMode?: boolean;
  recommendation?: RecommendationMatch;
  isSaved: boolean;
  onToggleSave: (id: number) => void;
  onSelect: (opportunity: Opportunity) => void;
  onTranslate?: (id: number) => Promise<Opportunity | null>;
  onFeedback?: (id: number, type: 'not_interested' | 'hide_source') => Promise<void>;
  onReport?: (id: number, reason: string, details?: string) => Promise<boolean>;
}

const STAGGER_DELAY_CLASSES = [
  '[animation-delay:0ms]',
  '[animation-delay:24ms]',
  '[animation-delay:48ms]',
  '[animation-delay:72ms]',
  '[animation-delay:96ms]',
  '[animation-delay:120ms]',
] as const;

export function formatDatePt(value: string | null | undefined): string {
  if (!value) return 'Não especificado';
  const trimmed = value.trim();
  if (
    trimmed.toLowerCase().includes('não especificado') ||
    trimmed.toLowerCase().includes('aberto') ||
    trimmed.toLowerCase().includes('informativo')
  ) {
    return trimmed;
  }
  const date = new Date(trimmed.includes('T') ? trimmed : `${trimmed}T00:00:00`);
  if (Number.isNaN(date.getTime())) return trimmed;
  return date.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCompactTime(value: string | null | undefined): string {
  if (!value) return 'Recente';
  const parsed = new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return 'Recente';
  const diffMs = Date.now() - parsed.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours >= 0 && diffHours < 24) {
    return diffHours <= 1 ? '1 h' : `${diffHours} h`;
  }
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays >= 1 && diffDays <= 7) {
    return diffDays === 1 ? '1 dia' : `${diffDays} dias`;
  }
  return parsed.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
}

function getInstitutionMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'RR';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

const OpportunityCardInner: React.FC<OpportunityCardProps> = ({
  opportunity,
  variant = 'compact',
  animationIndex = 0,
  dataSaverMode = false,
  isSaved,
  onToggleSave,
  onSelect,
  onTranslate,
  onFeedback,
  onReport,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTranslated, setShowTranslated] = useState(
    Boolean(opportunity.translatedTitlePt && opportunity.translatedDescriptionPt),
  );
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  useEffect(() => {
    setImgFailed(false);
  }, [opportunity.imageUrl]);

  useEffect(() => {
    if (opportunity.translatedTitlePt && opportunity.translatedDescriptionPt) {
      setShowTranslated(true);
    }
  }, [opportunity.id, opportunity.translatedTitlePt, opportunity.translatedDescriptionPt]);

  const state = opportunity.verificationStatus;
  const isExpired = state === 'Expirada' || opportunity.status === 'Expirada';
  const isSuspicious =
    state === 'Suspeita ou rejeitada' || opportunity.status === 'Suspeita ou rejeitada';
  const isImportantInfo = opportunity.itemType === 'important_info';
  const isForeign = Boolean(opportunity.language && opportunity.language !== 'pt');
  const hasTranslation = Boolean(
    opportunity.translatedTitlePt && opportunity.translatedDescriptionPt,
  );

  const rawDisplayTitle =
    showTranslated && hasTranslation ? opportunity.translatedTitlePt! : opportunity.title;
  const displayTitle = cleanOpportunityTitle(rawDisplayTitle) || rawDisplayTitle;

  const normalizedImageCandidate = opportunity.imageUrl
    ? opportunity.imageUrl.trim().startsWith('/')
      ? opportunity.imageUrl.trim()
      : opportunity.imageUrl.trim().replace(/^http:\/\//i, 'https://')
    : null;
  const safeOfficialImageUrl =
    normalizedImageCandidate &&
    (/^\/(?:api\/submissions\/\d+\/image|images\/[a-zA-Z0-9._-]+)$/.test(normalizedImageCandidate)
      ? normalizedImageCandidate
      : isSafeHttpUrl(normalizedImageCandidate));
  const hasOfficialImage = Boolean(!dataSaverMode && safeOfficialImageUrl && !imgFailed);

  const safeSourceUrl = isSafeHttpUrl(opportunity.sourceUrl);
  const compactDate = formatCompactTime(opportunity.publishedAt || opportunity.createdAt);
  const monogram = getInstitutionMonogram(opportunity.institution);

  const handleToggleTranslation = async () => {
    setTranslateError(null);
    if (showTranslated) {
      setShowTranslated(false);
      return;
    }
    if (hasTranslation) {
      setShowTranslated(true);
      return;
    }
    if (!onTranslate) return;
    setTranslating(true);
    try {
      const updated = await onTranslate(opportunity.id);
      if (updated?.translatedTitlePt) {
        setShowTranslated(true);
      } else {
        setTranslateError('Tradução indisponível.');
      }
    } catch {
      setTranslateError('Erro ao traduzir.');
    } finally {
      setTranslating(false);
    }
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const urlPart = safeSourceUrl ? `\nFonte oficial: ${safeSourceUrl}` : '';
    const shareText = `${displayTitle} — ${opportunity.institution}${urlPart}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: displayTitle,
          text: shareText,
          url: safeSourceUrl ?? undefined,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
      }
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Share cancelled
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onReport) return;
    setReporting(true);
    try {
      const ok = await onReport(opportunity.id, reportReason, reportDetails.trim());
      if (ok) {
        setReportOpen(false);
        setReportDetails('');
      }
    } finally {
      setReporting(false);
    }
  };

  const renderFooterRow = () => (
    <div className="mt-3 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => onSelect(opportunity)}
        className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[9px] font-bold text-[#0066FF] dark:text-[#38BDF8]">
          {monogram}
        </span>
        <span className="truncate text-xs font-medium text-slate-600 dark:text-slate-400">
          {opportunity.institution}
        </span>
        <span aria-hidden="true" className="text-xs text-slate-400 dark:text-slate-600 shrink-0">
          ·
        </span>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
          {translating
            ? 'A traduzir...'
            : showTranslated
              ? `PT · ${compactDate}`
              : compactDate}
        </span>
      </button>

      <div className="flex items-center gap-0.5 shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={handleShare}
          aria-label="Partilhar publicação"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          {shareCopied ? (
            <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Share2 className="h-4 w-4" />
          )}
        </button>

        <div className="relative">
          <button
            type="button"
            aria-label="Mais opções e detalhes"
            aria-expanded={menuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 bottom-11 z-40 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-2xl text-xs"
            >
              {/* Quick metadata summary tucked neatly inside ⋮ */}
              <div className="mb-1.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 px-3 py-2.5 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between gap-2 font-medium text-[#123D65] dark:text-[#38BDF8]">
                  <span className="truncate">{opportunity.category}</span>
                  <span className="shrink-0">{opportunity.scope}</span>
                </div>
                {opportunity.area && (
                  <p className="truncate text-[11px] text-[#64748B] dark:text-slate-400">
                    {opportunity.area}
                    {opportunity.specialties && opportunity.specialties.length > 0
                      ? ` · ${opportunity.specialties.slice(0, 2).join(', ')}`
                      : ''}
                  </p>
                )}
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate">
                    {opportunity.location} · {opportunity.modality}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 shrink-0" />
                    {isImportantInfo
                      ? 'Conteúdo informativo'
                      : `Prazo: ${formatDatePt(opportunity.deadline)}`}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    {isSuspicious ? (
                      <ShieldAlert className="h-3 w-3 text-red-500" />
                    ) : isExpired ? (
                      <Clock className="h-3 w-3 text-red-500" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    )}
                    <span>{state === 'Pendente de verificação' ? 'Pendente' : state}</span>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSelect(opportunity);
                }}
                className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Eye className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                <span>Ver detalhes completos</span>
              </button>

              {onTranslate && (
                <button
                  type="button"
                  disabled={translating}
                  onClick={async () => {
                    setMenuOpen(false);
                    await handleToggleTranslation();
                  }}
                  className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {translating ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#0066FF]" />
                  ) : (
                    <Languages className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                  )}
                  <span>
                    {showTranslated
                      ? 'Ver texto original'
                      : isForeign
                        ? `Traduzir para Português (${opportunity.language.toUpperCase()})`
                        : 'Traduzir para Português'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleSave(opportunity.id);
                }}
                className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bookmark
                  className={`h-4 w-4 ${isSaved ? 'fill-current text-[#0066FF] dark:text-[#38BDF8]' : ''}`}
                />
                <span>{isSaved ? 'Remover das guardadas' : 'Guardar publicação'}</span>
              </button>

              {safeSourceUrl && (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowUpRight className="h-4 w-4" />
                  <span>Abrir fonte oficial</span>
                </a>
              )}

              {onFeedback && (
                <>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await onFeedback(opportunity.id, 'not_interested');
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ThumbsDown className="h-4 w-4" />
                    <span>Não tenho interesse</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      await onFeedback(opportunity.id, 'hide_source');
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <EyeOff className="h-4 w-4" />
                    <span>Ocultar desta fonte</span>
                  </button>
                </>
              )}

              {onReport && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen(true);
                  }}
                  className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Flag className="h-4 w-4" />
                  <span>Denunciar publicação</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const delayClass =
    animationIndex < STAGGER_DELAY_CLASSES.length
      ? `animate-rr-card-enter ${STAGGER_DELAY_CLASSES[Math.max(animationIndex, 0)]}`
      : '';
  const imgLoading = animationIndex < 2 ? 'eager' : 'lazy';

  if (variant === 'list') {
    const deadlineText = isImportantInfo
      ? ''
      : ` · Prazo: ${formatDatePt(opportunity.deadline)}`;
    return (
      <article
        className={`${delayClass} ${
          menuOpen ? 'z-30' : 'z-0'
        } relative py-3.5 px-1 sm:px-2 rounded-2xl hover:bg-slate-100/60 dark:hover:bg-slate-900/60 transition-colors`}
      >
        <div className="flex items-start justify-between gap-3.5">
          <div className="flex-1 min-w-0 space-y-1">
            <button
              type="button"
              onClick={() => onSelect(opportunity)}
              className="w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2583C5] rounded-lg"
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#2583C5] dark:text-sky-400 truncate">
                {opportunity.category}
              </p>
              <h3 className="mt-0.5 font-display text-[15px] sm:text-base font-bold leading-snug text-[#172B40] dark:text-white line-clamp-2">
                {displayTitle}
              </h3>
              <p className="mt-1 text-xs text-[#64748B] dark:text-slate-400 truncate">
                {opportunity.institution}
                {opportunity.location ? ` · ${opportunity.location}` : ''}
                {deadlineText} · {compactDate}
              </p>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasOfficialImage && (
              <button
                type="button"
                onClick={() => onSelect(opportunity)}
                aria-label={`Abrir ${displayTitle}`}
                className="w-20 h-20 shrink-0 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <img
                  src={safeOfficialImageUrl!}
                  alt={displayTitle}
                  loading={imgLoading}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              </button>
            )}
            <div ref={menuRef} className="relative flex items-center">
              <button
                type="button"
                aria-label="Partilhar"
                onClick={handleShare}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {shareCopied ? (
                  <Check className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                aria-label="Mais opções"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen((v) => !v);
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-9 z-40 w-64 rounded-2xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-2xl text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSelect(opportunity);
                    }}
                    className="w-full min-h-[36px] flex items-center gap-2 rounded-xl px-3 py-1.5 text-left font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Eye className="h-4 w-4 text-[#2583C5]" />
                    <span>Ver detalhes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleSave(opportunity.id);
                    }}
                    className="w-full min-h-[36px] flex items-center gap-2 rounded-xl px-3 py-1.5 text-left font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current text-[#2583C5]' : ''}`} />
                    <span>{isSaved ? 'Remover das guardadas' : 'Guardar'}</span>
                  </button>
                  {onTranslate && (
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        await handleToggleTranslation();
                      }}
                      className="w-full min-h-[36px] flex items-center gap-2 rounded-xl px-3 py-1.5 text-left font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Languages className="h-4 w-4 text-[#2583C5]" />
                      <span>{showTranslated ? 'Ver original' : 'Traduzir PT'}</span>
                    </button>
                  )}
                  {safeSourceUrl && (
                    <a
                      href={safeSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMenuOpen(false)}
                      className="w-full min-h-[36px] flex items-center gap-2 rounded-xl px-3 py-1.5 text-left font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                      <span>Abrir fonte oficial</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`${delayClass} ${
        menuOpen ? 'z-30' : 'z-0'
      } relative rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-visible hover:border-[#2583C5]/60 dark:hover:border-sky-500/40 transition-colors duration-150 ease-out`}
    >
      {variant === 'featured' && hasOfficialImage ? (
        <div>
          <button
            type="button"
            onClick={() => onSelect(opportunity)}
            className="block w-full overflow-hidden rounded-t-2xl aspect-[16/9] bg-slate-100 dark:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF]"
          >
            <img
              src={safeOfficialImageUrl!}
              alt={displayTitle}
              loading={imgLoading}
              decoding="async"
              fetchPriority={animationIndex === 0 ? 'high' : undefined}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          </button>

          <div className="p-4 sm:p-5">
            <button
              type="button"
              onClick={() => onSelect(opportunity)}
              className="text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF] rounded-lg"
            >
              <h3 className="font-display text-[17px] sm:text-lg font-semibold leading-snug text-slate-900 dark:text-white line-clamp-3">
                {displayTitle}
              </h3>
            </button>

            {translateError && (
              <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">{translateError}</p>
            )}

            {renderFooterRow()}
          </div>
        </div>
      ) : (
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3.5">
            <button
              type="button"
              onClick={() => onSelect(opportunity)}
              className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF] rounded-lg"
            >
              {!hasOfficialImage && (
                <p className="mb-1 text-[11px] font-medium text-[#0066FF] dark:text-[#38BDF8] truncate">
                  {opportunity.category} · {opportunity.scope}
                </p>
              )}
              <h3 className="font-display text-[15px] sm:text-base font-semibold leading-[1.38] text-slate-900 dark:text-white line-clamp-3">
                {displayTitle}
              </h3>
            </button>

            {hasOfficialImage && (
              <button
                type="button"
                onClick={() => onSelect(opportunity)}
                aria-label={`Abrir ${displayTitle}`}
                className="w-24 h-24 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF]"
              >
                <img
                  src={safeOfficialImageUrl!}
                  alt={displayTitle}
                  loading={imgLoading}
                  decoding="async"
                  width={96}
                  height={96}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              </button>
            )}
          </div>

          {translateError && (
            <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">{translateError}</p>
          )}

          {renderFooterRow()}
        </div>
      )}

      {reportOpen && (
        <form
          onSubmit={handleSubmitReport}
          onClick={(e) => e.stopPropagation()}
          className="mx-4 mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/35 p-3 space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-red-900 dark:text-red-200">
              Denunciar publicação
            </span>
            <button
              type="button"
              aria-label="Cancelar denúncia"
              onClick={() => setReportOpen(false)}
              className="p-1 text-red-600 dark:text-red-300 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="w-full rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
          >
            {REPORT_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={reportDetails}
            onChange={(e) => setReportDetails(e.target.value)}
            placeholder="Detalhes adicionais (opcional)..."
            className="w-full rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={reporting}
            className="w-full min-h-[36px] rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            {reporting ? 'A enviar...' : 'Enviar denúncia'}
          </button>
        </form>
      )}
    </article>
  );
};

export const OpportunityCard = React.memo(OpportunityCardInner);

// Preserve named export cleanOpportunityText check in callers if imported
export { cleanOpportunityText };
