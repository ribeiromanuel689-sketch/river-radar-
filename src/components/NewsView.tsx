import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Bookmark,
  ExternalLink,
  Languages,
  Loader2,
  Newspaper,
  RefreshCw,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { IMPORTANT_INFO_CATEGORIES, OPPORTUNITY_SCOPES } from '../shared/constants.ts';
import { cleanOpportunityText, cleanOpportunityTitle, isSafeHttpUrl } from '../shared/sanitize.ts';
import type { Opportunity } from '../types/riverRadar.ts';
import { formatDatePt } from './OpportunityCard.tsx';

interface NewsViewProps {
  items: Opportunity[];
  loading: boolean;
  manualSyncing: boolean;
  dataSaverMode?: boolean;
  savedIds: number[];
  onRefresh: () => void;
  onToggleSave: (id: number) => void;
  onTranslate: (id: number) => Promise<Opportunity | null>;
}

const NEWS_TOPIC_PILLS = [
  'Todas',
  'Tecnologia',
  'Educação',
  'Ciência',
  'Economia',
  'Inovação',
] as const;

export const NewsView: React.FC<NewsViewProps> = ({
  items,
  loading,
  manualSyncing,
  dataSaverMode = false,
  savedIds,
  onRefresh,
  onToggleSave,
  onTranslate,
}) => {
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState<string>('Todas');
  const [scope, setScope] = useState<string>('Todos');
  const [sort, setSort] = useState<'newest' | 'priority' | 'oldest'>('newest');
  const [activeArticle, setActiveArticle] = useState<Opportunity | null>(null);
  const [translatingId, setTranslatingId] = useState<number | null>(null);
  const [showTranslated, setShowTranslated] = useState(false);

  useBackHandler(
    Boolean(activeArticle),
    () => {
      setActiveArticle(null);
      setShowTranslated(false);
    },
    'news-article',
  );

  const filteredNews = useMemo(() => {
    const list = items.filter((item) => {
      if (item.verificationStatus === 'Suspeita ou rejeitada') return false;
      if (scope !== 'Todos' && item.scope !== scope) return false;
      if (topic !== 'Todas') {
        const t = topic.toLowerCase();
        const hay = `${item.category} ${item.title} ${item.description} ${item.interests.join(' ')}`.toLowerCase();
        if (t === 'tecnologia' && !/tecnolog|ia|digital|software|cyber|espacial|dados|telecom/.test(hay)) {
          return false;
        } else if (t === 'educação' && !/educa|ensino|académ|univers|forma|bolsa|estud/.test(hay)) {
          return false;
        } else if (t === 'ciência' && !/ciên|cien|pesquis|laborat|espacial|satélit/.test(hay)) {
          return false;
        } else if (t === 'economia' && !/econom|empreg|negóc|finan|merc/.test(hay)) {
          return false;
        } else if (t === 'inovação' && !/inova|startup|empreend|hackathon|protót/.test(hay)) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${item.title} ${item.translatedTitlePt ?? ''} ${item.institution} ${item.description} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sort === 'oldest') {
        return (a.publishedAt || a.createdAt).localeCompare(b.publishedAt || b.createdAt);
      }
      if (sort === 'priority') {
        const rank = (s: string) => (s === 'Angola' ? 1 : s === 'África' ? 2 : 3);
        const rDiff = rank(a.scope) - rank(b.scope);
        if (rDiff !== 0) return rDiff;
      }
      return (b.publishedAt || b.createdAt).localeCompare(a.publishedAt || a.createdAt);
    });
  }, [items, scope, topic, search, sort]);

  const handleOpenArticle = (article: Opportunity) => {
    setActiveArticle(article);
    setShowTranslated(Boolean(article.translatedTitlePt && article.translatedDescriptionPt));
  };

  const handleTranslateArticle = async (article: Opportunity) => {
    if (article.translatedTitlePt) {
      setShowTranslated((prev) => !prev);
      return;
    }
    setTranslatingId(article.id);
    try {
      const updated = await onTranslate(article.id);
      if (updated) {
        setActiveArticle(updated);
        setShowTranslated(true);
      }
    } finally {
      setTranslatingId(null);
    }
  };

  const handleShareArticle = async (article: Opportunity) => {
    const safeUrl = isSafeHttpUrl(article.sourceUrl);
    const text = `${cleanOpportunityTitle(article.title)} — ${article.institution}${safeUrl ? `\n${safeUrl}` : ''}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: cleanOpportunityTitle(article.title),
          text,
          url: safeUrl ?? undefined,
        });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // cancelled
    }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#2583C5]">
            River Radar News
          </p>
          <h2 className="font-display text-2xl font-bold text-[#172B40] dark:text-white">
            Notícias e Atualizações
          </h2>
          <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
            Leitura integral de notícias tecnológicas, educativas e científicas em Angola, África e
            no mundo.
          </p>
        </div>

        <button
          type="button"
          disabled={manualSyncing}
          onClick={onRefresh}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 hover:bg-[#F8FAFC] cursor-pointer self-start"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${manualSyncing ? 'animate-spin' : ''}`} />
          <span>{manualSyncing ? 'A atualizar...' : 'Atualizar notícias'}</span>
        </button>
      </div>

      {/* Underline topic filter bar */}
      <div className="flex items-center gap-5 overflow-x-auto border-b border-[#E2E8F0] dark:border-slate-800">
        {NEWS_TOPIC_PILLS.map((pill) => (
          <button
            key={pill}
            type="button"
            onClick={() => setTopic(pill)}
            className={`min-h-[42px] pb-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
              topic === pill
                ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
                : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#172B40] dark:hover:text-white'
            }`}
          >
            {pill}
          </button>
        ))}
      </div>

      {/* Search + Region + Sort */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar notícias, avanços científicos ou fontes..."
            className="w-full min-h-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar notícias por região"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold"
          >
            <option value="Todos">Todas as regiões</option>
            {OPPORTUNITY_SCOPES.map((sc) => (
              <option key={sc} value={sc}>
                {sc}
              </option>
            ))}
          </select>

          <label className="relative inline-flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#2583C5]" />
            <select
              aria-label="Ordenar notícias"
              value={sort}
              onChange={(e) => setSort(e.target.value as 'newest' | 'priority' | 'oldest')}
              className="min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-3.5 py-2 text-xs font-semibold cursor-pointer"
            >
              <option value="newest">Mais recentes</option>
              <option value="priority">Prioridade Angola</option>
              <option value="oldest">Mais antigas</option>
            </select>
          </label>
        </div>
      </div>

      {loading && filteredNews.length === 0 ? (
        <div className="flex items-center gap-2 py-8 text-xs text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
          <span>A carregar notícias verificadas...</span>
        </div>
      ) : filteredNews.length === 0 ? (
        <div className="py-12 text-center space-y-2">
          <Newspaper className="h-8 w-8 mx-auto text-[#2583C5]/60" />
          <p className="font-display text-base font-bold text-[#172B40] dark:text-white">
            Sem notícias para este filtro
          </p>
          <p className="text-xs text-[#64748B]">
            Altere o tema ou pesquise outro termo. Categorias oficiais: {IMPORTANT_INFO_CATEGORIES.length}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNews.map((article) => {
            const title = cleanOpportunityTitle(
              article.translatedTitlePt || article.title,
            );
            const summary = cleanOpportunityText(
              article.translatedDescriptionPt || article.description,
            );
            const safeImg =
              !dataSaverMode && article.imageUrl
                ? /^\/(?:api\/submissions\/\d+\/image|images\/[a-zA-Z0-9._-]+)$/.test(
                    article.imageUrl.trim(),
                  )
                  ? article.imageUrl.trim()
                  : isSafeHttpUrl(article.imageUrl)
                : null;
            const isSaved = savedIds.includes(article.id);

            return (
              <article
                key={article.id}
                onClick={() => handleOpenArticle(article)}
                className="py-3.5 px-2 sm:px-3 rounded-2xl hover:bg-slate-100/60 dark:hover:bg-slate-900/60 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#2583C5]">
                      <span className="truncate">{article.category}</span>
                      <span>·</span>
                      <span>{article.scope}</span>
                    </div>

                    <h3 className="font-display text-base sm:text-lg font-bold text-[#172B40] dark:text-white leading-snug line-clamp-2">
                      {title}
                    </h3>

                    <p className="text-xs sm:text-sm text-[#475569] dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {summary}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400">
                      <span>
                        {article.institution} · {formatDatePt(article.publishedAt || article.createdAt)}
                      </span>
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onToggleSave(article.id)}
                          aria-label="Guardar notícia"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Bookmark
                            className={`h-4 w-4 ${isSaved ? 'fill-current text-[#2583C5]' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShareArticle(article)}
                          aria-label="Partilhar notícia"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Share2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {safeImg && (
                    <div className="w-24 h-24 sm:w-28 sm:h-24 shrink-0 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800">
                      <img
                        src={safeImg}
                        alt={title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full-panel borderless, divider-free editorial reader */}
      {activeArticle && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B1120] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveArticle(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8 pt-5 pb-12"
          >
            <div className="flex items-center justify-between gap-4 pb-6">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2583C5] truncate">
                  {activeArticle.category} · {activeArticle.scope}
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                  {activeArticle.institution}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveArticle(null)}
                aria-label="Fechar leitor"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#F8FAFC] dark:bg-slate-800 text-[#172B40] dark:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <article className="flex-1 space-y-6">
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#172B40] dark:text-white leading-tight">
                {cleanOpportunityTitle(
                  showTranslated && activeArticle.translatedTitlePt
                    ? activeArticle.translatedTitlePt
                    : activeArticle.title,
                )}
              </h1>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-slate-400">
                <span>Fonte: {activeArticle.institution}</span>
                <span>·</span>
                <span>
                  Publicado: {formatDatePt(activeArticle.publishedAt || activeArticle.createdAt)}
                </span>
              </div>

              {!dataSaverMode &&
                activeArticle.imageUrl &&
                (isSafeHttpUrl(activeArticle.imageUrl) ||
                  activeArticle.imageUrl.startsWith('/')) && (
                  <div className="overflow-hidden rounded-2xl aspect-[16/9] bg-slate-100 dark:bg-slate-800">
                    <img
                      src={activeArticle.imageUrl}
                      alt={activeArticle.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}

              <div className="space-y-4 text-[15px] sm:text-base text-[#1E293B] dark:text-slate-200 leading-[1.8]">
                {cleanOpportunityText(
                  showTranslated && activeArticle.translatedDescriptionPt
                    ? activeArticle.translatedDescriptionPt
                    : activeArticle.description,
                )
                  .split(/\n{2,}/)
                  .map((paragraph) => paragraph.trim())
                  .filter(Boolean)
                  .map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
              </div>
            </article>

            <div className="pt-10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={translatingId === activeArticle.id}
                  onClick={() => void handleTranslateArticle(activeArticle)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
                >
                  {translatingId === activeArticle.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2583C5]" />
                  ) : (
                    <Languages className="h-3.5 w-3.5 text-[#2583C5]" />
                  )}
                  <span>{showTranslated ? 'Ver original' : 'Traduzir PT'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleSave(activeArticle.id)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 ${savedIds.includes(activeArticle.id) ? 'fill-current text-[#2583C5]' : ''}`}
                  />
                  <span>{savedIds.includes(activeArticle.id) ? 'Guardada' : 'Guardar'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareArticle(activeArticle)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#2583C5]" />
                  <span>Partilhar</span>
                </button>
              </div>

              {isSafeHttpUrl(activeArticle.sourceUrl) && (
                <a
                  href={activeArticle.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-5 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <span>Abrir fonte oficial</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
