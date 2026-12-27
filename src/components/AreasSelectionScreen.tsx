import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp, Loader2, Search, X } from 'lucide-react';
import {
  ANGOLA_PROVINCES,
  AREA_SPECIALTIES_MAP,
  BROAD_TRAINING_AREAS,
  SIMPLIFIED_OPPORTUNITY_TYPES,
  normalizeBroadArea,
  type BroadTrainingArea,
} from '../shared/constants.ts';
import type { CategoryConfig, UserProfile } from '../types/riverRadar.ts';

export const SELECTED_AREAS_STORAGE_KEY = 'rr_selected_areas_v2';

interface AreasSelectionScreenProps {
  profile: UserProfile | null;
  categories?: CategoryConfig[];
  canSkipOrClose?: boolean;
  onClose?: () => void;
  onSavePreferences: (payload: Partial<UserProfile>) => Promise<void>;
}

export const AreasSelectionScreen: React.FC<AreasSelectionScreenProps> = ({
  profile,
  categories = [],
  canSkipOrClose = false,
  onClose,
  onSavePreferences,
}) => {
  const [search, setSearch] = useState('');
  const [selectedAreas, setSelectedAreas] = useState<string[]>(() => {
    const raw = profile?.areasOfInterest ?? [];
    if (raw.length > 0) {
      return Array.from(new Set(raw.map((a) => normalizeBroadArea(a))));
    }
    return [];
  });
  const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>(() => {
    const list = [...(profile?.specialties ?? [])];
    if (profile?.specialty && !list.includes(profile.specialty)) {
      list.push(profile.specialty);
    }
    return list;
  });
  const [preferredTypes, setPreferredTypes] = useState<string[]>(
    () => profile?.preferredCategories ?? [],
  );
  const [province, setProvince] = useState<string>(
    () => profile?.province || ANGOLA_PROVINCES[0],
  );
  const [expandedArea, setExpandedArea] = useState<string | null>(
    () => selectedAreas[0] ?? null,
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Combine static canonical specialties per area + active PostgreSQL admin specialties
  const specialtiesByArea = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const area of BROAD_TRAINING_AREAS) {
      const base = [...(AREA_SPECIALTIES_MAP[area as BroadTrainingArea] ?? [])];
      const dynamic = categories
        .filter(
          (c) =>
            c.kind === 'specialty' &&
            c.isActive &&
            c.parentArea &&
            c.parentArea.toLowerCase() === area.toLowerCase(),
        )
        .map((c) => c.name);
      map.set(area, Array.from(new Set([...base, ...dynamic])));
    }
    return map;
  }, [categories]);

  const query = search.trim().toLowerCase();

  const visibleAreas = useMemo(() => {
    if (!query) return [...BROAD_TRAINING_AREAS];
    return BROAD_TRAINING_AREAS.filter((area) => {
      if (area.toLowerCase().includes(query)) return true;
      const specs = specialtiesByArea.get(area) ?? [];
      return specs.some((sp) => sp.toLowerCase().includes(query));
    });
  }, [query, specialtiesByArea]);

  const toggleArea = (area: string) => {
    setSelectedAreas((prev) => {
      const exists = prev.includes(area);
      const next = exists ? prev.filter((item) => item !== area) : [...prev, area];
      if (!exists) {
        setExpandedArea(area);
      } else {
        const specsToRemove = new Set(specialtiesByArea.get(area) ?? []);
        setSelectedSpecialties((curr) => curr.filter((sp) => !specsToRemove.has(sp)));
      }
      return next;
    });
  };

  const toggleSpecialty = (area: string, specialty: string) => {
    setSelectedSpecialties((prev) => {
      const exists = prev.includes(specialty);
      if (exists) {
        return prev.filter((item) => item !== specialty);
      }
      if (!selectedAreas.includes(area)) {
        setSelectedAreas((curr) => [...curr, area]);
      }
      return [...prev, specialty];
    });
  };

  const togglePreferredType = (typeName: string) => {
    setPreferredTypes((prev) =>
      prev.includes(typeName) ? prev.filter((t) => t !== typeName) : [...prev, typeName],
    );
  };

  const handleSave = async (skipSelection = false) => {
    setErrorMsg(null);
    const areasToSave = skipSelection
      ? selectedAreas
      : selectedAreas.length > 0
        ? selectedAreas
        : [BROAD_TRAINING_AREAS[0]];

    setSaving(true);
    try {
      await onSavePreferences({
        primaryArea: areasToSave[0] || BROAD_TRAINING_AREAS[0],
        areasOfInterest: areasToSave,
        specialties: skipSelection ? [] : selectedSpecialties,
        specialty: skipSelection ? '' : selectedSpecialties[0] || profile?.specialty || '',
        preferredCategories: skipSelection ? [] : preferredTypes,
        province,
        onboardingCompleted: true,
      });
      onClose?.();
    } catch {
      setErrorMsg('Não foi possível guardar os seus interesses. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto max-w-2xl px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#172B40] dark:text-white tracking-tight">
              Os teus interesses e áreas
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
              Seleciona uma ou mais grandes áreas e especialidades para personalizar o teu feed e alertas.
            </p>
          </div>
          {canSkipOrClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar configuração"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Searchable bar */}
        <div className="mx-auto max-w-2xl px-5 pb-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar área ou especialidade (ex.: Enfermagem, Informática, Direito)..."
              className="w-full min-h-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-[#172B40] dark:text-slate-100 placeholder:text-[#64748B] focus:border-[#2583C5] focus:outline-none"
            />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-2xl px-5 py-6 space-y-8">
        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200">
            {errorMsg}
          </div>
        )}

        {/* 11 Broad Training Areas + Dynamic Specialties */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span className="font-semibold text-[#123D65] dark:text-sky-300">
              11 Grandes áreas de formação
            </span>
            <span className="tabular-nums">
              {selectedAreas.length} área(s) · {selectedSpecialties.length} especialidade(s)
            </span>
          </div>

          {visibleAreas.length === 0 ? (
            <p className="py-6 text-sm text-[#64748B] dark:text-slate-400">
              Nenhuma área ou especialidade encontrada para "{search}".
            </p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 border-y border-[#E2E8F0] dark:border-slate-800">
              {visibleAreas.map((area) => {
                const isAreaSelected = selectedAreas.includes(area);
                const areaSpecs = specialtiesByArea.get(area) ?? [];
                const matchingSpecs = query
                  ? areaSpecs.filter((sp) => sp.toLowerCase().includes(query))
                  : areaSpecs;
                const displaySpecs = matchingSpecs.length > 0 ? matchingSpecs : areaSpecs;
                const isOpen = Boolean(query) || isAreaSelected || expandedArea === area;
                const activeSpecsCount = areaSpecs.filter((sp) =>
                  selectedSpecialties.includes(sp),
                ).length;

                return (
                  <div key={area} className="py-2">
                    <div className="flex items-center justify-between gap-2 min-h-[44px]">
                      <button
                        type="button"
                        onClick={() => toggleArea(area)}
                        aria-pressed={isAreaSelected}
                        className="flex-1 min-h-[44px] flex items-center gap-3 text-left cursor-pointer"
                      >
                        <span
                          className={`h-5 w-5 shrink-0 rounded-md flex items-center justify-center border transition-colors ${
                            isAreaSelected
                              ? 'border-[#123D65] bg-[#123D65] text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {isAreaSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                        </span>
                        <span className="text-sm font-medium text-[#172B40] dark:text-slate-100">
                          {area}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedArea((curr) => (curr === area ? null : area))
                        }
                        aria-label={`Ver especialidades de ${area}`}
                        className="min-h-[44px] px-2 inline-flex items-center gap-1.5 text-xs text-[#64748B] dark:text-slate-400 hover:text-[#123D65] dark:hover:text-sky-300 cursor-pointer"
                      >
                        {activeSpecsCount > 0 && (
                          <span className="font-semibold text-[#2583C5] tabular-nums">
                            {activeSpecsCount}
                          </span>
                        )}
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    {isOpen && displaySpecs.length > 0 && (
                      <div className="pl-8 pr-2 pb-2.5 pt-1 flex flex-wrap gap-2">
                        {displaySpecs.map((spec) => {
                          const specSelected = selectedSpecialties.includes(spec);
                          return (
                            <button
                              key={spec}
                              type="button"
                              onClick={() => toggleSpecialty(area, spec)}
                              aria-pressed={specSelected}
                              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                                specSelected
                                  ? 'border-[#2583C5] bg-[#2583C5]/12 text-[#123D65] dark:text-sky-300'
                                  : 'border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300 hover:border-[#2583C5]/50'
                              }`}
                            >
                              {specSelected && <Check className="h-3 w-3" />}
                              <span>{spec}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Optional Opportunity Types + Province */}
        <section className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#123D65] dark:text-sky-300">
              Tipos de oportunidade que mais procuras (opcional)
            </p>
            <div className="flex flex-wrap gap-2">
              {SIMPLIFIED_OPPORTUNITY_TYPES.map((typeName) => {
                const active = preferredTypes.includes(typeName);
                return (
                  <button
                    key={typeName}
                    type="button"
                    onClick={() => togglePreferredType(typeName)}
                    aria-pressed={active}
                    className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#123D65] bg-[#123D65] text-white'
                        : 'border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300 hover:border-[#2583C5]/50'
                    }`}
                  >
                    {typeName}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 max-w-xs">
            <label
              htmlFor="onboarding-province"
              className="block text-xs font-semibold text-[#123D65] dark:text-sky-300"
            >
              Província prioritária em Angola
            </label>
            <select
              id="onboarding-province"
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-[#172B40] dark:text-slate-100"
            >
              {ANGOLA_PROVINCES.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>
          </div>
        </section>
      </main>

      <footer className="sticky bottom-0 z-20 border-t border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto max-w-2xl px-5 py-4 flex items-center justify-between gap-3">
          {!profile?.onboardingCompleted && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="min-h-[44px] px-3 text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#172B40] dark:hover:text-white cursor-pointer"
            >
              Configurar mais tarde
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="ml-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#123D65] to-[#2583C5] hover:brightness-105 disabled:opacity-60 px-7 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>A guardar...</span>
              </>
            ) : (
              <>
                <span>Guardar e avançar</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
};
