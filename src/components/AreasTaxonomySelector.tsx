import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Search, X } from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import {
  OFFICIAL_TAXONOMY,
  findTaxonomyArea,
  normalizeSearchText,
  searchTaxonomy,
  type TaxonomyArea,
  type TaxonomySearchResult,
  type TaxonomySubarea,
} from '../shared/taxonomy.ts';
import type { CategoryConfig } from '../types/riverRadar.ts';

export interface TaxonomySelectionChange {
  areas: string[];
  subareas: string[];
  specialties: string[];
}

interface AreasTaxonomySelectorProps {
  selectedAreas: string[];
  selectedSubareas: string[];
  selectedSpecialties: string[];
  onChange: (next: TaxonomySelectionChange) => void;
  categories?: CategoryConfig[];
  compact?: boolean;
  maxListHeightClass?: string;
  customSpecialtySlot?: (context: {
    activeArea: TaxonomyArea | null;
    activeSubarea: TaxonomySubarea | null;
  }) => React.ReactNode;
  backHandlerKey?: string;
  hideSummary?: boolean;
}

/**
 * Highlights matched search tokens safely via JSX (no dangerouslySetInnerHTML).
 * Matches accent- and case-insensitively while preserving original displayed characters.
 */
function renderHighlightedText(text: string, rawQuery: string): React.ReactNode {
  const tokens = normalizeSearchText(rawQuery)
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  if (tokens.length === 0 || !text) return text;

  // Build normalized string with index mapping back to original characters
  const charMap: number[] = [];
  let norm = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    for (let j = 0; j < ch.length; j++) {
      norm += ch[j];
      charMap.push(i);
    }
  }

  const matchedOriginalIndices = new Array<boolean>(text.length).fill(false);
  for (const token of tokens) {
    let startIdx = 0;
    while (startIdx <= norm.length - token.length) {
      const idx = norm.indexOf(token, startIdx);
      if (idx === -1) break;
      const isShort = token.length <= 2;
      const prevChar = idx > 0 ? norm[idx - 1] : ' ';
      const validShortStart = !isShort || /[\s/(-]/.test(prevChar);
      if (validShortStart) {
        for (let k = idx; k < idx + token.length; k++) {
          const origIdx = charMap[k];
          if (origIdx !== undefined) matchedOriginalIndices[origIdx] = true;
        }
      }
      startIdx = idx + Math.max(1, token.length);
    }
  }

  const segments: React.ReactNode[] = [];
  let i = 0;
  while (i < text.length) {
    const isMatch = matchedOriginalIndices[i];
    let j = i + 1;
    while (j < text.length && matchedOriginalIndices[j] === isMatch) {
      j++;
    }
    const chunk = text.slice(i, j);
    if (isMatch) {
      segments.push(
        <strong key={`${i}-${j}`} className="font-bold text-[#0F4C81] dark:text-sky-300">
          {chunk}
        </strong>,
      );
    } else {
      segments.push(<React.Fragment key={`${i}-${j}`}>{chunk}</React.Fragment>);
    }
    i = j;
  }

  return segments;
}

