import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Bookmark,
  ExternalLink,
  Flag,
  Handshake,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  Share2,
  Shield,
  ShieldCheck,
  Smartphone,
  ThumbsDown,
  User as UserIcon,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { authFetch } from '../lib/firebase.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';
import type { AdminUserDetailData, UserProfile } from '../types/riverRadar.ts';

interface AdminUserDetailPanelProps {
  userId: number;
  initialUser: UserProfile | null;
  hasSecurityAccess: boolean;
  onClose: () => void;
  onToggleRole: (user: UserProfile) => Promise<void> | void;
  onToggleSecurityAccess: (user: UserProfile) => Promise<void> | void;
}

type DetailTab = 'perfil' | 'partilhas' | 'interacoes' | 'atividade';

function formatDateTimePt(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('pt-PT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const AdminUserDetailPanel: React.FC<AdminUserDetailPanelProps> = ({
  userId,
  initialUser,
  hasSecurityAccess,
  onClose,
  onToggleRole,
  onToggleSecurityAccess,
}) => {
  const [data, setData] = useState<AdminUserDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('perfil');

  useBackHandler(true, onClose, 'admin-user-detail');

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/admin/users/${userId}/details`);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error || 'Não foi possível carregar os dados do utilizador.');
        return;
      }
      setData(json as AdminUserDetailData);
    } catch {
      setError('Erro de ligação ao carregar ficha do utilizador.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const user = data?.user ?? initialUser;
  const metrics = data?.metrics;

  const handleRoleAction = async () => {
    if (!user) return;
    await onToggleRole(user);
    await loadDetails();
  };

  const handleSecurityAction = async () => {
    if (!user) return;
    await onToggleSecurityAccess(user);
    await loadDetails();
  };

  const safeAvatarUrl =
    user?.avatarUrl && /^\/api\/me\/avatar\//.test(user.avatarUrl)
      ? user.avatarUrl
      : user?.avatarUrl
        ? isSafeHttpUrl(user.avatarUrl)
        : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F8FAFC] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={user ? `Detalhes de ${user.fullName}` : 'Detalhes do utilizador'}
    >
      {/* Sticky full-screen top bar */}
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Voltar à lista de utilizadores"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Voltar</span>
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {user?.fullName || 'Ficha do Utilizador'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user?.email || 'A carregar informações permitidas...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDetails()}
              disabled={loading}
              aria-label="Atualizar dados"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {user && hasSecurityAccess && user.role === 'admin' && (
              <button
                type="button"
                onClick={() => void handleSecurityAction()}
                className={`hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  user.securityAccess
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{user.securityAccess ? 'Segurança Ativa' : 'Autorizar Segurança'}</span>
              </button>
            )}

            {user && (
              <button
                type="button"
                onClick={() => void handleRoleAction()}
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  user.role === 'admin'
                    ? 'border-blue-200 dark:border-sky-700 bg-blue-50 dark:bg-blue-950/60 text-[#0F4C81] dark:text-[#38BDF8]'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{user.role === 'admin' ? 'Administrador' : 'Promover a Admin'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6 flex-1">
        {error && (
          <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/35 px-4 py-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* User profile summary header */}
        {user && (
          <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-2xl overflow-hidden bg-[#123D65] text-white flex items-center justify-center font-display text-xl sm:text-2xl font-bold">
                {safeAvatarUrl ? (
                  <img
                    src={safeAvatarUrl}
                    alt={user.fullName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  getInitials(user.fullName)
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                    {user.fullName}
                  </h3>
                  {user.username && (
                    <span className="text-sm text-slate-500 dark:text-slate-400">
                      @{user.username}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-slate-400" />
                    <span>{user.email}</span>
                  </span>
                  {user.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-slate-400" />
                      <span>{user.phone}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    <span>
                      {user.province}
                      {user.municipality ? ` · ${user.municipality}` : ''}
                    </span>
                  </span>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Função: {user.role === 'admin' ? 'Administrador' : 'Estudante'}
                  {user.securityAccess ? ' · Acesso à Segurança' : ''}
                  {' · '}Método: {user.authProvider || 'google'}
                  {user.emailVerified ? ' · Email verificado' : ' · Email por verificar'}
                  {' · '}Registo: {formatDateTimePt(user.createdAt)}
                </p>

                {hasSecurityAccess && user.role === 'admin' && (
                  <div className="sm:hidden pt-1">
                    <button
                      type="button"
                      onClick={() => void handleSecurityAction()}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                        user.securityAccess
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{user.securityAccess ? 'Segurança Ativa' : 'Autorizar Segurança'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Engagement metrics */}
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
            <span>A carregar interações e histórico...</span>
          </div>
        ) : metrics ? (
          <>
            <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
              {[
                { label: 'Guardadas', value: metrics.savedCount, icon: Bookmark },
                { label: 'Submissões', value: metrics.submissionsCount, icon: Send },
                { label: 'Partilhas', value: metrics.sharesCount, icon: Share2 },
                { label: 'Denúncias', value: metrics.reportsCount, icon: Flag },
                { label: 'Mensagens', value: metrics.chatMessagesCount + metrics.liveMessagesCount, icon: MessageSquare },
                { label: 'Sessões ativas', value: metrics.activeSessionsCount, icon: Smartphone },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1"
                  >
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-xs font-medium">{stat.label}</span>
                      <Icon className="h-3.5 w-3.5" />
                    </div>
                    <p className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {stat.value}
                    </p>
                  </div>
                );
              })}
            </section>

            {/* Section Tabs */}
            <nav className="flex items-center gap-6 overflow-x-auto border-b border-[#E2E8F0] dark:border-slate-800">
              {(
                [
                  { id: 'perfil', label: 'Perfil e Dados Permitidos', icon: UserIcon },
                  {
                    id: 'partilhas',
                    label: `Partilhas e Submissões (${metrics.sharesCount + metrics.submissionsCount})`,
                    icon: Share2,
                  },
                  {
                    id: 'interacoes',
                    label: `Interações (${metrics.savedCount + metrics.reportsCount + metrics.feedbackCount + metrics.partnershipsCount})`,
                    icon: Bookmark,
                  },
                  {
                    id: 'atividade',
                    label: `Histórico (${data.auditLogs.length})`,
                    icon: Activity,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[44px] inline-flex items-center gap-2 pb-2 text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'border-[#123D65] dark:border-[#38BDF8] text-[#123D65] dark:text-[#38BDF8]'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Tab Content */}
            {activeTab === 'perfil' && user && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Informações académicas e profissionais
                  </h4>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Área principal</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.primaryArea || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Especialidade principal</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.specialty || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Nível de ensino</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.educationLevel || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Situação</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.studyStatus || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Instituição</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.institutionName || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Curso</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100">
                        {user.courseName || '—'}
                      </dd>
                    </div>
                  </dl>
                  {user.bio && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Biografia</p>
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {user.bio}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Interesses, notificações e privacidade
                  </h4>
                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Áreas de interesse ({user.areasOfInterest?.length || 0})
                      </p>
                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                        {user.areasOfInterest && user.areasOfInterest.length > 0
                          ? user.areasOfInterest.join(' · ')
                          : 'Nenhuma área adicional selecionada.'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                        Especialidades e ofícios ({user.specialties?.length || 0})
                      </p>
                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                        {user.specialties && user.specialties.length > 0
                          ? user.specialties.join(' · ')
                          : 'Nenhuma especialidade selecionada.'}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <Bell className="h-3.5 w-3.5 text-slate-400" />
                        <span>
                          {metrics.notificationsCount} notificações ({metrics.unreadNotificationsCount} por ler)
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                        <span>{metrics.pushDevicesCount} dispositivos Push ativos</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Idioma: {user.preferredLanguage || 'pt-AO'} · Economia de dados:{' '}
                      {user.dataSaverMode ? 'Ativa' : 'Inativa'} · Qualificações partilhadas:{' '}
                      {user.privacyShareQualifications ? 'Permitido' : 'Privado (oculto)'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Privacidade respeitada: palavras-passe, tokens de sessão, chaves Push e conteúdo
                      de mensagens privadas nunca são expostos neste painel.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'partilhas' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                    <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Publicações submetidas ({data.submissions.length})
                    </h4>
                  </div>
                  {data.submissions.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
                      Este utilizador ainda não submeteu publicações.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.submissions.map((sub) => {
                        const safeUrl = isSafeHttpUrl(sub.officialUrl);
                        return (
                          <div key={sub.id} className="px-5 py-3.5 space-y-1 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-medium text-slate-900 dark:text-white">{sub.title}</p>
                              <span className="shrink-0 text-xs font-medium text-[#2583C5] dark:text-[#38BDF8]">
                                {sub.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {sub.institution} · {sub.category} · {formatDateTimePt(sub.createdAt)}
                            </p>
                            {safeUrl && (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#123D65] dark:text-sky-300 hover:underline"
                              >
                                <span>Abrir ligação submetida</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                    <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Links partilhados com a plataforma ({data.shares.length})
                    </h4>
                  </div>
                  {data.shares.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma partilha externa registada para este utilizador.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.shares.map((sh) => {
                        const safeUrl = isSafeHttpUrl(sh.sharedUrl);
                        return (
                          <div key={sh.id} className="px-5 py-3.5 space-y-1 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-medium text-slate-900 dark:text-white truncate">
                                {sh.sharedTitle || 'Ligação partilhada'}
                              </p>
                              <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                                {sh.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Canal: {sh.sourceChannel} · {formatDateTimePt(sh.createdAt)}
                            </p>
                            {safeUrl && (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-[#123D65] dark:text-sky-300 hover:underline truncate max-w-full"
                              >
                                <span className="truncate">{safeUrl}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'interacoes' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                    <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Publicações guardadas ({data.savedOpportunities.length})
                    </h4>
                  </div>
                  {data.savedOpportunities.length === 0 ? (
                    <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma publicação guardada.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.savedOpportunities.map((item) => (
                        <div key={item.id} className="px-5 py-3 text-sm space-y-0.5">
                          <p className="font-medium text-slate-900 dark:text-white">{item.title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.institution} · {item.category} · {item.scope} · Guardado em{' '}
                            {formatDateTimePt(item.savedAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <div className="space-y-4">
                  <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                      <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Denúncias enviadas ({data.reports.length})
                      </h4>
                    </div>
                    {data.reports.length === 0 ? (
                      <p className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400">
                        Nenhuma denúncia registada.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.reports.map((rep) => (
                          <div key={rep.id} className="px-5 py-3 text-sm space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-medium text-slate-900 dark:text-white truncate">
                                {rep.opportunityTitle}
                              </p>
                              <span className="shrink-0 text-xs text-amber-700 dark:text-amber-300">
                                {rep.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {rep.reason} · {formatDateTimePt(rep.createdAt)}
                            </p>
                            {rep.details && (
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {rep.details}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                      <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <ThumbsDown className="h-4 w-4 text-slate-400" />
                        <span>Preferências e feedback ({data.feedback.length})</span>
                      </h4>
                    </div>
                    {data.feedback.length === 0 ? (
                      <p className="px-5 py-6 text-sm text-slate-500 dark:text-slate-400">
                        Sem feedback negativo ou fontes ocultadas.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.feedback.map((fb) => (
                          <div key={fb.id} className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {fb.feedbackType === 'hide_source'
                                ? `Ocultou fonte: ${fb.sourceLabel || 'Fonte'}`
                                : `Não teve interesse: ${fb.opportunityTitle || 'Publicação'}`}
                            </span>{' '}
                            · {formatDateTimePt(fb.createdAt)}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {data.partnerships.length > 0 && (
                    <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                        <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                          <Handshake className="h-4 w-4 text-slate-400" />
                          <span>Propostas de parceria ({data.partnerships.length})</span>
                        </h4>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.partnerships.map((p) => (
                          <div key={p.id} className="px-5 py-3 text-sm">
                            <p className="font-medium text-slate-900 dark:text-white">
                              {p.organizationName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {p.partnershipType} · {p.status} · {formatDateTimePt(p.createdAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'atividade' && (
              <section className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Registos de atividade ({data.auditLogs.length})
                  </h4>
                </div>
                {data.auditLogs.length === 0 ? (
                  <p className="px-5 py-8 text-sm text-slate-500 dark:text-slate-400">
                    Nenhum registo de atividade encontrado para este utilizador.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.auditLogs.map((log) => (
                      <div key={log.id} className="px-5 py-3 text-sm space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {log.details}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatDateTimePt(log.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {log.action} · Ator: {log.actorEmail}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        ) : null}
      </main>
    </div>
  );
};
