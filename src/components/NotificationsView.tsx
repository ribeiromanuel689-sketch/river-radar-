import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  BellOff,
  BellRing,
  Bookmark,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  Languages,
  Loader2,
  MoreVertical,
  Send,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  getActivePushSubscription,
  isInsideIframe,
  isWebPushSupported,
  sendTestPushAlert,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
} from '../lib/pushClient.ts';
import {
  BROAD_TRAINING_AREAS,
  NOTIFICATION_FREQUENCIES,
  OPPORTUNITY_MODALITIES,
  OPPORTUNITY_SCOPES,
  REPORT_REASONS,
  SIMPLIFIED_OPPORTUNITY_TYPES,
  getSpecialtiesForAreas,
  normalizeBroadArea,
} from '../shared/constants.ts';
import {
  buildRiverRadarShareUrl,
  cleanOpportunityText,
  cleanOpportunityTitle,
  isSafeHttpUrl,
} from '../shared/sanitize.ts';
import type {
  NotificationItem,
  Opportunity,
  UserNotificationPreferences,
  UserProfile,
} from '../types/riverRadar.ts';

type NotificationTab = 'recentes' | 'nao-lidas' | 'todas' | 'guardadas';

interface NotificationsViewProps {
  isAuthenticated: boolean;
  profile: UserProfile | null;
  notifications: NotificationItem[];
  opportunities: Opportunity[];
  savedIds: number[];
  onSignIn: () => void;
  onMarkRead: (id: number) => void;
  onMarkAllRead: () => void;
  onHideNotification: (id: number) => Promise<void>;
  onToggleSave: (opportunityId: number) => void;
  onOpenOpportunity: (opp: Opportunity) => void;
  onOpenNotification?: (notif: NotificationItem) => void;
  onTranslate?: (id: number) => Promise<Opportunity | null>;
  onReport?: (id: number, reason: string, details?: string) => Promise<boolean>;
  onSavePreferences?: (prefs: {
    notifyPush?: boolean;
    notificationPreferences: UserNotificationPreferences;
  }) => Promise<void>;
  onPushStatusChange?: (active: boolean) => void;
}

