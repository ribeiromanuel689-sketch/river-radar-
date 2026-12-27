import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  Download,
  FileText,
  GitBranch,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';
import type {
  SecurityAppDocItem,
  SecurityCodeChangeItem,
  SecurityCodeModuleItem,
  SecurityCredentialRefItem,
  SecurityDatabaseTableInfo,
  SecurityDbBackupItem,
  SecurityDocumentItem,
  SecurityMonitoringData,
  UserProfile,
} from '../types/riverRadar.ts';

interface SecurityControlCenterProps {
  currentUser: UserProfile;
}

type SecuritySubTab =
  | 'monitor'
  | 'architecture'
  | 'code'
  | 'credentials'
  | 'database'
  | 'documents';

interface RuntimeSummary {
  projectName: string;
  nodeVersion: string;
  platform: string;
  environmentMode: string;
  port: number;
  uptimeSeconds: number;
  dependencies: Array<{ name: string; version: string }>;
}

interface WorkspaceFileItem {
  path: string;
  sizeBytes: number;
  area: string;
}

interface DatabaseInspectionPayload {
  connection: {
    status: string;
    latencyMs: number;
    poolTotal: number;
    poolIdle: number;
    poolWaiting: number;
    activeDbConnections: number;
  };
  tables: SecurityDatabaseTableInfo[];
  backups: SecurityDbBackupItem[];
}