export const AreasTaxonomySelector: React.FC<AreasTaxonomySelectorProps> = ({
  selectedAreas,
  selectedSubareas,
  selectedSpecialties,
  onChange,
  categories = [],
  compact = false,
  maxListHeightClass,
  customSpecialtySlot,
  backHandlerKey = 'taxonomy-selector',
  hideSummary = false,
}) => {
  const [search, setSearch] = useState('');
  const [activeAreaId, setActiveAreaId] = useState<string | null>(null);
  const [activeSubareaId, setActiveSubareaId] = useState<string | null>(null);

  const activeArea: TaxonomyArea | null = useMemo(
    () => (activeAreaId ? OFFICIAL_TAXONOMY.find((a) => a.id === activeAreaId) ?? null : null),
    [activeAreaId],
  );

  const activeSubarea: TaxonomySubarea | null = useMemo(
    () =>
      activeArea && activeSubareaId
        ? activeArea.subareas.find((s) => s.id === activeSubareaId) ?? null
        : null,
    [activeArea, activeSubareaId],
  );

  // Mobile/browser back navigates Level 3 -> Level 2 -> Level 1
  useBackHandler(
    !search.trim() && (activeSubareaId !== null || activeAreaId !== null),
    () => {
      if (activeSubareaId !== null) {
        setActiveSubareaId(null);
      } else if (activeAreaId !== null) {
        setActiveAreaId(null);
      }
    },
    backHandlerKey,
  );

  const extraSpecialtiesByArea = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of categories) {
      if (c.kind !== 'specialty' || !c.isActive || !c.parentArea) continue;
      const areaObj = findTaxonomyArea(c.parentArea);
      const key = areaObj ? areaObj.label : c.parentArea;
      const existing = map.get(key) ?? [];
      if (!existing.includes(c.name)) {
        existing.push(c.name);
        map.set(key, existing);
      }
    }
    return map;
  }, [categories]);

  const trimmedQuery = search.trim();
  const isSearching = trimmedQuery.length > 0;

  const searchResults = useMemo(
    () => (isSearching ? searchTaxonomy(trimmedQuery, extraSpecialtiesByArea, 80) : []),
    [isSearching, trimmedQuery, extraSpecialtiesByArea],
  );

  const areaSet = useMemo(() => new Set(selectedAreas), [selectedAreas]);
  const subareaSet = useMemo(() => new Set(selectedSubareas), [selectedSubareas]);
  const specialtySet = useMemo(() => new Set(selectedSpecialties), [selectedSpecialties]);

  const emitChange = (areas: string[], subareas: string[], specialties: string[]) => {
    onChange({
      areas: Array.from(new Set(areas.filter(Boolean))),
      subareas: Array.from(new Set(subareas.filter(Boolean))),
      specialties: Array.from(new Set(specialties.filter(Boolean))),
    });
  };

  const toggleArea = (areaLabel: string) => {
    if (areaSet.has(areaLabel)) {
      const areaObj = findTaxonomyArea(areaLabel);
      const areaSubLabels = new Set(areaObj?.subareas.map((s) => s.label) ?? []);
      const areaSpecLabels = new Set([
        ...(areaObj?.subareas.flatMap((s) => s.specialties.map((sp) => sp.label)) ?? []),
        ...(extraSpecialtiesByArea.get(areaLabel) ?? []),
      ]);
      emitChange(
        selectedAreas.filter((a) => a !== areaLabel),
        selectedSubareas.filter((s) => !areaSubLabels.has(s)),
        selectedSpecialties.filter((sp) => !areaSpecLabels.has(sp)),
      );
    } else {
      emitChange([...selectedAreas, areaLabel], selectedSubareas, selectedSpecialties);
    }
  };

  const toggleSubarea = (areaLabel: string, subLabel: string) => {
    if (subareaSet.has(subLabel)) {
      const areaObj = findTaxonomyArea(areaLabel);
      const subObj = areaObj?.subareas.find((s) => s.label === subLabel);
      const subSpecLabels = new Set(subObj?.specialties.map((sp) => sp.label) ?? []);
      emitChange(
        selectedAreas,
        selectedSubareas.filter((s) => s !== subLabel),
        selectedSpecialties.filter((sp) => !subSpecLabels.has(sp)),
      );
    } else {
      emitChange(
        [...selectedAreas, areaLabel],
        [...selectedSubareas, subLabel],
        selectedSpecialties,
      );
    }
  };

  const toggleSpecialty = (areaLabel: string, subLabel: string | undefined, specLabel: string) => {
    if (specialtySet.has(specLabel)) {
      emitChange(
        selectedAreas,
        selectedSubareas,
        selectedSpecialties.filter((sp) => sp !== specLabel),
      );
    } else {
      emitChange(
        [...selectedAreas, areaLabel],
        subLabel ? [...selectedSubareas, subLabel] : selectedSubareas,
        [...selectedSpecialties, specLabel],
      );
    }
  };

  const handleToggleSearchResult = (item: TaxonomySearchResult) => {
    if (item.level === 'area') {
      toggleArea(item.areaLabel);
    } else if (item.level === 'subarea') {
      toggleSubarea(item.areaLabel, item.label);
    } else {
      toggleSpecialty(item.areaLabel, item.subareaLabel, item.label);
    }
  };

  const isSearchResultSelected = (item: TaxonomySearchResult): boolean => {
    if (item.level === 'area') return areaSet.has(item.areaLabel);
    if (item.level === 'subarea') return subareaSet.has(item.label);
    return specialtySet.has(item.label);
  };

  const totalSelectedCount =
    selectedSpecialties.length + selectedSubareas.length + selectedAreas.length;

  const activeTags = useMemo(() => {
    const tags: Array<{
      key: string;
      label: string;
      level: 'specialty' | 'subarea' | 'area';
    }> = [];
    for (const sp of selectedSpecialties) {
      tags.push({ key: `sp:${sp}`, label: sp, level: 'specialty' });
    }
    for (const sub of selectedSubareas) {
      tags.push({ key: `sub:${sub}`, label: sub, level: 'subarea' });
    }
    for (const area of selectedAreas) {
      tags.push({ key: `area:${area}`, label: area, level: 'area' });
    }
    return tags;
  }, [selectedAreas, selectedSubareas, selectedSpecialties]);

  const removeTag = (tag: { label: string; level: 'specialty' | 'subarea' | 'area' }) => {
    if (tag.level === 'specialty') {
      emitChange(
        selectedAreas,
        selectedSubareas,
        selectedSpecialties.filter((s) => s !== tag.label),
      );
    } else if (tag.level === 'subarea') {
      emitChange(
        selectedAreas,
        selectedSubareas.filter((s) => s !== tag.label),
        selectedSpecialties,
      );
    } else {
      toggleArea(tag.label);
    }
  };

  const clearSearch = () => {
    setSearch('');
    setActiveAreaId(null);
    setActiveSubareaId(null);
  };

  const dynamicSpecsForActiveArea = useMemo(() => {
    if (!activeArea) return [];
    const extras = extraSpecialtiesByArea.get(activeArea.label) ?? [];
    const knownInArea = new Set(
      activeArea.subareas.flatMap((s) => s.specialties.map((sp) => sp.label.toLowerCase())),
    );
    return extras.filter((e) => !knownInArea.has(e.toLowerCase()));
  }, [activeArea, extraSpecialtiesByArea]);

  return (
    <div className="bg-white dark:bg-slate-900 text-[#172B40] dark:text-slate-100">
      {/* 1. Sticky Smart Search Bar + Compact Summary */}
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm pb-3 space-y-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar área, subárea ou profissão..."
            aria-label="Pesquisar área, subárea ou profissão"
            className={`w-full rounded-xl bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 pl-10 pr-10 text-sm text-[#172B40] dark:text-slate-100 placeholder:text-[#64748B] dark:placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 transition-colors ${
              compact ? 'min-h-[42px] py-2' : 'min-h-[46px] py-2.5'
            }`}
          />
          {isSearching && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="Limpar pesquisa"
              className="absolute right-1.5 min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#64748B] hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-[#172B40] dark:hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Compact Sticky Summary with counter and removable tags */}
        {!hideSummary && (
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#0F4C81] dark:text-sky-300 tabular-nums">
                {selectedAreas.length} área{selectedAreas.length === 1 ? '' : 's'}
                {' · '}
                {selectedSubareas.length} subárea{selectedSubareas.length === 1 ? '' : 's'}
                {' · '}
                {selectedSpecialties.length} especialidade{selectedSpecialties.length === 1 ? '' : 's'}
              </span>
              {totalSelectedCount > 0 && (
                <button
                  type="button"
                  onClick={() => emitChange([], [], [])}
                  className="text-[11px] font-medium text-[#64748B] hover:text-[#0F4C81] dark:hover:text-sky-300 cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>

            {activeTags.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                {activeTags.map((tag) => (
                  <button
                    key={tag.key}
                    type="button"
                    onClick={() => removeTag(tag)}
                    title={`Remover ${tag.label}`}
                    className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      tag.level === 'specialty'
                        ? 'bg-[#0F4C81] text-white'
                        : tag.level === 'subarea'
                          ? 'bg-[#0F4C81]/12 text-[#0F4C81] dark:bg-sky-500/20 dark:text-sky-200'
                          : 'bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700'
                    }`}
                  >
                    <span className="max-w-[180px] truncate">{tag.label}</span>
                    <X className="h-3 w-3 opacity-80 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Content area: Real-time Autocomplete OR 3-Level Hierarchical Navigation */}
      <div className={maxListHeightClass ? `${maxListHeightClass} overflow-y-auto pr-0.5` : ''}>
        {isSearching ? (
          searchResults.length === 0 ? (
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-slate-800/60 px-4 py-6 text-center">
              <p className="text-sm text-[#475569] dark:text-slate-300">
                Nenhuma opção encontrada para &apos;{trimmedQuery}&apos;. Tenta outro termo como &apos;Enfermagem&apos;, &apos;Redes&apos; ou &apos;Direito&apos;.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800">
              {searchResults.map((item) => {
                const selected = isSearchResultSelected(item);
                const levelText =
                  item.level === 'area'
                    ? 'Grande Área'
                    : item.level === 'subarea'
                      ? 'Subárea'
                      : 'Especialidade / Ofício';

                return (
                  <button
                    key={`${item.level}:${item.areaId}:${item.subareaId ?? ''}:${item.id}`}
                    type="button"
                    onClick={() => handleToggleSearchResult(item)}
                    aria-pressed={selected}
                    className={`w-full min-h-[52px] flex items-center gap-3 px-2.5 py-2.5 text-left transition-colors rounded-lg cursor-pointer ${
                      selected
                        ? 'bg-[#0F4C81]/[0.06] dark:bg-sky-500/10'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 shrink-0 rounded-md flex items-center justify-center border transition-colors ${
                        selected
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {selected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-[#172B40] dark:text-slate-100 leading-snug">
                        {renderHighlightedText(item.label, trimmedQuery)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                        {item.level === 'area'
                          ? levelText
                          : renderHighlightedText(item.pathLabel, trimmedQuery)}
                        {' · '}
                        {levelText}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : activeArea && activeSubarea ? (
          /* LEVEL 3: Especialidades / Ofícios */
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#F1F5F9] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveSubareaId(null)}
                className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] dark:text-sky-300 hover:opacity-80 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Voltar</span>
              </button>

              <button
                type="button"
                onClick={() => toggleSubarea(activeArea.label, activeSubarea.label)}
                aria-pressed={subareaSet.has(activeSubarea.label)}
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  subareaSet.has(activeSubarea.label)
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#0F4C81] dark:text-sky-300'
                }`}
              >
                {subareaSet.has(activeSubarea.label) && <Check className="h-3.5 w-3.5" />}
                <span>
                  {subareaSet.has(activeSubarea.label) ? 'Subárea selecionada' : 'Seguir subárea'}
                </span>
              </button>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                {activeArea.label}
              </p>
              <h3 className="text-sm font-bold text-[#172B40] dark:text-white">
                {activeSubarea.label}
              </h3>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeSubarea.specialties.map((spec) => {
                const isSelected = specialtySet.has(spec.label);
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => toggleSpecialty(activeArea.label, activeSubarea.label, spec.label)}
                    aria-pressed={isSelected}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F4C81] text-white'
                        : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span>{spec.label}</span>
                  </button>
                );
              })}
            </div>

            {customSpecialtySlot && customSpecialtySlot({ activeArea, activeSubarea })}
          </div>
        ) : activeArea ? (
          /* LEVEL 2: Subáreas */
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#F1F5F9] dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setActiveSubareaId(null);
                  setActiveAreaId(null);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] dark:text-sky-300 hover:opacity-80 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Voltar</span>
              </button>

              <button
                type="button"
                onClick={() => toggleArea(activeArea.label)}
                aria-pressed={areaSet.has(activeArea.label)}
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  areaSet.has(activeArea.label)
                    ? 'bg-[#0F4C81] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#0F4C81] dark:text-sky-300'
                }`}
              >
                {areaSet.has(activeArea.label) && <Check className="h-3.5 w-3.5" />}
                <span>
                  {areaSet.has(activeArea.label) ? 'Área selecionada' : 'Seguir área'}
                </span>
              </button>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                Subáreas de
              </p>
              <h3 className="text-sm font-bold text-[#172B40] dark:text-white">
                {activeArea.label}
              </h3>
            </div>

            <div className="space-y-1.5">
              {activeArea.subareas.map((sub) => {
                const subSelected = subareaSet.has(sub.label);
                const chosenSpecsCount = sub.specialties.filter((sp) =>
                  specialtySet.has(sp.label),
                ).length;

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveSubareaId(sub.id)}
                    className="w-full min-h-[54px] flex items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/75 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2.5 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#172B40] dark:text-white">
                        {sub.label}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                        {chosenSpecsCount > 0
                          ? `${chosenSpecsCount} de ${sub.specialties.length} especialidade${sub.specialties.length === 1 ? '' : 's'} selecionada${chosenSpecsCount === 1 ? '' : 's'}`
                          : subSelected
                            ? `Subárea acompanhada · ${sub.specialties.length} opções`
                            : `${sub.specialties.length} especialidades / ofícios`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(chosenSpecsCount > 0 || subSelected) && (
                        <span className="h-5 min-w-[20px] rounded-md bg-[#0F4C81] px-1.5 text-[11px] font-bold text-white inline-flex items-center justify-center tabular-nums">
                          {chosenSpecsCount > 0 ? chosenSpecsCount : '✓'}
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 text-[#94A3B8]" />
                    </div>
                  </button>
                );
              })}
            </div>

            {dynamicSpecsForActiveArea.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                  Outras especialidades desta área
                </p>
                <div className="flex flex-wrap gap-2">
                  {dynamicSpecsForActiveArea.map((specLabel) => {
                    const isSelected = specialtySet.has(specLabel);
                    return (
                      <button
                        key={specLabel}
                        type="button"
                        onClick={() => toggleSpecialty(activeArea.label, undefined, specLabel)}
                        aria-pressed={isSelected}
                        className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#0F4C81] text-white'
                            : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#172B40] dark:text-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" />}
                        <span>{specLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {customSpecialtySlot && customSpecialtySlot({ activeArea, activeSubarea: null })}
          </div>
        ) : (
          /* LEVEL 1: 11 Grandes Áreas */
          <div className="space-y-1.5">
            {OFFICIAL_TAXONOMY.map((area) => {
              const isAreaSelected = areaSet.has(area.label);
              const allAreaSpecs = area.subareas.flatMap((s) => s.specialties);
              const chosenSpecsCount = allAreaSpecs.filter((sp) =>
                specialtySet.has(sp.label),
              ).length;
              const chosenSubsCount = area.subareas.filter((s) =>
                subareaSet.has(s.label),
              ).length;

              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => {
                    setActiveAreaId(area.id);
                    setActiveSubareaId(null);
                  }}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/75 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2.5 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#172B40] dark:text-white leading-snug">
                      {area.order}. {area.label}
                    </p>
                    <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                      {chosenSpecsCount > 0
                        ? `${chosenSpecsCount} especialidade${chosenSpecsCount === 1 ? '' : 's'} selecionada${chosenSpecsCount === 1 ? '' : 's'}`
                        : chosenSubsCount > 0
                          ? `${chosenSubsCount} subárea${chosenSubsCount === 1 ? '' : 's'} acompanhada${chosenSubsCount === 1 ? '' : 's'}`
                          : isAreaSelected
                            ? 'Área acompanhada'
                            : `${area.subareas.length} subáreas · ${allAreaSpecs.length} especialidades`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(chosenSpecsCount > 0 || chosenSubsCount > 0 || isAreaSelected) && (
                      <span className="h-5 min-w-[20px] rounded-md bg-[#0F4C81] px-1.5 text-[11px] font-bold text-white inline-flex items-center justify-center tabular-nums">
                        {chosenSpecsCount > 0 ? chosenSpecsCount : chosenSubsCount > 0 ? chosenSubsCount : '✓'}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[#94A3B8]" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