export function formatRelativeTimePt(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return 'Recentemente';
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return 'Recentemente';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60 * 1000) return 'agora mesmo';

  const minutes = Math.floor(diffMs / (60 * 1000));
  if (minutes < 60) {
    return minutes === 1 ? 'há 1 minuto' : `há ${minutes} minutos`;
  }

  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  if (hours < 24) {
    return hours === 1 ? 'há 1 hora' : `há ${hours} horas`;
  }

  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days < 14) {
    return days === 1 ? 'há 1 dia' : `há ${days} dias`;
  }

  return date.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getInstitutionMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'RR';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  isAuthenticated,
  profile,
  notifications,
  opportunities,
  savedIds,
  onSignIn,
  onMarkRead,
  onMarkAllRead,
  onHideNotification,
  onToggleSave,
  onOpenOpportunity,
  onOpenNotification,
  onTranslate,
  onReport,
  onSavePreferences,
  onPushStatusChange,
}) => {
  const [activeTab, setActiveTab] = useState<NotificationTab>('recentes');
  const [notifSort, setNotifSort] = useState<'newest' | 'oldest'>('newest');
  const [prefsOpen, setPrefsOpen] = useState(false);

  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Per-card interaction state
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sharedKey, setSharedKey] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [translatedKeys, setTranslatedKeys] = useState<Record<string, boolean>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [reportOppId, setReportOppId] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);

  // Preferences draft state
  const [prefInApp, setPrefInApp] = useState<boolean>(
    profile?.notificationPreferences?.inAppEnabled ?? true,
  );
  const [prefNotifyPush, setPrefNotifyPush] = useState<boolean>(profile?.notifyPush ?? true);
  const [prefFrequency, setPrefFrequency] = useState<'imediata' | 'diaria' | 'semanal'>(
    profile?.notificationPreferences?.frequency ?? 'imediata',
  );
  const [prefOpps, setPrefOpps] = useState<boolean>(
    profile?.notificationPreferences?.opportunities ?? true,
  );
  const [prefInfo, setPrefInfo] = useState<boolean>(
    profile?.notificationPreferences?.importantInfo ?? true,
  );
  const [prefDeadlines, setPrefDeadlines] = useState<boolean>(
    profile?.notificationPreferences?.deadlines ?? true,
  );
  const [prefAreas, setPrefAreas] = useState<string[]>(
    profile?.notificationPreferences?.areas ?? [],
  );
  const [prefSpecialties, setPrefSpecialties] = useState<string[]>(
    profile?.notificationPreferences?.specialties ?? [],
  );
  const [prefCategories, setPrefCategories] = useState<string[]>(
    profile?.notificationPreferences?.categories ?? [],
  );
  const [prefScopes, setPrefScopes] = useState<string[]>(
    profile?.notificationPreferences?.scopes ?? [],
  );
  const [prefModalities, setPrefModalities] = useState<string[]>(
    profile?.notificationPreferences?.modalities ?? [],
  );
  const [savingPrefs, setSavingPrefs] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const inIframe = isInsideIframe();
  const pushSupported = isWebPushSupported();

  useEffect(() => {
    setPrefInApp(profile?.notificationPreferences?.inAppEnabled ?? true);
    setPrefNotifyPush(profile?.notifyPush ?? true);
    setPrefFrequency(profile?.notificationPreferences?.frequency ?? 'imediata');
    setPrefOpps(profile?.notificationPreferences?.opportunities ?? true);
    setPrefInfo(profile?.notificationPreferences?.importantInfo ?? true);
    setPrefDeadlines(profile?.notificationPreferences?.deadlines ?? true);
    setPrefAreas(profile?.notificationPreferences?.areas ?? []);
    setPrefSpecialties(profile?.notificationPreferences?.specialties ?? []);
    setPrefCategories(profile?.notificationPreferences?.categories ?? []);
    setPrefScopes(profile?.notificationPreferences?.scopes ?? []);
    setPrefModalities(profile?.notificationPreferences?.modalities ?? []);
  }, [profile]);

  const availablePrefSpecialties = useMemo(() => {
    const sourceAreas =
      prefAreas.length > 0
        ? prefAreas
        : profile?.areasOfInterest && profile.areasOfInterest.length > 0
          ? profile.areasOfInterest.map(normalizeBroadArea)
          : [normalizeBroadArea(profile?.primaryArea || BROAD_TRAINING_AREAS[0])];
    return Array.from(
      new Set([...getSpecialtiesForAreas(sourceAreas), ...prefSpecialties]),
    );
  }, [prefAreas, prefSpecialties, profile]);

  useEffect(() => {
    void getActivePushSubscription().then((sub) => {
      const active = Boolean(sub);
      setPushSubscribed(active);
      onPushStatusChange?.(active);
    });
  }, [onPushStatusChange]);

  useEffect(() => {
    if (!openMenuKey) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuKey(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenuKey]);

  const opportunitiesMap = useMemo(() => {
    const map = new Map<number, Opportunity>();
    for (const o of opportunities) map.set(o.id, o);
    return map;
  }, [opportunities]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const savedOpportunities = useMemo(
    () => opportunities.filter((o) => savedIds.includes(o.id)),
    [opportunities, savedIds],
  );

  const recentNotifications = useMemo(() => {
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    const within48h = notifications.filter((n) => {
      const t = new Date(n.createdAt).getTime();
      return !Number.isNaN(t) && t >= cutoff;
    });
    return within48h.length > 0 ? within48h : notifications.slice(0, 15);
  }, [notifications]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.isRead),
    [notifications],
  );

  if (!isAuthenticated) {
    return (
      <section className="mx-auto max-w-xl py-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-[#123D65] dark:text-[#38BDF8]">
          <Bell className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-2xl font-bold text-slate-900 dark:text-white">
          Alertas e Notificações
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Inicie sessão para receber alertas personalizados segundo as suas áreas de formação e especialidades.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-6 min-h-[44px] rounded-xl bg-[#123D65] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0E3152] transition-colors cursor-pointer"
        >
          Iniciar sessão
        </button>
      </section>
    );
  }

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleActivatePushHere = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await subscribeDeviceToPush(true);
      setPushFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPushSubscribed(true);
        onPushStatusChange?.(true);
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePushHere = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await unsubscribeDeviceFromPush();
      setPushFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPushSubscribed(false);
        onPushStatusChange?.(false);
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTest = async () => {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await sendTestPushAlert();
      setPushFeedback({ ok: res.ok, text: res.message });
    } finally {
      setPushBusy(false);
    }
  };

  const handleCopyAppUrl = async () => {
    if (!currentUrl || !navigator.clipboard) return;
    await navigator.clipboard.writeText(currentUrl).catch(() => undefined);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const togglePrefItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePreferences) return;
    setSavingPrefs(true);
    try {
      await onSavePreferences({
        notifyPush: prefNotifyPush,
        notificationPreferences: {
          inAppEnabled: prefInApp,
          frequency: prefFrequency,
          opportunities: prefOpps,
          importantInfo: prefInfo,
          deadlines: prefDeadlines,
          areas: prefAreas,
          specialties: prefSpecialties,
          categories: prefCategories,
          scopes: prefScopes,
          modalities: prefModalities,
        },
      });
      setPushFeedback({ ok: true, text: 'Preferências de alerta guardadas com sucesso.' });
      setPrefsOpen(false);
    } catch {
      setPushFeedback({ ok: false, text: 'Não foi possível guardar as preferências de alerta.' });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleShareCard = async (
    key: string,
    title: string,
    institution: string,
    appUrl: string,
  ) => {
    const text = `${title} — ${institution}\n${appUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: `${title} — ${institution}`, url: appUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      setSharedKey(key);
      setTimeout(() => setSharedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Share cancelled
    }
  };

  const handleCopyCardLink = async (key: string, appUrl: string) => {
    const linkToCopy = appUrl || currentUrl;
    if (!linkToCopy || !navigator.clipboard) return;
    await navigator.clipboard.writeText(linkToCopy).catch(() => undefined);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onReport || !reportOppId) return;
    setReporting(true);
    try {
      const ok = await onReport(reportOppId, reportReason, reportDetails.trim());
      if (ok) {
        setReportOppId(null);
        setReportDetails('');
      }
    } finally {
      setReporting(false);
    }
  };

  const displayedNotifications = useMemo(() => {
    const base =
      activeTab === 'recentes'
        ? recentNotifications
        : activeTab === 'nao-lidas'
          ? unreadNotifications
          : notifications;
    return [...base].sort((a, b) =>
      notifSort === 'oldest'
        ? (a.createdAt || '').localeCompare(b.createdAt || '')
        : (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
  }, [activeTab, recentNotifications, unreadNotifications, notifications, notifSort]);

  const sortedSavedOpportunities = useMemo(() => {
    return [...savedOpportunities].sort((a, b) => {
      const aDate = a.publishedAt || a.createdAt || '';
      const bDate = b.publishedAt || b.createdAt || '';
      return notifSort === 'oldest' ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
    });
  }, [savedOpportunities, notifSort]);

  const handleToggleCardTranslation = async (key: string, opp: Opportunity | null) => {
    if (!opp) return;
    const hasAutoPt = Boolean(opp.translatedTitlePt && opp.translatedDescriptionPt);
    const currentlyShowingPt = translatedKeys[key] !== undefined ? translatedKeys[key] : hasAutoPt;
    if (currentlyShowingPt) {
      setTranslatedKeys((prev) => ({ ...prev, [key]: false }));
      return;
    }
    if (hasAutoPt) {
      setTranslatedKeys((prev) => ({ ...prev, [key]: true }));
      return;
    }
    if (!onTranslate) return;
    setTranslatingKey(key);
    try {
      const updated = await onTranslate(opp.id);
      if (updated?.translatedTitlePt) {
        setTranslatedKeys((prev) => ({ ...prev, [key]: true }));
      }
    } finally {
      setTranslatingKey((curr) => (curr === key ? null : curr));
    }
  };

  const renderDiscoverCard = (
    cardData: {
      key: string;
      notifId: number | null;
      notif: NotificationItem | null;
      opp: Opportunity | null;
      title: string;
      summary: string;
      institution: string;
      category: string;
      relativeTime: string;
      imageUrl: string | null;
      sourceUrl: string | null;
      itemType: 'opportunity' | 'important_info';
      isRead: boolean;
      isSaved: boolean;
    },
    index: number,
  ) => {
    const isFeaturedHero = index % 4 === 0;
    const safeImg = isSafeHttpUrl(
      cardData.imageUrl ? cardData.imageUrl.trim().replace(/^http:\/\//i, 'https://') : null,
    );
    const imgFailed = Boolean(failedImages[cardData.key]);
    const hasOfficialImage = Boolean(safeImg && !imgFailed);
    const monogram = getInstitutionMonogram(cardData.institution);
    const isMenuOpen = openMenuKey === cardData.key;
    const translatedTitleSource =
      cardData.opp?.translatedTitlePt || cardData.notif?.translatedTitlePt || null;
    const translatedDescSource =
      cardData.opp?.translatedDescriptionPt || cardData.notif?.translatedDescriptionPt || null;
    const hasTranslationAvailable = Boolean(translatedTitleSource && translatedDescSource);
    const isTranslated = Boolean(
      hasTranslationAvailable && translatedKeys[cardData.key] !== false,
    );
    const displayCardTitle =
      isTranslated && translatedTitleSource
        ? cleanOpportunityTitle(translatedTitleSource) || translatedTitleSource
        : cardData.title;
    const displayCardSummary =
      isTranslated && translatedDescSource
        ? cleanOpportunityText(translatedDescSource) || translatedDescSource
        : cardData.summary;

    const handleOpen = () => {
      if (cardData.notifId && !cardData.isRead) {
        onMarkRead(cardData.notifId);
      }
      if (cardData.opp) {
        onOpenOpportunity(cardData.opp);
        return;
      }
      if (cardData.notif && onOpenNotification) {
        onOpenNotification(cardData.notif);
      }
    };

    const renderFooter = () => (
      <div className="mt-3 flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2 min-w-0 text-left">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-[#0066FF] dark:text-[#38BDF8]">
            {monogram}
          </span>
          <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-300">
            {cardData.institution}
          </span>
          <span aria-hidden="true" className="text-xs text-slate-300 dark:text-slate-600 shrink-0">
            ·
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
            {cardData.relativeTime}
          </span>
        </div>

        <div
          className="flex items-center gap-0.5 shrink-0"
          ref={isMenuOpen ? menuContainerRef : undefined}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const shareAppUrl = buildRiverRadarShareUrl(
                cardData.opp?.id ?? cardData.notif?.opportunityId ?? null,
                { itemType: cardData.opp?.itemType ?? cardData.notif?.itemType ?? null },
              );
              void handleShareCard(
                cardData.key,
                cardData.title,
                cardData.institution,
                shareAppUrl,
              );
            }}
            aria-label="Partilhar notificação"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            {sharedKey === cardData.key ? (
              <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Share2 className="h-4 w-4" />
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label="Opções da notificação"
              aria-expanded={isMenuOpen}
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuKey((curr) => (curr === cardData.key ? null : cardData.key));
              }}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            {isMenuOpen && (
              <div
                role="menu"
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 bottom-11 z-40 w-64 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-xl text-xs"
              >
                {(cardData.opp || cardData.notif) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuKey(null);
                      handleOpen();
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Eye className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                    <span>Ver detalhes</span>
                  </button>
                )}

                {cardData.opp && onTranslate && (
                  <button
                    type="button"
                    disabled={translatingKey === cardData.key}
                    onClick={async () => {
                      setOpenMenuKey(null);
                      await handleToggleCardTranslation(cardData.key, cardData.opp);
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {translatingKey === cardData.key ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#0066FF]" />
                    ) : (
                      <Languages className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                    )}
                    <span>
                      {isTranslated ? 'Ver texto original' : 'Traduzir para Português'}
                    </span>
                  </button>
                )}

                {cardData.opp && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuKey(null);
                      onToggleSave(cardData.opp!.id);
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Bookmark
                      className={`h-4 w-4 ${cardData.isSaved ? 'fill-current text-[#0066FF] dark:text-[#38BDF8]' : ''}`}
                    />
                    <span>
                      {cardData.isSaved ? 'Remover das guardadas' : 'Guardar oportunidade'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    setOpenMenuKey(null);
                    const shareAppUrl = buildRiverRadarShareUrl(
                      cardData.opp?.id ?? cardData.notif?.opportunityId ?? null,
                      { itemType: cardData.opp?.itemType ?? cardData.notif?.itemType ?? null },
                    );
                    await handleShareCard(
                      cardData.key,
                      cardData.title,
                      cardData.institution,
                      shareAppUrl,
                    );
                  }}
                  className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" />
                  <span>Partilhar</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setOpenMenuKey(null);
                    const shareAppUrl = buildRiverRadarShareUrl(
                      cardData.opp?.id ?? cardData.notif?.opportunityId ?? null,
                      { itemType: cardData.opp?.itemType ?? cardData.notif?.itemType ?? null },
                    );
                    await handleCopyCardLink(cardData.key, shareAppUrl);
                  }}
                  className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copiedKey === cardData.key ? (
                    <Check className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>{copiedKey === cardData.key ? 'Link copiado' : 'Copiar link'}</span>
                </button>

                {cardData.notifId && !cardData.isRead && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuKey(null);
                      onMarkRead(cardData.notifId!);
                    }}
                    className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <CheckCheck className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                    <span>Marcar como lida</span>
                  </button>
                )}

                {cardData.notifId && (
                  <>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={async () => {
                        setOpenMenuKey(null);
                        await onHideNotification(cardData.notifId!);
                      }}
                      className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <EyeOff className="h-4 w-4" />
                      <span>Ocultar notificação</span>
                    </button>
                  </>
                )}

                {cardData.opp && onReport && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuKey(null);
                      setReportOppId(cardData.opp!.id);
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

    return (
      <article
        key={cardData.key}
        role="button"
        tabIndex={0}
        onClick={() => {
          if (isMenuOpen) return;
          handleOpen();
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpen();
          }
        }}
        className={`animate-rr-card-enter ${isMenuOpen ? 'z-30' : 'z-0'} relative py-4 transition-colors overflow-visible cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2583C5] hover:bg-slate-100/60 dark:hover:bg-slate-900/60 ${
          !cardData.isRead ? 'bg-blue-50/40 dark:bg-sky-950/20 px-3 -mx-3' : 'px-2 -mx-2'
        }`}
      >
        {isFeaturedHero && hasOfficialImage ? (
          <div className="space-y-3">
            <div className="block w-full aspect-[16/9] overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
              <img
                src={safeImg!}
                alt={cardData.title}
                referrerPolicy="no-referrer"
                onError={() => setFailedImages((prev) => ({ ...prev, [cardData.key]: true }))}
                className="h-full w-full object-cover"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#2583C5] dark:text-[#38BDF8] mb-1">
                <span className="truncate">{cardData.category}</span>
                {!cardData.isRead && (
                  <span className="shrink-0 text-[11px] font-semibold">Nova</span>
                )}
              </div>
              <h3 className="font-display text-lg font-semibold leading-snug text-slate-900 dark:text-white line-clamp-2">
                {displayCardTitle}
              </h3>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                {displayCardSummary}
              </p>
              {renderFooter()}
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[#2583C5] dark:text-[#38BDF8] mb-1">
                  <span className="truncate">{cardData.category}</span>
                  {!cardData.isRead && (
                    <span className="shrink-0 text-[11px] font-semibold">· Nova</span>
                  )}
                </div>
                <h3 className="font-display text-base font-semibold leading-snug text-slate-900 dark:text-white line-clamp-2">
                  {displayCardTitle}
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                  {displayCardSummary}
                </p>
              </div>
              {hasOfficialImage && (
                <div className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                  <img
                    src={safeImg!}
                    alt={cardData.title}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, [cardData.key]: true }))}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
            </div>
            {renderFooter()}
          </div>
        )}

        {cardData.opp && reportOppId === cardData.opp.id && (
          <form
            onSubmit={handleSubmitReport}
            onClick={(e) => e.stopPropagation()}
            className="mx-4 mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/35 p-3 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-red-900 dark:text-red-200">
                Denunciar publicação
              </span>
              <button
                type="button"
                onClick={() => setReportOppId(null)}
                className="p-1 text-red-600 cursor-pointer"
                aria-label="Fechar denúncia"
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
              placeholder="Detalhes adicionais..."
              className="w-full rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={reporting}
              className="w-full rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {reporting ? 'A enviar...' : 'Enviar denúncia'}
            </button>
          </form>
        )}
      </article>
    );
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      {/* Header & Top Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Alertas e Descobertas
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 tabular-nums">
            {unreadCount > 0
              ? `${unreadCount} ${unreadCount === 1 ? 'alerta por ler' : 'alertas por ler'}`
              : 'Todas as notificações atualizadas'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <CheckCheck className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
              <span>Marcar lidas</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrefsOpen((v) => !v)}
            className={`min-h-[40px] inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
              prefsOpen
                ? 'border-[#0066FF] dark:border-[#38BDF8] bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#38BDF8]'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Personalizar alertas</span>
          </button>
        </div>
      </div>

      {/* Expandable Alert & Push Preferences Panel */}
      {prefsOpen && (
        <form
          onSubmit={handleSavePrefs}
          className="py-4 space-y-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Preferências de Notificações e Web Push
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Receba alertas exclusivamente compatíveis com as suas áreas, especialidades, tipos e regiões escolhidas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPrefsOpen(false)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Fechar preferências"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Alertas dentro da aplicação
              </span>
              <input
                type="checkbox"
                checked={prefInApp}
                onChange={(e) => setPrefInApp(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Alertas Web Push no dispositivo
              </span>
              <input
                type="checkbox"
                checked={prefNotifyPush}
                onChange={(e) => setPrefNotifyPush(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Novas oportunidades compatíveis
              </span>
              <input
                type="checkbox"
                checked={prefOpps}
                onChange={(e) => setPrefOpps(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Notícias relevantes e ciência
              </span>
              <input
                type="checkbox"
                checked={prefInfo}
                onChange={(e) => setPrefInfo(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
            </label>
            <label className="min-h-[44px] sm:col-span-2 flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Avisos de prazos a encerrar
              </span>
              <input
                type="checkbox"
                checked={prefDeadlines}
                onChange={(e) => setPrefDeadlines(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Frequência de notificações
            </label>
            <select
              value={prefFrequency}
              onChange={(e) =>
                setPrefFrequency(e.target.value as 'imediata' | 'diaria' | 'semanal')
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {NOTIFICATION_FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Áreas de formação para alertas (vazio = segue automaticamente as áreas do perfil)
            </p>
            <div className="flex flex-wrap gap-2">
              {BROAD_TRAINING_AREAS.map((area) => {
                const selected = prefAreas.includes(area);
                return (
                  <button
                    key={area}
                    type="button"
                    onClick={() => togglePrefItem(prefAreas, area, setPrefAreas)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#123D65] bg-[#123D65] text-white dark:border-[#38BDF8] dark:bg-[#2583C5]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {area}
                  </button>
                );
              })}
            </div>
          </div>

          {availablePrefSpecialties.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Especialidades para alertas (vazio = segue automaticamente as especialidades do perfil)
              </p>
              <div className="flex flex-wrap gap-2">
                {availablePrefSpecialties.map((spec) => {
                  const selected = prefSpecialties.includes(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      onClick={() => togglePrefItem(prefSpecialties, spec, setPrefSpecialties)}
                      className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#123D65] bg-[#123D65] text-white dark:border-[#38BDF8] dark:bg-[#2583C5]'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {spec}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Tipos de oportunidade
            </p>
            <div className="flex flex-wrap gap-2">
              {SIMPLIFIED_OPPORTUNITY_TYPES.map((cat) => {
                const selected = prefCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => togglePrefItem(prefCategories, cat, setPrefCategories)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#123D65] bg-[#123D65] text-white dark:border-[#38BDF8] dark:bg-[#2583C5]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Regiões prioritárias (vazio = todas)
            </p>
            <div className="flex flex-wrap gap-2">
              {OPPORTUNITY_SCOPES.map((sc) => {
                const selected = prefScopes.includes(sc);
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => togglePrefItem(prefScopes, sc, setPrefScopes)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#123D65] bg-[#123D65] text-white dark:border-[#38BDF8] dark:bg-[#2583C5]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sc}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Modalidades preferidas
            </p>
            <div className="flex flex-wrap gap-2">
              {OPPORTUNITY_MODALITIES.map((mod) => {
                const selected = prefModalities.includes(mod);
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => togglePrefItem(prefModalities, mod, setPrefModalities)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#123D65] bg-[#123D65] text-white dark:border-[#38BDF8] dark:bg-[#2583C5]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {mod}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={savingPrefs}
              className="min-h-[44px] rounded-xl bg-[#123D65] hover:bg-[#0E3152] disabled:opacity-60 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              {savingPrefs ? 'A guardar...' : 'Guardar preferências'}
            </button>
          </div>
        </form>
      )}

      {/* Real Device Web Push Status Section */}
      <div className="py-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BellRing className="h-4 w-4 text-[#123D65] dark:text-[#38BDF8]" />
              <span>Alertas no sistema do dispositivo (Web Push)</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              {pushSubscribed
                ? 'Este dispositivo tem uma subscrição Push ativa e receberá notificações externas quando surgirem oportunidades compatíveis com o seu perfil.'
                : inIframe
                  ? 'A pré-visualização embutida bloqueia notificações do sistema. Abra o endereço diretamente no Chrome (ou instale a PWA) para receber alertas fora da aplicação.'
                  : 'Ative as notificações do dispositivo para receber avisos na barra do sistema e no ecrã de bloqueio mesmo com o navegador fechado.'}
            </p>
          </div>
          <span
            className={`text-xs font-semibold shrink-0 ${
              pushSubscribed
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {pushSubscribed ? 'Subscrição ativa' : 'Por ativar'}
          </span>
        </div>

        {pushFeedback && (
          <p
            className={`rounded-xl border px-3.5 py-2 text-xs ${
              pushFeedback.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
            }`}
          >
            {pushFeedback.text}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {!pushSubscribed ? (
            <button
              type="button"
              disabled={pushBusy || !pushSupported}
              onClick={handleActivatePushHere}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#123D65] hover:bg-[#0E3152] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {pushBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              <span>Ativar notificações no dispositivo</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={pushBusy}
                onClick={handleSendTest}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#123D65] hover:bg-[#0E3152] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {pushBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>Testar entrega Push</span>
              </button>
              <button
                type="button"
                disabled={pushBusy}
                onClick={handleDisablePushHere}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <BellOff className="h-3.5 w-3.5" />
                <span>Desativar neste dispositivo</span>
              </button>
            </>
          )}

          {inIframe && currentUrl && (
            <>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#123D65] dark:text-[#38BDF8]" />
                <span>Abrir no Chrome</span>
              </a>
              <button
                type="button"
                onClick={handleCopyAppUrl}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedUrl ? 'Link copiado' : 'Copiar link da app'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Organization Underline Tabs + Time Sort */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-5 overflow-x-auto max-w-full">
          {(
            [
              { id: 'recentes', label: `Recentes (${recentNotifications.length})` },
              { id: 'nao-lidas', label: `Não lidas (${unreadCount})` },
              { id: 'todas', label: `Todas (${notifications.length})` },
              { id: 'guardadas', label: `Guardadas (${savedOpportunities.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[44px] border-b-2 px-1 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === t.id
                  ? 'border-[#123D65] dark:border-[#38BDF8] text-[#123D65] dark:text-[#38BDF8]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="relative inline-flex items-center shrink-0 mb-1.5">
          <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
          <select
            aria-label="Ordenar notificações por tempo"
            value={notifSort}
            onChange={(e) => setNotifSort(e.target.value as 'newest' | 'oldest')}
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="newest">Mais recentes</option>
            <option value="oldest">Mais antigas</option>
          </select>
        </label>
      </div>

      {/* Direct List Feed */}
      {activeTab === 'guardadas' ? (
        sortedSavedOpportunities.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Ainda não guardou oportunidades para consultar nesta secção.
          </div>
        ) : (
          <div className="space-y-3">
            {sortedSavedOpportunities.map((opp, idx) =>
              renderDiscoverCard(
                {
                  key: `saved-${opp.id}`,
                  notifId: null,
                  notif: null,
                  opp,
                  title: cleanOpportunityTitle(opp.title) || opp.title,
                  summary:
                    cleanOpportunityText(opp.description) ||
                    'Consulte os detalhes desta oportunidade guardada.',
                  institution: opp.institution,
                  category: opp.category,
                  relativeTime: formatRelativeTimePt(opp.publishedAt || opp.createdAt),
                  imageUrl: opp.imageUrl,
                  sourceUrl: opp.sourceUrl,
                  itemType: opp.itemType,
                  isRead: true,
                  isSaved: true,
                },
                idx,
              ),
            )}
          </div>
        )
      ) : displayedNotifications.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {activeTab === 'nao-lidas'
            ? 'Não tem notificações por ler neste momento.'
            : 'Sem notificações disponíveis nesta secção.'}
        </div>
      ) : (
        <div className="space-y-3">
          {displayedNotifications.map((item, idx) => {
            const linkedOpp = item.opportunityId
              ? opportunitiesMap.get(item.opportunityId) ?? null
              : null;
            const title =
              cleanOpportunityTitle(
                linkedOpp?.title || item.opportunityTitle || item.title,
              ) || item.title;
            const summary =
              cleanOpportunityText(
                linkedOpp?.description || item.opportunitySummary || item.message,
              ) || item.message;
            const institution =
              linkedOpp?.institution || item.institution || 'River Radar';
            const category =
              linkedOpp?.category ||
              item.category ||
              (item.itemType === 'important_info' ? 'Informação Importante' : 'Oportunidade');
            const imageUrl = linkedOpp?.imageUrl ?? item.imageUrl ?? null;
            const sourceUrl = linkedOpp?.sourceUrl ?? item.sourceUrl ?? null;

            return renderDiscoverCard(
              {
                key: `notif-${item.id}`,
                notifId: item.id,
                notif: item,
                opp: linkedOpp,
                title,
                summary,
                institution,
                category,
                relativeTime: formatRelativeTimePt(item.createdAt),
                imageUrl,
                sourceUrl,
                itemType:
                  linkedOpp?.itemType || item.itemType || 'opportunity',
                isRead: item.isRead,
                isSaved: linkedOpp ? savedIds.includes(linkedOpp.id) : false,
              },
              idx,
            );
          })}
        </div>
      )}
    </section>
  );
};
