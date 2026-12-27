import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BellOff,
  BellRing,
  Briefcase,
  Camera,
  Check,
  ChevronRight,
  Compass,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trash2,
  Upload,
  User,
  Wifi,
  Zap,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  getActivePushSubscription,
  isWebPushSupported,
  sendTestPushAlert,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/pushClient.ts';
import type { ThemePreference } from '../lib/theme.ts';
import {
  ANGOLA_PROVINCES,
  AREA_SPECIALTIES_MAP,
  BROAD_TRAINING_AREAS,
  EDUCATION_FORMATIONS,
  EXPERIENCE_TYPES,
  EXTENDED_OPPORTUNITY_TYPES,
  NOTIFICATION_FREQUENCIES,
  QUALIFICATION_TYPES,
  SKILL_CATEGORIES,
  SKILL_LEVELS,
  STUDY_STATUSES,
  SUPPORTED_LANGUAGES,
  USER_OBJECTIVES,
  normalizeBroadArea,
  type BroadTrainingArea,
} from '../shared/constants.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';
import type {
  AppView,
  CategoryConfig,
  HiddenSourceItem,
  UserDocumentItem,
  UserExperienceRecord,
  UserNotificationPreferences,
  UserProfile,
  UserQualificationRecord,
  UserSkillRecord,
} from '../types/riverRadar.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface ProfileViewProps {
  activeSubView: AppView;
  profile: UserProfile | null;
  categories?: CategoryConfig[];
  hiddenSources?: HiddenSourceItem[];
  themePref: ThemePreference;
  onChangeTheme: (pref: ThemePreference) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveProfile: (data: Partial<UserProfile>) => Promise<void>;
  onRestoreHiddenSource?: (feedbackId: number) => Promise<void>;
  onOpenOnboarding?: () => void;
  onNavigate: (view: AppView) => void;
}