export const SecurityControlCenter: React.FC<SecurityControlCenterProps> = ({
  currentUser,
}) => {
  const [subTab, setSubTab] = useState<SecuritySubTab>('monitor');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // 1. Monitoring & Audits
  const [monitoring, setMonitoring] = useState<SecurityMonitoringData | null>(null);
  const [runtime, setRuntime] = useState<RuntimeSummary | null>(null);
  const [auditFilter, setAuditFilter] = useState<'all' | 'denied' | 'admin' | 'security'>('all');
  const [incidentTitle, setIncidentTitle] = useState('');
  const [incidentCategory, setIncidentCategory] = useState('Acesso e Autenticação');
  const [incidentSeverity, setIncidentSeverity] = useState<'Baixa' | 'Média' | 'Alta' | 'Crítica'>(
    'Média',
  );
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentNotesMap, setIncidentNotesMap] = useState<Record<number, string>>({});

  // 2. App Docs & Architecture
  const [appDocs, setAppDocs] = useState<SecurityAppDocItem[]>([]);
  const [editingDocKey, setEditingDocKey] = useState<string | null>(null);
  const [docDraftContent, setDocDraftContent] = useState('');
  const [docDraftSummary, setDocDraftSummary] = useState('');
  const [docDraftVersion, setDocDraftVersion] = useState('');

  // 3. Code Catalog
  const [codeModules, setCodeModules] = useState<SecurityCodeModuleItem[]>([]);
  const [codeChanges, setCodeChanges] = useState<SecurityCodeChangeItem[]>([]);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileItem[]>([]);
  const [showFilesInventory, setShowFilesInventory] = useState(false);
  const [modName, setModName] = useState('');
  const [modFiles, setModFiles] = useState('');
  const [modPurpose, setModPurpose] = useState('');
  const [modDocs, setModDocs] = useState('');
  const [modVersion, setModVersion] = useState('1.0.0');
  const [modGitUrl, setModGitUrl] = useState('');
  const [modOwnerName, setModOwnerName] = useState(currentUser.fullName || 'Equipa Técnica');
  const [modOwnerEmail, setModOwnerEmail] = useState(currentUser.email || '');

  const [chgModuleId, setChgModuleId] = useState<string>('');
  const [chgModuleName, setChgModuleName] = useState('');
  const [chgVersion, setChgVersion] = useState('1.0.1');
  const [chgType, setChgType] = useState<'feature' | 'security' | 'fix' | 'infra' | 'refactor'>(
    'security',
  );
  const [chgSummary, setChgSummary] = useState('');
  const [chgCommitRef, setChgCommitRef] = useState('');

  // 4. Credentials References
  const [credentials, setCredentials] = useState<SecurityCredentialRefItem[]>([]);
  const [credService, setCredService] = useState('');
  const [credEnvVar, setCredEnvVar] = useState('');
  const [credEnv, setCredEnv] = useState<'Produção' | 'Desenvolvimento' | 'Partilhado'>('Produção');
  const [credPurpose, setCredPurpose] = useState('');
  const [credPolicy, setCredPolicy] = useState('A cada 90 dias');
  const [credNotes, setCredNotes] = useState('');

  // 5. Database & Backups
  const [dbInspection, setDbInspection] = useState<DatabaseInspectionPayload | null>(null);
  const [expandedTable, setExpandedTable] = useState<string | null>(null);
  const [backupNotes, setBackupNotes] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [verifyBackupId, setVerifyBackupId] = useState<number | null>(null);
  const [verifyPhrase, setVerifyPhrase] = useState('');

  // 6. Protected Technical Documents
  const [techDocs, setTechDocs] = useState<SecurityDocumentItem[]>([]);
  const [tdTitle, setTdTitle] = useState('');
  const [tdCategory, setTdCategory] = useState('Especificação');
  const [tdVersion, setTdVersion] = useState('1.0');
  const [tdDesc, setTdDesc] = useState('');
  const [tdFileName, setTdFileName] = useState('');
  const [tdBase64, setTdBase64] = useState('');
  const [tdAllowAll, setTdAllowAll] = useState(true);
  const [tdViewEmails, setTdViewEmails] = useState('');
  const [tdEditEmails, setTdEditEmails] = useState('');
  const [tdDownloadEmails, setTdDownloadEmails] = useState('');
  const [editingTechDocId, setEditingTechDocId] = useState<number | null>(null);
  const [editTdVersion, setEditTdVersion] = useState('');
  const [editTdAllowAll, setEditTdAllowAll] = useState(true);
  const [editTdView, setEditTdView] = useState('');
  const [editTdEdit, setEditTdEdit] = useState('');
  const [editTdDownload, setEditTdDownload] = useState('');

  const loadAllSecurityData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ovRes, docsRes, codeRes, credRes, dbRes, tdRes] = await Promise.all([
        authFetch('/api/admin/security/overview'),
        authFetch('/api/admin/security/app-docs'),
        authFetch('/api/admin/security/code-catalog'),
        authFetch('/api/admin/security/credentials'),
        authFetch('/api/admin/security/database'),
        authFetch('/api/admin/security/documents'),
      ]);

      if (ovRes.status === 403) {
        const d = await ovRes.json();
        throw new Error(d.error || 'Acesso restrito à área SEGURANÇA.');
      }

      if (ovRes.ok) {
        const ovData = await ovRes.json();
        setMonitoring(ovData.monitoring ?? null);
        setRuntime(ovData.runtime ?? null);
      }
      if (docsRes.ok) {
        const docsData = await docsRes.json();
        setAppDocs(docsData.docs ?? []);
      }
      if (codeRes.ok) {
        const codeData = await codeRes.json();
        setCodeModules(codeData.modules ?? []);
        setCodeChanges(codeData.changes ?? []);
        setWorkspaceFiles(codeData.files ?? []);
      }
      if (credRes.ok) {
        setCredentials((await credRes.json()).credentials ?? []);
      }
      if (dbRes.ok) {
        setDbInspection((await dbRes.json()).database ?? null);
      }
      if (tdRes.ok) {
        setTechDocs((await tdRes.json()).documents ?? []);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível carregar o centro de segurança.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllSecurityData();
  }, [loadAllSecurityData]);

  const filteredAudits = useMemo(() => {
    const list = monitoring?.recentSecurityAudits ?? [];
    if (auditFilter === 'all') return list;
    if (auditFilter === 'denied') {
      return list.filter(
        (l) =>
          l.action.includes('DENIED') ||
          l.action.includes('FAILED') ||
          l.action.includes('LOCKED'),
      );
    }
    if (auditFilter === 'security') {
      return list.filter((l) => l.action.startsWith('SECURITY_'));
    }
    return list.filter((l) => !l.action.includes('FAILED'));
  }, [monitoring, auditFilter]);

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/security/incidents', {
        method: 'POST',
        body: JSON.stringify({
          title: incidentTitle,
          category: incidentCategory,
          severity: incidentSeverity,
          description: incidentDesc,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao registar incidente.');
      setIncidentTitle('');
      setIncidentDesc('');
      setStatusMsg('Incidente registado e auditado.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar incidente.');
    }
  };

  const handleUpdateIncidentStatus = async (
    id: number,
    status: 'Aberto' | 'Em análise' | 'Resolvido',
  ) => {
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/admin/security/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resolutionNotes: incidentNotesMap[id] ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao atualizar incidente.');
      setStatusMsg(`Incidente #${id} atualizado para "${status}".`);
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar incidente.');
    }
  };

  const handleSaveAppDoc = async (sectionKey: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch(`/api/admin/security/app-docs/${sectionKey}`, {
        method: 'PATCH',
        body: JSON.stringify({
          summary: docDraftSummary,
          content: docDraftContent,
          version: docDraftVersion,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao guardar secção técnica.');
      setEditingDocKey(null);
      setStatusMsg('Documentação técnica atualizada e registada em auditoria.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar documentação.');
    }
  };

  const handleSaveCodeModule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/security/code-modules', {
        method: 'POST',
        body: JSON.stringify({
          moduleName: modName,
          filesSummary: modFiles,
          purpose: modPurpose,
          documentation: modDocs,
          version: modVersion,
          gitRepoUrl: modGitUrl,
          ownerName: modOwnerName,
          ownerEmail: modOwnerEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao registar módulo.');
      setModName('');
      setModFiles('');
      setModPurpose('');
      setModDocs('');
      setStatusMsg('Módulo catalogado com segurança.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar módulo.');
    }
  };

  const handleRecordCodeChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const chosenModule = codeModules.find((m) => String(m.id) === chgModuleId);
    try {
      const res = await authFetch('/api/admin/security/code-changes', {
        method: 'POST',
        body: JSON.stringify({
          moduleId: chosenModule ? chosenModule.id : null,
          moduleName: chosenModule ? chosenModule.moduleName : chgModuleName,
          version: chgVersion,
          changeType: chgType,
          changeSummary: chgSummary,
          commitRef: chgCommitRef,
          authorName: currentUser.fullName,
          authorEmail: currentUser.email,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao registar alteração.');
      setChgSummary('');
      setChgCommitRef('');
      setStatusMsg('Versão e alteração técnica registadas no histórico.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registar alteração.');
    }
  };

  const handleSaveCredentialRef = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/security/credentials', {
        method: 'POST',
        body: JSON.stringify({
          serviceName: credService,
          envVarName: credEnvVar,
          environment: credEnv,
          purpose: credPurpose,
          rotationPolicy: credPolicy,
          notes: credNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao guardar referência.');
      setCredService('');
      setCredEnvVar('');
      setCredPurpose('');
      setCredNotes('');
      setStatusMsg('Referência de credencial registada (nenhum segredo armazenado).');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar referência.');
    }
  };

  const handleLogRotation = async (id: number) => {
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/admin/security/credentials/${id}/rotate`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error('Erro ao registar rotação.');
      setStatusMsg('Data de rotação da credencial atualizada no registo.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registar rotação.');
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingBackup(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/security/backups', {
        method: 'POST',
        body: JSON.stringify({ notes: backupNotes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar backup.');
      setBackupNotes('');
      setStatusMsg('Cópia lógica sanitizada gerada com checksum SHA-256.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleVerifyBackupRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyBackupId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch(
        `/api/admin/security/backups/${verifyBackupId}/verify-recovery`,
        {
          method: 'POST',
          body: JSON.stringify({ confirmationPhrase: verifyPhrase }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verificação recusada.');
      setVerifyBackupId(null);
      setVerifyPhrase('');
      setStatusMsg('Integridade do ponto de recuperação confirmada.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro na verificação.');
    }
  };

  const downloadAuthenticatedFile = async (url: string, fallbackName: string) => {
    setErrorMsg(null);
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Descarga recusada ou indisponível.');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao descarregar ficheiro.');
    }
  };

  const handleTechDocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('O documento técnico excede o limite de 4 MB.');
      return;
    }
    setTdFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTdBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const parseEmailCsv = (csv: string): string[] =>
    csv
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes('@'));

  const handleUploadTechDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/admin/security/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: tdTitle,
          category: tdCategory,
          version: tdVersion,
          description: tdDesc,
          fileName: tdFileName,
          base64Content: tdBase64,
          allowAllSecurityAdmins: tdAllowAll,
          allowedViewEmails: parseEmailCsv(tdViewEmails),
          allowedEditEmails: parseEmailCsv(tdEditEmails),
          allowedDownloadEmails: parseEmailCsv(tdDownloadEmails),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar documento.');
      setTdTitle('');
      setTdDesc('');
      setTdFileName('');
      setTdBase64('');
      setTdViewEmails('');
      setTdEditEmails('');
      setTdDownloadEmails('');
      setStatusMsg('Documento técnico protegido armazenado fora da pasta pública.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao guardar documento.');
    }
  };

  const handleUpdateTechDocPerms = async (id: number) => {
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/admin/security/documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          version: editTdVersion,
          allowAllSecurityAdmins: editTdAllowAll,
          allowedViewEmails: parseEmailCsv(editTdView),
          allowedEditEmails: parseEmailCsv(editTdEdit),
          allowedDownloadEmails: parseEmailCsv(editTdDownload),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sem permissão para atualizar.');
      setEditingTechDocId(null);
      setStatusMsg('Permissões do documento técnico atualizadas.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar permissões.');
    }
  };

  const handleDeleteTechDoc = async (id: number) => {
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/admin/security/documents/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sem permissão para remover.');
      setStatusMsg('Documento técnico removido com registo em auditoria.');
      await loadAllSecurityData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover documento.');
    }
  };

  const fieldCls =
    'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500';
  const cardCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

  if (loading && !monitoring) {
    return (
      <div className={`${cardCls} p-8 text-center text-sm text-slate-500 dark:text-slate-400`}>
        A verificar autorização específica de Segurança e a carregar telemetria...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Restricted Security Header Banner */}
      <div className={`${cardCls} p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4`}>
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 dark:bg-sky-950 text-white dark:text-[#38BDF8]">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Área Exclusiva SEGURANÇA — Centro de Controlo Técnico
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Sessão verificada para <span className="font-mono">{currentUser.email}</span> · Todas as consultas e operações ficam registadas em auditoria permanente.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAllSecurityData()}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar telemetria</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 dark:border dark:border-slate-800 p-1">
        {[
          { id: 'monitor', label: 'Monitorização & Auditoria', icon: Activity },
          { id: 'architecture', label: 'Aplicação & Arquitectura', icon: FileText },
          { id: 'code', label: 'Códigos de Construção', icon: Code2 },
          { id: 'credentials', label: 'Credenciais (Sem Segredos)', icon: KeyRound },
          { id: 'database', label: 'Base de Dados & Backups', icon: Database },
          { id: 'documents', label: 'Documentação Técnica', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id as SecuritySubTab)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === item.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* SUBTAB 1: MONITORIZAÇÃO & AUDITORIA */}
      {subTab === 'monitor' && monitoring && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Sessões ativas</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {monitoring.metrics.activeSessions}
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Contas bloqueadas</p>
              <p className="mt-1 font-display text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {monitoring.metrics.lockedAccounts}
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tentativas bloqueadas (24h)</p>
              <p className="mt-1 font-display text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums">
                {monitoring.metrics.unauthorizedAttempts24h}
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Incidentes críticos abertos</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {monitoring.metrics.criticalIncidentsOpen}
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Admins com Segurança</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                {monitoring.metrics.securityAdminsCount}
              </p>
            </div>
          </div>

          {/* Service Health Table */}
          <div className={`${cardCls} overflow-hidden`}>
            <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex items-center justify-between">
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Estado em Tempo Real dos Serviços
              </h4>
              {runtime && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {runtime.environmentMode} · Node {runtime.nodeVersion} · Uptime {runtime.uptimeSeconds}s
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {monitoring.services.map((srv) => (
                <div
                  key={srv.name}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">{srv.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{srv.detail}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      srv.status === 'Operacional'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : srv.status === 'Atenção'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {srv.status === 'Operacional' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    <span>{srv.status}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Incidents & Alerts */}
            <div className="lg:col-span-6 space-y-4">
              <form onSubmit={handleCreateIncident} className={`${cardCls} p-5 space-y-3`}>
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Registar Alerta ou Relatório de Incidente
                  </h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={incidentTitle}
                    onChange={(e) => setIncidentTitle(e.target.value)}
                    placeholder="Título do alerta ou incidente"
                    required
                    className={fieldCls}
                  />
                  <select
                    value={incidentSeverity}
                    onChange={(e) =>
                      setIncidentSeverity(
                        e.target.value as 'Baixa' | 'Média' | 'Alta' | 'Crítica',
                      )
                    }
                    className={fieldCls}
                  >
                    <option value="Baixa">Severidade: Baixa</option>
                    <option value="Média">Severidade: Média</option>
                    <option value="Alta">Severidade: Alta</option>
                    <option value="Crítica">Severidade: Crítica</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={incidentCategory}
                  onChange={(e) => setIncidentCategory(e.target.value)}
                  placeholder="Categoria (ex.: Acesso, Base de Dados, Recolha)"
                  className={`w-full ${fieldCls}`}
                />
                <textarea
                  rows={2}
                  value={incidentDesc}
                  onChange={(e) => setIncidentDesc(e.target.value)}
                  placeholder="Descrição técnica do evento, impacto observado e evidências..."
                  required
                  className={`w-full ${fieldCls}`}
                />
                <button
                  type="submit"
                  className="min-h-[40px] rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Registar incidente
                </button>
              </form>

              <div className={`${cardCls} overflow-hidden`}>
                <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Relatórios de Incidentes ({monitoring.incidents.length})
                  </h4>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                  {monitoring.incidents.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhum incidente registado. Tentativas não autorizadas são registadas automaticamente na auditoria ao lado.
                    </p>
                  ) : (
                    monitoring.incidents.map((inc) => (
                      <div key={inc.id} className="p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {inc.title}
                          </span>
                          <span
                            className={`font-semibold whitespace-nowrap ${
                              inc.severity === 'Crítica' || inc.severity === 'Alta'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {inc.severity} · {inc.status}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{inc.description}</p>
                        <p className="text-slate-400 dark:text-slate-500 tabular-nums">
                          {inc.category} · Por {inc.reportedByEmail} ·{' '}
                          {new Date(inc.createdAt).toLocaleString('pt-PT')}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={incidentNotesMap[inc.id] ?? inc.resolutionNotes}
                            onChange={(e) =>
                              setIncidentNotesMap((prev) => ({
                                ...prev,
                                [inc.id]: e.target.value,
                              }))
                            }
                            placeholder="Notas de resolução..."
                            className={`flex-1 min-w-[160px] py-1 px-2.5 text-xs ${fieldCls}`}
                          />
                          <select
                            value={inc.status}
                            onChange={(e) =>
                              handleUpdateIncidentStatus(
                                inc.id,
                                e.target.value as 'Aberto' | 'Em análise' | 'Resolvido',
                              )
                            }
                            className={`py-1 px-2 text-xs ${fieldCls}`}
                          >
                            <option value="Aberto">Aberto</option>
                            <option value="Em análise">Em análise</option>
                            <option value="Resolvido">Resolvido</option>
                          </select>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Unified Security Audit Stream */}
            <div className={`lg:col-span-6 ${cardCls} overflow-hidden flex flex-col`}>
              <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Auditoria & Tentativas Não Autorizadas
                </h4>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                  {[
                    { id: 'all', label: 'Todos' },
                    { id: 'denied', label: 'Bloqueios' },
                    { id: 'security', label: 'Segurança' },
                    { id: 'admin', label: 'Admin' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditFilter(f.id as typeof auditFilter)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        auditFilter === f.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                {filteredAudits.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Sem registos para o filtro selecionado.
                  </p>
                ) : (
                  filteredAudits.map((log) => {
                    const isAlert =
                      log.action.includes('DENIED') ||
                      log.action.includes('LOCKED') ||
                      log.action.includes('FAILED');
                    return (
                      <div key={log.id} className="px-5 py-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono font-semibold ${
                              isAlert
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {log.action}
                          </span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {new Date(log.createdAt).toLocaleString('pt-PT')}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300">{log.details}</p>
                        <p className="text-slate-400 dark:text-slate-500">
                          {log.actorEmail} · {log.targetType} ({log.targetId})
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: APLICAÇÃO & ARQUITECTURA */}
      {subTab === 'architecture' && (
        <div className="space-y-6">
          {runtime && (
            <div className={`${cardCls} p-5 space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Ambiente de Execução e Dependências Atuais
                </h4>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Porta {runtime.port} · {runtime.platform} · {runtime.dependencies.length} dependências
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                {runtime.dependencies.map((dep) => (
                  <div
                    key={dep.name}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-2"
                  >
                    <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {dep.name}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {dep.version}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {appDocs.map((doc) => {
              const isEditing = editingDocKey === doc.sectionKey;
              return (
                <div key={doc.sectionKey} className={`${cardCls} p-5 space-y-3`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {doc.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Versão <span className="font-mono tabular-nums">{doc.version}</span> · Atualizado por {doc.updatedByEmail}
                      </p>
                    </div>
                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDocKey(doc.sectionKey);
                          setDocDraftSummary(doc.summary);
                          setDocDraftContent(doc.content);
                          setDocDraftVersion(doc.version);
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Editar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingDocKey(null)}
                        className="text-xs text-slate-500 hover:underline cursor-pointer"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={docDraftSummary}
                          onChange={(e) => setDocDraftSummary(e.target.value)}
                          placeholder="Resumo breve"
                          className={`sm:col-span-2 ${fieldCls}`}
                        />
                        <input
                          type="text"
                          value={docDraftVersion}
                          onChange={(e) => setDocDraftVersion(e.target.value)}
                          placeholder="Versão (ex.: 1.2.1)"
                          className={`font-mono ${fieldCls}`}
                        />
                      </div>
                      <textarea
                        rows={6}
                        value={docDraftContent}
                        onChange={(e) => setDocDraftContent(e.target.value)}
                        className={`w-full font-mono text-xs ${fieldCls}`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveAppDoc(doc.sectionKey)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Guardar alteração</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {doc.summary && (
                        <p className="text-xs font-medium text-[#0066FF] dark:text-[#38BDF8]">
                          {doc.summary}
                        </p>
                      )}
                      <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {doc.content}
                      </pre>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 3: CÓDIGOS DE CONSTRUÇÃO */}
      {subTab === 'code' && (
        <div className="space-y-6">
          <div className={`${cardCls} p-4 flex flex-wrap items-center justify-between gap-3 text-xs`}>
            <p className="text-slate-600 dark:text-slate-300">
              Catálogo técnico de módulos, responsabilidades, versões e histórico de alterações. O código-fonte principal permanece protegido no repositório Git privado sem duplicação integral na base de dados.
            </p>
            <button
              type="button"
              onClick={() => setShowFilesInventory((v) => !v)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              {showFilesInventory
                ? 'Ocultar inventário de ficheiros'
                : `Ver inventário de ficheiros (${workspaceFiles.length})`}
            </button>
          </div>

          {showFilesInventory && (
            <div className={`${cardCls} overflow-x-auto max-h-72 overflow-y-auto`}>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Ficheiro</th>
                    <th className="py-2.5 px-4">Área</th>
                    <th className="py-2.5 px-4 text-right">Tamanho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {workspaceFiles.map((f) => (
                    <tr key={f.path}>
                      <td className="py-2 px-4 font-mono text-slate-800 dark:text-slate-200">
                        {f.path}
                      </td>
                      <td className="py-2 px-4 text-slate-500">{f.area}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {(f.sizeBytes / 1024).toFixed(1)} KB
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleSaveCodeModule} className={`lg:col-span-6 ${cardCls} p-5 space-y-3`}>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Catalogar Módulo de Construção
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={modName}
                  onChange={(e) => setModName(e.target.value)}
                  placeholder="Nome do módulo"
                  required
                  className={`sm:col-span-2 ${fieldCls}`}
                />
                <input
                  type="text"
                  value={modVersion}
                  onChange={(e) => setModVersion(e.target.value)}
                  placeholder="Versão"
                  required
                  className={`font-mono ${fieldCls}`}
                />
              </div>
              <input
                type="text"
                value={modFiles}
                onChange={(e) => setModFiles(e.target.value)}
                placeholder="Ficheiros principais (ex.: src/lib/collector.ts)"
                required
                className={`w-full font-mono text-xs ${fieldCls}`}
              />
              <textarea
                rows={2}
                value={modPurpose}
                onChange={(e) => setModPurpose(e.target.value)}
                placeholder="Função técnica do módulo..."
                required
                className={`w-full ${fieldCls}`}
              />
              <textarea
                rows={2}
                value={modDocs}
                onChange={(e) => setModDocs(e.target.value)}
                placeholder="Documentação e instruções de execução..."
                className={`w-full ${fieldCls}`}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={modGitUrl}
                  onChange={(e) => setModGitUrl(e.target.value)}
                  placeholder="URL Repositório Git"
                  className={fieldCls}
                />
                <input
                  type="text"
                  value={modOwnerName}
                  onChange={(e) => setModOwnerName(e.target.value)}
                  placeholder="Responsável"
                  required
                  className={fieldCls}
                />
                <input
                  type="email"
                  value={modOwnerEmail}
                  onChange={(e) => setModOwnerEmail(e.target.value)}
                  placeholder="E-mail responsável"
                  required
                  className={fieldCls}
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Guardar módulo</span>
              </button>
            </form>

            <form onSubmit={handleRecordCodeChange} className={`lg:col-span-6 ${cardCls} p-5 space-y-3`}>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Registar Versão & Alteração no Histórico
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={chgModuleId}
                  onChange={(e) => setChgModuleId(e.target.value)}
                  className={fieldCls}
                >
                  <option value="">Selecionar módulo catalogado...</option>
                  {codeModules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.moduleName} (v{m.version})
                    </option>
                  ))}
                </select>
                {!chgModuleId && (
                  <input
                    type="text"
                    value={chgModuleName}
                    onChange={(e) => setChgModuleName(e.target.value)}
                    placeholder="Ou nome do módulo"
                    required
                    className={fieldCls}
                  />
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={chgVersion}
                  onChange={(e) => setChgVersion(e.target.value)}
                  placeholder="Versão (ex.: 1.3.1)"
                  required
                  className={`font-mono ${fieldCls}`}
                />
                <select
                  value={chgType}
                  onChange={(e) => setChgType(e.target.value as typeof chgType)}
                  className={fieldCls}
                >
                  <option value="security">Segurança</option>
                  <option value="feature">Funcionalidade</option>
                  <option value="fix">Correção</option>
                  <option value="infra">Infraestrutura</option>
                  <option value="refactor">Refatoração</option>
                </select>
                <input
                  type="text"
                  value={chgCommitRef}
                  onChange={(e) => setChgCommitRef(e.target.value)}
                  placeholder="Ref. Commit / Tag"
                  className={`font-mono ${fieldCls}`}
                />
              </div>
              <textarea
                rows={3}
                value={chgSummary}
                onChange={(e) => setChgSummary(e.target.value)}
                placeholder="Descreva a alteração aplicada e o impacto operacional..."
                required
                className={`w-full ${fieldCls}`}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer"
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>Registar alteração</span>
              </button>
            </form>
          </div>

          {/* Modules List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {codeModules.map((m) => {
              const safeRepo = m.gitRepoUrl ? isSafeHttpUrl(m.gitRepoUrl) : null;
              return (
                <div key={m.id} className={`${cardCls} p-5 space-y-2`}>
                  <div className="flex items-start justify-between gap-2">
                    <h5 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {m.moduleName}
                    </h5>
                    <span className="font-mono text-xs font-semibold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                      v{m.version}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {m.filesSummary}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300">{m.purpose}</p>
                  {m.documentation && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{m.documentation}</p>
                  )}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      Responsável: {m.ownerName} ({m.ownerEmail})
                    </span>
                    {safeRepo ? (
                      <a
                        href={safeRepo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#0066FF] dark:text-[#38BDF8] hover:underline"
                      >
                        Repositório Git
                      </a>
                    ) : m.gitRepoUrl ? (
                      <span className="font-mono">{m.gitRepoUrl}</span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Changelog Timeline */}
          <div className={`${cardCls} overflow-hidden`}>
            <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Histórico de Desenvolvimento e Versões
              </h4>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {codeChanges.map((ch) => (
                <div
                  key={ch.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {ch.moduleName}{' '}
                      <span className="font-mono text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                        v{ch.version}
                      </span>{' '}
                      · {ch.changeType}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">{ch.changeSummary}</p>
                  </div>
                  <div className="text-left sm:text-right text-slate-400 shrink-0 tabular-nums">
                    <p>
                      {ch.authorName} ({ch.authorEmail})
                    </p>
                    <p className="font-mono">
                      {ch.commitRef ? `${ch.commitRef} · ` : ''}
                      {new Date(ch.createdAt).toLocaleDateString('pt-PT')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: CREDENCIAIS (SEM SEGREDOS) */}
      {subTab === 'credentials' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
            Política de Segredo Zero: esta secção regista apenas referências de variáveis de ambiente, finalidade e estado de presença no servidor (<span className="font-semibold">Configurada</span> ou <span className="font-semibold">Em falta</span>). Nenhum valor secreto é armazenado na base de dados, registado em logs ou enviado pela API.
          </div>

          <form onSubmit={handleSaveCredentialRef} className={`${cardCls} p-5 space-y-3`}>
            <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Registar Referência de Credencial ou Variável de Serviço
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={credService}
                onChange={(e) => setCredService(e.target.value)}
                placeholder="Nome do serviço (ex.: SMTP Institucional)"
                required
                className={fieldCls}
              />
              <input
                type="text"
                value={credEnvVar}
                onChange={(e) => setCredEnvVar(e.target.value.toUpperCase())}
                placeholder="Variável ENV (ex.: SMTP_PASSWORD)"
                required
                className={`font-mono ${fieldCls}`}
              />
              <select
                value={credEnv}
                onChange={(e) => setCredEnv(e.target.value as typeof credEnv)}
                className={fieldCls}
              >
                <option value="Produção">Ambiente: Produção</option>
                <option value="Desenvolvimento">Ambiente: Desenvolvimento</option>
                <option value="Partilhado">Ambiente: Partilhado</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={credPurpose}
                onChange={(e) => setCredPurpose(e.target.value)}
                placeholder="Finalidade técnica da credencial"
                required
                className={fieldCls}
              />
              <input
                type="text"
                value={credPolicy}
                onChange={(e) => setCredPolicy(e.target.value)}
                placeholder="Política de rotação (ex.: A cada 90 dias)"
                className={fieldCls}
              />
            </div>
            <input
              type="text"
              value={credNotes}
              onChange={(e) => setCredNotes(e.target.value)}
              placeholder="Notas operacionais (nunca cole segredos ou chaves aqui)"
              className={`w-full ${fieldCls}`}
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Guardar referência</span>
            </button>
          </form>

          <div className={`${cardCls} overflow-x-auto`}>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                <tr>
                  <th className="py-3 px-4">Serviço</th>
                  <th className="py-3 px-4">Variável de Ambiente</th>
                  <th className="py-3 px-4">Ambiente & Política</th>
                  <th className="py-3 px-4">Estado no Servidor</th>
                  <th className="py-3 px-4">Última Rotação</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {credentials.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900 dark:text-white">{c.serviceName}</p>
                      <p className="text-slate-500 dark:text-slate-400">{c.purpose}</p>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {c.envVarName}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                      {c.environment} · {c.rotationPolicy}
                    </td>
                    <td className="py-3.5 px-4 font-semibold">
                      {c.isConfigured ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Configurada (oculta)
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">Em falta</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500">
                      {c.lastRotatedAt
                        ? new Date(c.lastRotatedAt).toLocaleDateString('pt-PT')
                        : 'Não registada'}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleLogRotation(c.id)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                      >
                        Registar rotação
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 5: BASE DE DADOS & BACKUPS */}
      {subTab === 'database' && dbInspection && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Estado da ligação</p>
              <p className="mt-1 font-display text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {dbInspection.connection.status}
              </p>
              <p className="text-xs font-mono tabular-nums text-slate-500">
                Latência: {dbInspection.connection.latencyMs} ms
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Ligações PostgreSQL</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {dbInspection.connection.activeDbConnections}
              </p>
              <p className="text-xs font-mono tabular-nums text-slate-500">
                Pool: {dbInspection.connection.poolTotal} total / {dbInspection.connection.poolIdle} livres
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tabelas públicas</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {dbInspection.tables.length}
              </p>
            </div>
            <div className={`${cardCls} p-4`}>
              <p className="text-xs text-slate-500 dark:text-slate-400">Último backup registado</p>
              <p className="mt-1 font-display text-sm font-bold text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                {dbInspection.backups[0]
                  ? new Date(dbInspection.backups[0].createdAt).toLocaleString('pt-PT')
                  : 'Nenhum'}
              </p>
            </div>
          </div>

          {/* Schema & Relationships Explorer */}
          <div className={`${cardCls} overflow-hidden`}>
            <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Estrutura da Base de Dados, Tabelas e Relacionamentos
              </h4>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {dbInspection.tables.map((tbl) => {
                const isOpen = expandedTable === tbl.tableName;
                return (
                  <div key={tbl.tableName}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTable(isOpen ? null : tbl.tableName)
                      }
                      className="w-full px-5 py-3 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {tbl.tableName}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {tbl.columns.length} colunas · {tbl.foreignKeys.length} relações
                        </span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-[#0066FF] dark:text-[#38BDF8] shrink-0">
                        ~{tbl.rowCount} registos
                      </span>
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 pt-1 bg-slate-50/70 dark:bg-slate-950/60 space-y-2 text-xs">
                        {tbl.foreignKeys.length > 0 && (
                          <p className="text-slate-600 dark:text-slate-300">
                            Relacionamentos:{' '}
                            {tbl.foreignKeys
                              .map(
                                (fk) =>
                                  `${fk.column} → ${fk.referencesTable}.${fk.referencesColumn}`,
                              )
                              .join(' · ')}
                          </p>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                          {tbl.columns.map((col) => (
                            <div
                              key={col.name}
                              className="flex items-center justify-between rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                            >
                              <span className="font-mono text-slate-800 dark:text-slate-200">
                                {col.name}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {col.dataType}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Backups & Recovery Verification */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateBackup} className={`lg:col-span-4 ${cardCls} p-5 space-y-3`}>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Gerar Cópia Lógica de Segurança
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Cria um snapshot JSON sanitizado fora da pasta pública com integridade SHA-256 (hashes de palavras-passe e tokens de sessão ficam excluídos por segurança).
              </p>
              <textarea
                rows={3}
                value={backupNotes}
                onChange={(e) => setBackupNotes(e.target.value)}
                placeholder="Motivo ou observação da cópia (ex.: Pré-atualização v1.3)..."
                className={`w-full ${fieldCls}`}
              />
              <button
                type="submit"
                disabled={creatingBackup}
                className="w-full min-h-[40px] rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {creatingBackup ? 'A gerar snapshot...' : 'Gerar snapshot de segurança'}
              </button>
            </form>

            <div className={`lg:col-span-8 ${cardCls} overflow-hidden`}>
              <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5">
                <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Histórico de Backups & Estado de Recuperação
                </h4>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {dbInspection.backups.map((b) => (
                  <div key={b.id} className="p-4 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        #{b.id} · {b.backupType}
                      </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {b.status} · {b.recoveryStatus}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{b.notes}</p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      SHA-256: {b.checksumSha256.slice(0, 20)}... · {b.tableCount} tabelas ·{' '}
                      {b.recordCount} registos · {(b.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                      {new Date(b.createdAt).toLocaleString('pt-PT')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {b.hasDownloadableFile && (
                        <button
                          type="button"
                          onClick={() =>
                            void downloadAuthenticatedFile(
                              `/api/admin/security/backups/${b.id}/download`,
                              `river_radar_backup_${b.id}.json`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          <span>Descarregar JSON</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyBackupId(b.id);
                          setVerifyPhrase('');
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Verificar recuperação
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {verifyBackupId !== null && (
            <form
              onSubmit={handleVerifyBackupRecovery}
              className={`${cardCls} p-5 border-amber-300 dark:border-amber-800 space-y-3`}
            >
              <h5 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Confirmação Reforçada de Verificação / Recuperação (Backup #{verifyBackupId})
              </h5>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Operação restrita ao administrador principal. Escreva exactamente{' '}
                <span className="font-mono font-semibold">CONFIRMAR VERIFICACAO</span> para validar a integridade criptográfica do ponto de restauro.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={verifyPhrase}
                  onChange={(e) => setVerifyPhrase(e.target.value)}
                  placeholder="CONFIRMAR VERIFICACAO"
                  required
                  className={`flex-1 min-w-[220px] font-mono ${fieldCls}`}
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Confirmar verificação
                </button>
                <button
                  type="button"
                  onClick={() => setVerifyBackupId(null)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* SUBTAB 6: GESTÃO DOCUMENTAL TÉCNICA */}
      {subTab === 'documents' && (
        <div className="space-y-6">
          <form onSubmit={handleUploadTechDoc} className={`${cardCls} p-5 space-y-4`}>
            <div>
              <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Carregar Documento Técnico Protegido
              </h4>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Armazenado em cofre técnico isolado (PDF, PNG, JPG, MD ou TXT até 4 MB) com controlo individual de quem pode consultar, editar ou descarregar.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={tdTitle}
                onChange={(e) => setTdTitle(e.target.value)}
                placeholder="Título do documento técnico"
                required
                className={fieldCls}
              />
              <select
                value={tdCategory}
                onChange={(e) => setTdCategory(e.target.value)}
                className={fieldCls}
              >
                <option value="Especificação">Especificação</option>
                <option value="Diagrama">Diagrama</option>
                <option value="Manual">Manual</option>
                <option value="Relatório">Relatório</option>
                <option value="Política de Segurança">Política de Segurança</option>
              </select>
              <input
                type="text"
                value={tdVersion}
                onChange={(e) => setTdVersion(e.target.value)}
                placeholder="Versão (ex.: 1.0)"
                className={`font-mono ${fieldCls}`}
              />
            </div>
            <textarea
              rows={2}
              value={tdDesc}
              onChange={(e) => setTdDesc(e.target.value)}
              placeholder="Descrição e finalidade operacional..."
              className={`w-full ${fieldCls}`}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <input
                type="text"
                value={tdViewEmails}
                onChange={(e) => setTdViewEmails(e.target.value)}
                placeholder="E-mails com consulta (separados por vírgula)"
                className={fieldCls}
              />
              <input
                type="text"
                value={tdEditEmails}
                onChange={(e) => setTdEditEmails(e.target.value)}
                placeholder="E-mails com edição (separados por vírgula)"
                className={fieldCls}
              />
              <input
                type="text"
                value={tdDownloadEmails}
                onChange={(e) => setTdDownloadEmails(e.target.value)}
                placeholder="E-mails com descarga (separados por vírgula)"
                className={fieldCls}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tdAllowAll}
                  onChange={(e) => setTdAllowAll(e.target.checked)}
                />
                <span>Permitir consulta a todos os administradores com autorização de Segurança</span>
              </label>

              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{tdFileName || 'Selecionar ficheiro'}</span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.md,.txt"
                    onChange={handleTechDocFileChange}
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded-xl bg-[#0066FF] px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Guardar no cofre técnico
                </button>
              </div>
            </div>
          </form>

          <div className={`${cardCls} divide-y divide-slate-100 dark:divide-slate-800`}>
            {techDocs.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhum documento técnico guardado até ao momento. Carregue manuais, diagramas, especificações ou relatórios acima.
              </p>
            ) : (
              techDocs.map((doc) => {
                const isEditingPerms = editingTechDocId === doc.id;
                return (
                  <div key={doc.id} className="p-5 space-y-2 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {doc.title}{' '}
                          <span className="font-mono text-xs text-[#0066FF] dark:text-[#38BDF8] tabular-nums">
                            v{doc.version}
                          </span>
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {doc.category} · {doc.originalName} · {(doc.sizeBytes / 1024).toFixed(1)} KB · Por {doc.uploadedByEmail}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {doc.canDownload && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadAuthenticatedFile(
                                `/api/admin/security/documents/${doc.id}/download`,
                                doc.originalName,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Descarregar</span>
                          </button>
                        )}
                        {doc.canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTechDocId(isEditingPerms ? null : doc.id);
                                setEditTdVersion(doc.version);
                                setEditTdAllowAll(doc.allowAllSecurityAdmins);
                                setEditTdView(doc.allowedViewEmails.join(', '));
                                setEditTdEdit(doc.allowedEditEmails.join(', '));
                                setEditTdDownload(doc.allowedDownloadEmails.join(', '));
                              }}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Permissões
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTechDoc(doc.id)}
                              aria-label={`Remover ${doc.title}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {doc.description && (
                      <p className="text-slate-600 dark:text-slate-300">{doc.description}</p>
                    )}

                    <p className="font-mono text-[11px] text-slate-400">
                      SHA-256: {doc.sha256.slice(0, 24)}... · Acesso geral Segurança:{' '}
                      {doc.allowAllSecurityAdmins ? 'Sim' : 'Restrito por lista'}
                    </p>

                    {isEditingPerms && (
                      <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={editTdVersion}
                            onChange={(e) => setEditTdVersion(e.target.value)}
                            placeholder="Versão"
                            className={`font-mono ${fieldCls}`}
                          />
                          <input
                            type="text"
                            value={editTdView}
                            onChange={(e) => setEditTdView(e.target.value)}
                            placeholder="Consulta (e-mails)"
                            className={fieldCls}
                          />
                          <input
                            type="text"
                            value={editTdEdit}
                            onChange={(e) => setEditTdEdit(e.target.value)}
                            placeholder="Edição (e-mails)"
                            className={fieldCls}
                          />
                          <input
                            type="text"
                            value={editTdDownload}
                            onChange={(e) => setEditTdDownload(e.target.value)}
                            placeholder="Descarga (e-mails)"
                            className={fieldCls}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={editTdAllowAll}
                              onChange={(e) => setEditTdAllowAll(e.target.checked)}
                            />
                            <span>Permitir consulta a todos os admins de Segurança</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => void handleUpdateTechDocPerms(doc.id)}
                            className="rounded-lg bg-[#0066FF] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
                          >
                            Atualizar permissões
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
