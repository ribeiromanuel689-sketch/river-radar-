import React, { useMemo } from 'react';
import { Check, RotateCcw, Sparkles, Wifi, X } from 'lucide-react';
import {
  ANGOLA_PROVINCES,
  BROAD_TRAINING_AREAS,
  HOME_FILTER_TOPICS,
  OPPORTUNITY_MODALITIES,
  OPPORTUNITY_SCOPES,
  getSpecialtiesForAreas,
} from '../shared/constants.ts';
import type { CategoryConfig, OpportunitySortOrder } from '../types/riverRadar.ts';

interface FiltersBottomSheetProps {
  open: boolean;
  onClose: () => void;
  areaFilter: string;
  onAreaChange: (area: string) => void;
  specialtyFilter: string;
  onSpecialtyChange: (specialty: string) => void;
  topicFilter: string;
  onTopicChange: (topic: string) => void;
  scopeFilter: string;
  onScopeChange: (scope: string) => void;
  categoryFilter: string;
  onCategoryChange: (cat: string) => void;
  categoryOptions: string[];
  categories?: CategoryConfig[];
  modalityFilter: string;
  onModalityChange: (mod: string) => void;
  provinceFilter: string;
  onProvinceChange: (province: string) => void;
  sortOrder: OpportunitySortOrder;
  onSortChange: (sort: OpportunitySortOrder) => void;
  onlyRecommended: boolean;
  onToggleRecommended: () => void;
  canShowRecommended: boolean;
  dataSaverMode: boolean;
  onToggleDataSaver: () => void;
  onClearAll: () => void;
  totalResults: number;
}

export const FiltersBottomSheet: React.FC<FiltersBottomSheetProps> = ({
  open,
  onClose,
  areaFilter,
  onAreaChange,
  specialtyFilter,
  onSpecialtyChange,
  topicFilter,
  onTopicChange,
  scopeFilter,
  onScopeChange,
  categoryFilter,
  onCategoryChange,
  categoryOptions,
  categories = [],
  modalityFilter,
  onModalityChange,
  provinceFilter,
  onProvinceChange,
  sortOrder,
  onSortChange,
  onlyRecommended,
  onToggleRecommended,
  canShowRecommended,
  dataSaverMode,
  onToggleDataSaver,
  onClearAll,
  totalResults,
}) => {
  const specialtyOptions = useMemo(() => {
    const targetAreas =
      areaFilter !== 'Todas' ? [areaFilter] : [...BROAD_TRAINING_AREAS];
    const base = getSpecialtiesForAreas(targetAreas);
    const dynamic = categories
      .filter(
        (c) =>
          c.kind === 'specialty' &&
          c.isActive &&
          (areaFilter === 'Todas' ||
            (c.parentArea && c.parentArea.toLowerCase() === areaFilter.toLowerCase())),
      )
      .map((c) => c.name);
    return Array.from(new Set([...base, ...dynamic]));
  }, [areaFilter, categories]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Filtros de oportunidades"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-bold text-[#172B40] dark:text-white">
              Filtros e Preferências
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
              {totalResults} {totalResults === 1 ? 'oportunidade encontrada' : 'oportunidades encontradas'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar filtros"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-sm">
          {/* Quick Opportunity Types */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#123D65] dark:text-sky-300">
              Tipo de oportunidade
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(['Todos', ...HOME_FILTER_TOPICS] as const).map((topic) => {
                const active = topicFilter === topic;
                return (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => onTopicChange(topic)}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#123D65] bg-[#123D65] text-white'
                        : 'border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300 hover:border-[#2583C5]'
                    }`}
                  >
                    {topic}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Broad Training Area & Specialty */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Área de formação
              </label>
              <select
                value={areaFilter}
                onChange={(e) => {
                  onAreaChange(e.target.value);
                  onSpecialtyChange('Todas');
                }}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="Todas">Todas as 11 áreas</option>
                {BROAD_TRAINING_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Especialidade
              </label>
              <select
                value={specialtyFilter}
                onChange={(e) => onSpecialtyChange(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="Todas">Todas as especialidades</option>
                {specialtyOptions.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Geographic Scope */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
              Âmbito geográfico
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['Todos', ...OPPORTUNITY_SCOPES] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => onScopeChange(sc)}
                  className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                    scopeFilter === sc
                      ? 'border-[#2583C5] bg-[#2583C5]/10 text-[#123D65] dark:text-sky-300'
                      : 'border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>

          {/* Category + Province + Modality + Sort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Categoria detalhada
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => onCategoryChange(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="Todas">Todas as categorias</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Província (Angola)
              </label>
              <select
                value={provinceFilter}
                onChange={(e) => onProvinceChange(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="Todas">Todas as províncias / localizações</option>
                {ANGOLA_PROVINCES.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Modalidade
              </label>
              <select
                value={modalityFilter}
                onChange={(e) => onModalityChange(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="Todas">Todas as modalidades</option>
                {OPPORTUNITY_MODALITIES.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Ordenação
              </label>
              <select
                value={sortOrder}
                onChange={(e) => onSortChange(e.target.value as OpportunitySortOrder)}
                className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-100"
              >
                <option value="priority">Prioridade Angola</option>
                <option value="newest">Mais recentes</option>
                <option value="oldest">Mais antigas</option>
                <option value="deadline">Prazo próximo</option>
              </select>
            </div>
          </div>

          {/* Toggles as clean hairline rows */}
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 border-t border-[#E2E8F0] dark:border-slate-800">
            {canShowRecommended && (
              <button
                type="button"
                onClick={onToggleRecommended}
                className="w-full min-h-[52px] flex items-center justify-between gap-3 py-3 text-left cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Sparkles className="h-4 w-4 text-[#2583C5]" />
                  <span>
                    <strong className="block text-xs font-semibold text-[#172B40] dark:text-white">
                      Apenas recomendadas para o meu perfil
                    </strong>
                    <span className="text-[11px] text-[#64748B]">
                      Alinhadas às tuas áreas, especialidades e localização
                    </span>
                  </span>
                </span>
                <span
                  className={`h-5 w-5 rounded-full flex items-center justify-center ${
                    onlyRecommended ? 'bg-[#2583C5] text-white' : 'border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {onlyRecommended && <Check className="h-3 w-3" />}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDataSaver}
              className="w-full min-h-[52px] flex items-center justify-between gap-3 py-3 text-left cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                <Wifi className="h-4 w-4 text-[#123D65] dark:text-sky-400" />
                <span>
                  <strong className="block text-xs font-semibold text-[#172B40] dark:text-white">
                    Modo Economia de Dados
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    Oculta imagens pesadas para poupar megabytes
                  </span>
                </span>
              </span>
              <span
                className={`h-5 w-9 rounded-full p-0.5 transition-colors flex items-center ${
                  dataSaverMode ? 'bg-[#2583C5] justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                }`}
              >
                <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 px-5 py-4 border-t border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950">
          <button
            type="button"
            onClick={onClearAll}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-[#475569] dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Limpar</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-full bg-gradient-to-r from-[#123D65] to-[#2583C5] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            Aplicar filtros
          </button>
        </div>
      </div>
    </div>
  );
};
