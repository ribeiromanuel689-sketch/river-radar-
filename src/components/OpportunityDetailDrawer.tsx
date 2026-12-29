import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  EyeOff,
  Flag,
  Globe,
  Languages,
  Loader2,
  MapPin,
  Share2,
  ShieldCheck,
  ThumbsDown,
  X,
} from 'lucide-react';
import { REPORT_REASONS } from '../shared/constants.ts';
import {
  buildRiverRadarShareUrl,
  cleanOpportunityText,
  cleanOpportunityTitle,
  isSafeHttpUrl,
} from '../shared/sanitize.ts';
import type { Opportunity, RecommendationMatch } from '../types/riverRadar.ts';
import { formatDatePt } from './OpportunityCard.tsx';

interface OpportunityDetailDrawerProps {
  opportunity: Opportunity | null;
  sourceOriginType?: string | null;
  recommendation?: RecommendationMatch;
  isSaved: boolean;
  onClose: () => void;
  onToggleSave: (id: number) => void;
  onTranslate?: (id: number) => Promise<Opportunity | null>;
  onFeedback?: (id: number, type: 'not_interested' | 'hide_source') => Promise<void>;
  onReport?: (id: number, reason: string, details?: string) => Promise<boolean>;
}

export const OpportunityDetailDrawer: React.FC<OpportunityDetailDrawerProps> = ({
  opportunity,
  sourceOriginType,
  recommendation,
  isSaved,
  onClose,
  onToggleSave,
  onTranslate,
  onFeedback,
  onReport,
}) => {
  const [sharedFeedback, setSharedFeedback] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showTranslated, setShowTranslated] = useState(
    Boolean(opportunity?.translatedTitlePt && opportunity?.translatedDescriptionPt),
  );
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);

  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setShowTranslated(
      Boolean(opportunity?.translatedTitlePt && opportunity?.translatedDescriptionPt),
    );
    setTranslateError(null);
    setReportOpen(false);
    setReportDetails('');
    setImgFailed(false);
  }, [opportunity?.id, opportunity?.translatedTitlePt, opportunity?.translatedDescriptionPt]);

  if (!opportunity) return null;

  const isSuspicious = opportunity.verificationStatus === 'Suspeita ou rejeitada';
  const isExpired =
    opportunity.verificationStatus === 'Expirada' || opportunity.status === 'Expirada';
  const isImportantInfo = opportunity.itemType === 'important_info';
  const isForeign = Boolean(opportunity.language && opportunity.language !== 'pt');
  const hasTranslation = Boolean(
    opportunity.translatedTitlePt && opportunity.translatedDescriptionPt,
  );

  const activeTitle =
    showTranslated && hasTranslation ? opportunity.translatedTitlePt! : opportunity.title;
  const activeDesc =
    showTranslated && hasTranslation
      ? opportunity.translatedDescriptionPt!
      : opportunity.description;
  const activeRequirements =
    showTranslated &&
    opportunity.translatedRequirementsPt &&
    opportunity.translatedRequirementsPt.length > 0
      ? opportunity.translatedRequirementsPt
      : opportunity.requirements;
  const activeBenefits =
    showTranslated &&
    opportunity.translatedBenefitsPt &&
    opportunity.translatedBenefitsPt.length > 0
      ? opportunity.translatedBenefitsPt
      : opportunity.benefits;

  const displayTitle = cleanOpportunityTitle(activeTitle) || activeTitle;
  const displayDesc = cleanOpportunityText(activeDesc) || activeDesc;
  const safeImageUrl = isSafeHttpUrl(
    opportunity.imageUrl ? opportunity.imageUrl.trim().replace(/^http:\/\//i, 'https://') : null,
  );
  const hasOfficialImage = Boolean(safeImageUrl && !imgFailed);
  const safeSourceUrl = isSafeHttpUrl(opportunity.sourceUrl);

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
        setTranslateError('Tradução indisponível neste momento.');
      }
    } catch {
      setTranslateError('Erro ao traduzir publicação.');
    } finally {
      setTranslating(false);
    }
  };

  const handleShare = async () => {
    const appShareUrl = buildRiverRadarShareUrl(opportunity.id, {
      itemType: opportunity.itemType,
    });
    const shareText = `${displayTitle} — ${opportunity.institution}\n${appShareUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: displayTitle,
          text: `${displayTitle} — ${opportunity.institution}`,
          url: appShareUrl,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
      }
      setSharedFeedback(true);
      setTimeout(() => setSharedFeedback(false), 2500);
    } catch {
      // User dismissed share sheet
    }
  };

  const handleCopyLink = async () => {
    const appShareUrl = buildRiverRadarShareUrl(opportunity.id, {
      itemType: opportunity.itemType,
    });
    if (!appShareUrl || !navigator.clipboard) return;
    await navigator.clipboard.writeText(appShareUrl).catch(() => undefined);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const explicitValidityState = isSuspicious
    ? 'Suspeita ou rejeitada'
    : isExpired
      ? 'Encerrada'
      : opportunity.verificationStatus === 'Confirmada'
        ? 'Aberta'
        : 'Por confirmar';

  const resolvedOriginLabel =
    sourceOriginType === 'indirect_aggregated' ||
    (safeSourceUrl && safeSourceUrl.includes('news.google.com')) ||
    opportunity.sourceChannel.toLowerCase().includes('agregad')
      ? 'Fonte indireta / agregada'
      : sourceOriginType === 'restricted_platform'
        ? 'Plataforma externa limitada'
        : 'Fonte direta / oficial';

  const formattedDeadline =
    !opportunity.deadline ||
    opportunity.deadline.trim().toLowerCase() === 'não especificado'
      ? 'Não informado'
      : formatDatePt(opportunity.deadline);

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

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B1120] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="opp-detail-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8 pt-5 pb-12"
      >
        <div className="flex items-center justify-between gap-4 pb-6">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-slate-400 min-w-0">
            <span className="text-[#2583C5] dark:text-[#38BDF8] truncate">
              {opportunity.category}
            </span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{opportunity.scope}</span>
            {isForeign && (
              <>
                <span aria-hidden="true">·</span>
                <span className="uppercase font-mono">{opportunity.language}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#F8FAFC] dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <article className="flex-1 space-y-6">
          <div>
            <h2
              id="opp-detail-title"
              className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-[#172B40] dark:text-white"
            >
              {displayTitle}
            </h2>
            <p className="mt-2 text-base font-medium text-[#475569] dark:text-slate-300">
              {opportunity.institution}
            </p>
          </div>

          {hasOfficialImage && (
            <div className="space-y-1.5">
              <div className="aspect-[16/9] w-full overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800">
                <img
                  src={safeImageUrl!}
                  alt={displayTitle}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                {`Origem: ${opportunity.imageOrigin || 'Fonte institucional'} · Direitos: ${opportunity.imageRights || 'Imagem oficial associada à publicação'}`}
              </p>
            </div>
          )}

          {/* Clean inline translation action without card box */}
          {onTranslate && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {showTranslated
                  ? 'A visualizar tradução automática para Português (dados factuais preservados).'
                  : isForeign
                    ? `Publicação original em ${opportunity.language.toUpperCase()}. Deseja traduzir para Português?`
                    : 'Traduzir ou uniformizar esta publicação para Português.'}
              </p>
              <button
                type="button"
                disabled={translating}
                onClick={handleToggleTranslation}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] hover:bg-[#1a5285] disabled:opacity-60 px-4 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
              >
                {translating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>A traduzir...</span>
                  </>
                ) : (
                  <>
                    <Languages className="h-3.5 w-3.5" />
                    <span>{showTranslated ? 'Ver texto original' : 'Traduzir para Português'}</span>
                  </>
                )}
              </button>
              {translateError && (
                <p className="w-full text-xs text-red-600 dark:text-red-400">{translateError}</p>
              )}
            </div>
          )}

          {recommendation && !isImportantInfo && (
            <div className="text-sm text-[#172B40] dark:text-slate-200 space-y-1">
              <p className="font-semibold text-[#2583C5] dark:text-[#38BDF8]">
                Análise de compatibilidade: {recommendation.compatibilityLabel}
              </p>
              <p className="text-[#475569] dark:text-slate-300 leading-relaxed">
                {recommendation.explanation}
              </p>
            </div>
          )}

          {isSuspicious && (
            <div className="flex items-start gap-3 text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Publicação sinalizada como suspeita ou rejeitada</p>
                <p className="mt-1">
                  Não existem garantias de autenticidade. Confirme diretamente na página oficial antes de enviar dados ou documentos.
                </p>
              </div>
            </div>
          )}

          {/* Unboxed, divider-free key metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div className="flex items-start gap-2.5">
              <MapPin className="h-4 w-4 text-[#2583C5] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Localização, modalidade e nível
                </p>
                <p className="font-medium text-[#172B40] dark:text-white">
                  {opportunity.location} · {opportunity.modality} · {opportunity.experienceLevel}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Calendar className="h-4 w-4 text-[#2583C5] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs text-[#64748B] dark:text-slate-400">Prazo e datas</p>
                <p className="font-medium text-[#172B40] dark:text-white tabular-nums">
                  {isImportantInfo
                    ? 'Conteúdo informativo'
                    : `Prazo: ${formattedDeadline}${isExpired ? ' (Encerrada)' : ''}`}
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                  {opportunity.publishedAt
                    ? `Publicação: ${formatDatePt(opportunity.publishedAt)}`
                    : 'Publicação: Não informada'}{' '}
                  · Verificada: {formatDatePt(opportunity.lastVerifiedAt)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Estado de validade e verificação
                </p>
                <p className="font-medium text-[#172B40] dark:text-white">
                  {explicitValidityState} · {opportunity.verificationStatus}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Globe className="h-4 w-4 text-[#2583C5] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs text-[#64748B] dark:text-slate-400">Origem e canal de recolha</p>
                <p className="font-medium text-[#172B40] dark:text-white">
                  {opportunity.sourceChannel}
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  {resolvedOriginLabel}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="font-display text-lg font-bold text-[#172B40] dark:text-white">
              {isImportantInfo ? 'Conteúdo informativo completo' : 'Descrição da oportunidade'}
            </h3>
            <div className="space-y-4 text-[15px] sm:text-base leading-[1.8] text-[#1E293B] dark:text-slate-200">
              {displayDesc
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((paragraph, idx) => (
                  <p key={idx}>{paragraph}</p>
                ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              {isImportantInfo ? 'Enquadramento' : 'Requisitos'}
            </h3>
            {activeRequirements && activeRequirements.length > 0 ? (
              <ul className="space-y-2">
                {activeRequirements.map((req, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-sm sm:text-[15px] text-[#334155] dark:text-slate-300 leading-relaxed"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[#2583C5] shrink-0 mt-1" />
                    <span>{cleanOpportunityText(req) || req}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Requisitos não especificados na recolha — consulte a fonte original.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              {isImportantInfo ? 'Relevância académica e técnica' : 'Benefícios'}
            </h3>
            {activeBenefits && activeBenefits.length > 0 ? (
              <ul className="space-y-2">
                {activeBenefits.map((benefit, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-sm sm:text-[15px] text-[#334155] dark:text-slate-300 leading-relaxed"
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />
                    <span>{cleanOpportunityText(benefit) || benefit}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Benefícios não especificados na recolha — consulte a fonte original.
              </p>
            )}
          </div>

          {/* Primary actions inline without footer box or border line */}
          <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleSave(opportunity.id)}
                className={`min-h-[44px] inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  isSaved
                    ? 'bg-[#2583C5]/15 text-[#123D65] dark:text-[#38BDF8]'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#172B40] dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
                <span>{isSaved ? 'Guardada' : 'Guardar'}</span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-sm font-medium text-[#172B40] dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                {sharedFeedback ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Partilhado</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-4 w-4" />
                    <span>Partilhar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopyLink}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-sm font-medium text-[#172B40] dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Link copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>Copiar link</span>
                  </>
                )}
              </button>
            </div>

            {safeSourceUrl ? (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#123D65] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1a5285] transition-colors"
              >
                <span>{isImportantInfo ? 'Ler na fonte oficial' : 'Candidatar na fonte oficial'}</span>
                <ExternalLink className="h-4 w-4" />
              </a>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-5 py-2.5 text-sm font-medium text-[#64748B] dark:text-slate-400">
                Ligação externa indisponível
              </span>
            )}
          </div>

          {/* Feedback & Report controls without divider lines */}
          {(onFeedback || onReport) && (
            <div className="pt-2 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {onFeedback && (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        await onFeedback(opportunity.id, 'not_interested');
                        onClose();
                      }}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800/70 px-3.5 py-1.5 text-xs font-medium text-[#475569] dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      <span>Não tenho interesse</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onFeedback(opportunity.id, 'hide_source');
                        onClose();
                      }}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800/70 px-3.5 py-1.5 text-xs font-medium text-[#475569] dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>Ocultar esta fonte</span>
                    </button>
                  </>
                )}
                {onReport && (
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-red-50 dark:bg-red-950/35 px-3.5 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60 cursor-pointer"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>Denunciar</span>
                  </button>
                )}
              </div>

              {reportOpen && (
                <form
                  onSubmit={handleSubmitReport}
                  className="rounded-2xl bg-red-50/70 dark:bg-red-950/30 p-4 space-y-2.5 text-xs"
                >
                  <p className="font-semibold text-red-900 dark:text-red-200">
                    Indique o motivo da denúncia
                  </p>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {REPORT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <textarea
                    rows={2}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Observações adicionais para a moderação..."
                    className="w-full rounded-xl bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReportOpen(false)}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={reporting}
                      className="min-h-[38px] rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-60 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {reporting ? 'A enviar...' : 'Enviar denúncia'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </article>
      </div>
    </div>
  );
};
