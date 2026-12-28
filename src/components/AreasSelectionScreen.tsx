import React, { useState } from 'react';
import { ArrowRight, Loader2, X } from 'lucide-react';
import {
  ANGOLA_PROVINCES,
  BROAD_TRAINING_AREAS,
  SIMPLIFIED_OPPORTUNITY_TYPES,
  normalizeBroadArea,
} from '../shared/constants.ts';
import type { CategoryConfig, UserProfile } from '../types/riverRadar.ts';
import { AreasTaxonomySelector } from './AreasTaxonomySelector.tsx';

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
  const [selectedAreas, setSelectedAreas] = useState<string[]>(() => {
    const raw = profile?.areasOfInterest ?? [];
    if (raw.length > 0) {
      return Array.from(new Set(raw.map((a) => normalizeBroadArea(a))));
    }
    return [];
  });
  const [selectedSubareas, setSelectedSubareas] = useState<string[]>(
    () => profile?.notificationPreferences?.subareas ?? [],
  );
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
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

    const existingNotifPrefs = profile?.notificationPreferences ?? {
      opportunities: true,
      importantInfo: true,
      deadlines: true,
      categories: [],
    };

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
        notificationPreferences: {
          ...existingNotifPrefs,
          areas: areasToSave,
          subareas: skipSelection ? [] : selectedSubareas,
          specialties: skipSelection ? [] : selectedSpecialties,
        },
      });
      onClose?.();
    } catch {
      setErrorMsg('Não foi possível guardar os seus interesses. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto max-w-2xl px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#172B40] dark:text-white tracking-tight">
              Os teus interesses e áreas
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
              Pesquisa ou navega pelas 11 grandes áreas, subáreas e especialidades para personalizar o teu feed e alertas.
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
      </header>

      <main className="flex-1 mx-auto w-full max-w-2xl px-5 py-5 space-y-8">
        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200">
            {errorMsg}
          </div>
        )}

        {/* Reusable 3-level official taxonomy selector */}
        <section>
          <AreasTaxonomySelector
            selectedAreas={selectedAreas}
            selectedSubareas={selectedSubareas}
            selectedSpecialties={selectedSpecialties}
            categories={categories}
            backHandlerKey="onboarding-taxonomy"
            onChange={({ areas, subareas, specialties }) => {
              setSelectedAreas(areas);
              setSelectedSubareas(subareas);
              setSelectedSpecialties(specialties);
            }}
          />
        </section>

        {/* Optional Opportunity Types + Province */}
        <section className="space-y-4 pt-2 border-t border-[#F1F5F9] dark:border-slate-800">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#0F4C81] dark:text-sky-300">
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
                    className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F4C81] text-white'
                        : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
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
              className="block text-xs font-semibold text-[#0F4C81] dark:text-sky-300"
            >
              Província prioritária em Angola
            </label>
            <select
              id="onboarding-province"
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900 px-3.5 py-2 text-sm text-[#172B40] dark:text-slate-100"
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
            className="ml-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[#0F4C81] hover:bg-[#0c3e69] disabled:opacity-60 px-7 py-2.5 text-sm font-semibold text-white cursor-pointer transition-colors"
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
