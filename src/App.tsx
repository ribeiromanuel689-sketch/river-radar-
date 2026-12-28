import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowUpDown,
  Bell,
  CheckCircle2,
  Compass,
  ExternalLink,
  Filter,
  Loader2,
  Menu,
  Moon,
  Newspaper,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { LeftNavigationDrawer } from './components/LeftNavigationDrawer.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OpportunityCard, formatDatePt } from './components/OpportunityCard.tsx';
import { RiverRadarLogo } from './components/RiverRadarLogo.tsx';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import type { PasswordAuthPayload } from './components/AuthGateScreen.tsx';
import {
  consumeActivePanelsForNav,
  pushViewHistory,
  registerRootNavigationHandlers,
  triggerAppBack,
  useBackHandler,
} from './lib/backNavigation.ts';
import {
  authFetch,
  logOut,
  optionalAuthFetch,
  setInMemorySessionToken,
  signInWithGoogle,
  subscribeFirebaseAuthState,
} from './lib/firebase.ts';
import {
  getActivePushSubscription,
  isInsideIframe,
  showLocalSystemNotification,
  subscribeDeviceToPush,
  syncExistingPushSubscription,
} from './lib/pushClient.ts';
import { isDeadlineExpired } from './lib/recommendation.ts';
import {
  applyThemePreference,
  getSavedTheme,
  resolveIsDark,
  type ThemePreference,
} from './lib/theme.ts';
import {
  BROAD_TRAINING_AREAS,
  HOME_FILTER_TOPICS,
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_MODALITIES,
  OPPORTUNITY_SCOPES,
  findTaxonomySpecialty,
  findTaxonomySubarea,
  normalizeBroadArea,
} from './shared/constants.ts';
import type {
  AppView,
  CategoryConfig,
  HiddenSourceItem,
  MediaAsset,
  NotificationItem,
  Opportunity,
  OpportunitySortOrder,
  RecommendationMatch,
  SourceItem,
  UserNotificationPreferences,
  UserProfile,
} from './types/riverRadar.ts';

const AdminPanelView = lazy(() =>
  import('./components/AdminPanelView.tsx').then((m) => ({ default: m.AdminPanelView })),
);
const AreasSelectionScreen = lazy(() =>
  import('./components/AreasSelectionScreen.tsx').then((m) => ({
    default: m.AreasSelectionScreen,
  })),
);
const AuthGateScreen = lazy(() =>
  import('./components/AuthGateScreen.tsx').then((m) => ({ default: m.AuthGateScreen })),
);
const HubView = lazy(() =>
  import('./components/HubView.tsx').then((m) => ({ default: m.HubView })),
);
const FiltersBottomSheet = lazy(() =>
  import('./components/FiltersBottomSheet.tsx').then((m) => ({
    default: m.FiltersBottomSheet,
  })),
);
const HelpSupportView = lazy(() =>
  import('./components/HelpSupportView.tsx').then((m) => ({ default: m.HelpSupportView })),
);
const InteractiveMapView = lazy(() =>
  import('./components/InteractiveMapView.tsx').then((m) => ({ default: m.InteractiveMapView })),
);
const NewsView = lazy(() =>
  import('./components/NewsView.tsx').then((m) => ({ default: m.NewsView })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView.tsx').then((m) => ({ default: m.NotificationsView })),
);
const OpportunityDetailDrawer = lazy(() =>
  import('./components/OpportunityDetailDrawer.tsx').then((m) => ({
    default: m.OpportunityDetailDrawer,
  })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView.tsx').then((m) => ({ default: m.ProfileView })),
);

const OFFLINE_CACHE_KEY = 'river_radar_offline_cache_v1';
const AUTH_HINT_KEY = 'river_radar_auth_hint_v1';
const PAGE_SIZE = 16;

interface CachedSnapshot {
  opportunities: Opportunity[];
  recommendations?: RecommendationMatch[];
  sources: SourceItem[];
  mediaAssets: MediaAsset[];
  categories?: CategoryConfig[];
  syncedAt: string;
}

function readOfflineSnapshot(): CachedSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedSnapshot;
  } catch {
    return null;
  }
}

function readAuthHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(AUTH_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeAuthHint(active: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      localStorage.setItem(AUTH_HINT_KEY, '1');
    } else {
      localStorage.removeItem(AUTH_HINT_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function mergeById<T extends { id: number }>(existing: T[], incoming: T[]): T[] {
  if (existing.length === 0) return incoming;
  const map = new Map<number, T>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

function getEffectiveDateKey(opp: Pick<Opportunity, 'publishedAt' | 'createdAt'>): string {
  if (opp.publishedAt && /^\d{4}-\d{2}-\d{2}/.test(opp.publishedAt)) {
    return opp.publishedAt.slice(0, 10);
  }
  return (opp.createdAt || '').slice(0, 10);
}

function scopeSortRank(scope: string): number {
  if (scope === 'Angola') return 1;
  if (scope === 'África') return 2;
  return 3;
}

function sortOpportunitiesList(
  items: Opportunity[],
  sort: OpportunitySortOrder,
): Opportunity[] {
  const copy = [...items];
  if (sort === 'newest') {
    return copy.sort((a, b) => {
      const dateCmp = getEffectiveDateKey(b).localeCompare(getEffectiveDateKey(a));
      if (dateCmp !== 0) return dateCmp;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }
  if (sort === 'oldest') {
    return copy.sort((a, b) => {
      const dateCmp = getEffectiveDateKey(a).localeCompare(getEffectiveDateKey(b));
      if (dateCmp !== 0) return dateCmp;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  }
  if (sort === 'deadline') {
    const isoRe = /^\d{4}-\d{2}-\d{2}$/;
    return copy.sort((a, b) => {
      const aValid = isoRe.test(a.deadline);
      const bValid = isoRe.test(b.deadline);
      if (aValid && !bValid) return -1;
      if (!aValid && bValid) return 1;
      if (aValid && bValid) {
        const cmp = a.deadline.localeCompare(b.deadline);
        if (cmp !== 0) return cmp;
      }
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }
  return copy.sort((a, b) => {
    const scopeDiff = scopeSortRank(a.scope) - scopeSortRank(b.scope);
    if (scopeDiff !== 0) return scopeDiff;
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

const ViewSkeleton: React.FC<{ label?: string }> = ({ label = 'A carregar secção...' }) => (
  <div className="space-y-4 py-4">
    <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-[#0066FF] dark:text-[#38BDF8]" />
      <span>{label}</span>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {[1, 2, 3].map((n) => (
        <div
          key={n}
          className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
        />
      ))}
    </div>
  </div>
);

const AuthScreenFallback: React.FC = () => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 gap-3">
    <RiverRadarLogo size="lg" />
    <div className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0066FF]" />
      <span>A preparar acesso...</span>
    </div>
  </div>
);

export default function App() {
  const initialCache = useMemo(() => readOfflineSnapshot(), []);
  const [hasAuthHint, setHasAuthHint] = useState<boolean>(() => readAuthHint());

  const [view, setView] = useState<AppView>('home');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authStep, setAuthStep] = useState<'welcome' | 'auth'>('welcome');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [savedIds, setSavedIds] = useState<number[]>([]);
  const [hiddenSources, setHiddenSources] = useState<HiddenSourceItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [opportunities, setOpportunities] = useState<Opportunity[]>(
    () => initialCache?.opportunities ?? [],
  );
  const [recommendations, setRecommendations] = useState<RecommendationMatch[]>(
    () => initialCache?.recommendations ?? [],
  );
  const [sources, setSources] = useState<SourceItem[]>(() => initialCache?.sources ?? []);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>(
    () => initialCache?.mediaAssets ?? [],
  );
  const [categories, setCategories] = useState<CategoryConfig[]>(
    () => initialCache?.categories ?? [],
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
    () => initialCache?.syncedAt ?? null,
  );
  const [isCollecting, setIsCollecting] = useState(false);
  const [manualSyncing, setManualSyncing] = useState(false);

  // Pagination & progressive loading state
  const [hasMoreOpps, setHasMoreOpps] = useState(true);
  const [nextOffsetOpps, setNextOffsetOpps] = useState(0);
  const [loadingMoreOpps, setLoadingMoreOpps] = useState(false);
  const [importantInfoLoaded, setImportantInfoLoaded] = useState(() =>
    Boolean(initialCache?.opportunities?.some((o) => o.itemType === 'important_info')),
  );
  const [loadingImportantInfo, setLoadingImportantInfo] = useState(false);

  const [loading, setLoading] = useState(() => (initialCache?.opportunities?.length ?? 0) === 0);
  const [refreshingFeed, setRefreshingFeed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Opportunity filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState<string>('Todas');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('Todas');
  const [selectedAreasFilter, setSelectedAreasFilter] = useState<string[]>([]);
  const [selectedSubareasFilter, setSelectedSubareasFilter] = useState<string[]>([]);
  const [selectedSpecialtiesFilter, setSelectedSpecialtiesFilter] = useState<string[]>([]);
  const [topicFilter, setTopicFilter] = useState<string>('Todos');
  const [scopeFilter, setScopeFilter] = useState<string>('Todos');
  const [categoryFilter, setCategoryFilter] = useState<string>('Todas');
  const [provinceFilter, setProvinceFilter] = useState<string>('Todas');
  const [modalityFilter, setModalityFilter] = useState<string>('Todas');
  const [sortOrder, setSortOrder] = useState<OpportunitySortOrder>('priority');
  const [onlyRecommended, setOnlyRecommended] = useState(false);
  const [includeSuspicious, setIncludeSuspicious] = useState(false);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [featuredSlideIdx, setFeaturedSlideIdx] = useState(0);
  const [localDataSaver, setLocalDataSaver] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rr_data_saver_v1') === '1';
    } catch {
      return false;
    }
  });
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [hubInitialTab, setHubInitialTab] = useState<'encontro' | 'disponibilizar'>('encontro');
  const [hubLiveSessionId, setHubLiveSessionId] = useState<number | null>(null);
  const [pendingSharePayload, setPendingSharePayload] = useState<{
    title?: string;
    text?: string;
    url?: string;
  } | null>(null);

  // Theme preference
  const [themePref, setThemePref] = useState<ThemePreference>(() => getSavedTheme());
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() => resolveIsDark(getSavedTheme()));

  // Modals / deep link / push state
  const [selectedOpportunity, setSelectedOpportunity] = useState<Opportunity | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [pushActive, setPushActive] = useState<boolean>(false);
  const [pushPromptDismissed, setPushPromptDismissed] = useState<boolean>(false);
  const [pushActivating, setPushActivating] = useState<boolean>(false);
  const deepLinkHandledRef = useRef(false);
  const featuredCarouselRef = useRef<HTMLDivElement | null>(null);
  const knownItemCountRef = useRef(initialCache?.opportunities?.length ?? 0);
  const knownNotifIdsRef = useRef<Set<number> | null>(null);
  const sourcesLoadedRef = useRef((initialCache?.sources?.length ?? 0) > 0);
  const refDataLoadedRef = useRef(false);
  const hasDefaultedRecommendedRef = useRef(false);
  const serverFilterKeyRef = useRef<string>('Todos|Todas|Todas|Todas|Todas||priority|0');

  const showToast = useCallback((msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 5000);
  }, []);

  const handleChangeTheme = useCallback((next: ThemePreference) => {
    setThemePref(next);
    setIsDarkTheme(applyThemePreference(next));
  }, []);

  const handleToggleQuickTheme = useCallback(() => {
    handleChangeTheme(isDarkTheme ? 'light' : 'dark');
  }, [handleChangeTheme, isDarkTheme]);

  useEffect(() => {
    setIsDarkTheme(applyThemePreference(themePref));
    if (themePref !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      setIsDarkTheme(applyThemePreference('system'));
    };
    mq.addEventListener('change', onSystemChange);
    return () => mq.removeEventListener('change', onSystemChange);
  }, [themePref]);

  const persistOfflineSnapshot = useCallback(
    (patch: Partial<CachedSnapshot>) => {
      if (typeof window === 'undefined') return;
      try {
        const prev = readOfflineSnapshot();
        const next: CachedSnapshot = {
          opportunities: patch.opportunities ?? prev?.opportunities ?? [],
          recommendations: patch.recommendations ?? prev?.recommendations ?? [],
          sources: patch.sources ?? prev?.sources ?? [],
          mediaAssets: patch.mediaAssets ?? prev?.mediaAssets ?? [],
          categories: patch.categories ?? prev?.categories ?? [],
          syncedAt: patch.syncedAt ?? prev?.syncedAt ?? new Date().toISOString(),
        };
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [],
  );

  const loadSourcesLazy = useCallback(async () => {
    if (sourcesLoadedRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    try {
      const res = await fetch('/api/sources');
      if (res.ok) {
        const data = await res.json();
        const loadedSources: SourceItem[] = data.sources ?? [];
        sourcesLoadedRef.current = true;
        setSources(loadedSources);
        persistOfflineSnapshot({ sources: loadedSources });
      }
    } catch {
      // Ignore lazy sources load failure
    }
  }, [persistOfflineSnapshot]);

  const loadPublicData = useCallback(
    async (opts?: {
      skipAuthWait?: boolean;
      refreshRefData?: boolean;
      limit?: number;
      offset?: number;
      append?: boolean;
      includeSuspiciousFlag?: boolean;
      sort?: OpportunitySortOrder;
      silent?: boolean;
    }): Promise<Opportunity[]> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = readOfflineSnapshot();
        if (cached) {
          setOpportunities(cached.opportunities ?? []);
          setRecommendations(cached.recommendations ?? []);
          setSources(cached.sources ?? []);
          setMediaAssets(cached.mediaAssets ?? []);
          setCategories(cached.categories ?? []);
          setLastSyncedAt(cached.syncedAt ?? null);
          knownItemCountRef.current = cached.opportunities?.length ?? 0;
        }
        setLoading(false);
        return cached?.opportunities ?? [];
      }

      const append = Boolean(opts?.append);
      const limit = opts?.limit ?? PAGE_SIZE;
      const offset = opts?.offset ?? 0;
      const shouldIncludeSuspicious = Boolean(opts?.includeSuspiciousFlag ?? includeSuspicious);
      const activeSort = opts?.sort ?? sortOrder;

      if (!opts?.silent) {
        if (!append) {
          if (opportunities.length === 0) {
            setLoading(true);
          } else {
            setRefreshingFeed(true);
          }
        } else {
          setLoadingMoreOpps(true);
        }
      }
      setErrorMsg(null);

      try {
        const params = new URLSearchParams({
          itemType: 'opportunity',
          limit: String(limit),
          offset: String(offset),
          sort: activeSort,
        });
        if (shouldIncludeSuspicious) {
          params.set('includeSuspicious', 'true');
        }

        const shouldFetchRef = opts?.refreshRefData || !refDataLoadedRef.current;
        if (shouldFetchRef) {
          refDataLoadedRef.current = true;
          void fetch('/api/media')
            .then(async (res) => {
              if (!res.ok) return;
              const loadedMedia = ((await res.json()).media ?? []) as MediaAsset[];
              setMediaAssets(loadedMedia);
              persistOfflineSnapshot({ mediaAssets: loadedMedia });
            })
            .catch(() => undefined);
          void fetch('/api/categories')
            .then(async (res) => {
              if (!res.ok) return;
              const loadedCats = ((await res.json()).categories ?? []) as CategoryConfig[];
              setCategories(loadedCats);
              persistOfflineSnapshot({ categories: loadedCats });
            })
            .catch(() => undefined);
        }

        const oppsRes = await optionalAuthFetch(
          `/api/opportunities?${params.toString()}`,
          {},
          Boolean(opts?.skipAuthWait),
        );

        if (!oppsRes.ok) throw new Error('Não foi possível carregar as oportunidades.');
        const oppsData = await oppsRes.json();
        const loadedOpps: Opportunity[] = oppsData.opportunities ?? [];
        const loadedRecs: RecommendationMatch[] = oppsData.recommendations ?? [];
        setIsCollecting(Boolean(oppsData.isCollecting));
        setHasMoreOpps(Boolean(oppsData.hasMore));
        setNextOffsetOpps(
          typeof oppsData.nextOffset === 'number'
            ? oppsData.nextOffset
            : offset + loadedOpps.length,
        );

        let nextOppsSnapshot: Opportunity[] = loadedOpps;
        let nextRecsSnapshot: RecommendationMatch[] = loadedRecs;

        if (append) {
          setOpportunities((prev) => {
            const merged = mergeById(prev, loadedOpps);
            nextOppsSnapshot = merged;
            knownItemCountRef.current = merged.length;
            return merged;
          });
          setRecommendations((prev) => {
            const map = new Map<number, RecommendationMatch>();
            for (const r of prev) map.set(r.opportunityId, r);
            for (const r of loadedRecs) map.set(r.opportunityId, r);
            nextRecsSnapshot = Array.from(map.values());
            return nextRecsSnapshot;
          });
        } else {
          setOpportunities((prev) => {
            // Preserve already-fetched important_info items in memory
            const existingImportant = prev.filter((o) => o.itemType === 'important_info');
            const merged = mergeById(loadedOpps, existingImportant);
            nextOppsSnapshot = merged;
            knownItemCountRef.current = merged.length;
            return merged;
          });
          setRecommendations((prev) => {
            const map = new Map<number, RecommendationMatch>();
            for (const r of prev) map.set(r.opportunityId, r);
            for (const r of loadedRecs) map.set(r.opportunityId, r);
            nextRecsSnapshot = Array.from(map.values());
            return nextRecsSnapshot;
          });
        }

        const syncedAt = oppsData.syncedAt || new Date().toISOString();
        setLastSyncedAt(syncedAt);

        persistOfflineSnapshot({
          opportunities: nextOppsSnapshot.slice(0, 60),
          recommendations: nextRecsSnapshot.slice(0, 60),
          syncedAt,
        });

        return loadedOpps;
      } catch (err) {
        const cached = readOfflineSnapshot();
        if (cached && opportunities.length === 0) {
          setOpportunities(cached.opportunities ?? []);
          setRecommendations(cached.recommendations ?? []);
          setSources(cached.sources ?? []);
          setMediaAssets(cached.mediaAssets ?? []);
          setCategories(cached.categories ?? []);
          setLastSyncedAt(cached.syncedAt ?? null);
        }
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Falha de ligação ao servidor. Verifique a internet e tente novamente.',
        );
        return [];
      } finally {
        setLoading(false);
        setRefreshingFeed(false);
        setLoadingMoreOpps(false);
      }
    },
    [includeSuspicious, opportunities.length, persistOfflineSnapshot, sortOrder],
  );

  const loadImportantInfo = useCallback(
    async (force = false) => {
      if ((importantInfoLoaded && !force) || loadingImportantInfo) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      setLoadingImportantInfo(true);
      try {
        const res = await optionalAuthFetch(
          '/api/opportunities?itemType=important_info&limit=60&offset=0',
          {},
          true,
        );
        if (res.ok) {
          const data = await res.json();
          const infoItems: Opportunity[] = data.opportunities ?? [];
          setOpportunities((prev) => mergeById(prev, infoItems));
          setImportantInfoLoaded(true);
        }
      } catch {
        // Ignore transient important-info fetch error
      } finally {
        setLoadingImportantInfo(false);
      }
    },
    [importantInfoLoaded, loadingImportantInfo],
  );

  const loadAuthenticatedState = useCallback(
    async (prefetchedMeData?: {
      user: UserProfile;
      savedIds?: number[];
      hiddenSources?: HiddenSourceItem[];
    }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const [meData, notifRes] = await Promise.all([
          prefetchedMeData
            ? Promise.resolve(prefetchedMeData)
            : authFetch('/api/me').then(async (res) => (res.ok ? res.json() : null)),
          authFetch('/api/notifications'),
        ]);
        if (meData) {
          const resolvedUser: UserProfile = meData.user;

          writeAuthHint(true);
          setHasAuthHint(true);
          setProfile(resolvedUser);
          setSavedIds(meData.savedIds ?? []);
          setHiddenSources(meData.hiddenSources ?? []);
          if (resolvedUser && !resolvedUser.onboardingCompleted) {
            setOnboardingOpen(true);
          } else if (
            resolvedUser &&
            resolvedUser.onboardingCompleted &&
            (resolvedUser.areasOfInterest?.length ?? 0) > 0 &&
            !hasDefaultedRecommendedRef.current
          ) {
            hasDefaultedRecommendedRef.current = true;
            setOnlyRecommended(true);
          }
        }
        if (notifRes.ok) {
          const notifData = await notifRes.json();
          const incoming: NotificationItem[] = notifData.notifications ?? [];
          setNotifications(incoming);

          if (knownNotifIdsRef.current === null) {
            knownNotifIdsRef.current = new Set(incoming.map((n) => n.id));
          } else {
            const prevIds = knownNotifIdsRef.current;
            const freshUnread = incoming.filter((n) => !n.isRead && !prevIds.has(n.id));
            for (const n of freshUnread.slice(0, 2)) {
              void showLocalSystemNotification({
                title: n.title,
                body: n.message,
                url: n.opportunityId ? `/?opportunityId=${n.opportunityId}` : '/',
                tag: `rr-notif-${n.id}`,
                opportunityId: n.opportunityId ?? null,
              });
            }
            knownNotifIdsRef.current = new Set(incoming.map((n) => n.id));
          }
        }

        const syncedPush = await syncExistingPushSubscription();
        if (syncedPush) {
          setPushActive(true);
        } else {
          const sub = await getActivePushSubscription();
          setPushActive(Boolean(sub));
        }
      } catch (err) {
        console.error('Failed to load authenticated profile:', err);
      }
    },
    [],
  );

  // Immediate unblocked initial feed fetch on mount (runs once in parallel with auth resolution)
  const initialBootRef = useRef(false);
  useEffect(() => {
    if (initialBootRef.current) return;
    initialBootRef.current = true;
    void loadPublicData({ skipAuthWait: true, limit: PAGE_SIZE, offset: 0 });
  }, [loadPublicData]);

  // Lazy prefetch important_info & sources when browser is idle
  useEffect(() => {
    if (view === 'important-info') {
      void loadImportantInfo();
    } else if (view === 'admin' || view === 'map' || selectedOpportunity) {
      void loadSourcesLazy();
      if (view === 'map' && !importantInfoLoaded) {
        void loadImportantInfo();
      }
    }
  }, [view, selectedOpportunity, importantInfoLoaded, loadImportantInfo, loadSourcesLazy]);

  useEffect(() => {
    if (!authReady) return;
    const timer = setTimeout(() => {
      void loadSourcesLazy();
      if (!importantInfoLoaded) {
        void loadImportantInfo();
      }
      if (profile || firebaseUser) {
        void import('./components/FiltersBottomSheet.tsx');
        void import('./components/OpportunityDetailDrawer.tsx');
        void import('./components/NewsView.tsx');
      } else {
        void import('./components/AreasSelectionScreen.tsx');
        void import('./components/AuthGateScreen.tsx');
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [authReady, firebaseUser, importantInfoLoaded, loadImportantInfo, loadSourcesLazy, profile]);

  // When user filters/searches/sorts and there are paginated items not loaded yet, fetch matching page from server
  useEffect(() => {
    if (!hasMoreOpps) return;
    const key = `${scopeFilter}|${areaFilter}|${specialtyFilter}|${categoryFilter}|${modalityFilter}|${searchQuery.trim()}|${sortOrder}|${onlyRecommended ? '1' : '0'}`;
    if (
      key === 'Todos|Todas|Todas|Todas|Todas||priority|0' ||
      key === serverFilterKeyRef.current
    ) {
      return;
    }

    const timer = setTimeout(async () => {
      serverFilterKeyRef.current = key;
      try {
        const params = new URLSearchParams({
          itemType: 'opportunity',
          limit: '36',
          offset: '0',
          sort: sortOrder,
        });
        if (scopeFilter !== 'Todos') params.set('scope', scopeFilter);
        if (areaFilter !== 'Todas') params.set('area', areaFilter);
        if (specialtyFilter !== 'Todas') params.set('specialty', specialtyFilter);
        if (categoryFilter !== 'Todas') params.set('category', categoryFilter);
        if (modalityFilter !== 'Todas') params.set('modality', modalityFilter);
        if (onlyRecommended) params.set('recommendedOnly', 'true');
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        const res = await optionalAuthFetch(`/api/opportunities?${params.toString()}`, {}, true);
        if (res.ok) {
          const data = await res.json();
          const fetched: Opportunity[] = data.opportunities ?? [];
          const fetchedRecs: RecommendationMatch[] = data.recommendations ?? [];
          if (fetched.length > 0) {
            setOpportunities((prev) => mergeById(prev, fetched));
            setRecommendations((prev) => {
              const map = new Map<number, RecommendationMatch>();
              for (const r of prev) map.set(r.opportunityId, r);
              for (const r of fetchedRecs) map.set(r.opportunityId, r);
              return Array.from(map.values());
            });
          }
        }
      } catch {
        // Keep local filtering responsive even on transient error
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [
    scopeFilter,
    areaFilter,
    specialtyFilter,
    categoryFilter,
    modalityFilter,
    searchQuery,
    sortOrder,
    onlyRecommended,
    hasMoreOpps,
  ]);

  const buildFallbackOpportunityFromNotification = useCallback(
    (notif: NotificationItem): Opportunity => ({
      id: notif.opportunityId ?? -Math.abs(notif.id),
      itemType: notif.itemType ?? 'important_info',
      language: 'pt',
      title: notif.opportunityTitle || notif.title,
      slug: `notif-${notif.id}`,
      description: notif.opportunitySummary || notif.message,
      institution: notif.institution || 'River Radar',
      category:
        notif.category ||
        (notif.itemType === 'important_info' ? 'Informação Importante' : 'Notificação'),
      scope: notif.scope || 'Angola',
      location: 'Angola',
      latitude: null,
      longitude: null,
      modality: notif.modality || 'Online',
      experienceLevel: 'Todos os níveis',
      requirements: [],
      benefits: [],
      interests: [],
      deadline: notif.deadline || 'Sem prazo',
      publishedAt: notif.createdAt,
      lastVerifiedAt: notif.createdAt,
      status: 'active',
      verificationStatus: notif.verificationStatus || 'Confirmada',
      sourceId: null,
      sourceUrl: notif.sourceUrl || '',
      sourceChannel: 'Notificação River Radar',
      contentHash: `notif-${notif.id}`,
      imageUrl: notif.imageUrl ?? null,
      imageOrigin: null,
      imageRights: null,
      featured: false,
      createdAt: notif.createdAt,
    }),
    [],
  );

  const handleOpenOpportunityById = useCallback(
    async (targetId: number, fallbackNotif?: NotificationItem) => {
      if (!Number.isFinite(targetId) || targetId <= 0) {
        if (fallbackNotif) {
          setSelectedOpportunity(buildFallbackOpportunityFromNotification(fallbackNotif));
        }
        return;
      }
      const existing = opportunities.find((o) => o.id === targetId);
      if (existing) {
        setSelectedOpportunity(existing);
        return;
      }
      try {
        const res = await optionalAuthFetch(`/api/opportunities/${targetId}`, {}, true);
        if (res.ok) {
          const data = await res.json();
          const fetched: Opportunity | undefined = data.opportunity;
          if (fetched) {
            setOpportunities((prev) => mergeById(prev, [fetched]));
            setSelectedOpportunity(fetched);
            return;
          }
        }
      } catch {
        // Fallback below if notification metadata is available
      }
      if (fallbackNotif) {
        setSelectedOpportunity(buildFallbackOpportunityFromNotification(fallbackNotif));
      } else {
        showToast('Esta publicação já não está disponível.');
      }
    },
    [buildFallbackOpportunityFromNotification, opportunities, showToast],
  );

  const handleOpenNotification = useCallback(
    (notif: NotificationItem) => {
      if (notif.opportunityId) {
        void handleOpenOpportunityById(notif.opportunityId, notif);
        return;
      }
      if (notif.type === 'live_session') {
        setHubInitialTab('encontro');
        setHubLiveSessionId(null);
        setView('hub');
        pushViewHistory({ rrView: 'hub', rrHubTab: 'encontro' }, 'push');
        return;
      }
      if (notif.type === 'submission_update') {
        setHubInitialTab('disponibilizar');
        setHubLiveSessionId(null);
        setView('hub');
        pushViewHistory({ rrView: 'hub', rrHubTab: 'disponibilizar' }, 'push');
        return;
      }
      setSelectedOpportunity(buildFallbackOpportunityFromNotification(notif));
    },
    [buildFallbackOpportunityFromNotification, handleOpenOpportunityById],
  );

  // Web Share Target intake (?share-target=1&title=...&text=...&url=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('share-target') === '1' || params.has('url') || params.has('text')) {
      const title = params.get('title') || undefined;
      const text = params.get('text') || undefined;
      const url = params.get('url') || undefined;
      if (title || text || url) {
        setPendingSharePayload({ title, text, url });
        setHubInitialTab('disponibilizar');
        setView('hub');
        window.history.replaceState({}, '', window.location.pathname);
        pushViewHistory({ rrView: 'hub', rrHubTab: 'disponibilizar' }, 'replace');
      }
    }
  }, []);

  // Deep-link handling for push notification clicks (/?opportunityId=123 or /?view=hub&liveSessionId=45)
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const rawOppId = params.get('opportunityId');
    const rawLiveId = params.get('liveSessionId');
    const rawView = params.get('view');

    if (rawOppId) {
      deepLinkHandledRef.current = true;
      const targetId = Number(rawOppId);
      window.history.replaceState({}, '', window.location.pathname);
      void handleOpenOpportunityById(targetId);
      return;
    }

    if (rawLiveId || rawView === 'hub') {
      deepLinkHandledRef.current = true;
      const liveId = rawLiveId ? Number(rawLiveId) : null;
      setHubInitialTab('encontro');
      setHubLiveSessionId(liveId && Number.isFinite(liveId) && liveId > 0 ? liveId : null);
      setView('hub');
      window.history.replaceState({}, '', window.location.pathname);
      pushViewHistory({ rrView: 'hub', rrHubTab: 'encontro' }, 'replace');
      return;
    }

    if (rawView === 'disponibilizar') {
      deepLinkHandledRef.current = true;
      setHubInitialTab('disponibilizar');
      setView('hub');
      window.history.replaceState({}, '', window.location.pathname);
      pushViewHistory({ rrView: 'hub', rrHubTab: 'disponibilizar' }, 'replace');
      return;
    }

    deepLinkHandledRef.current = true;
  }, [handleOpenOpportunityById]);

  // Listen for Service Worker & fallback Notification clicks while app is already open
  useEffect(() => {
    const handleNotificationTarget = (data: {
      opportunityId?: number | string | null;
      liveSessionId?: number | string | null;
      url?: string;
    }) => {
      const oppId = data.opportunityId ? Number(data.opportunityId) : null;
      const liveId = data.liveSessionId ? Number(data.liveSessionId) : null;

      if (oppId && Number.isFinite(oppId) && oppId > 0) {
        void handleOpenOpportunityById(oppId);
        return;
      }
      if (liveId && Number.isFinite(liveId) && liveId > 0) {
        setHubInitialTab('encontro');
        setHubLiveSessionId(liveId);
        setView('hub');
        return;
      }
      if (data.url) {
        try {
          const parsed = new URL(data.url, window.location.origin);
          const urlOpp = parsed.searchParams.get('opportunityId');
          const urlLive = parsed.searchParams.get('liveSessionId');
          const urlView = parsed.searchParams.get('view');
          if (urlOpp) {
            void handleOpenOpportunityById(Number(urlOpp));
          } else if (urlLive || urlView === 'hub') {
            setHubInitialTab('encontro');
            setHubLiveSessionId(urlLive ? Number(urlLive) : null);
            setView('hub');
          } else if (urlView === 'disponibilizar') {
            setHubInitialTab('disponibilizar');
            setView('hub');
          }
        } catch {
          // Ignore invalid URL from message
        }
      }
    };

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        opportunityId?: number | string | null;
        liveSessionId?: number | string | null;
        url?: string;
      } | null;
      if (!data || data.type !== 'RR_NOTIFICATION_CLICK') return;
      handleNotificationTarget(data);
    };

    const onLocalNotifClick = (event: Event) => {
      const custom = event as CustomEvent<{
        opportunityId?: number | string | null;
        liveSessionId?: number | string | null;
        url?: string;
      }>;
      if (custom.detail) handleNotificationTarget(custom.detail);
    };

    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }
    window.addEventListener('rr:notification-click', onLocalNotifClick);
    return () => {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      window.removeEventListener('rr:notification-click', onLocalNotifClick);
    };
  }, [handleOpenOpportunityById]);

  // If server is still collecting initial opportunities on first boot, poll once after 3s
  useEffect(() => {
    if (!isCollecting || opportunities.length > 0) return;
    const timer = setTimeout(() => {
      void loadPublicData({ skipAuthWait: true });
    }, 3000);
    return () => clearTimeout(timer);
  }, [isCollecting, opportunities.length, loadPublicData]);

  // Automatic background synchronization whenever internet connection is restored
  useEffect(() => {
    const handleOnlineReconnect = async () => {
      const beforeCount = knownItemCountRef.current;
      try {
        await optionalAuthFetch('/api/sync?background=true', { method: 'POST' }, true);
      } catch {
        // Ignore transient reconnect sync error
      }
      const latest = await loadPublicData({ refreshRefData: true });
      if (firebaseUser || profile) {
        await loadAuthenticatedState();
      }
      const addedDelta = latest.length - beforeCount;
      if (addedDelta > 0) {
        showToast(
          `Ligação restabelecida: ${addedDelta} nova(s) publicação(ões) sincronizada(s).`,
        );
      } else {
        showToast('Ligação restabelecida e feed atualizado.');
      }
    };
    window.addEventListener('online', handleOnlineReconnect);
    return () => window.removeEventListener('online', handleOnlineReconnect);
  }, [firebaseUser, loadPublicData, loadAuthenticatedState, profile, showToast]);

  // Auth listener: hydrates user profile & personalized scores without blocking first paint
  const lastAuthUidRef = useRef<string | null>(null);
  useEffect(() => {
    const unsub = subscribeFirebaseAuthState(async (user) => {
      setFirebaseUser(user);
      if (user) {
        writeAuthHint(true);
        setHasAuthHint(true);
        await loadAuthenticatedState();
        if (lastAuthUidRef.current !== user.uid) {
          lastAuthUidRef.current = user.uid;
          await loadPublicData({ limit: PAGE_SIZE, offset: 0, silent: true });
        }
      } else {
        try {
          const meRes = await optionalAuthFetch('/api/me', {}, true);
          if (meRes.ok) {
            const meData = await meRes.json();
            writeAuthHint(true);
            setHasAuthHint(true);
            await loadAuthenticatedState(meData);
            if (lastAuthUidRef.current !== 'session') {
              lastAuthUidRef.current = 'session';
              await loadPublicData({ limit: PAGE_SIZE, offset: 0, silent: true });
            }
            setAuthReady(true);
            return;
          }
        } catch {
          // Ignore unauthenticated session probe
        }
        lastAuthUidRef.current = null;
        writeAuthHint(false);
        setHasAuthHint(false);
        setProfile(null);
        setSavedIds([]);
        setHiddenSources([]);
        setNotifications([]);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [loadAuthenticatedState, loadPublicData]);

  const handleSignIn = async () => {
    try {
      setSigningIn(true);
      setErrorMsg(null);
      await signInWithGoogle();
    } catch (err: unknown) {
      console.error('Sign-in failed:', err);
      const code = (err as { code?: string } | null)?.code;
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `O domínio "${hostname}" ainda não está autorizado no Firebase Authentication. Adicione-o em Firebase Console → Authentication → Settings → Authorized domains.`,
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'A janela de autenticação foi bloqueada pelo navegador. Permita pop-ups para concluir o acesso.',
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('A autenticação foi cancelada antes de ser concluída. Tente novamente.');
      } else if (code === 'auth/cancelled-popup-request') {
        setErrorMsg('Já existe uma janela de autenticação aberta. Aguarde um instante e tente novamente.');
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'O início de sessão com Google não está ativado no Firebase. Ative-o em Authentication → Sign-in method.',
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg(
          'Sem ligação aos serviços Google. Verifique a ligação à internet e tente novamente.',
        );
      } else if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
        setErrorMsg('A configuração do Firebase não está disponível ou está inválida neste ambiente.');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setErrorMsg('Este e-mail já está associado a outro método de acesso.');
      } else if (code) {
        setErrorMsg(`Não foi possível concluir a autenticação com Google (${code}).`);
      } else {
        const rawMsg = err instanceof Error ? err.message : '';
        if (/dynamically imported module|loading chunk|failed to fetch/i.test(rawMsg)) {
          setErrorMsg(
            'Foi publicada uma atualização da app. Atualize a página e tente novamente entrar com Google.',
          );
        } else if (rawMsg) {
          setErrorMsg(
            `Não foi possível concluir a autenticação com Google (${rawMsg.slice(0, 90)}).`,
          );
        } else {
          setErrorMsg('Não foi possível concluir a autenticação com Google neste momento.');
        }
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordAuth = async (payload: PasswordAuthPayload) => {
    try {
      setSigningIn(true);
      setErrorMsg(null);
      const endpoint = payload.mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'RiverRadar',
        },
        body: JSON.stringify(payload),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      let data: { error?: string; message?: string; sessionToken?: string } | null = null;
      if (contentType.includes('application/json')) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      }
      if (!res.ok) {
        if (data?.error) {
          setErrorMsg(data.error);
        } else if (res.status === 404 || res.status === 405) {
          setErrorMsg(
            'O servidor de autenticação (/api/auth) não foi encontrado neste domínio. Publique a app no Render como Web Service (Node.js), não como Static Site.',
          );
        } else if (res.status >= 500) {
          setErrorMsg(
            'O servidor de autenticação está indisponível. Verifique a variável DATABASE_URL e os logs no painel do Render.',
          );
        } else {
          setErrorMsg(`Não foi possível concluir a autenticação (HTTP ${res.status}).`);
        }
        return;
      }
      if (!data) {
        setErrorMsg(
          'O servidor devolveu uma resposta inválida ao autenticar. Confirme se o backend está ativo como Web Service.',
        );
        return;
      }
      if (data.sessionToken) {
        setInMemorySessionToken(data.sessionToken);
        writeAuthHint(true);
        setHasAuthHint(true);
        await Promise.all([
          loadAuthenticatedState(),
          loadPublicData({ limit: PAGE_SIZE, offset: 0 }),
        ]);
      } else if (data.message) {
        setErrorMsg(data.message);
      }
    } catch {
      setErrorMsg('Erro de ligação ao autenticar. Verifique a sua internet e se o servidor está ativo.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleManualSync = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg('Sem ligação à internet. A sincronização será retomada assim que ligar os dados.');
      return;
    }
    setManualSyncing(true);
    try {
      await optionalAuthFetch('/api/sync?background=true', { method: 'POST' }, true);
      await loadPublicData({ refreshRefData: true, limit: PAGE_SIZE, offset: 0 });
      if (importantInfoLoaded) {
        await loadImportantInfo(true);
      }
      if (firebaseUser || profile) {
        await loadAuthenticatedState();
      }
      showToast('Sincronização das fontes iniciada e feed atualizado.');
    } finally {
      setManualSyncing(false);
    }
  };

  const handleLoadMoreOpportunities = async () => {
    if (!hasMoreOpps || loadingMoreOpps) return;
    await loadPublicData({
      limit: PAGE_SIZE,
      offset: nextOffsetOpps,
      append: true,
    });
  };

  const handleSignOut = async () => {
    writeAuthHint(false);
    setHasAuthHint(false);
    await logOut();
    setProfile(null);
    setSavedIds([]);
    setHiddenSources([]);
    setNotifications([]);
    setView('home');
    setAuthMode('login');
    setAuthStep('auth');
  };

  const handleSaveProfile = async (payload: Partial<UserProfile>) => {
    const res = await authFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Erro ao guardar perfil.');
    const data = await res.json();
    setProfile(data.user);
    await loadPublicData({ limit: PAGE_SIZE, offset: 0 });
  };

  const handleToggleSave = async (opportunityId: number) => {
    if (!firebaseUser && !profile) {
      await handleSignIn();
      return;
    }
    try {
      const res = await authFetch(`/api/saved/${opportunityId}`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setSavedIds(data.savedIds ?? []);
      }
    } catch (err) {
      console.error('Toggle save failed:', err);
    }
  };

  const handleTranslateOpportunity = async (id: number): Promise<Opportunity | null> => {
    try {
      const res = await optionalAuthFetch(
        `/api/opportunities/${id}/translate`,
        { method: 'POST' },
        true,
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData.error || 'Não foi possível traduzir esta publicação.');
        return null;
      }
      const data = await res.json();
      const translatedOpp = data.opportunity as Opportunity | undefined;
      if (translatedOpp) {
        setOpportunities((prev) =>
          prev.map((o) => (o.id === translatedOpp.id ? { ...o, ...translatedOpp } : o)),
        );
        setSelectedOpportunity((curr) =>
          curr && curr.id === translatedOpp.id ? { ...curr, ...translatedOpp } : curr,
        );
        return translatedOpp;
      }
      return null;
    } catch {
      setErrorMsg('Erro de ligação ao traduzir publicação.');
      return null;
    }
  };

  const handleOpportunityFeedback = async (
    id: number,
    feedbackType: 'not_interested' | 'hide_source',
  ) => {
    try {
      const target = opportunities.find((o) => o.id === id);
      const res = await authFetch(`/api/opportunities/${id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedbackType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao registar preferência.');
        return;
      }
      if (feedbackType === 'hide_source' && target) {
        const instLower = target.institution.trim().toLowerCase();
        setOpportunities((prev) =>
          prev.filter(
            (o) =>
              o.id !== id &&
              !(target.sourceId && o.sourceId === target.sourceId) &&
              o.institution.trim().toLowerCase() !== instLower,
          ),
        );
        await loadAuthenticatedState();
      } else {
        setOpportunities((prev) => prev.filter((o) => o.id !== id));
      }
      showToast(data.message || 'Preferência aplicada ao seu feed.');
    } catch {
      setErrorMsg('Erro ao aplicar preferência.');
    }
  };

  const handleRestoreHiddenSource = async (feedbackId: number) => {
    try {
      const res = await authFetch(`/api/feedback/${feedbackId}`, { method: 'DELETE' });
      if (res.ok) {
        await Promise.all([loadAuthenticatedState(), loadPublicData()]);
        showToast('Fonte reativada no seu feed.');
      }
    } catch {
      setErrorMsg('Não foi possível restaurar a fonte.');
    }
  };

  const handleReportOpportunity = async (
    id: number,
    reason: string,
    details?: string,
  ): Promise<boolean> => {
    try {
      const res = await authFetch(`/api/opportunities/${id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason, details }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível enviar a denúncia.');
        return false;
      }
      showToast(data.message || 'Denúncia enviada à moderação.');
      return true;
    } catch {
      setErrorMsg('Erro ao enviar denúncia.');
      return false;
    }
  };

  const handleMarkNotificationRead = async (id: number) => {
    try {
      const res = await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
        );
      }
    } catch (err) {
      console.error('Mark notification read failed:', err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      const res = await authFetch('/api/notifications/read-all', { method: 'PATCH' });
      if (res.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      }
    } catch (err) {
      console.error('Mark all notifications read failed:', err);
    }
  };

  const handleHideNotification = async (id: number) => {
    try {
      const res = await authFetch(`/api/notifications/${id}/hide`, { method: 'PATCH' });
      if (res.ok) {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
        showToast('Notificação ocultada.');
      }
    } catch (err) {
      console.error('Hide notification failed:', err);
    }
  };

  const handleSaveNotificationPreferences = async (prefs: {
    notifyPush?: boolean;
    notificationPreferences: UserNotificationPreferences;
  }) => {
    await handleSaveProfile({
      notifyPush: prefs.notifyPush,
      notificationPreferences: prefs.notificationPreferences,
    });
  };

  const recommendationMap = useMemo(() => {
    const map = new Map<number, RecommendationMatch>();
    for (const r of recommendations) {
      map.set(r.opportunityId, r);
    }
    return map;
  }, [recommendations]);

  const homeHeroAsset = useMemo(
    () => mediaAssets.find((m) => m.slot === 'home_hero' && m.isActive) ?? null,
    [mediaAssets],
  );

  const activeCategoryNames = useMemo(() => {
    const configured = categories
      .filter((c) => c.kind === 'opportunity_category' && c.isActive)
      .map((c) => c.name);
    return configured.length > 0 ? configured : [...OPPORTUNITY_CATEGORIES];
  }, [categories]);

  const primaryOpportunities = useMemo(
    () => opportunities.filter((o) => o.itemType !== 'important_info'),
    [opportunities],
  );

  const importantInfoItems = useMemo(
    () =>
      opportunities.filter(
        (o) =>
          o.itemType === 'important_info' &&
          o.verificationStatus !== 'Suspeita ou rejeitada',
      ),
    [opportunities],
  );

  const filteredOpportunities = useMemo(() => {
    const filtered = primaryOpportunities.filter((opp) => {
      if (!includeSuspicious && isDeadlineExpired(opp.deadline, opp.verificationStatus)) {
        return false;
      }
      if (scopeFilter !== 'Todos' && opp.scope !== scopeFilter) {
        return false;
      }
      const effectiveAreas =
        selectedAreasFilter.length > 0
          ? selectedAreasFilter
          : areaFilter !== 'Todas'
            ? [areaFilter]
            : [];
      const effectiveSubareas = selectedSubareasFilter;
      const effectiveSpecialties =
        selectedSpecialtiesFilter.length > 0
          ? selectedSpecialtiesFilter
          : specialtyFilter !== 'Todas'
            ? [specialtyFilter]
            : [];

      if (
        effectiveAreas.length > 0 ||
        effectiveSubareas.length > 0 ||
        effectiveSpecialties.length > 0
      ) {
        const oppAreaNorm = opp.area ? normalizeBroadArea(opp.area) : '';
        const oppSpecsLower = (opp.specialties ?? []).map((s) => s.toLowerCase());
        const hay = `${opp.title} ${opp.description} ${opp.interests.join(' ')}`.toLowerCase();

        const matchesExactSpecialty =
          effectiveSpecialties.length > 0 &&
          effectiveSpecialties.some((sp) => {
            const spLower = sp.toLowerCase();
            return oppSpecsLower.includes(spLower) || hay.includes(spLower);
          });

        const matchesSubarea =
          effectiveSubareas.length > 0 &&
          effectiveSubareas.some((subLabel) => {
            const subObj = findTaxonomySubarea(subLabel);
            if (!subObj) return hay.includes(subLabel.toLowerCase());
            const subSpecSet = new Set(subObj.specialties.map((sp) => sp.label.toLowerCase()));
            const specHit = (opp.specialties ?? []).some((s) => {
              const found = findTaxonomySpecialty(s);
              return (
                subSpecSet.has(s.toLowerCase()) ||
                (found ? found.subareaId === subObj.id : false)
              );
            });
            return specHit || hay.includes(subObj.label.toLowerCase());
          });

        const matchesArea =
          effectiveAreas.length > 0 && effectiveAreas.includes(oppAreaNorm);

        // Priority OR match across selected specialties -> subareas -> broad areas
        if (!matchesExactSpecialty && !matchesSubarea && !matchesArea) return false;
      }
      if (categoryFilter !== 'Todas' && opp.category !== categoryFilter) {
        return false;
      }
      if (provinceFilter !== 'Todas') {
        const pLower = provinceFilter.toLowerCase();
        if (!`${opp.location} ${opp.title} ${opp.description}`.toLowerCase().includes(pLower)) {
          return false;
        }
      }
      if (topicFilter !== 'Todos') {
        const t = topicFilter.toLowerCase();
        const hay = `${opp.category} ${opp.title} ${opp.description} ${opp.interests.join(' ')}`.toLowerCase();
        if (t === 'bolsas' && !/\b(bolsa|scholarship|fellowship|inagbe)\b/.test(hay)) return false;
        if (t === 'estágios' && !/\b(estágio|estagio|intern|trainee)\b/.test(hay)) return false;
        if (t === 'empregos' && !/\b(emprego|vaga|job|recrutamento)\b/.test(hay)) return false;
        if (t === 'concursos' && !/\b(concurso|hackathon|desafio|competição)\b/.test(hay)) return false;
        if (t === 'eventos' && !/\b(evento|conferência|palestra|workshop|meetup|summit)\b/.test(hay)) return false;
        if (t === 'atividades' && !/\b(atividade|actividade|voluntariado|bootcamp|aprendizagem)\b/.test(hay)) return false;
        if (t === 'formações' && !/\b(formação|formacao|curso|academia|capacitação)\b/.test(hay)) return false;
      }
      if (modalityFilter !== 'Todas' && opp.modality !== modalityFilter) {
        return false;
      }
      if (onlyRecommended) {
        const rec = recommendationMap.get(opp.id);
        if (!rec || rec.score <= 0 || rec.isAreaCompatible === false) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${opp.title} ${opp.translatedTitlePt ?? ''} ${opp.institution} ${opp.description} ${opp.location} ${opp.category} ${opp.area ?? ''} ${(opp.specialties ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (onlyRecommended && sortOrder === 'priority') {
      return [...filtered].sort(
        (a, b) =>
          (recommendationMap.get(b.id)?.score ?? 0) -
          (recommendationMap.get(a.id)?.score ?? 0),
      );
    }
    return sortOpportunitiesList(filtered, sortOrder);
  }, [
    primaryOpportunities,
    includeSuspicious,
    scopeFilter,
    areaFilter,
    specialtyFilter,
    selectedAreasFilter,
    selectedSubareasFilter,
    selectedSpecialtiesFilter,
    categoryFilter,
    provinceFilter,
    topicFilter,
    modalityFilter,
    onlyRecommended,
    recommendationMap,
    searchQuery,
    sortOrder,
  ]);

  const effectiveDataSaver = Boolean(profile?.dataSaverMode ?? localDataSaver);

  const featuredOpportunities = useMemo(() => {
    const active = primaryOpportunities.filter(
      (o) => !isDeadlineExpired(o.deadline, o.verificationStatus),
    );
    const withImg = active.filter((o) => o.imageUrl);
    const prioritized = sortOpportunitiesList(withImg, 'priority');
    if (prioritized.length >= 3) return prioritized.slice(0, 5);
    return sortOpportunitiesList(active, 'priority').slice(0, 5);
  }, [primaryOpportunities]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (selectedAreasFilter.length > 0 || areaFilter !== 'Todas') {
      count += Math.max(1, selectedAreasFilter.length);
    }
    if (selectedSubareasFilter.length > 0) count += selectedSubareasFilter.length;
    if (selectedSpecialtiesFilter.length > 0 || specialtyFilter !== 'Todas') {
      count += Math.max(1, selectedSpecialtiesFilter.length);
    }
    if (topicFilter !== 'Todos') count += 1;
    if (scopeFilter !== 'Todos') count += 1;
    if (categoryFilter !== 'Todas') count += 1;
    if (provinceFilter !== 'Todas') count += 1;
    if (modalityFilter !== 'Todas') count += 1;
    if (onlyRecommended) count += 1;
    if (sortOrder !== 'priority') count += 1;
    return count;
  }, [
    areaFilter,
    specialtyFilter,
    selectedAreasFilter,
    selectedSubareasFilter,
    selectedSpecialtiesFilter,
    topicFilter,
    scopeFilter,
    categoryFilter,
    provinceFilter,
    modalityFilter,
    onlyRecommended,
    sortOrder,
  ]);

  const savedOpportunitiesList = useMemo(
    () => opportunities.filter((o) => savedIds.includes(o.id)),
    [opportunities, savedIds],
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  // Periodic background check for new notifications while active
  useEffect(() => {
    if (!profile && !firebaseUser) return;
    const timer = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        void loadAuthenticatedState();
      }
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [profile, firebaseUser, loadAuthenticatedState]);

  const isProfileSubView =
    view === 'profile-photo-bio' ||
    view === 'profile-personal' ||
    view === 'profile-primary-area' ||
    view === 'profile-areas-specialties' ||
    view === 'profile-opportunity-types' ||
    view === 'profile-education' ||
    view === 'profile-experience' ||
    view === 'profile-skills' ||
    view === 'profile-qualifications' ||
    view === 'profile-preferences' ||
    view === 'settings' ||
    view === 'privacy';

  const isProfileView = view === 'profile' || isProfileSubView;

  const isAuthenticated = Boolean(firebaseUser || profile);
  const showInteractiveShell = isAuthenticated || (!authReady && hasAuthHint);

  const navigateToView = useCallback(
    (
      nextView: AppView,
      opts?: { hubTab?: 'encontro' | 'disponibilizar'; liveSessionId?: number | null },
    ) => {
      // Returning from a profile sub-panel back to Profile root should pop history cleanly when possible
      if (nextView === 'profile' && isProfileSubView && !drawerOpen && !filtersSheetOpen && !selectedOpportunity) {
        triggerAppBack();
        return;
      }

      const consumedAny = consumeActivePanelsForNav();
      setDrawerOpen(false);
      setFiltersSheetOpen(false);
      setSelectedOpportunity(null);

      const resolvedHubTab =
        nextView === 'disponibilizar'
          ? 'disponibilizar'
          : opts?.hubTab ?? (nextView === 'hub' ? 'encontro' : hubInitialTab);

      if (nextView === 'hub' || nextView === 'disponibilizar') {
        setHubInitialTab(resolvedHubTab);
        setHubLiveSessionId(opts?.liveSessionId ?? null);
      }

      setView(nextView);
      pushViewHistory(
        {
          rrView: nextView,
          rrHubTab: nextView === 'hub' || nextView === 'disponibilizar' ? resolvedHubTab : undefined,
        },
        consumedAny ? 'replace' : 'push',
      );
    },
    [drawerOpen, filtersSheetOpen, hubInitialTab, isProfileSubView, selectedOpportunity],
  );

  // Seed initial history entry once on mount
  const historySeededRef = useRef(false);
  useEffect(() => {
    if (historySeededRef.current) return;
    historySeededRef.current = true;
    pushViewHistory({ rrView: view, rrHubTab: hubInitialTab }, 'replace');
  }, [hubInitialTab, view]);

  // Synchronize hardware Back / browser Back / keyboard Back with top-level views
  useEffect(() => {
    return registerRootNavigationHandlers(
      (state) => {
        if (state?.rrView) {
          setDrawerOpen(false);
          setFiltersSheetOpen(false);
          setSelectedOpportunity(null);
          if (state.rrHubTab) {
            setHubInitialTab(state.rrHubTab);
          }
          setView(state.rrView);
          return;
        }
        if (!showInteractiveShell && authStep === 'auth') {
          setAuthStep('welcome');
          return;
        }
        if (isProfileSubView) {
          setView('profile');
          return;
        }
        if (view !== 'home') {
          setView('home');
        }
      },
      () => {
        if (!showInteractiveShell && authStep === 'auth') {
          setErrorMsg(null);
          setAuthStep('welcome');
          return true;
        }
        if (isAuthenticated && onboardingOpen && profile?.onboardingCompleted) {
          setOnboardingOpen(false);
          return true;
        }
        if (isProfileSubView) {
          setView('profile');
          pushViewHistory({ rrView: 'profile' }, 'replace');
          return true;
        }
        if (view !== 'home') {
          setView('home');
          pushViewHistory({ rrView: 'home' }, 'replace');
          return true;
        }
        return false;
      },
    );
  }, [
    authStep,
    isAuthenticated,
    isProfileSubView,
    onboardingOpen,
    profile?.onboardingCompleted,
    showInteractiveShell,
    view,
  ]);

  // Register LIFO back handlers for overlays, drawers, auth step, and dismissible onboarding
  useBackHandler(
    !showInteractiveShell && authStep === 'auth',
    () => {
      setErrorMsg(null);
      setAuthStep('welcome');
    },
    'auth-gate',
  );
  useBackHandler(
    isAuthenticated && onboardingOpen && Boolean(profile?.onboardingCompleted),
    () => setOnboardingOpen(false),
    'areas-onboarding',
  );
  useBackHandler(drawerOpen, () => setDrawerOpen(false), 'left-drawer');
  useBackHandler(filtersSheetOpen, () => setFiltersSheetOpen(false), 'filters-sheet');
  useBackHandler(
    Boolean(selectedOpportunity),
    () => setSelectedOpportunity(null),
    'opportunity-detail',
  );

  const clearAllFilters = () => {
    setSearchQuery('');
    setAreaFilter('Todas');
    setSpecialtyFilter('Todas');
    setSelectedAreasFilter([]);
    setSelectedSubareasFilter([]);
    setSelectedSpecialtiesFilter([]);
    setTopicFilter('Todos');
    setScopeFilter('Todos');
    setCategoryFilter('Todas');
    setProvinceFilter('Todas');
    setModalityFilter('Todas');
    setSortOrder('priority');
    setOnlyRecommended(false);
    setIncludeSuspicious(false);
  };

  const handleToggleDataSaver = async () => {
    const next = !effectiveDataSaver;
    setLocalDataSaver(next);
    try {
      localStorage.setItem('rr_data_saver_v1', next ? '1' : '0');
    } catch {
      // ignore
    }
    if (profile) {
      try {
        await handleSaveProfile({ dataSaverMode: next });
        showToast(next ? 'Modo Economia de Dados ativado.' : 'Modo Economia de Dados desativado.');
      } catch {
        // ignore transient
      }
    }
  };

  const handleChangeSortOrder = (nextSort: OpportunitySortOrder) => {
    setSortOrder(nextSort);
    void loadPublicData({ limit: PAGE_SIZE, offset: 0, sort: nextSort });
  };

  if (!showInteractiveShell) {
    if (authStep === 'welcome') {
      return (
        <>
          <WelcomeScreen
            heroAsset={homeHeroAsset}
            onStart={() => {
              setErrorMsg(null);
              setAuthMode('register');
              setAuthStep('auth');
            }}
            onGoToLogin={() => {
              setErrorMsg(null);
              setAuthMode('login');
              setAuthStep('auth');
            }}
          />
          <OfflineIndicator lastSyncedAt={lastSyncedAt} />
        </>
      );
    }

    return (
      <Suspense fallback={<AuthScreenFallback />}>
        <AuthGateScreen
          initialMode={authMode}
          signingIn={signingIn}
          errorMsg={errorMsg}
          onBackToWelcome={() => {
            setErrorMsg(null);
            setAuthStep('welcome');
          }}
          onClearError={() => setErrorMsg(null)}
          onAuthenticateWithGoogle={handleSignIn}
          onAuthenticateWithPassword={handlePasswordAuth}
        />
        <OfflineIndicator lastSyncedAt={lastSyncedAt} />
      </Suspense>
    );
  }

  // Post-account or manual edit of the 11 Broad Areas & Dynamic Specialties
  if (isAuthenticated && (onboardingOpen || (profile && !profile.onboardingCompleted))) {
    return (
      <Suspense fallback={<AuthScreenFallback />}>
        <AreasSelectionScreen
          profile={profile}
          categories={categories}
          canSkipOrClose={Boolean(profile?.onboardingCompleted)}
          onClose={() => setOnboardingOpen(false)}
          onSavePreferences={async (payload) => {
            await handleSaveProfile(payload);
            setOnboardingOpen(false);
            if ((payload.areasOfInterest?.length ?? 0) > 0) {
              hasDefaultedRecommendedRef.current = true;
              setOnlyRecommended(true);
            }
          }}
        />
        <OfflineIndicator lastSyncedAt={lastSyncedAt} />
      </Suspense>
    );
  }

  const handleQuickEnablePush = async () => {
    setPushActivating(true);
    try {
      const res = await subscribeDeviceToPush(true);
      if (res.ok) {
        setPushActive(true);
        setErrorMsg(null);
        showToast(res.message);
      } else {
        navigateToView('notifications');
        setErrorMsg(res.message);
      }
    } finally {
      setPushActivating(false);
    }
  };

  const runningInPreviewFrame = isInsideIframe();
  const standaloneOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isHubView = view === 'hub' || view === 'chat' || view === 'disponibilizar';

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100 transition-colors duration-200">
      {/* Header matching Reference 4 + full desktop navigation */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] dark:border-slate-800/90 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto flex h-15 sm:h-16 max-w-6xl items-center justify-between gap-2 sm:gap-5 px-3 sm:px-6">
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Abrir menu lateral"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#172B40] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => navigateToView('home')}
              className="flex items-center whitespace-nowrap shrink-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2583C5]"
            >
              <RiverRadarLogo mode="symbol-with-title" size="sm" />
            </button>
          </div>

          <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-[#64748B] dark:text-slate-300">
            {[
              { id: 'home' as AppView, label: 'Oportunidades', active: view === 'home' || view === 'explore' },
              { id: 'important-info' as AppView, label: 'News', active: view === 'important-info' },
              { id: 'hub' as AppView, label: 'Hub', active: isHubView },
              { id: 'saved' as AppView, label: 'Guardadas', active: view === 'saved' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  navigateToView(item.id, item.id === 'hub' ? { hubTab: 'encontro', liveSessionId: null } : undefined);
                }}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  item.active
                    ? 'text-[#123D65] dark:text-[#38BDF8] font-bold border-b-2 border-[#123D65] dark:border-[#38BDF8]'
                    : 'hover:text-[#172B40] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFiltersSheetOpen(true)}
              aria-label="Abrir filtros"
              className="relative min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-[#172B40] dark:text-slate-100 hover:border-[#2583C5] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#123D65] dark:text-sky-400" />
              <span>Filtros</span>
              {activeFiltersCount > 0 && (
                <span className="h-2 w-2 rounded-full bg-[#2583C5]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateToView('notifications')}
              aria-label="Abrir notificações e alertas"
              className={`relative min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full border transition-colors cursor-pointer ${
                view === 'notifications'
                  ? 'border-[#2583C5] bg-blue-50 dark:bg-blue-950/50 text-[#123D65] dark:text-[#38BDF8]'
                  : 'border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 text-[#172B40] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Bell className="h-4 w-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2583C5] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleQuickTheme}
              aria-label={isDarkTheme ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-300 hover:text-[#123D65] transition-colors cursor-pointer"
            >
              {isDarkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-3.5 sm:px-6 pt-4 pb-28 space-y-5">
        {errorMsg && (
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex flex-wrap items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => void loadPublicData({ skipAuthWait: true })}
                className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-xs font-semibold underline cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {statusNotice && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{statusNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Fechar aviso"
              className="p-1 text-emerald-700 dark:text-emerald-300 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {view === 'home' && (
          <section className="space-y-5">
            {/* Search & Quick Sync Bar */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar oportunidades, bolsas ou instituições..."
                  className="w-full min-h-[42px] rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-11 py-2 text-sm text-[#172B40] dark:text-slate-100 placeholder:text-[#64748B] shadow-xs focus:border-[#2583C5] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={manualSyncing}
                  onClick={handleManualSync}
                  aria-label="Sincronizar novas oportunidades"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full text-[#64748B] hover:text-[#2583C5] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${manualSyncing || refreshingFeed ? 'animate-spin text-[#2583C5]' : ''}`}
                  />
                </button>
              </div>
            </div>

            {/* Push notification helper bar when disabled */}
            {isAuthenticated && !pushActive && !pushPromptDismissed && (
              <div className="rounded-2xl border border-[#2583C5]/25 bg-white dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
                <span className="text-[#172B40] dark:text-slate-200 font-medium">
                  {runningInPreviewFrame
                    ? 'A pré-visualização bloqueia notificações do sistema. Abra no Chrome para receber alertas no telemóvel.'
                    : 'Ative os alertas no dispositivo para ser avisado fora da app.'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {runningInPreviewFrame && standaloneOrigin ? (
                    <a
                      href={standaloneOrigin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-3 py-1.5 font-semibold text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Abrir no Chrome</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={pushActivating}
                      onClick={handleQuickEnablePush}
                      className="rounded-full bg-[#123D65] px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {pushActivating ? 'A ativar...' : 'Ativar'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Ocultar aviso"
                    onClick={() => setPushPromptDismissed(true)}
                    className="p-1 text-[#64748B] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* DESTACADO Horizontally Swipeable Carousel (no mandatory <> arrows) */}
            {featuredOpportunities.length > 0 && !searchQuery.trim() && (
              <div className="space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#123D65] dark:text-sky-400">
                  DESTACADO
                </p>

                <div
                  ref={featuredCarouselRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const firstSlide = el.firstElementChild as HTMLElement | null;
                    const step = firstSlide ? firstSlide.offsetWidth + 12 : el.clientWidth;
                    if (step > 0) {
                      const nextIdx = Math.round(el.scrollLeft / step);
                      setFeaturedSlideIdx(
                        Math.max(0, Math.min(featuredOpportunities.length - 1, nextIdx)),
                      );
                    }
                  }}
                  className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {featuredOpportunities.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setSelectedOpportunity(item)}
                      className={`relative h-56 sm:h-64 shrink-0 snap-center rounded-3xl overflow-hidden bg-[#123D65] cursor-pointer group ${
                        featuredOpportunities.length > 1 ? 'w-[89%] sm:w-[86%]' : 'w-full'
                      }`}
                    >
                      {!effectiveDataSaver && item.imageUrl && (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-5 space-y-1.5 text-white">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                          {item.category.split(' ')[0]} · {item.scope}
                        </p>
                        <h2 className="font-display text-lg sm:text-xl font-extrabold leading-snug line-clamp-2">
                          {item.title}
                        </h2>
                        <p className="text-xs text-slate-200 truncate">
                          {item.institution}
                          {item.location ? ` · ${item.location}` : ''}
                          {` · Prazo: ${formatDatePt(item.deadline)}`}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {featuredOpportunities.length > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-0.5">
                    {featuredOpportunities.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={`Destaque ${idx + 1}`}
                        onClick={() => {
                          setFeaturedSlideIdx(idx);
                          const container = featuredCarouselRef.current;
                          const slide = container?.children[idx] as HTMLElement | undefined;
                          if (container && slide) {
                            container.scrollTo({
                              left: slide.offsetLeft - container.offsetLeft,
                              behavior: 'smooth',
                            });
                          }
                        }}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === featuredSlideIdx % featuredOpportunities.length
                            ? 'w-5 bg-[#123D65] dark:bg-sky-400'
                            : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Quick Feed Mode + Simplified Category Underline Tabs */}
            <div className="flex items-center gap-5 overflow-x-auto border-b border-[#E2E8F0] dark:border-slate-800 pt-1">
              {profile && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlyRecommended(true);
                    setTopicFilter('Todos');
                  }}
                  className={`min-h-[42px] pb-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    onlyRecommended && topicFilter === 'Todos'
                      ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
                      : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#172B40] dark:hover:text-white'
                  }`}
                >
                  Para ti
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOnlyRecommended(false);
                  setTopicFilter('Todos');
                }}
                className={`min-h-[42px] pb-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  !onlyRecommended && topicFilter === 'Todos'
                    ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
                    : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#172B40] dark:hover:text-white'
                }`}
              >
                Todas
              </button>
              {HOME_FILTER_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    setOnlyRecommended(false);
                    setTopicFilter(topic);
                  }}
                  className={`min-h-[42px] pb-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    topicFilter === topic
                      ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
                      : 'border-transparent text-[#64748B] dark:text-slate-400 hover:text-[#172B40] dark:hover:text-white'
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>

            {/* Section Header */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-extrabold text-[#172B40] dark:text-white">
                  {onlyRecommended ? 'Para ti' : topicFilter === 'Todos' ? 'Oportunidades' : topicFilter}
                </h2>
                {onlyRecommended && profile && (profile.areasOfInterest?.length ?? 0) > 0 && (
                  <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                    Personalizado para {profile.areasOfInterest.slice(0, 2).join(', ')}
                    {profile.areasOfInterest.length > 2 ? ` +${profile.areasOfInterest.length - 2}` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="relative inline-flex items-center">
                  <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3 w-3 text-[#2583C5]" />
                  <select
                    aria-label="Ordenar"
                    value={sortOrder}
                    onChange={(e) => handleChangeSortOrder(e.target.value as OpportunitySortOrder)}
                    className="min-h-[36px] rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 pl-7 pr-2.5 py-1 text-[11px] font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
                  >
                    <option value="priority">Angola primeiro</option>
                    <option value="newest">Mais recentes</option>
                    <option value="oldest">Mais antigas</option>
                    <option value="deadline">Prazo próximo</option>
                  </select>
                </label>
              </div>
            </div>

            {loading || (isCollecting && primaryOpportunities.length === 0) ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-20 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : filteredOpportunities.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <p className="font-display text-base font-bold text-[#172B40] dark:text-white">
                  {onlyRecommended
                    ? 'Ainda não há oportunidades publicadas exatamente para este filtro pessoal'
                    : 'Nenhuma oportunidade encontrada neste filtro'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="min-h-[42px] rounded-full bg-[#123D65] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Ver todas as oportunidades
                  </button>
                  {profile && (
                    <button
                      type="button"
                      onClick={() => setOnboardingOpen(true)}
                      className="min-h-[42px] rounded-full border border-[#E2E8F0] dark:border-slate-700 px-5 py-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 cursor-pointer"
                    >
                      Ajustar áreas e especialidades
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {filteredOpportunities.map((opp, idx) => (
                    <OpportunityCard
                      key={opp.id}
                      opportunity={opp}
                      variant="list"
                      dataSaverMode={effectiveDataSaver}
                      animationIndex={idx}
                      recommendation={recommendationMap.get(opp.id)}
                      isSaved={savedIds.includes(opp.id)}
                      onToggleSave={handleToggleSave}
                      onSelect={setSelectedOpportunity}
                      onTranslate={handleTranslateOpportunity}
                      onFeedback={handleOpportunityFeedback}
                      onReport={handleReportOpportunity}
                    />
                  ))}
                </div>

                {hasMoreOpps && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMoreOpps}
                      onClick={handleLoadMoreOpportunities}
                      className="min-h-[44px] inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 hover:bg-[#F8FAFC] cursor-pointer disabled:opacity-60"
                    >
                      {loadingMoreOpps ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2583C5]" />
                          <span>A carregar mais...</span>
                        </>
                      ) : (
                        <span>Carregar mais oportunidades</span>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {view === 'explore' && (
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Explorar e Filtrar Oportunidades
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  Pesquise por categoria, região, modalidade ou recomendações alinhadas ao seu perfil.
                </p>
              </div>
              <button
                type="button"
                disabled={manualSyncing}
                onClick={handleManualSync}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${manualSyncing ? 'animate-spin' : ''}`} />
                <span>{manualSyncing ? 'A atualizar...' : 'Atualizar fontes'}</span>
              </button>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="relative flex-1 max-w-xl">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar bolsas, estágios, instituições ou cidades..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#0066FF] dark:focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 dark:border dark:border-slate-800 p-1 self-start overflow-x-auto max-w-full">
                {(['Todos', ...OPPORTUNITY_SCOPES] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setScopeFilter(sc)}
                    className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                      scopeFilter === sc
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {sc}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Filter className="h-3.5 w-3.5" />
                <span>Filtros:</span>
              </div>

              <select
                aria-label="Filtrar por área de formação"
                value={areaFilter}
                onChange={(e) => {
                  const nextArea = e.target.value;
                  setAreaFilter(nextArea);
                  setSpecialtyFilter('Todas');
                  setSelectedAreasFilter(nextArea !== 'Todas' ? [nextArea] : []);
                  setSelectedSubareasFilter([]);
                  setSelectedSpecialtiesFilter([]);
                }}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 max-w-[230px]"
              >
                <option value="Todas">Todas as 11 áreas</option>
                {BROAD_TRAINING_AREAS.map((area) => (
                  <option key={area} value={area}>
                    {area}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por categoria"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="Todas">Todas as categorias</option>
                {activeCategoryNames.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por modalidade"
                value={modalityFilter}
                onChange={(e) => setModalityFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="Todas">Todas as modalidades</option>
                {OPPORTUNITY_MODALITIES.map((mod) => (
                  <option key={mod} value={mod}>
                    {mod}
                  </option>
                ))}
              </select>

              <label className="relative inline-flex items-center">
                <ArrowUpDown className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
                <select
                  aria-label="Ordenar resultados"
                  value={sortOrder}
                  onChange={(e) => handleChangeSortOrder(e.target.value as OpportunitySortOrder)}
                  className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="priority">Prioridade Angola</option>
                  <option value="newest">Mais recentes</option>
                  <option value="oldest">Mais antigas</option>
                  <option value="deadline">Prazo próximo</option>
                </select>
              </label>

              {profile && (
                <button
                  type="button"
                  onClick={() => setOnlyRecommended((v) => !v)}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    onlyRecommended
                      ? 'border-[#0066FF] dark:border-[#38BDF8] bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#38BDF8]'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Recomendadas para mim</span>
                </button>
              )}

              {profile?.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => setIncludeSuspicious((v) => !v)}
                  className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    includeSuspicious
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {includeSuspicious ? 'A mostrar sinalizadas' : 'Incluir sinalizadas'}
                </button>
              )}

              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredOpportunities.length}{' '}
                {filteredOpportunities.length === 1 ? 'resultado real' : 'resultados reais'}
              </span>
            </div>

            {filteredOpportunities.length === 0 ? (
              <div className="animate-rr-card-enter rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Nenhuma oportunidade corresponde aos filtros selecionados
                </p>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-4 rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              <>
                <div
                  key={`explore-${scopeFilter}-${categoryFilter}-${modalityFilter}-${sortOrder}-${onlyRecommended}-${includeSuspicious}`}
                  className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start"
                >
                  {filteredOpportunities.map((opp, idx) => (
                    <OpportunityCard
                      key={opp.id}
                      opportunity={opp}
                      variant={idx % 4 === 0 ? 'featured' : 'compact'}
                      animationIndex={idx}
                      recommendation={recommendationMap.get(opp.id)}
                      isSaved={savedIds.includes(opp.id)}
                      onToggleSave={handleToggleSave}
                      onSelect={setSelectedOpportunity}
                      onTranslate={handleTranslateOpportunity}
                      onFeedback={handleOpportunityFeedback}
                      onReport={handleReportOpportunity}
                    />
                  ))}
                </div>

                {hasMoreOpps && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMoreOpps}
                      onClick={handleLoadMoreOpportunities}
                      className="min-h-[42px] inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      {loadingMoreOpps ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0066FF]" />
                          <span>A carregar mais...</span>
                        </>
                      ) : (
                        <span>Carregar mais oportunidades</span>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {view === 'important-info' && (
          <Suspense fallback={<ViewSkeleton label="A carregar River Radar News..." />}>
            <NewsView
              items={importantInfoItems}
              loading={loadingImportantInfo}
              manualSyncing={manualSyncing}
              dataSaverMode={effectiveDataSaver}
              savedIds={savedIds}
              onRefresh={handleManualSync}
              onToggleSave={handleToggleSave}
              onTranslate={handleTranslateOpportunity}
            />
          </Suspense>
        )}

        {isHubView && (
          <Suspense fallback={<ViewSkeleton label="A carregar Hub (ponto de encontro)..." />}>
            <HubView
              profile={profile}
              opportunities={primaryOpportunities}
              initialTab={view === 'disponibilizar' || pendingSharePayload ? 'disponibilizar' : hubInitialTab}
              initialLiveSessionId={hubLiveSessionId}
              initialShareData={pendingSharePayload}
              onClearInitialShare={() => setPendingSharePayload(null)}
              onUnreadCountChange={setUnreadChatCount}
              onOpenOpportunity={(oppId) => void handleOpenOpportunityById(oppId)}
              onOpenAdmin={() => navigateToView('admin')}
            />
          </Suspense>
        )}

        {view === 'map' && (
          <Suspense fallback={<ViewSkeleton label="A carregar mapa interativo..." />}>
            <InteractiveMapView
              opportunities={opportunities.filter(
                (o) => o.verificationStatus !== 'Suspeita ou rejeitada',
              )}
              onSelectOpportunity={setSelectedOpportunity}
            />
          </Suspense>
        )}

        {view === 'saved' && (
          <section className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Oportunidades Guardadas
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Acompanhe as publicações que guardou para consultar mais tarde.
              </p>
            </div>

            {savedOpportunitiesList.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
                <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Sem oportunidades guardadas até ao momento
                </p>
                <button
                  type="button"
                  onClick={() => navigateToView('home')}
                  className="mt-4 rounded-xl bg-[#0066FF] px-5 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Voltar ao início
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
                {savedOpportunitiesList.map((opp, idx) => (
                  <OpportunityCard
                    key={opp.id}
                    opportunity={opp}
                    variant={idx % 4 === 0 ? 'featured' : 'compact'}
                    animationIndex={idx}
                    recommendation={recommendationMap.get(opp.id)}
                    isSaved={true}
                    onToggleSave={handleToggleSave}
                    onSelect={setSelectedOpportunity}
                    onTranslate={handleTranslateOpportunity}
                    onFeedback={handleOpportunityFeedback}
                    onReport={handleReportOpportunity}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {view === 'notifications' && (
          <Suspense fallback={<ViewSkeleton label="A carregar notificações..." />}>
            <NotificationsView
              isAuthenticated={isAuthenticated}
              profile={profile}
              notifications={notifications}
              opportunities={opportunities}
              savedIds={savedIds}
              onSignIn={() => handleSignIn()}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onHideNotification={handleHideNotification}
              onToggleSave={handleToggleSave}
              onOpenOpportunity={setSelectedOpportunity}
              onOpenNotification={handleOpenNotification}
              onTranslate={handleTranslateOpportunity}
              onReport={handleReportOpportunity}
              onSavePreferences={handleSaveNotificationPreferences}
              onPushStatusChange={setPushActive}
            />
          </Suspense>
        )}

        {view === 'help' && (
          <Suspense fallback={<ViewSkeleton label="A carregar ajuda..." />}>
            <HelpSupportView onNavigate={navigateToView} />
          </Suspense>
        )}

        {isProfileView && (
          <Suspense fallback={<ViewSkeleton label="A carregar perfil..." />}>
            <ProfileView
              activeSubView={view}
              profile={profile}
              categories={categories}
              hiddenSources={hiddenSources}
              themePref={themePref}
              onChangeTheme={handleChangeTheme}
              onSignIn={() => handleSignIn()}
              onSignOut={handleSignOut}
              onSaveProfile={handleSaveProfile}
              onRestoreHiddenSource={handleRestoreHiddenSource}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onNavigate={navigateToView}
            />
          </Suspense>
        )}

        {view === 'admin' && profile?.role === 'admin' && (
          <Suspense fallback={<ViewSkeleton label="A carregar painel administrativo..." />}>
            <AdminPanelView
              currentUser={profile}
              opportunities={opportunities}
              sources={sources}
              mediaAssets={mediaAssets}
              categories={categories}
              onRefreshData={async () => {
                sourcesLoadedRef.current = false;
                await Promise.all([
                  loadPublicData({ refreshRefData: true, includeSuspiciousFlag: true }),
                  loadSourcesLazy(),
                ]);
              }}
            />
          </Suspense>
        )}
      </main>

      <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] py-5 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <p className="font-medium text-slate-700 dark:text-slate-200">
            River Radar — Descobrir. Verificar. Organizar. Informar. Transformar.
          </p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigateToView('help')}
              className="hover:text-[#0066FF] dark:hover:text-[#38BDF8] cursor-pointer"
            >
              Ajuda e suporte
            </button>
            <span>Angola · África · Internacional</span>
          </div>
        </div>
      </footer>

      {/* Fixed Bottom 4-Tab Dock matching Reference 4 */}
      <nav
        aria-label="Navegação principal inferior"
        className="fixed bottom-3 inset-x-0 z-40 px-3 pointer-events-none"
      >
        <div className="mx-auto max-w-md pointer-events-auto rounded-full bg-[#0B1524] p-1.5 shadow-2xl ring-1 ring-white/10 grid grid-cols-4 gap-1">
          {[
            {
              id: 'home' as AppView,
              label: 'Oportunidades',
              icon: Compass,
              active: view === 'home' || view === 'explore',
            },
            {
              id: 'important-info' as AppView,
              label: 'News',
              icon: Newspaper,
              active: view === 'important-info',
            },
            {
              id: 'hub' as AppView,
              label: 'Hub',
              icon: Users,
              active: isHubView,
              badge: unreadChatCount,
            },
            {
              id: 'profile' as AppView,
              label: 'Perfil',
              icon: UserIcon,
              active: isProfileView,
            },
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => {
                  navigateToView(tabItem.id, tabItem.id === 'hub' ? { hubTab: 'encontro', liveSessionId: null } : undefined);
                }}
                className={`relative min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-[11px] transition-all cursor-pointer ${
                  tabItem.active
                    ? 'bg-white text-[#123D65] font-bold shadow-sm'
                    : 'text-slate-300 hover:text-white font-medium'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-full">{tabItem.label}</span>
                {tabItem.badge ? (
                  <span className="absolute top-1 right-3 h-4 min-w-[16px] rounded-full bg-[#2583C5] px-1 text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
                    {tabItem.badge > 9 ? '9+' : tabItem.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      <LeftNavigationDrawer
        open={drawerOpen}
        activeView={view}
        isAdmin={profile?.role === 'admin'}
        isAuthenticated={isAuthenticated}
        unreadNotifications={unreadNotificationsCount}
        unreadChat={unreadChatCount}
        isDarkTheme={isDarkTheme}
        onToggleQuickTheme={handleToggleQuickTheme}
        onSignOut={handleSignOut}
        onClose={() => setDrawerOpen(false)}
        onSelectView={(nextView) => {
          navigateToView(nextView, nextView === 'hub' ? { hubTab: 'encontro', liveSessionId: null } : undefined);
        }}
      />

      {filtersSheetOpen && (
        <Suspense fallback={null}>
          <FiltersBottomSheet
            open={filtersSheetOpen}
            onClose={() => setFiltersSheetOpen(false)}
            areaFilter={areaFilter}
            onAreaChange={(area) => {
              setAreaFilter(area);
              setSelectedAreasFilter(area !== 'Todas' ? [area] : []);
            }}
            specialtyFilter={specialtyFilter}
            onSpecialtyChange={(sp) => {
              setSpecialtyFilter(sp);
              setSelectedSpecialtiesFilter(sp !== 'Todas' ? [sp] : []);
            }}
            selectedAreasFilter={selectedAreasFilter}
            selectedSubareasFilter={selectedSubareasFilter}
            selectedSpecialtiesFilter={selectedSpecialtiesFilter}
            onTaxonomyFilterChange={({ areas, subareas, specialties }) => {
              setSelectedAreasFilter(areas);
              setSelectedSubareasFilter(subareas);
              setSelectedSpecialtiesFilter(specialties);
              setAreaFilter(areas.length === 1 ? areas[0] : 'Todas');
              setSpecialtyFilter(specialties.length === 1 ? specialties[0] : 'Todas');
            }}
            topicFilter={topicFilter}
            onTopicChange={setTopicFilter}
            scopeFilter={scopeFilter}
            onScopeChange={setScopeFilter}
            categoryFilter={categoryFilter}
            onCategoryChange={setCategoryFilter}
            categoryOptions={activeCategoryNames}
            categories={categories}
            modalityFilter={modalityFilter}
            onModalityChange={setModalityFilter}
            provinceFilter={provinceFilter}
            onProvinceChange={setProvinceFilter}
            sortOrder={sortOrder}
            onSortChange={handleChangeSortOrder}
            onlyRecommended={onlyRecommended}
            onToggleRecommended={() => setOnlyRecommended((v) => !v)}
            canShowRecommended={Boolean(profile)}
            dataSaverMode={effectiveDataSaver}
            onToggleDataSaver={() => void handleToggleDataSaver()}
            onClearAll={clearAllFilters}
            totalResults={filteredOpportunities.length}
          />
        </Suspense>
      )}

      {selectedOpportunity && (
        <Suspense fallback={null}>
          <OpportunityDetailDrawer
            opportunity={selectedOpportunity}
            sourceOriginType={
              selectedOpportunity?.sourceId
                ? sources.find((s) => s.id === selectedOpportunity.sourceId)?.originType ?? null
                : null
            }
            recommendation={
              selectedOpportunity ? recommendationMap.get(selectedOpportunity.id) : undefined
            }
            isSaved={selectedOpportunity ? savedIds.includes(selectedOpportunity.id) : false}
            onClose={() => setSelectedOpportunity(null)}
            onToggleSave={
              selectedOpportunity.id > 0 ? handleToggleSave : () => undefined
            }
            onTranslate={
              selectedOpportunity.id > 0 ? handleTranslateOpportunity : undefined
            }
            onFeedback={
              selectedOpportunity.id > 0 ? handleOpportunityFeedback : undefined
            }
            onReport={
              selectedOpportunity.id > 0 ? handleReportOpportunity : undefined
            }
          />
        </Suspense>
      )}

      <OfflineIndicator lastSyncedAt={lastSyncedAt} />
    </div>
  );
}
