import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Clock,
  Database,
  Download,
  ExternalLink,
  FileText,
  Flag,
  Globe,
  Handshake,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Lock,
  Menu,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AdminUserDetailPanel } from './AdminUserDetailPanel.tsx';
import { SecurityControlCenter } from './SecurityControlCenter.tsx';
import { authFetch } from '../lib/firebase.ts';
import {
  BROAD_TRAINING_AREAS,
  IMPORTANT_INFO_CATEGORIES,
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_EXPERIENCE_LEVELS,
  OPPORTUNITY_MODALITIES,
  OPPORTUNITY_SCOPES,
  SOURCE_PLATFORMS,
  SUBMISSION_STATUSES,
  VERIFICATION_STATES,
  getSpecialtiesForAreas,
  normalizeBroadArea,
} from '../shared/constants.ts';
import { cleanOpportunityTitle, isSafeHttpUrl } from '../shared/sanitize.ts';
import type {
  AdminOverview,
  AnalyzedResult,
  AuditLogItem,
  CategoryConfig,
  LiveSessionItem,
  MediaAsset,
  Opportunity,
  OpportunityReportAdminItem,
  OpportunitySubmissionItem,
  PartnershipProposalItem,
  PushDiagnosticsSummary,
  SourceCollectionRunItem,
  SourceItem,
  SubmissionStatus,
  SystemSetting,
  UserProfile,
} from '../types/riverRadar.ts';

interface AdminPanelViewProps {
  currentUser: UserProfile;
  opportunities: Opportunity[];
  sources: SourceItem[];
  mediaAssets: MediaAsset[];
  categories: CategoryConfig[];
  onRefreshData: () => Promise<void>;
}

type AdminSection =
  | 'overview'
  | 'platform'
  | 'sources'
  | 'communication'
  | 'analytics'
  | 'security'
  | 'settings';

type PlatformSubTab =
  | 'opportunities'
  | 'pipeline'
  | 'submissions'
  | 'partnerships'
  | 'live_sessions'
  | 'reports'
  | 'media'
  | 'categories'
  | 'users';