function getInitials(name: string): string {
  const parts = (name || 'RR').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  activeSubView,
  profile,
  categories = [],
  hiddenSources = [],
  themePref,
  onChangeTheme,
  onSignIn,
  onSignOut,
  onSaveProfile,
  onRestoreHiddenSource,
  onNavigate,
}) => {
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatarUrl ?? null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [primaryArea, setPrimaryArea] = useState(
    normalizeBroadArea(profile?.primaryArea || BROAD_TRAINING_AREAS[0]),
  );
  const [specialty, setSpecialty] = useState(profile?.specialty || '');
  const [areasOfInterest, setAreasOfInterest] = useState<string[]>(
    profile?.areasOfInterest && profile.areasOfInterest.length > 0
      ? Array.from(new Set(profile.areasOfInterest.map(normalizeBroadArea)))
      : [],
  );
  const [specialties, setSpecialties] = useState<string[]>(
    profile?.specialties && profile.specialties.length > 0
      ? profile.specialties
      : profile?.specialty
        ? [profile.specialty]
        : [],
  );
  // Dedicated tab inside "Interesses e áreas" when user clicks one of the 11 training areas
  const [selectedAreaTab, setSelectedAreaTab] = useState<BroadTrainingArea | null>(null);
  const [customSpecialty, setCustomSpecialty] = useState('');

  useBackHandler(
    activeSubView === 'profile-areas-specialties' && selectedAreaTab !== null,
    () => setSelectedAreaTab(null),
    'profile-area-tab',
  );

  const [preferredCategories, setPreferredCategories] = useState<string[]>(
    profile?.preferredCategories ?? [],
  );
  const [province, setProvince] = useState(profile?.province || ANGOLA_PROVINCES[0]);
  const [municipality, setMunicipality] = useState(profile?.municipality || '');
  const [preferredLanguage, setPreferredLanguage] = useState(
    profile?.preferredLanguage || SUPPORTED_LANGUAGES[0].code,
  );
  const [dataSaverMode, setDataSaverMode] = useState(profile?.dataSaverMode ?? false);

  const [educationLevel, setEducationLevel] = useState(
    profile?.educationLevel || EDUCATION_FORMATIONS[2],
  );
  const [institutionName, setInstitutionName] = useState(profile?.institutionName || '');
  const [courseName, setCourseName] = useState(profile?.courseName || '');
  const [studyStatus, setStudyStatus] = useState(profile?.studyStatus || STUDY_STATUSES[0]);

  const [experiences, setExperiences] = useState<UserExperienceRecord[]>(
    profile?.experiences || [],
  );
  const [expType, setExpType] = useState<string>(EXPERIENCE_TYPES[1]);
  const [expTitle, setExpTitle] = useState('');
  const [expOrg, setExpOrg] = useState('');
  const [expDesc, setExpDesc] = useState('');

  const [skills, setSkills] = useState<UserSkillRecord[]>(profile?.skills || []);
  const [skillName, setSkillName] = useState('');
  const [skillCategory, setSkillCategory] = useState<string>(SKILL_CATEGORIES[0]);
  const [skillLevel, setSkillLevel] = useState<UserSkillRecord['level']>('Iniciante');

  const [qualifications, setQualifications] = useState<UserQualificationRecord[]>(
    profile?.qualifications || [],
  );
  const [qualType, setQualType] = useState<string>(QUALIFICATION_TYPES[1]);
  const [qualTitle, setQualTitle] = useState('');
  const [qualIssuer, setQualIssuer] = useState('');
  const [qualUrl, setQualUrl] = useState('');

  const [objectives, setObjectives] = useState<string[]>(profile?.objectives || []);
  const [notifyEmail, setNotifyEmail] = useState(profile?.notifyEmail ?? true);
  const [notifyPush, setNotifyPush] = useState(profile?.notifyPush ?? true);
  const [notifPrefs, setNotifPrefs] = useState<UserNotificationPreferences>(
    profile?.notificationPreferences ?? {
      opportunities: true,
      importantInfo: true,
      deadlines: true,
      categories: [],
    },
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [privacyShareQualifications, setPrivacyShareQualifications] = useState(
    profile?.privacyShareQualifications ?? false,
  );

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [documents, setDocuments] = useState<UserDocumentItem[]>([]);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<string>(QUALIFICATION_TYPES[1]);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [docUploading, setDocUploading] = useState(false);

  const loadDocuments = async () => {
    try {
      const res = await authFetch('/api/documents');
      if (res.ok) {
        const data = await res.json();
        setDocuments(data.documents ?? []);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setUsername(profile.username || '');
    setPhone(profile.phone || '');
    setBio(profile.bio || '');
    setAvatarUrl(profile.avatarUrl ?? null);
    setPrimaryArea(normalizeBroadArea(profile.primaryArea));
    setSpecialty(profile.specialty || '');
    setAreasOfInterest(
      Array.from(new Set((profile.areasOfInterest ?? []).map(normalizeBroadArea))),
    );
    setSpecialties(
      profile.specialties && profile.specialties.length > 0
        ? profile.specialties
        : profile.specialty
          ? [profile.specialty]
          : [],
    );
    setPreferredCategories(profile.preferredCategories ?? []);
    setProvince(profile.province);
    setMunicipality(profile.municipality || '');
    setPreferredLanguage(profile.preferredLanguage || SUPPORTED_LANGUAGES[0].code);
    setDataSaverMode(profile.dataSaverMode ?? false);
    setEducationLevel(profile.educationLevel);
    setInstitutionName(profile.institutionName);
    setCourseName(profile.courseName);
    setStudyStatus(profile.studyStatus);
    setExperiences(profile.experiences ?? []);
    setSkills(profile.skills ?? []);
    setQualifications(profile.qualifications ?? []);
    setObjectives(profile.objectives ?? []);
    setNotifyEmail(profile.notifyEmail);
    setNotifyPush(profile.notifyPush);
    setNotifPrefs({
      inAppEnabled: profile.notificationPreferences?.inAppEnabled ?? true,
      frequency: profile.notificationPreferences?.frequency ?? 'imediata',
      opportunities: profile.notificationPreferences?.opportunities ?? true,
      importantInfo: profile.notificationPreferences?.importantInfo ?? true,
      deadlines: profile.notificationPreferences?.deadlines ?? true,
      categories: profile.notificationPreferences?.categories ?? [],
      areas: profile.notificationPreferences?.areas ?? [],
      specialties: profile.notificationPreferences?.specialties ?? [],
      scopes: profile.notificationPreferences?.scopes ?? [],
      modalities: profile.notificationPreferences?.modalities ?? [],
    });
    setPrivacyShareQualifications(profile.privacyShareQualifications);
    void getActivePushSubscription().then((sub) => setPushSubscribed(Boolean(sub)));
    void loadDocuments();
  }, [profile]);

  // Reset area sub-tab when leaving the areas panel
  useEffect(() => {
    if (activeSubView !== 'profile-areas-specialties') {
      setSelectedAreaTab(null);
    }
  }, [activeSubView]);

  const activeAreaSpecialties = useMemo(() => {
    if (!selectedAreaTab) return [];
    const base = AREA_SPECIALTIES_MAP[selectedAreaTab] ?? [];
    const dynamicFromDb = categories
      .filter(
        (c) =>
          c.kind === 'specialty' &&
          c.isActive &&
          c.parentArea &&
          normalizeBroadArea(c.parentArea) === selectedAreaTab,
      )
      .map((c) => c.name);
    return Array.from(new Set([...base, ...dynamicFromDb]));
  }, [selectedAreaTab, categories]);

  const customSpecialtiesForSelectedTab = useMemo(() => {
    if (!selectedAreaTab) return [];
    const allKnown = new Set(
      Object.values(AREA_SPECIALTIES_MAP).flat().map((s) => s.toLowerCase()),
    );
    return specialties.filter((s) => !allKnown.has(s.toLowerCase()));
  }, [selectedAreaTab, specialties]);

  if (!profile) {
    return (
      <section className="mx-auto max-w-xl py-8 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[#123D65] dark:text-[#38BDF8]">
          <User className="h-6 w-6" />
        </div>
        <h2 className="font-display text-2xl font-bold text-[#172B40] dark:text-white">
          Criar conta ou iniciar sessão
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-300">
          Entre na sua conta para configurar as suas áreas de formação, especialidades e acompanhar
          oportunidades compatíveis.
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1a5285] transition-colors cursor-pointer"
          >
            Entrar / Criar conta
          </button>
          <PWAInstallButton variant="subtle" />
        </div>
      </section>
    );
  }

  const persistUpdate = async (patch: Partial<UserProfile>, feedback: string) => {
    setSaving(true);
    setSavedMsg(null);
    try {
      await onSaveProfile(patch);
      setSavedMsg(feedback);
      setTimeout(() => setSavedMsg(null), 3000);
    } finally {
      setSaving(false);
    }
  };

  const toggleInList = (list: string[], setter: (v: string[]) => void, item: string) => {
    setter(list.includes(item) ? list.filter((i) => i !== item) : [...list, item]);
  };

  const handleAvatarFileChange = async (file: File | null) => {
    if (!file) return;
    setAvatarError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarError('Utilize uma imagem PNG, JPG ou WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError('A fotografia deve ter no máximo 2 MB.');
      return;
    }
    setAvatarBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler imagem.'));
        reader.readAsDataURL(file);
      });
      const res = await authFetch('/api/me/avatar', {
        method: 'POST',
        body: JSON.stringify({
          base64Content: dataUrl,
          fileName: file.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAvatarError(data.error || 'Não foi possível atualizar a foto.');
        return;
      }
      const freshUrl = data.avatarUrl ? `${data.avatarUrl}?t=${Date.now()}` : null;
      setAvatarUrl(freshUrl);
      await onSaveProfile({ avatarUrl: data.avatarUrl ?? freshUrl });
      setSavedMsg('Foto de perfil atualizada.');
      setTimeout(() => setSavedMsg(null), 3000);
    } catch {
      setAvatarError('Erro de ligação ao carregar foto.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleDeleteAvatar = async () => {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await authFetch('/api/me/avatar', { method: 'DELETE' });
      if (res.ok) {
        setAvatarUrl(null);
        await onSaveProfile({ avatarUrl: null });
        setSavedMsg('Foto de perfil removida.');
        setTimeout(() => setSavedMsg(null), 3000);
      }
    } finally {
      setAvatarBusy(false);
    }
  };

  const inputClass =
    'w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2583C5]';

  const displayContact = profile.email.endsWith('@phone.riverradar.ao')
    ? profile.phone || (profile.username ? `@${profile.username}` : 'Conta por telefone')
    : profile.email;

  const isRootProfile = activeSubView === 'profile';

  const subViewTitles: Partial<Record<AppView, string>> = {
    'profile-photo-bio': 'Foto de perfil & Biografia',
    'profile-personal': 'Dados e informações pessoais',
    'profile-primary-area': 'Área principal de formação',
    'profile-areas-specialties': selectedAreaTab ? selectedAreaTab : 'Interesses e áreas',
    'profile-opportunity-types': 'Tipos de oportunidade a priorizar',
    'profile-education': 'Formação',
    'profile-experience': 'Experiências',
    'profile-skills': 'Competências',
    'profile-qualifications': 'Qualificações',
    'profile-preferences': 'Objectivos',
    settings: 'Ajustes & Tema',
    privacy: 'Privacidade',
  };

  const renderMenuRow = (item: {
    view: AppView;
    label: string;
    value?: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    return (
      <button
        key={item.view}
        type="button"
        onClick={() => onNavigate(item.view)}
        className="w-full min-h-[54px] flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70 transition-colors cursor-pointer first:rounded-t-2xl last:rounded-b-2xl"
      >
        <span className="flex items-center gap-3.5 min-w-0">
          <Icon className="h-5 w-5 text-[#172B40] dark:text-slate-300 shrink-0" />
          <span className="text-[15px] font-medium text-[#172B40] dark:text-white truncate">
            {item.label}
          </span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {item.value && (
            <span className="text-xs text-[#64748B] dark:text-slate-400 truncate max-w-[120px]">
              {item.value}
            </span>
          )}
          <ChevronRight className="h-4.5 w-4.5 text-[#94A3B8]" />
        </span>
      </button>
    );
  };

  return (
    <section className="mx-auto max-w-2xl space-y-5 pb-6">
      {/* Header matching attached mockup */}
      <div className="flex items-center justify-between gap-3">
        {!isRootProfile ? (
          <button
            type="button"
            onClick={() => {
              if (activeSubView === 'profile-areas-specialties' && selectedAreaTab) {
                setSelectedAreaTab(null);
              } else {
                onNavigate('profile');
              }
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{activeSubView === 'profile-areas-specialties' && selectedAreaTab ? 'Áreas' : 'Perfil'}</span>
          </button>
        ) : (
          <span className="w-10" />
        )}

        <h2 className="font-display text-lg font-bold text-[#172B40] dark:text-white text-center truncate">
          {isRootProfile ? 'Perfil' : subViewTitles[activeSubView] || 'Perfil'}
        </h2>

        <span className="w-10" />
      </div>

      {savedMsg && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {savedMsg}
        </div>
      )}

      {/* ROOT PROFILE VIEW — Clean mockup layout without bio card and without quick config */}
      {isRootProfile && (
        <div className="space-y-6">
          {/* Cardless top identity block */}
          <div className="flex flex-col items-start gap-3 px-1">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('profile-photo-bio')}
                aria-label="Alterar foto de perfil"
                className="relative h-16 w-16 shrink-0 rounded-full overflow-hidden bg-[#123D65] text-white flex items-center justify-center text-lg font-bold cursor-pointer"
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={profile.fullName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(profile.fullName)}</span>
                )}
                <span className="absolute bottom-0 right-0 h-5 w-5 rounded-full bg-white dark:bg-slate-900 flex items-center justify-center shadow-sm">
                  <Camera className="h-3 w-3 text-[#123D65] dark:text-sky-300" />
                </span>
              </button>

              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-[#172B40] dark:text-white truncate">
                  {profile.fullName}
                </h3>
                <p className="text-sm text-[#64748B] dark:text-slate-400 truncate">
                  {displayContact}
                </p>
              </div>
            </div>

            {/* Bio directly on canvas without any card/box */}
            <p className="text-sm text-[#334155] dark:text-slate-300 leading-relaxed">
              {profile.bio?.trim()
                ? profile.bio
                : 'Adicione uma breve biografia sobre o seu percurso e objetivos.'}
            </p>
          </div>

          {/* Group 1: Dados & Interesses */}
          <div className="space-y-2">
            <p className="px-2 text-xs font-semibold text-[#64748B] dark:text-slate-400">
              Conta e Interesses
            </p>
            <div className="rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {renderMenuRow({
                view: 'profile-photo-bio',
                label: 'Foto de perfil & Biografia',
                icon: Camera,
              })}
              {renderMenuRow({
                view: 'profile-personal',
                label: 'Dados e informações pessoais',
                icon: User,
              })}
              {renderMenuRow({
                view: 'profile-primary-area',
                label: 'Área principal de formação',
                value: profile.primaryArea?.split(',')[0],
                icon: Compass,
              })}
              {renderMenuRow({
                view: 'profile-areas-specialties',
                label: 'Interesses e áreas',
                value:
                  specialties.length > 0 ? `${specialties.length} esp.` : undefined,
                icon: Layers,
              })}
              {renderMenuRow({
                view: 'profile-opportunity-types',
                label: 'Tipos de oportunidade (opcional)',
                value:
                  preferredCategories.length > 0
                    ? `${preferredCategories.length} selec.`
                    : undefined,
                icon: Sparkles,
              })}
            </div>
          </div>

          {/* Group 2: Percurso Académico e Profissional */}
          <div className="space-y-2">
            <p className="px-2 text-xs font-semibold text-[#64748B] dark:text-slate-400">
              Percurso
            </p>
            <div className="rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {renderMenuRow({
                view: 'profile-education',
                label: 'Formação',
                icon: GraduationCap,
              })}
              {renderMenuRow({
                view: 'profile-experience',
                label: 'Experiências',
                icon: Briefcase,
              })}
              {renderMenuRow({
                view: 'profile-skills',
                label: 'Competências',
                icon: Zap,
              })}
              {renderMenuRow({
                view: 'profile-qualifications',
                label: 'Qualificações',
                icon: Award,
              })}
              {renderMenuRow({
                view: 'profile-preferences',
                label: 'Objectivos',
                icon: Target,
              })}
            </div>
          </div>

          {/* Group 3: Sistema e Privacidade */}
          <div className="space-y-2">
            <p className="px-2 text-xs font-semibold text-[#64748B] dark:text-slate-400">
              Preferências
            </p>
            <div className="rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              {renderMenuRow({
                view: 'settings',
                label: 'Ajustes & Tema',
                value: themePref === 'dark' ? 'Escuro' : themePref === 'light' ? 'Claro' : 'Sistema',
                icon: Settings,
              })}
              {renderMenuRow({
                view: 'privacy',
                label: 'Privacidade',
                icon: Lock,
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-red-50/80 dark:bg-red-950/30 px-4 py-3 text-sm font-semibold text-red-600 dark:text-red-400 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Terminar sessão</span>
          </button>
        </div>
      )}

      {/* SUB-PANEL: FOTO DE PERFIL & BIOGRAFIA */}
      {activeSubView === 'profile-photo-bio' && (
        <div className="space-y-6">
          <div className="flex flex-col items-center gap-4">
            <div className="h-28 w-28 rounded-full overflow-hidden bg-[#123D65] text-white flex items-center justify-center text-3xl font-bold">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={profile.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>{getInitials(profile.fullName)}</span>
              )}
            </div>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void handleAvatarFileChange(e.target.files?.[0] ?? null);
                e.currentTarget.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => avatarInputRef.current?.click()}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-[#123D65] px-5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {avatarBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="h-4 w-4" />
                )}
                <span>Escolher foto</span>
              </button>

              {avatarUrl && (
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => void handleDeleteAvatar()}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remover</span>
                </button>
              )}
            </div>
            {avatarError && (
              <p className="text-xs text-red-600 dark:text-red-400">{avatarError}</p>
            )}
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              PNG, JPG ou WebP até 2 MB.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#64748B] dark:text-slate-400">
              Biografia
            </label>
            <textarea
              rows={4}
              maxLength={400}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Escreva uma breve apresentação sobre a sua formação, interesses e objetivos..."
              className="w-full rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 text-sm text-[#172B40] dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#2583C5]"
            />
            <p className="text-right text-[11px] text-[#64748B] tabular-nums">
              {bio.length}/400
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate({ bio: bio.trim() }, 'Biografia atualizada com sucesso.')
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar biografia
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: DADOS E INFORMAÇÕES PESSOAIS */}
      {activeSubView === 'profile-personal' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Nome completo
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Nome de utilizador (username)
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) =>
                  setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))
                }
                placeholder="ex.: joao.silva"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Telefone (+244 Angola)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+244 923 000 000"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Idioma preferido
              </label>
              <select
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className={inputClass}
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Província prioritária em Angola
              </label>
              <select
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className={inputClass}
              >
                {ANGOLA_PROVINCES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Município / Cidade
              </label>
              <input
                type="text"
                value={municipality}
                onChange={(e) => setMunicipality(e.target.value)}
                placeholder="Ex.: Talatona, Lobito..."
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  {
                    fullName,
                    username: username.trim() || null,
                    phone: phone.trim() || null,
                    province,
                    municipality: municipality.trim(),
                    preferredLanguage,
                  },
                  'Dados pessoais guardados.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar dados
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: ÁREA PRINCIPAL DE FORMAÇÃO */}
      {activeSubView === 'profile-primary-area' && (
        <div className="space-y-4">
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Escolha a sua área principal para priorizar oportunidades e notícias alinhadas ao seu
            percurso.
          </p>
          <div className="space-y-2">
            {BROAD_TRAINING_AREAS.map((area) => {
              const selected = primaryArea === area;
              return (
                <button
                  key={area}
                  type="button"
                  onClick={() => {
                    setPrimaryArea(area);
                    if (!areasOfInterest.includes(area)) {
                      setAreasOfInterest((prev) => [...prev, area]);
                    }
                  }}
                  className={`w-full min-h-[52px] flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#123D65] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{area}</span>
                  {selected && <Check className="h-4.5 w-4.5 shrink-0" />}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  {
                    primaryArea,
                    areasOfInterest: Array.from(new Set([...areasOfInterest, primaryArea])),
                    onboardingCompleted: true,
                  },
                  'Área principal atualizada.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar área principal
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: INTERESSES E ÁREAS (11 AREAS → DEDICATED SPECIALTIES TAB/PANEL) */}
      {activeSubView === 'profile-areas-specialties' && (
        <div className="space-y-5">
          {!selectedAreaTab ? (
            <>
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Toque numa grande área de formação para abrir a aba com todas as suas
                especialidades e interesses.
              </p>

              <div className="space-y-2">
                {BROAD_TRAINING_AREAS.map((area) => {
                  const isActiveArea = areasOfInterest.includes(area);
                  const areaSpecs = AREA_SPECIALTIES_MAP[area] ?? [];
                  const chosenCount = areaSpecs.filter((s) => specialties.includes(s)).length;
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setSelectedAreaTab(area);
                        if (!areasOfInterest.includes(area)) {
                          setAreasOfInterest((prev) => [...prev, area]);
                        }
                      }}
                      className="w-full min-h-[56px] flex items-center justify-between gap-3 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#172B40] dark:text-white">
                          {area}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-slate-400">
                          {chosenCount > 0
                            ? `${chosenCount} de ${areaSpecs.length} especialidades selecionadas`
                            : isActiveArea
                              ? 'Área acompanhada'
                              : `${areaSpecs.length} especialidades disponíveis`}
                        </p>
                      </div>
                      <ChevronRight className="h-4.5 w-4.5 text-[#94A3B8] shrink-0" />
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    persistUpdate(
                      {
                        areasOfInterest:
                          areasOfInterest.length > 0 ? areasOfInterest : [primaryArea],
                        specialties,
                        specialty: specialties[0] || specialty,
                        onboardingCompleted: true,
                      },
                      'Interesses e áreas guardados.',
                    )
                  }
                  className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
                >
                  Guardar tudo
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-[#64748B] dark:text-slate-400">
                  Selecione as especialidades e interesses desta área:
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const active = areasOfInterest.includes(selectedAreaTab);
                    setAreasOfInterest(
                      active
                        ? areasOfInterest.filter((a) => a !== selectedAreaTab)
                        : [...areasOfInterest, selectedAreaTab],
                    );
                  }}
                  className={`min-h-[38px] rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${
                    areasOfInterest.includes(selectedAreaTab)
                      ? 'bg-[#2583C5]/15 text-[#123D65] dark:text-sky-300'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#64748B]'
                  }`}
                >
                  {areasOfInterest.includes(selectedAreaTab)
                    ? 'A seguir esta área'
                    : 'Seguir esta área'}
                </button>
              </div>

              <div className="space-y-2">
                {activeAreaSpecialties.map((spec) => {
                  const active = specialties.includes(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      onClick={() => {
                        toggleInList(specialties, setSpecialties, spec);
                        if (!active && !areasOfInterest.includes(selectedAreaTab)) {
                          setAreasOfInterest((prev) => [...prev, selectedAreaTab]);
                        }
                      }}
                      className={`w-full min-h-[48px] flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#123D65] text-white'
                          : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{spec}</span>
                      {active && <Check className="h-4 w-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {customSpecialtiesForSelectedTab.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#64748B]">
                    Outras especialidades adicionadas por si:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {customSpecialtiesForSelectedTab.map((spec) => (
                      <button
                        key={spec}
                        type="button"
                        onClick={() => toggleInList(specialties, setSpecialties, spec)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                      >
                        <span>{spec}</span>
                        <Trash2 className="h-3 w-3 opacity-80" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* + Adicionar outra especialidade */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSpecialty}
                  onChange={(e) => setCustomSpecialty(e.target.value)}
                  placeholder="Adicionar outra especialidade..."
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = customSpecialty.trim();
                    if (!clean) return;
                    if (!specialties.includes(clean)) {
                      setSpecialties((prev) => [...prev, clean]);
                    }
                    if (!areasOfInterest.includes(selectedAreaTab)) {
                      setAreasOfInterest((prev) => [...prev, selectedAreaTab]);
                    }
                    setCustomSpecialty('');
                  }}
                  className="min-h-[46px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-5 py-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Adicionar</span>
                </button>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    persistUpdate(
                      {
                        areasOfInterest:
                          areasOfInterest.length > 0 ? areasOfInterest : [selectedAreaTab],
                        specialties,
                        specialty: specialties[0] || specialty,
                        onboardingCompleted: true,
                      },
                      `Especialidades de ${selectedAreaTab} guardadas.`,
                    )
                  }
                  className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
                >
                  Guardar especialidades
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-PANEL: TIPOS DE OPORTUNIDADE A PRIORIZAR (EXTENDED LIST) */}
      {activeSubView === 'profile-opportunity-types' && (
        <div className="space-y-5">
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Selecione os tipos de oportunidade que pretende priorizar no seu feed e alertas
            (opcional).
          </p>
          <div className="space-y-2">
            {EXTENDED_OPPORTUNITY_TYPES.map((typeLabel) => {
              const active = preferredCategories.includes(typeLabel);
              return (
                <button
                  key={typeLabel}
                  type="button"
                  onClick={() =>
                    toggleInList(preferredCategories, setPreferredCategories, typeLabel)
                  }
                  className={`w-full min-h-[48px] flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#123D65] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{typeLabel}</span>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  { preferredCategories, onboardingCompleted: true },
                  'Tipos de oportunidade prioritários guardados.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar prioridades
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: FORMAÇÃO */}
      {activeSubView === 'profile-education' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Nível / tipo de formação
              </label>
              <select
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                className={inputClass}
              >
                {EDUCATION_FORMATIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Situação actual dos estudos
              </label>
              <select
                value={studyStatus}
                onChange={(e) => setStudyStatus(e.target.value)}
                className={inputClass}
              >
                {STUDY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Instituição de ensino
              </label>
              <input
                type="text"
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
                placeholder="Ex.: Universidade Agostinho Neto"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1.5">
                Curso / área de formação
              </label>
              <input
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                placeholder="Ex.: Ciência da Computação"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  { educationLevel, institutionName, courseName, studyStatus, onboardingCompleted: true },
                  'Formação académica atualizada.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar formação
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: EXPERIÊNCIAS */}
      {activeSubView === 'profile-experience' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={expType}
              onChange={(e) => setExpType(e.target.value)}
              className={inputClass}
            >
              {EXPERIENCE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Título ou projecto"
              className={inputClass}
            />
            <input
              type="text"
              value={expOrg}
              onChange={(e) => setExpOrg(e.target.value)}
              placeholder="Instituição / evento"
              className={inputClass}
            />
            <input
              type="text"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Breve descrição"
              className={inputClass}
            />
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!expTitle.trim()) return;
                  const next = [
                    ...experiences,
                    {
                      id: `exp-${Date.now()}`,
                      type: expType,
                      title: expTitle.trim(),
                      organization: expOrg.trim() || 'Independente',
                      description: expDesc.trim(),
                    },
                  ];
                  setExperiences(next);
                  setExpTitle('');
                  setExpOrg('');
                  setExpDesc('');
                  persistUpdate({ experiences: next }, 'Experiência adicionada.');
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Adicionar</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {experiences.length === 0 ? (
              <p className="py-4 text-sm text-[#64748B]">Nenhuma experiência adicionada ainda.</p>
            ) : (
              experiences.map((exp) => (
                <div
                  key={exp.id}
                  className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 flex items-start justify-between gap-4"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#2583C5]">{exp.type}</p>
                    <p className="text-sm font-bold text-[#172B40] dark:text-white">{exp.title}</p>
                    <p className="text-xs text-[#64748B]">{exp.organization}</p>
                    {exp.description && (
                      <p className="mt-1 text-xs text-[#475569] dark:text-slate-300">
                        {exp.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = experiences.filter((e) => e.id !== exp.id);
                      setExperiences(next);
                      persistUpdate({ experiences: next }, 'Experiência removida.');
                    }}
                    className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Remover experiência"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUB-PANEL: COMPETÊNCIAS */}
      {activeSubView === 'profile-skills' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              placeholder="Ex.: Python, Redes IP..."
              className={inputClass}
            />
            <select
              value={skillCategory}
              onChange={(e) => setSkillCategory(e.target.value)}
              className={inputClass}
            >
              {SKILL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={skillLevel}
              onChange={(e) => setSkillLevel(e.target.value as UserSkillRecord['level'])}
              className={inputClass}
            >
              {SKILL_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
            <div className="sm:col-span-3 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!skillName.trim()) return;
                  const next = [
                    ...skills.filter(
                      (s) => s.name.toLowerCase() !== skillName.trim().toLowerCase(),
                    ),
                    {
                      name: skillName.trim(),
                      category: skillCategory,
                      level: skillLevel,
                    },
                  ];
                  setSkills(next);
                  setSkillName('');
                  persistUpdate({ skills: next }, 'Competência adicionada.');
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Adicionar competência</span>
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {skills.length === 0 ? (
              <p className="py-4 text-sm text-[#64748B]">Nenhuma competência registada ainda.</p>
            ) : (
              skills.map((s) => (
                <div
                  key={s.name}
                  className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-bold text-[#172B40] dark:text-white">{s.name}</p>
                    <p className="text-xs text-[#64748B]">
                      {s.category} · Nível: {s.level}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = skills.filter((item) => item.name !== s.name);
                      setSkills(next);
                      persistUpdate({ skills: next }, 'Competência removida.');
                    }}
                    className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Remover competência"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUB-PANEL: QUALIFICAÇÕES & COFRE PRIVADO */}
      {activeSubView === 'profile-qualifications' && (
        <div className="space-y-8">
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={qualType}
                onChange={(e) => setQualType(e.target.value)}
                className={inputClass}
              >
                {QUALIFICATION_TYPES.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={qualTitle}
                onChange={(e) => setQualTitle(e.target.value)}
                placeholder="Nome do certificado ou diploma"
                className={inputClass}
              />
              <input
                type="text"
                value={qualIssuer}
                onChange={(e) => setQualIssuer(e.target.value)}
                placeholder="Entidade emissora"
                className={inputClass}
              />
              <input
                type="url"
                value={qualUrl}
                onChange={(e) => setQualUrl(e.target.value)}
                placeholder="Link de verificação (opcional)"
                className={inputClass}
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!qualTitle.trim()) return;
                  const sanitizedUrl = isSafeHttpUrl(qualUrl) ?? '';
                  const next = [
                    ...qualifications,
                    {
                      id: `qual-${Date.now()}`,
                      type: qualType,
                      title: qualTitle.trim(),
                      issuer: qualIssuer.trim() || 'Autodeclarado',
                      url: sanitizedUrl,
                    },
                  ];
                  setQualifications(next);
                  setQualTitle('');
                  setQualIssuer('');
                  setQualUrl('');
                  persistUpdate({ qualifications: next }, 'Qualificação adicionada.');
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Adicionar</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {qualifications.length === 0 ? (
                <p className="text-sm text-[#64748B]">Nenhuma qualificação registada ainda.</p>
              ) : (
                qualifications.map((q) => {
                  const safeQualUrl = isSafeHttpUrl(q.url);
                  return (
                    <div
                      key={q.id}
                      className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#2583C5]">{q.type}</p>
                        <p className="text-sm font-bold text-[#172B40] dark:text-white">{q.title}</p>
                        <p className="text-xs text-[#64748B]">{q.issuer}</p>
                        {safeQualUrl && (
                          <a
                            href={safeQualUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[#2583C5] hover:underline"
                          >
                            Ver ligação verificada
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = qualifications.filter((item) => item.id !== q.id);
                          setQualifications(next);
                          persistUpdate({ qualifications: next }, 'Qualificação removida.');
                        }}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remover qualificação"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-4">
            <h4 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              Cofre Privado de Documentos (PDF, PNG, JPG até 2 MB)
            </h4>
            {docError && (
              <p className="text-xs text-red-600 dark:text-red-400">{docError}</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Título do documento"
                className={inputClass}
              />
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className={inputClass}
              >
                {QUALIFICATION_TYPES.map((qt) => (
                  <option key={qt} value={qt}>
                    {qt}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={(e) => {
                  setDocError(null);
                  const file = e.target.files?.[0] ?? null;
                  if (file && file.size > 2 * 1024 * 1024) {
                    setDocError('O ficheiro excede o limite de 2 MB.');
                    setDocFile(null);
                    return;
                  }
                  setDocFile(file);
                }}
                className="block w-full text-xs text-[#64748B] file:mr-3 file:rounded-full file:border-0 file:bg-[#2583C5]/10 file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-[#123D65] cursor-pointer"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={docUploading || !docTitle.trim() || !docFile}
                onClick={async () => {
                  if (!docFile || !docTitle.trim()) return;
                  setDocUploading(true);
                  setDocError(null);
                  try {
                    const base64Content = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result || ''));
                      reader.onerror = () => reject(new Error('Erro ao ler ficheiro.'));
                      reader.readAsDataURL(docFile);
                    });
                    const res = await authFetch('/api/documents', {
                      method: 'POST',
                      body: JSON.stringify({
                        title: docTitle.trim(),
                        docType,
                        fileName: docFile.name,
                        base64Content,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) {
                      setDocError(data.error || 'Não foi possível enviar o ficheiro.');
                    } else {
                      setDocTitle('');
                      setDocFile(null);
                      setSavedMsg('Documento guardado com proteção privada.');
                      await loadDocuments();
                    }
                  } catch {
                    setDocError('Erro ao enviar documento.');
                  } finally {
                    setDocUploading(false);
                  }
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{docUploading ? 'A guardar...' : 'Enviar documento'}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {documents.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nenhum documento enviado ainda.</p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <FileText className="h-4 w-4 text-[#2583C5] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#172B40] dark:text-white truncate">
                          {doc.title}
                        </p>
                        <p className="text-xs text-[#64748B] tabular-nums">
                          {doc.docType} · {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await authFetch(`/api/documents/${doc.id}/download`);
                          if (!res.ok) return;
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = doc.originalName;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        }}
                        className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 px-3 py-1 text-xs font-medium cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await authFetch(`/api/documents/${doc.id}`, {
                            method: 'DELETE',
                          });
                          if (res.ok) {
                            setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
                          }
                        }}
                        aria-label="Remover documento"
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-PANEL: OBJECTIVOS */}
      {activeSubView === 'profile-preferences' && (
        <div className="space-y-5">
          <div className="space-y-2">
            {USER_OBJECTIVES.map((obj) => {
              const selected = objectives.includes(obj);
              return (
                <button
                  key={obj}
                  type="button"
                  onClick={() => toggleInList(objectives, setObjectives, obj)}
                  className={`w-full min-h-[48px] flex items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-medium cursor-pointer ${
                    selected
                      ? 'bg-[#123D65] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{obj}</span>
                  {selected && <Check className="h-4 w-4" />}
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  {
                    objectives,
                    interests: Array.from(new Set([...areasOfInterest, ...specialties, ...objectives])),
                    onboardingCompleted: true,
                  },
                  'Objectivos atualizados.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar objectivos
            </button>
          </div>
        </div>
      )}

      {/* SUB-PANEL: AJUSTES & TEMA */}
      {activeSubView === 'settings' && (
        <div className="space-y-7">
          <div className="space-y-3">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              Aparência e Tema
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { id: 'light' as ThemePreference, label: 'Claro', icon: Sun },
                { id: 'dark' as ThemePreference, label: 'Escuro', icon: Moon },
                { id: 'system' as ThemePreference, label: 'Sistema', icon: Monitor },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = themePref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeTheme(opt.id)}
                    aria-pressed={active}
                    className={`min-h-[56px] flex items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#123D65] text-white'
                        : 'bg-[#F8FAFC] dark:bg-slate-900 text-[#172B40] dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="text-sm font-semibold">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4">
            <div className="flex items-start gap-3">
              <Wifi className="h-5 w-5 text-[#2583C5] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-[#172B40] dark:text-white">
                  Modo Economia de Dados
                </p>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-400">
                  Oculta imagens pesadas para navegar mais rápido em redes móveis.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={dataSaverMode}
              onChange={(e) => {
                const nextVal = e.target.checked;
                setDataSaverMode(nextVal);
                try {
                  localStorage.setItem('rr_data_saver_v1', nextVal ? '1' : '0');
                } catch {
                  // ignore
                }
                void persistUpdate(
                  { dataSaverMode: nextVal },
                  nextVal ? 'Economia de Dados ativada.' : 'Economia de Dados desativada.',
                );
              }}
              className="h-5 w-5 accent-[#123D65] shrink-0 mt-1"
            />
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
                Notificações em tempo real (Web Push)
              </h3>
              <span
                className={`text-xs font-semibold ${
                  pushSubscribed ? 'text-emerald-600' : 'text-[#64748B]'
                }`}
              >
                {!isWebPushSupported()
                  ? 'Não suportado'
                  : pushSubscribed
                    ? 'Ativo neste dispositivo'
                    : 'Inativo'}
              </span>
            </div>

            {pushFeedback && (
              <p className="rounded-2xl bg-sky-50 dark:bg-sky-950/40 px-4 py-2.5 text-xs text-[#172B40] dark:text-slate-200">
                {pushFeedback}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              {!pushSubscribed ? (
                <button
                  type="button"
                  disabled={pushBusy || !isWebPushSupported()}
                  onClick={async () => {
                    setPushBusy(true);
                    setPushFeedback(null);
                    try {
                      const result = await subscribeDeviceToPush();
                      setPushFeedback(result.message);
                      if (result.ok) {
                        setPushSubscribed(true);
                        setNotifyPush(true);
                        await onSaveProfile({ notifyPush: true });
                      }
                    } finally {
                      setPushBusy(false);
                    }
                  }}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-[#123D65] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {pushBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
                  <span>Ativar neste dispositivo</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={async () => {
                    setPushBusy(true);
                    setPushFeedback(null);
                    try {
                      const result = await unsubscribeDeviceFromPush();
                      setPushFeedback(result.message);
                      if (result.ok) setPushSubscribed(false);
                    } finally {
                      setPushBusy(false);
                    }
                  }}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <BellOff className="h-4 w-4" />
                  <span>Desativar</span>
                </button>
              )}

              <button
                type="button"
                disabled={pushBusy || !pushSubscribed}
                onClick={async () => {
                  setPushBusy(true);
                  setPushFeedback(null);
                  try {
                    const res = await sendTestPushAlert();
                    setPushFeedback(res.message);
                  } finally {
                    setPushBusy(false);
                  }
                }}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5 text-[#2583C5]" />
                <span>Testar alerta</span>
              </button>
            </div>

            <div className="space-y-2 text-sm">
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 cursor-pointer">
                <span>Alertas dentro da aplicação</span>
                <input
                  type="checkbox"
                  checked={notifPrefs.inAppEnabled ?? true}
                  onChange={(e) =>
                    setNotifPrefs((prev) => ({ ...prev, inAppEnabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#123D65]"
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 cursor-pointer">
                <span>Notificações Push no telemóvel</span>
                <input
                  type="checkbox"
                  checked={notifyPush}
                  onChange={(e) => setNotifyPush(e.target.checked)}
                  className="h-4 w-4 accent-[#123D65]"
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 cursor-pointer">
                <span>Novas oportunidades</span>
                <input
                  type="checkbox"
                  checked={notifPrefs.opportunities}
                  onChange={(e) =>
                    setNotifPrefs((prev) => ({ ...prev, opportunities: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#123D65]"
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 cursor-pointer">
                <span>Notícias e informações relevantes</span>
                <input
                  type="checkbox"
                  checked={notifPrefs.importantInfo}
                  onChange={(e) =>
                    setNotifPrefs((prev) => ({ ...prev, importantInfo: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#123D65]"
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 cursor-pointer">
                <span>Avisos de prazos e resumo por e-mail</span>
                <input
                  type="checkbox"
                  checked={notifPrefs.deadlines && notifyEmail}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setNotifyEmail(checked);
                    setNotifPrefs((prev) => ({ ...prev, deadlines: checked }));
                  }}
                  className="h-4 w-4 accent-[#123D65]"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#64748B]">
                Frequência de notificações
              </label>
              <select
                value={notifPrefs.frequency ?? 'imediata'}
                onChange={(e) =>
                  setNotifPrefs((prev) => ({
                    ...prev,
                    frequency: e.target.value as 'imediata' | 'diaria' | 'semanal',
                  }))
                }
                className={inputClass}
              >
                {NOTIFICATION_FREQUENCIES.map((freq) => (
                  <option key={freq.value} value={freq.value}>
                    {freq.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <PWAInstallButton variant="subtle" />
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  persistUpdate(
                    { notifyPush, notifyEmail, notificationPreferences: notifPrefs },
                    'Ajustes guardados.',
                  )
                }
                className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Guardar ajustes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-PANEL: PRIVACIDADE */}
      {activeSubView === 'privacy' && (
        <div className="space-y-6">
          <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
            Os seus dados académicos, experiências e certificados são armazenados de forma protegida
            e utilizados apenas para personalizar o seu perfil.
          </p>

          <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3 text-xs text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              As ligações externas passam por validação de protocolo seguro e remoção de parâmetros
              de rastreio antes de serem abertas.
            </span>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 text-sm text-[#172B40] dark:text-slate-200 cursor-pointer">
            <span>Permitir partilha resumida de qualificações com parceiros verificados</span>
            <input
              type="checkbox"
              checked={privacyShareQualifications}
              onChange={(e) => setPrivacyShareQualifications(e.target.checked)}
              className="h-4 w-4 accent-[#123D65] shrink-0"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistUpdate(
                  { privacyShareQualifications },
                  'Definições de privacidade atualizadas.',
                )
              }
              className="min-h-[44px] rounded-full bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Guardar privacidade
            </button>
          </div>

          <div className="space-y-3 pt-2">
            <h4 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              Fontes ocultadas
            </h4>
            {hiddenSources.length === 0 ? (
              <p className="text-sm text-[#64748B]">Nenhuma fonte ocultada até ao momento.</p>
            ) : (
              <div className="space-y-2.5">
                {hiddenSources.map((src) => (
                  <div
                    key={src.feedbackId}
                    className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#172B40] dark:text-white">
                        {src.institution}
                      </p>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        Ocultada em{' '}
                        {new Date(src.createdAt).toLocaleDateString('pt-PT', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </p>
                    </div>
                    {onRestoreHiddenSource && (
                      <button
                        type="button"
                        onClick={() => onRestoreHiddenSource(src.feedbackId)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-[#2583C5] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Mostrar</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