function getOriginBadge(originType?: string): { label: string; cls: string } {
  if (originType === 'indirect_aggregated') {
    return {
      label: 'Indireta / Agregada',
      cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
    };
  }
  if (originType === 'restricted_platform') {
    return {
      label: 'Plataforma Limitada',
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    };
  }
  return {
    label: 'Direta / Oficial',
    cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
  };
}

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  opportunities,
  sources,
  mediaAssets,
  categories,
  onRefreshData,
}) => {
  const hasSecurityAccess = Boolean(currentUser.role === 'admin' && currentUser.securityAccess);

  const [section, setSection] = useState<AdminSection>('overview');
  const [platformTab, setPlatformTab] = useState<PlatformSubTab>('opportunities');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [adminSearch, setAdminSearch] = useState('');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [securitySummary, setSecuritySummary] = useState<{
    activeSessions: number;
    lockedAccounts: number;
    suspiciousBlocked: number;
    auditEventsCount: number;
  } | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [settingsList, setSettingsList] = useState<SystemSetting[]>([]);
  const [reportsList, setReportsList] = useState<OpportunityReportAdminItem[]>([]);
  const [submissionsList, setSubmissionsList] = useState<OpportunitySubmissionItem[]>([]);
  const [partnershipsList, setPartnershipsList] = useState<PartnershipProposalItem[]>([]);
  const [liveSessionsList, setLiveSessionsList] = useState<LiveSessionItem[]>([]);
  const [submissionNotes, setSubmissionNotes] = useState<Record<number, string>>({});
  const [partnershipNotes, setPartnershipNotes] = useState<Record<number, string>>({});
  const [liveTitle, setLiveTitle] = useState('');
  const [liveSpeaker, setLiveSpeaker] = useState('');
  const [liveInstitution, setLiveInstitution] = useState('');
  const [liveCategory, setLiveCategory] = useState('Palestra');
  const [liveStreamUrl, setLiveStreamUrl] = useState('');
  const [liveScheduledAt, setLiveScheduledAt] = useState('');
  const [liveDescription, setLiveDescription] = useState('');
  const [liveStatusInit, setLiveStatusInit] = useState<'scheduled' | 'live'>('scheduled');
  const [savingLive, setSavingLive] = useState(false);
  const [collectionRuns, setCollectionRuns] = useState<SourceCollectionRunItem[]>([]);
  const [pushDiagnostics, setPushDiagnostics] = useState<PushDiagnosticsSummary | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);

  // Gemini Analyzer + Manual Real Entry
  const [rawText, setRawText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceChannel, setSourceChannel] = useState<string>('Website Oficial');
  const [analyzeItemType, setAnalyzeItemType] = useState<'opportunity' | 'important_info'>(
    'opportunity',
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzedResult | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Direct verified opportunity form
  const [manualItemType, setManualItemType] = useState<'opportunity' | 'important_info'>(
    'opportunity',
  );
  const [manualTitle, setManualTitle] = useState('');
  const [manualInstitution, setManualInstitution] = useState('');
  const [manualCategory, setManualCategory] = useState<string>(OPPORTUNITY_CATEGORIES[0]);
  const [manualArea, setManualArea] = useState<string>(BROAD_TRAINING_AREAS[0]);
  const [manualSpecialties, setManualSpecialties] = useState<string[]>([]);
  const [manualScope, setManualScope] = useState<string>(OPPORTUNITY_SCOPES[0]);
  const [manualLocation, setManualLocation] = useState('Luanda, Angola');
  const [manualModality, setManualModality] = useState<string>(OPPORTUNITY_MODALITIES[0]);
  const [manualExpLevel, setManualExpLevel] = useState<string>(
    OPPORTUNITY_EXPERIENCE_LEVELS[0],
  );
  const [manualDeadline, setManualDeadline] = useState('');
  const [manualSourceUrl, setManualSourceUrl] = useState('');
  const [manualDesc, setManualDesc] = useState('');

  // Full Opportunity Editor Modal state
  const [editingOpp, setEditingOpp] = useState<Opportunity | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editInstitution, setEditInstitution] = useState('');
  const [editItemType, setEditItemType] = useState<'opportunity' | 'important_info'>('opportunity');
  const [editCategory, setEditCategory] = useState<string>(OPPORTUNITY_CATEGORIES[0]);
  const [editArea, setEditArea] = useState<string>(BROAD_TRAINING_AREAS[0]);
  const [editSpecialties, setEditSpecialties] = useState<string[]>([]);
  const [editCustomSpecialties, setEditCustomSpecialties] = useState('');
  const [editScope, setEditScope] = useState<string>(OPPORTUNITY_SCOPES[0]);
  const [editLocation, setEditLocation] = useState('');
  const [editModality, setEditModality] = useState<string>(OPPORTUNITY_MODALITIES[0]);
  const [editExpLevel, setEditExpLevel] = useState<string>(OPPORTUNITY_EXPERIENCE_LEVELS[0]);
  const [editDeadline, setEditDeadline] = useState('');
  const [editSourceUrl, setEditSourceUrl] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<string>(VERIFICATION_STATES[0]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Add source state
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourcePlatform, setNewSourcePlatform] = useState<string>('RSS');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceRegion, setNewSourceRegion] = useState('Angola');
  const [newSourceScore, setNewSourceScore] = useState(95);

  // Media manager state
  const [mediaSlot, setMediaSlot] = useState<'home_hero' | 'opportunity_cover'>('home_hero');
  const [mediaOppId, setMediaOppId] = useState<string>('');
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaOrigin, setMediaOrigin] = useState('');
  const [mediaRights, setMediaRights] = useState('');

  // Category creation state
  const [newCatName, setNewCatName] = useState('');
  const [newCatKind, setNewCatKind] = useState<
    'opportunity_category' | 'acting_area' | 'specialty'
  >('opportunity_category');
  const [newCatParentArea, setNewCatParentArea] = useState<string>(BROAD_TRAINING_AREAS[0]);

  // Push broadcast state
  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushOppId, setPushOppId] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const loadAdminExtras = useCallback(async () => {
    try {
      setErrorMsg(null);
      const [
        ovRes,
        secRes,
        usersRes,
        logsRes,
        setRes,
        repRes,
        subRes,
        partRes,
        liveRes,
        runsRes,
        pushRes,
      ] = await Promise.all([
        authFetch('/api/admin/overview'),
        authFetch('/api/admin/security-summary'),
        authFetch('/api/admin/users'),
        authFetch('/api/admin/audit-logs'),
        authFetch('/api/admin/settings'),
        authFetch('/api/admin/reports'),
        authFetch('/api/admin/submissions'),
        authFetch('/api/admin/partnerships'),
        authFetch('/api/admin/live-sessions'),
        authFetch('/api/admin/collection-runs'),
        authFetch('/api/admin/push-diagnostics'),
      ]);
      if (ovRes.ok) setOverview((await ovRes.json()).overview);
      if (secRes.ok) setSecuritySummary((await secRes.json()).securitySummary);
      if (usersRes.ok) setUsersList((await usersRes.json()).users ?? []);
      if (logsRes.ok) setAuditLogs((await logsRes.json()).logs ?? []);
      if (setRes.ok) setSettingsList((await setRes.json()).settings ?? []);
      if (repRes.ok) setReportsList((await repRes.json()).reports ?? []);
      if (subRes.ok) setSubmissionsList((await subRes.json()).submissions ?? []);
      if (partRes.ok) setPartnershipsList((await partRes.json()).partnerships ?? []);
      if (liveRes.ok) setLiveSessionsList((await liveRes.json()).sessions ?? []);
      if (runsRes.ok) setCollectionRuns((await runsRes.json()).runs ?? []);
      if (pushRes.ok) setPushDiagnostics((await pushRes.json()).diagnostics ?? null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao carregar dados administrativos.',
      );
    }
  }, []);

  useEffect(() => {
    void loadAdminExtras();
  }, [loadAdminExtras]);

  const handleRunCollection = async () => {
    setCollecting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/collect', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha na recolha.');
      const s = data.summary;
      setStatusMsg(
        s.sourcesChecked === 0
          ? 'Nenhuma fonte ativa configurada. Adicione uma fonte RSS ou URL pública oficial primeiro.'
          : `Verificação concluída em ${s.sourcesChecked} fonte(s): ${s.newOpportunitiesAdded} nova(s) oportunidade(s) adicionada(s), ${s.duplicatesSkipped} duplicado(s) ignorado(s).`,
      );
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao executar recolha.');
    } finally {
      setCollecting(false);
    }
  };

  const handleExpireCheck = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/verify-expired', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao verificar prazos.');
      setStatusMsg(
        `${data.expiredCount} oportunidade(s) com prazo ultrapassado marcada(s) como Expirada.`,
      );
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao verificar prazos.');
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnalyzing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setAnalysis(null);
    try {
      const res = await authFetch('/api/admin/analyze', {
        method: 'POST',
        body: JSON.stringify({ rawText, sourceUrl, sourceChannel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao analisar publicação.');
      setAnalysis(data.analysis);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro inesperado na análise.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePublishAnalyzed = async () => {
    if (!analysis) return;
    setPublishing(true);
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/admin/opportunities', {
        method: 'POST',
        body: JSON.stringify({
          itemType: analyzeItemType,
          title: analysis.title,
          description: analysis.description,
          institution: analysis.institution,
          category: analysis.category,
          area: analysis.area ? normalizeBroadArea(analysis.area) : undefined,
          specialties: Array.isArray(analysis.specialties) ? analysis.specialties : [],
          scope: analysis.scope,
          location: analysis.location,
          modality: analysis.modality,
          experienceLevel: analysis.experienceLevel,
          requirements: analysis.requirements,
          benefits: analysis.benefits,
          interests: analysis.interests,
          deadline: analysis.deadline,
          publishedAt: analysis.publishedAt || null,
          verificationStatus: analysis.verificationStatus,
          sourceUrl,
          sourceChannel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao publicar item.');
      setStatusMsg(
        analyzeItemType === 'important_info'
          ? 'Informação importante registada e notificada.'
          : 'Oportunidade real registada, verificada e notificada.',
      );
      setAnalysis(null);
      setRawText('');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao publicar.');
    } finally {
      setPublishing(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/opportunities', {
        method: 'POST',
        body: JSON.stringify({
          itemType: manualItemType,
          title: manualTitle,
          institution: manualInstitution,
          description: manualDesc,
          category: manualCategory,
          area: manualArea,
          specialties: manualSpecialties,
          scope: manualScope,
          location: manualLocation,
          modality: manualModality,
          experienceLevel: manualExpLevel,
          requirements: [],
          benefits: [],
          interests: Array.from(new Set([manualCategory, manualArea, ...manualSpecialties])),
          deadline:
            manualDeadline ||
            (manualItemType === 'important_info' ? 'Informativo' : 'Não especificado'),
          verificationStatus: 'Confirmada',
          sourceUrl: manualSourceUrl,
          sourceChannel: 'Website Oficial',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao registar item.');
      setManualTitle('');
      setManualInstitution('');
      setManualDesc('');
      setManualSourceUrl('');
      setManualDeadline('');
      setManualSpecialties([]);
      setStatusMsg(
        manualItemType === 'important_info'
          ? 'Informação importante oficial registada com sucesso.'
          : 'Oportunidade oficial registada com sucesso.',
      );
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registar.');
    }
  };

  const openEditOppModal = (opp: Opportunity) => {
    setEditingOpp(opp);
    setEditTitle(opp.title);
    setEditInstitution(opp.institution);
    setEditItemType(opp.itemType);
    setEditCategory(opp.category);
    setEditArea(normalizeBroadArea(opp.area || BROAD_TRAINING_AREAS[0]));
    setEditSpecialties(Array.isArray(opp.specialties) ? opp.specialties : []);
    setEditCustomSpecialties('');
    setEditScope(opp.scope);
    setEditLocation(opp.location);
    setEditModality(opp.modality);
    setEditExpLevel(opp.experienceLevel);
    setEditDeadline(opp.deadline);
    setEditSourceUrl(opp.sourceUrl);
    setEditDesc(opp.description);
    setEditStatus(opp.verificationStatus);
  };

  const handleSaveEditOpp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOpp) return;
    setSavingEdit(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const extraSpecs = editCustomSpecialties
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedSpecs = Array.from(new Set([...editSpecialties, ...extraSpecs]));
      const res = await authFetch(`/api/admin/opportunities/${editingOpp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          institution: editInstitution.trim(),
          itemType: editItemType,
          category: editCategory,
          area: editArea,
          specialties: mergedSpecs,
          scope: editScope,
          location: editLocation.trim(),
          modality: editModality,
          experienceLevel: editExpLevel,
          deadline: editDeadline.trim() || 'Não especificado',
          sourceUrl: editSourceUrl.trim(),
          description: editDesc.trim(),
          verificationStatus: editStatus,
          status: editStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao atualizar oportunidade.');
      setEditingOpp(null);
      setStatusMsg('Oportunidade atualizada com sucesso.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar oportunidade.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUpdateReportStatus = async (
    id: number,
    status: OpportunityReportAdminItem['status'],
  ) => {
    try {
      const res = await authFetch(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Erro ao atualizar estado da denúncia.');
      await loadAdminExtras();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar denúncia.');
    }
  };

  const handleModerateSubmission = async (id: number, status: SubmissionStatus) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch(`/api/admin/submissions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          adminNotes: submissionNotes[id] ?? '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao moderar submissão.');
      setStatusMsg(
        status === 'Publicado'
          ? 'Submissão validada e publicada automaticamente no catálogo do River Radar.'
          : `Estado da submissão atualizado para "${status}".`,
      );
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar submissão.');
    }
  };

  const handleModeratePartnership = async (
    id: number,
    status: PartnershipProposalItem['status'],
  ) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch(`/api/admin/partnerships/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          adminNotes: partnershipNotes[id] ?? '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao moderar parceria.');
      setStatusMsg(`Proposta de parceria atualizada para "${status}".`);
      await loadAdminExtras();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar parceria.');
    }
  };

  const handleUpdateOppVerification = async (id: number, verificationStatus: string) => {
    try {
      const res = await authFetch(`/api/admin/opportunities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus, status: verificationStatus }),
      });
      if (!res.ok) throw new Error('Erro ao atualizar estado.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar.');
    }
  };

  const handleDeleteOpp = async (id: number) => {
    try {
      const res = await authFetch(`/api/admin/opportunities/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erro ao remover.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover.');
    }
  };

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceName.trim() || !newSourceUrl.trim()) return;
    try {
      const res = await authFetch('/api/admin/sources', {
        method: 'POST',
        body: JSON.stringify({
          name: newSourceName,
          platform: newSourcePlatform,
          url: newSourceUrl,
          regionFocus: newSourceRegion,
          credibilityScore: Number(newSourceScore),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao adicionar fonte.');
      setNewSourceName('');
      setNewSourceUrl('');
      setStatusMsg('Fonte adicionada e classificada.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao adicionar fonte.');
    }
  };

  const handleToggleSourceStatus = async (src: SourceItem) => {
    if (src.supportsAutoCollection === false) return;
    const nextStatus = src.status === 'active' ? 'paused' : 'active';
    try {
      const res = await authFetch(`/api/admin/sources/${src.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Erro ao atualizar fonte.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar fonte.');
    }
  };

  const handleUploadFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Apenas imagens PNG, JPG ou WEBP são permitidas por segurança.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('A imagem deve ter tamanho máximo de 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMediaUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/media', {
        method: 'POST',
        body: JSON.stringify({
          slot: mediaSlot,
          opportunityId: mediaSlot === 'opportunity_cover' && mediaOppId ? Number(mediaOppId) : null,
          title: mediaTitle,
          imageUrl: mediaUrl,
          sourceOrigin: mediaOrigin,
          usageRights: mediaRights,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao guardar imagem.');
      setMediaTitle('');
      setMediaUrl('');
      setMediaOrigin('');
      setMediaRights('');
      setStatusMsg('Imagem oficial registada com origem e direitos documentados.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar imagem.');
    }
  };

  const handleDeleteMedia = async (id: number) => {
    try {
      const res = await authFetch(`/api/admin/media/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erro ao remover imagem.');
      setStatusMsg('Imagem removida.');
      await Promise.all([onRefreshData(), loadAdminExtras()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover imagem.');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await authFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: newCatName.trim(),
          kind: newCatKind,
          parentArea: newCatKind === 'specialty' ? newCatParentArea : null,
        }),
      });
      if (!res.ok) throw new Error('Erro ao adicionar categoria.');
      setNewCatName('');
      await onRefreshData();
      setStatusMsg('Configuração taxonómica adicionada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar categoria.');
    }
  };

  const handleToggleCategory = async (cat: CategoryConfig) => {
    try {
      await authFetch(`/api/admin/categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !cat.isActive }),
      });
      await onRefreshData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar categoria.');
    }
  };

  const handleToggleUserRole = async (u: UserProfile) => {
    const nextRole = u.role === 'admin' ? 'student' : 'admin';
    try {
      const res = await authFetch(`/api/admin/users/${u.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao alterar função.');
      await loadAdminExtras();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao alterar função.');
    }
  };

  const handleToggleSecurityAccess = async (u: UserProfile) => {
    const nextAccess = !u.securityAccess;
    try {
      const res = await authFetch(`/api/admin/users/${u.id}/security-access`, {
        method: 'PATCH',
        body: JSON.stringify({ securityAccess: nextAccess }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao alterar acesso de segurança.');
      setStatusMsg(
        `Autorização à área SEGURANÇA ${nextAccess ? 'concedida a' : 'revogada de'} ${u.email}.`,
      );
      await loadAdminExtras();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar acesso de segurança.');
    }
  };

  const handleUpdateSetting = async (key: string, value: string) => {
    try {
      const res = await authFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ key, value }),
      });
      if (!res.ok) throw new Error('Erro ao guardar configuração.');
      await loadAdminExtras();
      setStatusMsg('Configuração geral atualizada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar configuração.');
    }
  };

  const handleSendBroadcastPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pushTitle.trim() || !pushBody.trim()) return;
    setSendingBroadcast(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/push/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          title: pushTitle.trim(),
          body: pushBody.trim(),
          opportunityId: pushOppId ? Number(pushOppId) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Falha ao enviar aviso Push.');
      setStatusMsg(
        data.total === 0
          ? 'Sem subscrições Push ativas neste momento para entregar o aviso.'
          : `Envio Push concluído: ${data.sent} entregue(s), ${data.failed} falha(s), ${data.expiredRemoved} expirada(s) removida(s).`,
      );
      setPushTitle('');
      setPushBody('');
      setPushOppId('');
      await loadAdminExtras();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar envio Push.');
    } finally {
      setSendingBroadcast(false);
    }
  };

  const q = adminSearch.trim().toLowerCase();

  const filteredOpportunities = useMemo(() => {
    if (!q) return opportunities;
    return opportunities.filter((o) =>
      `${o.title} ${o.institution} ${o.category} ${o.scope} ${o.verificationStatus}`
        .toLowerCase()
        .includes(q),
    );
  }, [opportunities, q]);

  const filteredSources = useMemo(() => {
    if (!q) return sources;
    return sources.filter((s) =>
      `${s.name} ${s.platform} ${s.regionFocus} ${s.url} ${s.lastError ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [sources, q]);

  const filteredRuns = useMemo(() => {
    if (!q) return collectionRuns;
    return collectionRuns.filter((r) =>
      `${r.sourceName} ${r.status} ${r.errorMessage}`.toLowerCase().includes(q),
    );
  }, [collectionRuns, q]);

  const filteredUsers = useMemo(() => {
    if (!q) return usersList;
    return usersList.filter((u) =>
      `${u.fullName} ${u.email} ${u.province} ${u.primaryArea}`.toLowerCase().includes(q),
    );
  }, [usersList, q]);

  const filteredAudits = useMemo(() => {
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      `${l.action} ${l.actorEmail} ${l.details} ${l.targetType}`.toLowerCase().includes(q),
    );
  }, [auditLogs, q]);

  const analyticsStats = useMemo(() => {
    const total = Math.max(opportunities.length, 1);
    const byScope = OPPORTUNITY_SCOPES.map((sc) => {
      const countVal = opportunities.filter((o) => o.scope === sc).length;
      return { name: sc, count: countVal, pct: Math.round((countVal / total) * 100) };
    });
    const byStatus = VERIFICATION_STATES.map((st) => {
      const countVal = opportunities.filter((o) => o.verificationStatus === st).length;
      return { name: st, count: countVal, pct: Math.round((countVal / total) * 100) };
    });
    const categoryCounts = new Map<string, number>();
    for (const o of opportunities) {
      categoryCounts.set(o.category, (categoryCounts.get(o.category) ?? 0) + 1);
    }
    const topCategories = Array.from(categoryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const topSources = [...sources]
      .sort((a, b) => b.itemsCollected - a.itemsCollected)
      .slice(0, 6);
    const directSourcesCount = sources.filter(
      (s) => !s.originType || s.originType === 'official_direct',
    ).length;
    const indirectSourcesCount = sources.filter(
      (s) => s.originType === 'indirect_aggregated',
    ).length;
    const restrictedSourcesCount = sources.filter(
      (s) => s.originType === 'restricted_platform' || s.supportsAutoCollection === false,
    ).length;

    return {
      byScope,
      byStatus,
      topCategories,
      topSources,
      directSourcesCount,
      indirectSourcesCount,
      restrictedSourcesCount,
    };
  }, [opportunities, sources]);

  const navSections = useMemo(
    () => [
      {
        id: 'overview' as AdminSection,
        label: 'Visão geral',
        desc: 'Resumo operacional em tempo real',
        icon: LayoutDashboard,
      },
      {
        id: 'platform' as AdminSection,
        label: 'Gestão da plataforma',
        desc: 'Oportunidades, denúncias, utilizadores e média',
        icon: Layers,
      },
      {
        id: 'sources' as AdminSection,
        label: 'Fontes e monitorização',
        desc: 'Portais oficiais, APIs, RSS e execuções',
        icon: Radio,
      },
      {
        id: 'communication' as AdminSection,
        label: 'Comunicação',
        desc: 'Web Push, avisos e histórico de entregas',
        icon: BellRing,
      },
      {
        id: 'analytics' as AdminSection,
        label: 'Estatísticas e relatórios',
        desc: 'Métricas por região, categoria e origem',
        icon: BarChart3,
      },
      {
        id: 'security' as AdminSection,
        label: 'Segurança e controlo',
        desc: 'Sessões, auditoria e Centro Técnico',
        icon: Lock,
      },
      {
        id: 'settings' as AdminSection,
        label: 'Configurações',
        desc: 'Parâmetros de sincronização e regras',
        icon: Settings,
      },
    ],
    [],
  );

  const matchingNavSections = useMemo(() => {
    if (!q) return navSections;
    return navSections.filter((s) => `${s.label} ${s.desc}`.toLowerCase().includes(q));
  }, [navSections, q]);

  const activeNavObj = navSections.find((n) => n.id === section) ?? navSections[0];

  const fieldCls =
    'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500';
  const cardCls =
    'rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900';

  const selectSection = (next: AdminSection) => {
    setSection(next);
    setMobileNavOpen(false);
  };

  return (
    <section className="space-y-6">
      {/* Top Control Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0066FF] dark:text-[#38BDF8]">
            Centro Administrativo River Radar
          </p>
          <h2 className="mt-0.5 font-display text-2xl font-bold text-slate-900 dark:text-white">
            Painel de Controlo e Governação
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Organização modular para operações reais, fontes monitorizadas, Web Push e segurança técnica.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={collecting}
            onClick={handleRunCollection}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${collecting ? 'animate-spin' : ''}`} />
            <span>{collecting ? 'A recolher fontes...' : 'Executar recolha agora'}</span>
          </button>
          <button
            type="button"
            onClick={handleExpireCheck}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Verificar expiradas</span>
          </button>
        </div>
      </div>

      {/* Internal Search Bar + Mobile Section Selector */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={adminSearch}
            onChange={(e) => setAdminSearch(e.target.value)}
            placeholder="Pesquisar secções, oportunidades, fontes, utilizadores ou registos..."
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-10 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#0066FF] dark:focus:border-[#38BDF8] focus:outline-none"
          />
          {adminSearch && (
            <button
              type="button"
              onClick={() => setAdminSearch('')}
              aria-label="Limpar pesquisa administrativa"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileNavOpen((v) => !v)}
          className="lg:hidden min-h-[44px] inline-flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Menu className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
            <span>Secção: {activeNavObj.label}</span>
          </span>
          <ChevronRight
            className={`h-4 w-4 transition-transform ${mobileNavOpen ? 'rotate-90' : ''}`}
          />
        </button>
      </div>

      {/* Quick jump results when searching */}
      {q && matchingNavSections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Secções correspondentes:</span>
          {matchingNavSections.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectSection(item.id)}
              className="rounded-lg border border-blue-200 dark:border-sky-800 bg-blue-50 dark:bg-sky-950/50 px-2.5 py-1 font-medium text-[#0066FF] dark:text-[#38BDF8] cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-xs underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* Meta Accounts Center-inspired Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation Sidebar */}
        <aside
          className={`lg:col-span-3 lg:sticky lg:top-20 space-y-2 ${
            mobileNavOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className={`${cardCls} p-2.5 space-y-1`}>
            {navSections.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-start gap-3 rounded-xl px-3.5 py-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-50 dark:bg-sky-950/60 text-[#0066FF] dark:text-[#38BDF8]'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      active ? 'text-[#0066FF] dark:text-[#38BDF8]' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{item.label}</span>
                      {item.id === 'platform' && (overview?.pendingReports ?? 0) > 0 && (
                        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                          {overview?.pendingReports}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content Panel (Only Active Domain Rendered) */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          {/* 1. VISÃO GERAL */}
          {section === 'overview' && (
            <div className="space-y-6">
              {overview && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Oportunidades / Info</p>
                    <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {overview.totalOpportunities} / {overview.importantInfoCount ?? 0}
                    </p>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {overview.confirmedOpportunities} confirmadas
                    </p>
                  </div>

                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Pendentes / Denúncias</p>
                    <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {overview.pendingOpportunities} / {overview.pendingReports ?? 0}
                    </p>
                    <p className="text-xs text-amber-700 dark:text-amber-400 tabular-nums">
                      {overview.suspiciousOrExpired} sinalizadas/expiradas
                    </p>
                  </div>

                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Fontes ativas</p>
                    <p className="mt-1 font-display text-2xl font-bold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                      {overview.activeSources} / {overview.totalSources}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {analyticsStats.restrictedSourcesCount} plataforma(s) limitada(s)
                    </p>
                  </div>

                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Subscrições Web Push</p>
                    <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {pushDiagnostics?.activeSubscriptionsCount ?? 0}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pushDiagnostics?.vapidConfigured ? 'Chaves VAPID ativas' : 'VAPID por configurar'}
                    </p>
                  </div>

                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Utilizadores registados</p>
                    <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {overview.totalUsers}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {overview.totalAuditLogs} registos de auditoria
                    </p>
                  </div>

                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Prioridade Angola</p>
                    <p className="mt-1 font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {analyticsStats.byScope.find((s) => s.name === 'Angola')?.count ?? 0}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {analyticsStats.byScope.find((s) => s.name === 'Angola')?.pct ?? 0}% do catálogo
                    </p>
                  </div>
                </div>
              )}

              {/* Quick Actions & Latest Runs */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className={`${cardCls} p-5 space-y-4`}>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Acesso Rápido por Domínio
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      {
                        label: 'Moderar Oportunidades',
                        sec: 'platform' as AdminSection,
                        sub: 'opportunities' as PlatformSubTab,
                      },
                      {
                        label: 'Extrair Publicação (IA)',
                        sec: 'platform' as AdminSection,
                        sub: 'pipeline' as PlatformSubTab,
                      },
                      {
                        label: 'Monitorizar Fontes & Erros',
                        sec: 'sources' as AdminSection,
                      },
                      {
                        label: 'Enviar Aviso Web Push',
                        sec: 'communication' as AdminSection,
                      },
                      {
                        label: 'Relatórios Geográficos',
                        sec: 'analytics' as AdminSection,
                      },
                      {
                        label: 'Segurança & Auditoria',
                        sec: 'security' as AdminSection,
                      },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => {
                          setSection(btn.sec);
                          if (btn.sub) setPlatformTab(btn.sub);
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-3 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <span>{btn.label}</span>
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`${cardCls} p-5 space-y-3`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Últimas Recolhas Automáticas
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSection('sources')}
                      className="text-xs font-medium text-[#0066FF] dark:text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      Ver histórico
                    </button>
                  </div>
                  {collectionRuns.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                      Execute uma recolha para acompanhar o histórico em tempo real.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {collectionRuns.slice(0, 5).map((run) => (
                        <div key={run.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {run.sourceName}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                              +{run.itemsAdded} nova(s) · {run.duplicatesSkipped} dup. · {run.durationMs}ms
                            </p>
                          </div>
                          <span
                            className={`font-semibold shrink-0 ${
                              run.status === 'success'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : run.status === 'error'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {run.status === 'success'
                              ? 'OK'
                              : run.status === 'error'
                                ? 'Erro'
                                : 'Ignorada'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. GESTÃO DA PLATAFORMA */}
          {section === 'platform' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 dark:border dark:border-slate-800 p-1">
                {[
                  { id: 'opportunities', label: `Oportunidades (${filteredOpportunities.length})` },
                  { id: 'pipeline', label: 'Extração IA & Registo' },
                  { id: 'submissions', label: `Submissões (${submissionsList.length})` },
                  { id: 'partnerships', label: `Parcerias (${partnershipsList.length})` },
                  { id: 'live_sessions', label: `Palestras ao Vivo (${liveSessionsList.length})` },
                  {
                    id: 'reports',
                    label:
                      (overview?.pendingReports ?? 0) > 0
                        ? `Denúncias (${overview?.pendingReports})`
                        : 'Denúncias',
                  },
                  { id: 'media', label: 'Imagens & Direitos' },
                  { id: 'categories', label: 'Categorias & Áreas' },
                  { id: 'users', label: `Utilizadores (${filteredUsers.length})` },
                ].map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setPlatformTab(sub.id as PlatformSubTab)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      platformTab === sub.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {platformTab === 'opportunities' && (
                <div className={`${cardCls} overflow-x-auto`}>
                  {filteredOpportunities.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma oportunidade encontrada para o filtro atual.
                    </p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="py-3 px-4">Oportunidade</th>
                          <th className="py-3 px-4">Área & Categoria</th>
                          <th className="py-3 px-4">Estado de validade</th>
                          <th className="py-3 px-4 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredOpportunities.map((opp) => (
                          <tr key={opp.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                            <td className="py-3.5 px-4 max-w-xs">
                              <p className="font-medium text-slate-900 dark:text-white truncate">
                                {cleanOpportunityTitle(opp.title) || opp.title}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {opp.institution} · Prazo: {opp.deadline}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                              <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {opp.area || normalizeBroadArea(opp.category)}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400 truncate">
                                {opp.category} · {opp.scope}
                                {opp.specialties && opp.specialties.length > 0
                                  ? ` · ${opp.specialties.slice(0, 2).join(', ')}`
                                  : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-4">
                              <select
                                value={opp.verificationStatus}
                                onChange={(e) =>
                                  handleUpdateOppVerification(opp.id, e.target.value)
                                }
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                              >
                                {VERIFICATION_STATES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditOppModal(opp)}
                                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-[#123D65] dark:hover:text-[#38BDF8] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  aria-label={`Editar ${opp.title}`}
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOpp(opp.id)}
                                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                  aria-label={`Remover ${opp.title}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {platformTab === 'pipeline' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={handleAnalyze}
                      className={`lg:col-span-6 ${cardCls} p-6 space-y-4`}
                    >
                      <div>
                        <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                          Extração e Verificação de Publicação Real
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Cole texto real recolhido de uma página oficial ou rede social. O motor extrai apenas factos presentes no texto e verifica duplicados.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          value={sourceChannel}
                          onChange={(e) => setSourceChannel(e.target.value)}
                          className={fieldCls}
                        >
                          {SOURCE_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        <input
                          type="url"
                          value={sourceUrl}
                          onChange={(e) => setSourceUrl(e.target.value)}
                          placeholder="https://fonte-oficial..."
                          required
                          className={fieldCls}
                        />
                      </div>
                      <textarea
                        rows={6}
                        value={rawText}
                        onChange={(e) => setRawText(e.target.value)}
                        placeholder="Cole aqui o comunicado oficial completo..."
                        required
                        className={`w-full p-3.5 ${fieldCls}`}
                      />
                      <button
                        type="submit"
                        disabled={analyzing}
                        className="w-full rounded-xl bg-[#0066FF] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                      >
                        {analyzing ? 'A analisar fonte...' : 'Classificar e verificar duplicados'}
                      </button>
                    </form>

                    <div className={`lg:col-span-6 ${cardCls} p-6`}>
                      {!analysis ? (
                        <div className="h-full flex flex-col items-center justify-center text-center py-10 text-slate-500 dark:text-slate-400">
                          <Database className="h-8 w-8 text-slate-300 dark:text-slate-600" />
                          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                            Pronto para verificar publicação real
                          </p>
                          <p className="mt-1 text-xs max-w-sm">
                            Nenhum campo é inventado. Informações ausentes ficam assinaladas como não especificadas.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div>
                            <p className="text-xs font-medium text-[#0066FF] dark:text-[#38BDF8]">
                              {analysis.category} · {analysis.scope} · {analysis.modality}
                            </p>
                            <h4 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                              {analysis.title}
                            </h4>
                            <p className="text-sm text-slate-700 dark:text-slate-300">
                              {analysis.institution} · {analysis.location}
                            </p>
                          </div>

                          {analysis.isDuplicate && (
                            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                              <span>
                                <strong>Duplicado detetado:</strong> {analysis.duplicateReason}
                              </span>
                            </div>
                          )}

                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-800 dark:text-slate-200 flex items-start gap-2">
                            <Shield className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                            <span>
                              <strong>{analysis.verificationStatus}:</strong>{' '}
                              {analysis.credibilityRationale}
                            </span>
                          </div>

                          <p className="text-xs text-slate-600 dark:text-slate-300">{analysis.description}</p>

                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                              Classificação na plataforma
                            </label>
                            <select
                              value={analyzeItemType}
                              onChange={(e) =>
                                setAnalyzeItemType(e.target.value as 'opportunity' | 'important_info')
                              }
                              className={`w-full ${fieldCls}`}
                            >
                              <option value="opportunity">Oportunidade (bolsa, estágio, formação...)</option>
                              <option value="important_info">Informação Importante (tecnologia, ciência)</option>
                            </select>
                          </div>

                          <button
                            type="button"
                            disabled={publishing || analysis.isDuplicate}
                            onClick={handlePublishAnalyzed}
                            className="w-full rounded-xl bg-[#0066FF] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                          >
                            {publishing
                              ? 'A publicar...'
                              : analysis.isDuplicate
                                ? 'Bloqueada (publicação duplicada)'
                                : 'Guardar e publicar'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <form
                    onSubmit={handleCreateManual}
                    className={`${cardCls} p-6 space-y-4`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Registo Direto de Publicação Oficial
                      </h3>
                      <select
                        value={manualItemType}
                        onChange={(e) => {
                          const nextType = e.target.value as 'opportunity' | 'important_info';
                          setManualItemType(nextType);
                          setManualCategory(
                            nextType === 'important_info'
                              ? IMPORTANT_INFO_CATEGORIES[0]
                              : OPPORTUNITY_CATEGORIES[0],
                          );
                        }}
                        className={fieldCls}
                      >
                        <option value="opportunity">Oportunidade</option>
                        <option value="important_info">Informação Importante</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={manualTitle}
                        onChange={(e) => setManualTitle(e.target.value)}
                        placeholder="Título oficial"
                        required
                        className={fieldCls}
                      />
                      <input
                        type="text"
                        value={manualInstitution}
                        onChange={(e) => setManualInstitution(e.target.value)}
                        placeholder="Instituição responsável"
                        required
                        className={fieldCls}
                      />
                      <input
                        type="url"
                        value={manualSourceUrl}
                        onChange={(e) => setManualSourceUrl(e.target.value)}
                        placeholder="Ligação oficial (https://...)"
                        required
                        className={fieldCls}
                      />
                      <select
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value)}
                        className={fieldCls}
                      >
                        {(manualItemType === 'important_info'
                          ? IMPORTANT_INFO_CATEGORIES
                          : OPPORTUNITY_CATEGORIES
                        ).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualScope}
                        onChange={(e) => setManualScope(e.target.value)}
                        className={fieldCls}
                      >
                        {OPPORTUNITY_SCOPES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualModality}
                        onChange={(e) => setManualModality(e.target.value)}
                        className={fieldCls}
                      >
                        {OPPORTUNITY_MODALITIES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={manualLocation}
                        onChange={(e) => setManualLocation(e.target.value)}
                        placeholder="Localização (ex.: Luanda, Angola)"
                        required
                        className={fieldCls}
                      />
                      <select
                        value={manualExpLevel}
                        onChange={(e) => setManualExpLevel(e.target.value)}
                        className={fieldCls}
                      >
                        {OPPORTUNITY_EXPERIENCE_LEVELS.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={manualDeadline}
                        onChange={(e) => setManualDeadline(e.target.value)}
                        className={fieldCls}
                      />
                      <select
                        value={manualArea}
                        onChange={(e) => {
                          setManualArea(e.target.value);
                          setManualSpecialties([]);
                        }}
                        className={`sm:col-span-2 ${fieldCls}`}
                      >
                        {BROAD_TRAINING_AREAS.map((area) => (
                          <option key={area} value={area}>
                            {area}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                        Especialidades associadas a esta área
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(
                          new Set([
                            ...getSpecialtiesForAreas([manualArea]),
                            ...categories
                              .filter(
                                (c) =>
                                  c.kind === 'specialty' &&
                                  c.isActive &&
                                  (!c.parentArea || c.parentArea === manualArea),
                              )
                              .map((c) => c.name),
                          ]),
                        ).map((spec) => {
                          const selected = manualSpecialties.includes(spec);
                          return (
                            <button
                              key={spec}
                              type="button"
                              onClick={() =>
                                setManualSpecialties((prev) =>
                                  selected ? prev.filter((s) => s !== spec) : [...prev, spec],
                                )
                              }
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                selected
                                  ? 'border-[#123D65] bg-[#123D65] text-white'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {spec}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      value={manualDesc}
                      onChange={(e) => setManualDesc(e.target.value)}
                      placeholder="Descrição fiel à página oficial..."
                      required
                      className={`w-full p-3 ${fieldCls}`}
                    />
                    <button
                      type="submit"
                      className="rounded-xl bg-slate-900 dark:bg-[#0066FF] px-5 py-2.5 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer"
                    >
                      Registar oportunidade confirmada
                    </button>
                  </form>
                </div>
              )}

              {platformTab === 'reports' && (
                <div className={`${cardCls} overflow-x-auto`}>
                  {reportsList.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma denúncia submetida pelos utilizadores até ao momento.
                    </p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="py-3 px-4">Publicação Denunciada</th>
                          <th className="py-3 px-4">Motivo & Detalhes</th>
                          <th className="py-3 px-4">Estado da Denúncia</th>
                          <th className="py-3 px-4 text-right">Ação rápida</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {reportsList.map((rep) => (
                          <tr key={rep.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                            <td className="py-3.5 px-4 max-w-xs">
                              <p className="font-medium text-slate-900 dark:text-white truncate">
                                {rep.opportunityTitle}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {rep.opportunityInstitution} · Por {rep.reporterEmail}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 max-w-sm text-xs text-slate-700 dark:text-slate-300">
                              <p className="font-semibold text-red-700 dark:text-red-400 flex items-center gap-1">
                                <Flag className="h-3 w-3 shrink-0" />
                                {rep.reason}
                              </p>
                              {rep.details && <p className="mt-0.5 text-slate-500 dark:text-slate-400">{rep.details}</p>}
                            </td>
                            <td className="py-3.5 px-4">
                              <select
                                value={rep.status}
                                onChange={(e) =>
                                  handleUpdateReportStatus(
                                    rep.id,
                                    e.target.value as OpportunityReportAdminItem['status'],
                                  )
                                }
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200"
                              >
                                <option value="Pendente">Pendente</option>
                                <option value="Em análise">Em análise</option>
                                <option value="Resolvida">Resolvida</option>
                                <option value="Rejeitada">Rejeitada</option>
                              </select>
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={async () => {
                                  await handleUpdateOppVerification(
                                    rep.opportunityId,
                                    'Suspeita ou rejeitada',
                                  );
                                  await handleUpdateReportStatus(rep.id, 'Resolvida');
                                }}
                                className="rounded-lg border border-red-200 dark:border-red-800 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                Sinalizar publicação
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {platformTab === 'submissions' && (
                <div className={`${cardCls} divide-y divide-slate-100 dark:divide-slate-800`}>
                  <div className="px-5 py-4 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Submissões da Comunidade ({submissionsList.length})
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Ao marcar uma submissão como "Publicado", o sistema cria e publica automaticamente o cartão no catálogo oficial.
                      </p>
                    </div>
                  </div>
                  {submissionsList.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma submissão comunitária recebida até ao momento.
                    </p>
                  ) : (
                    submissionsList.map((sub) => {
                      const safeLink = isSafeHttpUrl(sub.officialUrl);
                      const noteVal = submissionNotes[sub.id] ?? sub.adminNotes ?? '';
                      return (
                        <div key={sub.id} className="p-5 space-y-3 text-xs">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-blue-50 dark:bg-sky-950/60 px-2 py-0.5 font-semibold text-[#123D65] dark:text-[#38BDF8]">
                                  {sub.itemType === 'important_info' ? 'News' : sub.category}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  {sub.scope} · {sub.modality} · {sub.location}
                                </span>
                                {sub.publishedOpportunityId && (
                                  <span className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                    Publicada (#{sub.publishedOpportunityId})
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                {sub.title}
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {sub.institution} · Enviado por {sub.submitterName || 'Utilizador'} ({sub.submitterEmail || 'conta'}) · Prazo: {sub.deadline}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400 line-clamp-2">
                                {sub.description}
                              </p>
                            </div>

                            {sub.imageUrl && (
                              <img
                                src={sub.imageUrl}
                                alt={sub.title}
                                className="h-16 w-24 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {safeLink && (
                              <a
                                href={safeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-[#123D65] dark:text-[#38BDF8] hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>Verificar link</span>
                              </a>
                            )}
                            {sub.supportDocumentName && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await authFetch(`/api/submissions/${sub.id}/document`);
                                  if (!res.ok) return;
                                  const blob = await res.blob();
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = sub.supportDocumentName || 'comprovativo';
                                  document.body.appendChild(a);
                                  a.click();
                                  a.remove();
                                  URL.revokeObjectURL(url);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>{sub.supportDocumentName}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2 sm:items-center pt-1">
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) =>
                                setSubmissionNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))
                              }
                              placeholder="Nota administrativa ou motivo de ajuste..."
                              className={`flex-1 ${fieldCls}`}
                            />
                            <select
                              value={sub.status}
                              onChange={(e) =>
                                handleModerateSubmission(sub.id, e.target.value as SubmissionStatus)
                              }
                              className={fieldCls}
                            >
                              {SUBMISSION_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                            {sub.status !== 'Publicado' && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleModerateSubmission(sub.id, 'Precisa de ajuste')}
                                  className="rounded-xl bg-amber-500/15 px-3 py-2 font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 whitespace-nowrap cursor-pointer"
                                >
                                  Pedir ajuste
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleModerateSubmission(sub.id, 'Recusado')}
                                  className="rounded-xl bg-red-500/15 px-3 py-2 font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/25 whitespace-nowrap cursor-pointer"
                                >
                                  Recusar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleModerateSubmission(sub.id, 'Publicado')}
                                  className="rounded-xl bg-[#123D65] px-3.5 py-2 font-semibold text-white hover:bg-[#0E3152] whitespace-nowrap cursor-pointer"
                                >
                                  Validar e Publicar
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {platformTab === 'live_sessions' && (
                <div className="space-y-5">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!liveTitle.trim() || !liveSpeaker.trim()) return;
                      setSavingLive(true);
                      setErrorMsg(null);
                      setStatusMsg(null);
                      try {
                        const res = await authFetch('/api/admin/live-sessions', {
                          method: 'POST',
                          body: JSON.stringify({
                            title: liveTitle.trim(),
                            speaker: liveSpeaker.trim(),
                            institution: liveInstitution.trim() || 'River Radar',
                            area: liveCategory,
                            streamUrl: liveStreamUrl.trim() || '',
                            scheduledAt: liveScheduledAt
                              ? new Date(liveScheduledAt).toISOString()
                              : new Date().toISOString(),
                            description: liveDescription.trim(),
                            status: liveStatusInit,
                          }),
                        });
                        const data = await res.json();
                        if (!res.ok) {
                          setErrorMsg(data.error || 'Erro ao criar palestra ao vivo.');
                          return;
                        }
                        setStatusMsg('Palestra ao vivo criada com sucesso.');
                        setLiveTitle('');
                        setLiveSpeaker('');
                        setLiveInstitution('');
                        setLiveStreamUrl('');
                        setLiveScheduledAt('');
                        setLiveDescription('');
                        await loadAdminExtras();
                      } finally {
                        setSavingLive(false);
                      }
                    }}
                    className={`${cardCls} p-5 space-y-4 text-xs`}
                  >
                    <div className="flex items-center gap-2">
                      <Radio className="h-4 w-4 text-[#2583C5]" />
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Criar palestra ou atividade ao vivo
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={liveTitle}
                        onChange={(e) => setLiveTitle(e.target.value)}
                        placeholder="Título da palestra *"
                        className={fieldCls}
                      />
                      <input
                        type="text"
                        required
                        value={liveSpeaker}
                        onChange={(e) => setLiveSpeaker(e.target.value)}
                        placeholder="Orador / Formador *"
                        className={fieldCls}
                      />
                      <input
                        type="text"
                        value={liveInstitution}
                        onChange={(e) => setLiveInstitution(e.target.value)}
                        placeholder="Instituição / Entidade"
                        className={fieldCls}
                      />
                      <input
                        type="url"
                        value={liveStreamUrl}
                        onChange={(e) => setLiveStreamUrl(e.target.value)}
                        placeholder="URL da transmissão (YouTube, Vimeo, MP4...)"
                        className={fieldCls}
                      />
                      <input
                        type="datetime-local"
                        value={liveScheduledAt}
                        onChange={(e) => setLiveScheduledAt(e.target.value)}
                        className={fieldCls}
                      />
                      <select
                        value={liveCategory}
                        onChange={(e) => setLiveCategory(e.target.value)}
                        className={fieldCls}
                      >
                        <option value="Palestra">Palestra</option>
                        <option value="Workshop">Workshop</option>
                        <option value="Sessão Q&A">Sessão Q&A</option>
                        <option value="Apresentação de Bolsa">Apresentação de Bolsa</option>
                      </select>
                      <select
                        value={liveStatusInit}
                        onChange={(e) =>
                          setLiveStatusInit(e.target.value as 'scheduled' | 'live')
                        }
                        className={fieldCls}
                      >
                        <option value="scheduled">Agendada</option>
                        <option value="live">Iniciar em direto imediatamente</option>
                      </select>
                      <textarea
                        rows={2}
                        value={liveDescription}
                        onChange={(e) => setLiveDescription(e.target.value)}
                        placeholder="Descrição curta da sessão..."
                        className={`sm:col-span-2 ${fieldCls}`}
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingLive}
                        className="rounded-xl bg-[#123D65] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0E3152] disabled:opacity-60 cursor-pointer"
                      >
                        {savingLive ? 'A guardar...' : 'Criar sessão'}
                      </button>
                    </div>
                  </form>

                  <div className={`${cardCls} divide-y divide-slate-100 dark:divide-slate-800`}>
                    <div className="px-5 py-4">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Sessões registadas ({liveSessionsList.length})
                      </h3>
                    </div>
                    {liveSessionsList.length === 0 ? (
                      <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        Nenhuma palestra criada ainda.
                      </p>
                    ) : (
                      liveSessionsList.map((s) => (
                        <div
                          key={s.id}
                          className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-1">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white">
                              {s.title}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400">
                              {s.speaker} · {s.institution} · Estado: {s.status}
                              {s.scheduledAt
                                ? ` · ${new Date(s.scheduledAt).toLocaleString('pt-PT')}`
                                : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {s.status !== 'live' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await authFetch(`/api/admin/live-sessions/${s.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'live' }),
                                  });
                                  if (res.ok) {
                                    setStatusMsg('Sessão iniciada em direto.');
                                    await loadAdminExtras();
                                  }
                                }}
                                className="rounded-xl bg-red-600 px-3 py-1.5 font-semibold text-white cursor-pointer"
                              >
                                Iniciar em direto
                              </button>
                            )}
                            {s.status !== 'scheduled' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await authFetch(`/api/admin/live-sessions/${s.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'scheduled' }),
                                  });
                                  if (res.ok) {
                                    setStatusMsg('Sessão marcada como agendada.');
                                    await loadAdminExtras();
                                  }
                                }}
                                className="rounded-xl bg-sky-500/15 px-3 py-1.5 font-semibold text-[#123D65] dark:text-sky-300 cursor-pointer"
                              >
                                Agendar
                              </button>
                            )}
                            {s.status !== 'ended' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await authFetch(`/api/admin/live-sessions/${s.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'ended' }),
                                  });
                                  if (res.ok) {
                                    setStatusMsg('Sessão encerrada.');
                                    await loadAdminExtras();
                                  }
                                }}
                                className="rounded-xl bg-slate-200 dark:bg-slate-700 px-3 py-1.5 font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                              >
                                Encerrar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await authFetch(`/api/admin/live-sessions/${s.id}`, {
                                  method: 'DELETE',
                                });
                                if (res.ok) {
                                  setStatusMsg('Sessão removida.');
                                  await loadAdminExtras();
                                }
                              }}
                              className="rounded-xl bg-red-500/10 px-3 py-1.5 font-semibold text-red-600 cursor-pointer"
                            >
                              Remover
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {platformTab === 'partnerships' && (
                <div className={`${cardCls} divide-y divide-slate-100 dark:divide-slate-800`}>
                  <div className="px-5 py-4 flex items-center gap-2">
                    <Handshake className="h-4 w-4 text-[#123D65] dark:text-[#38BDF8]" />
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Propostas de Parceria Institucional ({partnershipsList.length})
                    </h3>
                  </div>
                  {partnershipsList.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Nenhuma proposta de parceria registada ainda.
                    </p>
                  ) : (
                    partnershipsList.map((part) => {
                      const safeSite = isSafeHttpUrl(part.websiteUrl);
                      const noteVal = partnershipNotes[part.id] ?? part.adminNotes ?? '';
                      return (
                        <div key={part.id} className="p-5 space-y-3 text-xs">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                {part.organizationName}
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {part.partnershipType} · {part.integrationMethod}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400">
                                Contacto: {part.contactName} · {part.contactEmail}
                                {part.contactPhone ? ` · ${part.contactPhone}` : ''}
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {part.proposalSummary}
                              </p>
                              {safeSite && (
                                <a
                                  href={safeSite}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[#123D65] dark:text-[#38BDF8] hover:underline"
                                >
                                  <FileText className="h-3 w-3" />
                                  <span>{safeSite}</span>
                                </a>
                              )}
                            </div>
                            <span className="font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                              {new Date(part.createdAt).toLocaleDateString('pt-PT')}
                            </span>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) =>
                                setPartnershipNotes((prev) => ({
                                  ...prev,
                                  [part.id]: e.target.value,
                                }))
                              }
                              placeholder="Registo de acompanhamento..."
                              className={`flex-1 ${fieldCls}`}
                            />
                            <select
                              value={part.status}
                              onChange={(e) =>
                                handleModeratePartnership(
                                  part.id,
                                  e.target.value as PartnershipProposalItem['status'],
                                )
                              }
                              className={fieldCls}
                            >
                              {(['Recebido', 'Em análise', 'Aprovado', 'Recusado'] as const).map(
                                (st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ),
                              )}
                            </select>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {platformTab === 'media' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleSaveMedia}
                    className={`${cardCls} p-6 space-y-4`}
                  >
                    <div className="flex items-center gap-2">
                      <ImageIcon className="h-5 w-5 text-[#0066FF] dark:text-[#38BDF8]" />
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        Gestão de Imagens Reais e Direitos de Utilização
                      </h3>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Carregue ou substitua a imagem principal ou capas oficiais de oportunidades com origem legítima e direitos documentados.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Posição na aplicação
                        </label>
                        <select
                          value={mediaSlot}
                          onChange={(e) =>
                            setMediaSlot(e.target.value as 'home_hero' | 'opportunity_cover')
                          }
                          className={`w-full ${fieldCls}`}
                        >
                          <option value="home_hero">Imagem principal da Página Inicial</option>
                          <option value="opportunity_cover">Capa de oportunidade específica</option>
                        </select>
                      </div>

                      {mediaSlot === 'opportunity_cover' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Oportunidade associada
                          </label>
                          <select
                            value={mediaOppId}
                            onChange={(e) => setMediaOppId(e.target.value)}
                            required
                            className={`w-full ${fieldCls}`}
                          >
                            <option value="">Selecionar oportunidade...</option>
                            {opportunities.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Título / descrição da imagem
                        </label>
                        <input
                          type="text"
                          value={mediaTitle}
                          onChange={(e) => setMediaTitle(e.target.value)}
                          placeholder="Ex.: Fotografia oficial campus UAN"
                          required
                          className={`w-full ${fieldCls}`}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Origem legítima da imagem
                        </label>
                        <input
                          type="text"
                          value={mediaOrigin}
                          onChange={(e) => setMediaOrigin(e.target.value)}
                          placeholder="Ex.: Portal institucional da UAN"
                          required
                          className={`w-full ${fieldCls}`}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Direitos / licença de utilização
                        </label>
                        <input
                          type="text"
                          value={mediaRights}
                          onChange={(e) => setMediaRights(e.target.value)}
                          placeholder="Ex.: Uso autorizado para divulgação académica"
                          required
                          className={`w-full ${fieldCls}`}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          URL oficial ou ficheiro local (até 2 MB)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={mediaUrl}
                            onChange={(e) => setMediaUrl(e.target.value)}
                            placeholder="https://... ou carregue um ficheiro"
                            required
                            className={`flex-1 ${fieldCls}`}
                          />
                          <label className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap">
                            Carregar
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleUploadFileChange}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="rounded-xl bg-[#0066FF] px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 cursor-pointer"
                    >
                      Guardar imagem oficial
                    </button>
                  </form>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {mediaAssets.length === 0 ? (
                      <div className={`md:col-span-3 ${cardCls} p-8 text-center text-sm text-slate-500 dark:text-slate-400`}>
                        Nenhuma imagem oficial carregada manualmente.
                      </div>
                    ) : (
                      mediaAssets.map((m) => (
                        <div key={m.id} className={`${cardCls} overflow-hidden`}>
                          <div className="aspect-[16/9] bg-slate-100 dark:bg-slate-800">
                            <img
                              src={m.imageUrl}
                              alt={m.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="p-4 space-y-1.5 text-xs">
                            <p className="font-semibold text-slate-900 dark:text-white">{m.title}</p>
                            <p className="text-slate-600 dark:text-slate-300">Origem: {m.sourceOrigin}</p>
                            <p className="text-slate-500 dark:text-slate-400">Direitos: {m.usageRights}</p>
                            <div className="pt-2 flex items-center justify-between">
                              <span className="text-[#0066FF] dark:text-[#38BDF8] font-medium">
                                {m.slot === 'home_hero' ? 'Página Inicial' : 'Oportunidade'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteMedia(m.id)}
                                className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {platformTab === 'categories' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateCategory}
                    className={`${cardCls} p-5 flex flex-wrap gap-3 items-end`}
                  >
                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Nova categoria, área ou especialidade
                      </label>
                      <input
                        type="text"
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        placeholder="Ex.: Engenharia de Dados, Direito Fiscal..."
                        required
                        className={`w-full ${fieldCls}`}
                      />
                    </div>
                    <select
                      value={newCatKind}
                      onChange={(e) =>
                        setNewCatKind(
                          e.target.value as 'opportunity_category' | 'acting_area' | 'specialty',
                        )
                      }
                      className={fieldCls}
                    >
                      <option value="opportunity_category">Categoria de Oportunidade</option>
                      <option value="acting_area">Área de Formação</option>
                      <option value="specialty">Especialidade</option>
                    </select>
                    {newCatKind === 'specialty' && (
                      <select
                        value={newCatParentArea}
                        onChange={(e) => setNewCatParentArea(e.target.value)}
                        className={fieldCls}
                      >
                        {BROAD_TRAINING_AREAS.map((area) => (
                          <option key={area} value={area}>
                            {area}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="submit"
                      className="min-h-[40px] rounded-xl bg-[#0066FF] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </form>

                  <div className={`${cardCls} divide-y divide-slate-100 dark:divide-slate-800`}>
                    {categories.map((cat) => (
                      <div
                        key={cat.id}
                        className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="flex items-center gap-3">
                          <Layers className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                          <div>
                            <p className="font-medium text-slate-900 dark:text-white">{cat.name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {cat.kind === 'acting_area'
                                ? 'Área de Formação'
                                : cat.kind === 'specialty'
                                  ? `Especialidade${cat.parentArea ? ` · ${cat.parentArea}` : ''}`
                                  : 'Tipo de Oportunidade'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleCategory(cat)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            cat.isActive
                              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {cat.isActive ? 'Ativa' : 'Desativada'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {platformTab === 'users' && (
                <div className={`${cardCls} overflow-hidden`}>
                  <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Estudantes e Administradores ({filteredUsers.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                    {filteredUsers.map((u) => (
                      <div
                        key={u.id}
                        className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(u.id)}
                          className="group min-w-0 flex-1 text-left flex items-center justify-between gap-2 rounded-xl py-1 -my-1 px-1.5 -mx-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-white group-hover:text-[#0F4C81] dark:group-hover:text-[#38BDF8] truncate">
                              {u.fullName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {u.email} · {u.primaryArea} · {u.province}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#0F4C81] dark:group-hover:text-[#38BDF8]" />
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {hasSecurityAccess && u.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => handleToggleSecurityAccess(u)}
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium border whitespace-nowrap cursor-pointer ${
                                u.securityAccess
                                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              {u.securityAccess ? 'Segurança Ativa' : 'Autorizar Segurança'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleUserRole(u)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
                              u.role === 'admin'
                                ? 'border-blue-200 dark:border-sky-700 bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#38BDF8]'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {u.role === 'admin' ? 'Administrador' : 'Promover'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. FONTES E MONITORIZAÇÃO */}
          {section === 'sources' && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateSource}
                className={`${cardCls} p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end`}
              >
                <div className="lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nome da instituição / canal
                  </label>
                  <input
                    type="text"
                    value={newSourceName}
                    onChange={(e) => setNewSourceName(e.target.value)}
                    placeholder="Ex.: UAN RSS Académico"
                    required
                    className={`w-full ${fieldCls}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Mecanismo / Canal
                  </label>
                  <select
                    value={newSourcePlatform}
                    onChange={(e) => setNewSourcePlatform(e.target.value)}
                    className={`w-full ${fieldCls}`}
                  >
                    {SOURCE_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    URL pública autorizada
                  </label>
                  <input
                    type="url"
                    value={newSourceUrl}
                    onChange={(e) => setNewSourceUrl(e.target.value)}
                    placeholder="https://..."
                    required
                    className={`w-full ${fieldCls}`}
                  />
                </div>
                <div className="flex gap-2">
                  <select
                    value={newSourceRegion}
                    onChange={(e) => setNewSourceRegion(e.target.value)}
                    className={`w-full ${fieldCls}`}
                  >
                    <option value="Angola">Angola</option>
                    <option value="África">África</option>
                    <option value="Internacional">Internacional</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newSourceScore}
                    onChange={(e) => setNewSourceScore(Number(e.target.value))}
                    className={`w-20 tabular-nums ${fieldCls}`}
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0066FF] px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Adicionar</span>
                </button>
              </form>

              <div className={`${cardCls} overflow-x-auto`}>
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Catálogo de Fontes Monitorizadas ({filteredSources.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Distinção transparente entre fontes diretas oficiais, fontes agregadas e redes sociais com API restrita.
                    </p>
                  </div>
                </div>

                {filteredSources.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Nenhuma fonte encontrada.
                  </p>
                ) : (
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-3 px-4">Fonte & Origem</th>
                        <th className="py-3 px-4">Canal / Região</th>
                        <th className="py-3 px-4">Recolhidas</th>
                        <th className="py-3 px-4">Monitorização / Erros</th>
                        <th className="py-3 px-4 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredSources.map((src) => {
                        const safeSrcUrl = isSafeHttpUrl(src.url);
                        const originBadge = getOriginBadge(src.originType);
                        const isRestricted = src.supportsAutoCollection === false;
                        return (
                          <tr key={src.id} className="hover:bg-slate-50/40 dark:hover:bg-slate-800/30">
                            <td className="py-3.5 px-4 max-w-xs">
                              <p className="font-medium text-slate-900 dark:text-white">{src.name}</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-semibold ${originBadge.cls}`}
                                >
                                  {originBadge.label}
                                </span>
                                {safeSrcUrl && (
                                  <a
                                    href={safeSrcUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] text-[#0066FF] dark:text-[#38BDF8] hover:underline truncate max-w-[180px]"
                                  >
                                    <Globe className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{safeSrcUrl}</span>
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                              <p className="font-medium">{src.platform}</p>
                              <p className="text-slate-500 dark:text-slate-400">{src.regionFocus}</p>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200">
                              {src.itemsCollected}
                            </td>
                            <td className="py-3.5 px-4 text-xs space-y-0.5 max-w-xs">
                              <p
                                className={`font-semibold ${
                                  src.collectionStatus === 'error'
                                    ? 'text-red-600 dark:text-red-400'
                                    : src.collectionStatus === 'limited' || isRestricted
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : src.status === 'active'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-500'
                                }`}
                              >
                                {isRestricted
                                  ? 'Limitada (registo manual)'
                                  : src.collectionStatus === 'error'
                                    ? `Falha (${src.consecutiveFailures ?? 1}x)`
                                    : src.status === 'active'
                                      ? 'Ativa'
                                      : 'Pausada'}
                              </p>
                              {src.lastSuccessAt && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  Sucesso: {new Date(src.lastSuccessAt).toLocaleString('pt-PT')}
                                </p>
                              )}
                              {src.lastError && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                  {src.lastError}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {isRestricted ? (
                                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                  API restrita
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleToggleSourceStatus(src)}
                                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  {src.status === 'active' ? 'Pausar' : 'Ativar'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Real Collection Runs & Error Logs */}
              <div className={`${cardCls} overflow-hidden`}>
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Histórico de Execuções do Coletor e Erros ({filteredRuns.length})
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {filteredRuns.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Sem execuções registadas para o filtro atual.
                    </p>
                  ) : (
                    filteredRuns.map((run) => (
                      <div key={run.id} className="px-5 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {run.sourceName}
                            </span>
                            <span
                              className={`font-semibold ${
                                run.status === 'success'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : run.status === 'error'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {run.status === 'success'
                                ? 'Sucesso'
                                : run.status === 'error'
                                  ? 'Erro'
                                  : 'Limitada'}
                            </span>
                          </div>
                          {run.errorMessage && (
                            <p className="text-red-600 dark:text-red-400">{run.errorMessage}</p>
                          )}
                          <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                            Avaliadas: {run.itemsEvaluated} · Novas: {run.itemsAdded} · Duplicadas: {run.duplicatesSkipped} · {run.durationMs}ms
                          </p>
                        </div>
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                          {new Date(run.createdAt).toLocaleString('pt-PT')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. COMUNICAÇÃO (WEB PUSH & LOGS REAIS) */}
          {section === 'communication' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className={`${cardCls} p-4`}>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Configuração VAPID</p>
                  <p
                    className={`mt-1 font-display text-lg font-bold ${
                      pushDiagnostics?.vapidConfigured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {pushDiagnostics?.vapidConfigured ? 'Operacional' : 'Ausente'}
                  </p>
                </div>
                <div className={`${cardCls} p-4`}>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Dispositivos subscritos</p>
                  <p className="mt-1 font-display text-2xl font-bold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                    {pushDiagnostics?.activeSubscriptionsCount ?? 0}
                  </p>
                </div>
                <div className={`${cardCls} p-4`}>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Utilizadores com Push ativo</p>
                  <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {pushDiagnostics?.usersWithPushEnabled ?? 0}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSendBroadcastPush} className={`${cardCls} p-6 space-y-4`}>
                <div className="flex items-center gap-2">
                  <BellRing className="h-5 w-5 text-[#0066FF] dark:text-[#38BDF8]" />
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Enviar Notificação Web Push Real
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Entrega real via protocolo Web Push para os dispositivos subscritos. Todas as respostas HTTP são registadas abaixo.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={pushTitle}
                    onChange={(e) => setPushTitle(e.target.value)}
                    placeholder="Título do aviso (ex.: Nova bolsa aberta em Angola)"
                    required
                    maxLength={120}
                    className={fieldCls}
                  />
                  <select
                    value={pushOppId}
                    onChange={(e) => setPushOppId(e.target.value)}
                    className={fieldCls}
                  >
                    <option value="">Sem oportunidade associada (abertura geral)</option>
                    {opportunities.slice(0, 40).map((o) => (
                      <option key={o.id} value={o.id}>
                        #{o.id} · {cleanOpportunityTitle(o.title) || o.title}
                      </option>
                    ))}
                  </select>
                </div>

                <textarea
                  rows={3}
                  value={pushBody}
                  onChange={(e) => setPushBody(e.target.value)}
                  placeholder="Mensagem curta e objetiva para o ecrã do utilizador..."
                  required
                  maxLength={260}
                  className={`w-full p-3 ${fieldCls}`}
                />

                <button
                  type="submit"
                  disabled={sendingBroadcast || !pushDiagnostics?.vapidConfigured}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0066FF] px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sendingBroadcast ? 'A enviar Push...' : 'Enviar para dispositivos ativos'}</span>
                </button>
              </form>

              <div className={`${cardCls} overflow-hidden`}>
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Diagnóstico e Registo Real de Entregas Push
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                  {!pushDiagnostics || pushDiagnostics.recentLogs.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Sem entregas Push registadas até ao momento.
                    </p>
                  ) : (
                    pushDiagnostics.recentLogs.map((log) => (
                      <div
                        key={log.id}
                        className="px-5 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                              {log.title}
                            </span>
                            <span
                              className={`font-semibold shrink-0 ${
                                log.status === 'sent'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : log.status === 'expired'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {log.status.toUpperCase()} {log.httpStatus ? `(HTTP ${log.httpStatus})` : ''}
                            </span>
                          </div>
                          {log.errorMessage && (
                            <p className="text-red-600 dark:text-red-400">{log.errorMessage}</p>
                          )}
                          <p className="text-slate-400 dark:text-slate-500 tabular-nums">
                            Subscrição #{log.subscriptionId ?? '—'} · Oportunidade #{log.opportunityId ?? 'Geral'}
                          </p>
                        </div>
                        <span className="text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                          {new Date(log.createdAt).toLocaleString('pt-PT')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 5. ESTATÍSTICAS E RELATÓRIOS */}
          {section === 'analytics' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className={`${cardCls} p-5 space-y-4`}>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Distribuição Geográfica (Prioridade Angola)
                  </h3>
                  <div className="space-y-3">
                    {analyticsStats.byScope.map((item) => (
                      <div key={item.name} className="space-y-1 text-xs">
                        <div className="flex justify-between font-medium text-slate-700 dark:text-slate-200">
                          <span>{item.name}</span>
                          <span className="tabular-nums">
                            {item.count} ({item.pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0066FF] dark:bg-[#38BDF8]"
                            style={{ width: `${item.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className={`${cardCls} p-5 space-y-4`}>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Estado de Verificação e Validade
                  </h3>
                  <div className="space-y-3">
                    {analyticsStats.byStatus.map((item) => (
                      <div key={item.name} className="space-y-1 text-xs">
                        <div className="flex justify-between font-medium text-slate-700 dark:text-slate-200">
                          <span>{item.name}</span>
                          <span className="tabular-nums">
                            {item.count} ({item.pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${item.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className={`${cardCls} p-5 space-y-3`}>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Principais Categorias Publicadas
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {analyticsStats.topCategories.map(([cat, countVal]) => (
                      <div key={cat} className="py-2.5 flex justify-between">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{cat}</span>
                        <span className="font-mono font-semibold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                          {countVal}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className={`${cardCls} p-5 space-y-3`}>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Rendimento por Fonte & Origem
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Diretas: {analyticsStats.directSourcesCount} · Agregadas: {analyticsStats.indirectSourcesCount} · Limitadas: {analyticsStats.restrictedSourcesCount}
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {analyticsStats.topSources.map((s) => (
                      <div key={s.id} className="py-2.5 flex justify-between gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {s.name} ({s.regionFocus})
                        </span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                          {s.itemsCollected} recolhidas
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 6. SEGURANÇA E CONTROLO */}
          {section === 'security' && (
            <div className="space-y-6">
              {securitySummary && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Sessões ativas</p>
                    <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {securitySummary.activeSessions}
                    </p>
                  </div>
                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Contas bloqueadas</p>
                    <p className="mt-1 font-display text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                      {securitySummary.lockedAccounts}
                    </p>
                  </div>
                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Suspeitas retidas</p>
                    <p className="mt-1 font-display text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums">
                      {securitySummary.suspiciousBlocked}
                    </p>
                  </div>
                  <div className={`${cardCls} p-4`}>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Eventos de auditoria</p>
                    <p className="mt-1 font-display text-2xl font-bold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                      {securitySummary.auditEventsCount}
                    </p>
                  </div>
                </div>
              )}

              <div className={`${cardCls} overflow-hidden`}>
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Registo Geral de Auditoria ({filteredAudits.length})
                  </h3>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[320px] overflow-y-auto">
                  {filteredAudits.length === 0 ? (
                    <p className="p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                      Sem ações administrativas registadas para o filtro atual.
                    </p>
                  ) : (
                    filteredAudits.map((log) => (
                      <div key={log.id} className="px-5 py-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                            {log.action}
                          </span>
                          <span className="tabular-nums">
                            {new Date(log.createdAt).toLocaleString('pt-PT')}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300">{log.details}</p>
                        <p className="text-slate-400 dark:text-slate-500">Por {log.actorEmail}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {hasSecurityAccess ? (
                <SecurityControlCenter currentUser={currentUser} />
              ) : (
                <div className={`${cardCls} p-6 text-sm text-slate-600 dark:text-slate-300 flex items-start gap-3`}>
                  <Lock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Centro Técnico SEGURANÇA restrito
                    </p>
                    <p className="mt-1 text-xs">
                      A sua conta administrativa não possui permissão específica de Segurança (securityAccess) para aceder ao catálogo de código, credenciais e backups.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 7. CONFIGURAÇÕES */}
          {section === 'settings' && (
            <div className="space-y-6">
              <div className={`${cardCls} p-6 space-y-4`}>
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Parâmetros Gerais do Sistema
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Altere um valor e saia do campo para gravar imediatamente na base de dados.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {settingsList.map((s) => (
                    <div
                      key={s.key}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-2"
                    >
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{s.key}</p>
                      <input
                        type="text"
                        defaultValue={s.value}
                        onBlur={(e) => {
                          if (e.target.value !== s.value) {
                            void handleUpdateSetting(s.key, e.target.value);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`${cardCls} p-5 space-y-2 text-xs`}>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Prioridade Geográfica & Idiomas
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    Ordem de ordenação ativa no feed: <strong>1. Angola → 2. África → 3. Internacional</strong>, priorizando sempre publicações recentes e abertas dentro de cada região.
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Idioma base: Português (PT/AO) com tradução sob demanda preservando entidades e prazos.
                  </p>
                </div>

                <div className={`${cardCls} p-5 space-y-2 text-xs`}>
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Arquitetura e Proteção Ativa
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    Base de dados Cloud SQL PostgreSQL protegida por consultas parametrizadas (Drizzle ORM), hashes Argon2id, sessões HttpOnly e auditoria em todas as rotas administrativas.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Opportunity Edit Modal */}
      {editingOpp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Editar oportunidade"
        >
          <form
            onSubmit={handleSaveEditOpp}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Editar Oportunidade #{editingOpp.id}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Atualize área de formação, especialidades, prazos e dados oficiais.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOpp(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Fechar edição"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Título
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Instituição
                </label>
                <input
                  type="text"
                  value={editInstitution}
                  onChange={(e) => setEditInstitution(e.target.value)}
                  required
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tipo de publicação
                </label>
                <select
                  value={editItemType}
                  onChange={(e) =>
                    setEditItemType(e.target.value as 'opportunity' | 'important_info')
                  }
                  className={`w-full ${fieldCls}`}
                >
                  <option value="opportunity">Oportunidade</option>
                  <option value="important_info">Informação Importante / News</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Categoria
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {Array.from(
                    new Set([...OPPORTUNITY_CATEGORIES, ...IMPORTANT_INFO_CATEGORIES, editCategory]),
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Grande Área de Formação
                </label>
                <select
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {BROAD_TRAINING_AREAS.map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Alcance geográfico
                </label>
                <select
                  value={editScope}
                  onChange={(e) => setEditScope(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {OPPORTUNITY_SCOPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Localização
                </label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  required
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Modalidade
                </label>
                <select
                  value={editModality}
                  onChange={(e) => setEditModality(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {OPPORTUNITY_MODALITIES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Nível de experiência
                </label>
                <select
                  value={editExpLevel}
                  onChange={(e) => setEditExpLevel(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {OPPORTUNITY_EXPERIENCE_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Prazo (AAAA-MM-DD ou texto)
                </label>
                <input
                  type="text"
                  value={editDeadline}
                  onChange={(e) => setEditDeadline(e.target.value)}
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Estado de verificação
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className={`w-full ${fieldCls}`}
                >
                  {VERIFICATION_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Link oficial
                </label>
                <input
                  type="url"
                  value={editSourceUrl}
                  onChange={(e) => setEditSourceUrl(e.target.value)}
                  required
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400">
                  Especialidades da área ({editArea})
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(
                    new Set([
                      ...getSpecialtiesForAreas([editArea]),
                      ...categories
                        .filter(
                          (c) =>
                            c.kind === 'specialty' &&
                            c.isActive &&
                            (!c.parentArea || c.parentArea === editArea),
                        )
                        .map((c) => c.name),
                      ...editSpecialties,
                    ]),
                  ).map((spec) => {
                    const active = editSpecialties.includes(spec);
                    return (
                      <button
                        key={spec}
                        type="button"
                        onClick={() =>
                          setEditSpecialties((prev) =>
                            active ? prev.filter((s) => s !== spec) : [...prev, spec],
                          )
                        }
                        className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                          active
                            ? 'border-[#123D65] bg-[#123D65] text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {spec}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={editCustomSpecialties}
                  onChange={(e) => setEditCustomSpecialties(e.target.value)}
                  placeholder="Outras especialidades separadas por vírgula..."
                  className={`w-full ${fieldCls}`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Descrição
                </label>
                <textarea
                  rows={4}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  required
                  className={`w-full p-3 ${fieldCls}`}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingOpp(null)}
                className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[44px] rounded-xl bg-[#123D65] hover:bg-[#0E3152] disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {savingEdit ? 'A guardar...' : 'Guardar alterações'}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedUserId !== null && (
        <AdminUserDetailPanel
          userId={selectedUserId}
          initialUser={usersList.find((u) => u.id === selectedUserId) ?? null}
          hasSecurityAccess={hasSecurityAccess}
          onClose={() => setSelectedUserId(null)}
          onToggleRole={handleToggleUserRole}
          onToggleSecurityAccess={handleToggleSecurityAccess}
        />
      )}
    </section>
  );
};
