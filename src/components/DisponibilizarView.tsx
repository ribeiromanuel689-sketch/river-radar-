import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileUp,
  Handshake,
  Link2,
  Loader2,
  Send,
  Share2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  BROAD_TRAINING_AREAS,
  IMPORTANT_INFO_CATEGORIES,
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_MODALITIES,
  OPPORTUNITY_SCOPES,
  PARTNERSHIP_TYPES,
  normalizeBroadArea,
} from '../shared/constants.ts';
import type {
  OpportunitySubmissionItem,
  PartnershipProposalItem,
  UserProfile,
} from '../types/riverRadar.ts';

interface DisponibilizarViewProps {
  profile: UserProfile | null;
  initialShareData?: { title?: string; text?: string; url?: string } | null;
  onClearInitialShare?: () => void;
  onOpenOpportunity?: (opportunityId: number) => void;
}

type DisponibilizarTab = 'submission' | 'partnership' | 'share';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Erro ao ler ficheiro.'));
    reader.readAsDataURL(file);
  });
}

function getSubmissionDisplayBadge(status: string): { label: string; className: string } {
  if (status === 'Publicado' || status === 'Aprovado') {
    return {
      label: 'Publicada',
      className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (status === 'Precisa de ajuste') {
    return {
      label: 'Precisa de ajuste',
      className: 'bg-red-500/15 text-red-700 dark:text-red-300',
    };
  }
  if (status === 'Recusado') {
    return {
      label: 'Recusada',
      className: 'bg-red-500/15 text-red-700 dark:text-red-300',
    };
  }
  return {
    label: 'Em verificação',
    className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  };
}

function getPartnershipStatusClass(status: string): string {
  if (status === 'Aprovada' || status === 'Ativa') {
    return 'text-emerald-700 dark:text-emerald-300';
  }
  if (status === 'Recusada') {
    return 'text-red-700 dark:text-red-300';
  }
  return 'text-amber-700 dark:text-amber-300';
}

export const DisponibilizarView: React.FC<DisponibilizarViewProps> = ({
  profile,
  initialShareData,
  onClearInitialShare,
  onOpenOpportunity,
}) => {
  const [tab, setTab] = useState<DisponibilizarTab>(() =>
    initialShareData?.url || initialShareData?.title ? 'share' : 'submission',
  );
  const [step, setStep] = useState<1 | 2 | 3>(1);

  useBackHandler(
    tab === 'submission' && step >= 2,
    () => setStep(1),
    'disp-step-2',
  );
  useBackHandler(
    tab === 'submission' && step === 3,
    () => setStep(2),
    'disp-step-3',
  );

  const [submissions, setSubmissions] = useState<OpportunitySubmissionItem[]>([]);
  const [partnerships, setPartnerships] = useState<PartnershipProposalItem[]>([]);
  const [loadingLists, setLoadingLists] = useState(true);

  // 3-step form state (used both for create and "Editar e reenviar")
  const [editingSubmissionId, setEditingSubmissionId] = useState<number | null>(null);
  const [itemType, setItemType] = useState<'opportunity' | 'important_info'>('opportunity');
  const [category, setCategory] = useState<string>(OPPORTUNITY_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [area, setArea] = useState<string>(
    profile?.primaryArea ? normalizeBroadArea(profile.primaryArea) : BROAD_TRAINING_AREAS[0],
  );
  const [institution, setInstitution] = useState('');
  const [officialUrl, setOfficialUrl] = useState('');
  const [deadline, setDeadline] = useState('Aberto');
  const [location, setLocation] = useState(
    profile?.province ? `${profile.province}, Angola` : 'Luanda, Angola',
  );
  const [scope, setScope] = useState<string>(OPPORTUNITY_SCOPES[0]);
  const [modality, setModality] = useState<string>(OPPORTUNITY_MODALITIES[0]);
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [supportDocFile, setSupportDocFile] = useState<File | null>(null);
  const [submittingSub, setSubmittingSub] = useState(false);

  // Partnership form state
  const [orgName, setOrgName] = useState('');
  const [contactName, setContactName] = useState(profile?.fullName || '');
  const [contactEmail, setContactEmail] = useState(
    profile?.email && !profile.email.endsWith('@phone.riverradar.ao') ? profile.email : '',
  );
  const [contactPhone, setContactPhone] = useState(profile?.phone || '+244 ');
  const [partnershipType, setPartnershipType] = useState<string>(PARTNERSHIP_TYPES[0]);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [integrationMethod, setIntegrationMethod] = useState('API / Web Share');
  const [proposalSummary, setProposalSummary] = useState('');
  const [submittingPartner, setSubmittingPartner] = useState(false);

  // Direct Share / API ingest state
  const [shareTitle, setShareTitle] = useState(initialShareData?.title || '');
  const [shareText, setShareText] = useState(initialShareData?.text || '');
  const [shareUrl, setShareUrl] = useState(initialShareData?.url || '');
  const [submittingShare, setSubmittingShare] = useState(false);
  const [copiedQuickLink, setCopiedQuickLink] = useState(false);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (
      initialShareData &&
      (initialShareData.url || initialShareData.title || initialShareData.text)
    ) {
      setTab('share');
      setShareTitle(initialShareData.title || '');
      setShareText(initialShareData.text || '');
      setShareUrl(initialShareData.url || '');
      if (initialShareData.title) setTitle(initialShareData.title);
      if (initialShareData.text) setDescription(initialShareData.text);
      if (initialShareData.url) setOfficialUrl(initialShareData.url);
    }
  }, [initialShareData]);

  const loadMine = useCallback(async () => {
    if (!profile) {
      setLoadingLists(false);
      return;
    }
    try {
      const [subRes, partRes] = await Promise.all([
        authFetch('/api/submissions/mine'),
        authFetch('/api/partnerships/mine'),
      ]);
      if (subRes.ok) {
        setSubmissions((await subRes.json()).submissions ?? []);
      }
      if (partRes.ok) {
        const partJson = await partRes.json();
        setPartnerships(partJson.proposals ?? partJson.partnerships ?? []);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingLists(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const resetSubmissionForm = () => {
    setEditingSubmissionId(null);
    setStep(1);
    setTitle('');
    setInstitution('');
    setOfficialUrl('');
    setDescription('');
    setImageUrl('');
    setImageFile(null);
    setSupportDocFile(null);
    setDeadline('Aberto');
  };

  const handleStartEditSubmission = (sub: OpportunitySubmissionItem) => {
    setTab('submission');
    setEditingSubmissionId(sub.id);
    setItemType(sub.itemType === 'important_info' ? 'important_info' : 'opportunity');
    setCategory(sub.category || OPPORTUNITY_CATEGORIES[0]);
    setTitle(sub.title || '');
    setArea(sub.area ? normalizeBroadArea(sub.area) : BROAD_TRAINING_AREAS[0]);
    setInstitution(sub.institution || '');
    setOfficialUrl(sub.officialUrl || '');
    setDeadline(sub.deadline || 'Aberto');
    setLocation(sub.location || 'Luanda, Angola');
    setScope(sub.scope || OPPORTUNITY_SCOPES[0]);
    setModality(sub.modality || OPPORTUNITY_MODALITIES[0]);
    setDescription(sub.description || '');
    setImageUrl(sub.imageUrl || '');
    setImageFile(null);
    setSupportDocFile(null);
    setStep(1);
    setErrorMsg(null);
    setFeedbackMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNextStep = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (!title.trim() || !institution.trim() || !officialUrl.trim()) {
        setErrorMsg('Preencha o título oficial, a instituição e a ligação HTTPS para continuar.');
        return;
      }
      if (!/^https?:\/\//i.test(officialUrl.trim())) {
        setErrorMsg('Indique uma ligação oficial válida iniciada por https://');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
    }
  };

  const handleSubmitOpportunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      handleNextStep();
      return;
    }
    if (!description.trim() || description.trim().length < 15) {
      setErrorMsg('Adicione uma descrição detalhada (requisitos, benefícios e instruções).');
      return;
    }

    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubmittingSub(true);
    try {
      let imageBase64: string | undefined;
      let imageFileName: string | undefined;
      if (imageFile) {
        if (imageFile.size > 3 * 1024 * 1024) {
          setErrorMsg('A imagem excede o limite de 3 MB.');
          setSubmittingSub(false);
          return;
        }
        imageBase64 = await readFileAsDataUrl(imageFile);
        imageFileName = imageFile.name;
      }

      let supportDocumentBase64: string | undefined;
      let supportDocumentName: string | undefined;
      if (supportDocFile) {
        if (supportDocFile.size > 2 * 1024 * 1024) {
          setErrorMsg('O documento de suporte excede o limite de 2 MB.');
          setSubmittingSub(false);
          return;
        }
        supportDocumentBase64 = await readFileAsDataUrl(supportDocFile);
        supportDocumentName = supportDocFile.name;
      }

      const payload = {
        itemType,
        category,
        title: title.trim(),
        area,
        institution: institution.trim(),
        officialUrl: officialUrl.trim(),
        deadline: deadline.trim() || 'Aberto',
        location: location.trim() || 'Luanda, Angola',
        scope,
        modality,
        description: description.trim(),
        imageUrl: imageUrl.trim() || undefined,
        imageBase64,
        imageFileName,
        supportDocumentBase64,
        supportDocumentName,
      };

      const url = editingSubmissionId
        ? `/api/submissions/${editingSubmissionId}`
        : '/api/submissions';
      const method = editingSubmissionId ? 'PATCH' : 'POST';

      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível enviar a solicitação.');
        return;
      }
      setFeedbackMsg(
        data.message ||
          (editingSubmissionId
            ? 'Solicitação atualizada e reenviada para verificação.'
            : 'Solicitação enviada para verificação.'),
      );
      resetSubmissionForm();
      await loadMine();
    } catch {
      setErrorMsg('Erro de ligação ao enviar submissão.');
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleSubmitPartnership = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubmittingPartner(true);
    try {
      const res = await authFetch('/api/partnerships', {
        method: 'POST',
        body: JSON.stringify({
          organizationName: orgName,
          contactName,
          contactEmail,
          contactPhone,
          partnershipType,
          websiteUrl,
          integrationMethod,
          proposalSummary,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível registar a proposta de parceria.');
        return;
      }
      setFeedbackMsg(data.message || 'Proposta de parceria registada.');
      setOrgName('');
      setWebsiteUrl('');
      setProposalSummary('');
      await loadMine();
    } catch {
      setErrorMsg('Erro de ligação ao enviar proposta de parceria.');
    } finally {
      setSubmittingPartner(false);
    }
  };

  const handleIngestShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubmittingShare(true);
    try {
      const res = await authFetch('/api/ingest/share', {
        method: 'POST',
        body: JSON.stringify({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
          sourceChannel: 'web_share_target',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Ligação inválida ou rejeitada.');
        return;
      }
      setFeedbackMsg(data.message || 'Ligação partilhada registada para validação.');
      setShareTitle('');
      setShareText('');
      setShareUrl('');
      onClearInitialShare?.();
      await loadMine();
    } catch {
      setErrorMsg('Erro ao processar partilha direta.');
    } finally {
      setSubmittingShare(false);
    }
  };

  const quickShareLink =
    typeof window !== 'undefined' && shareUrl.trim()
      ? `${window.location.origin}/?shareUrl=${encodeURIComponent(shareUrl.trim())}${shareTitle.trim() ? `&shareTitle=${encodeURIComponent(shareTitle.trim())}` : ''}`
      : '';

  const handleCopyQuickLink = async () => {
    if (!quickShareLink || !navigator.clipboard) return;
    await navigator.clipboard.writeText(quickShareLink).catch(() => undefined);
    setCopiedQuickLink(true);
    setTimeout(() => setCopiedQuickLink(false), 2000);
  };

  const categoryList =
    itemType === 'important_info' ? IMPORTANT_INFO_CATEGORIES : OPPORTUNITY_CATEGORIES;

  return (
    <section className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2583C5]">
          Descobrir. Verificar. Organizar. Informar. Transformar.
        </p>
        <h2 className="font-display text-2xl font-bold text-[#172B40] dark:text-white">
          Divulgação, Parcerias e Partilha Direta
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed max-w-2xl">
          Submeta oportunidades oficiais, proponha parcerias institucionais ou partilhe links
          diretamente de outras aplicações para validação e publicação.
        </p>
      </div>

      {/* 3 Clean Action Tabs */}
      <div className="flex items-center gap-5 overflow-x-auto">
        {[
          { id: 'submission' as DisponibilizarTab, label: 'Solicitar Publicação', icon: FileUp },
          { id: 'partnership' as DisponibilizarTab, label: 'Parcerias', icon: Handshake },
          { id: 'share' as DisponibilizarTab, label: 'Partilha Direta & API', icon: Share2 },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrorMsg(null);
                setFeedbackMsg(null);
              }}
              className={`min-h-[44px] inline-flex items-center gap-2 pb-1 text-xs font-semibold border-b-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
                  : 'border-transparent text-[#64748B] hover:text-[#172B40] dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 text-[#2583C5]" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {feedbackMsg && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* TAB 1: SOLICITAR PUBLICAÇÃO (3-STEP WIZARD) */}
      {tab === 'submission' && (
        <div className="space-y-8">
          <form onSubmit={handleSubmitOpportunity} className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
                  {editingSubmissionId
                    ? 'Editar e reenviar solicitação'
                    : 'Nova Solicitação de Publicação'}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Passo {step} de 3 ·{' '}
                  {step === 1
                    ? 'Identificação'
                    : step === 2
                      ? 'Classificação'
                      : 'Detalhes e Provas'}
                </p>
              </div>
              {editingSubmissionId && (
                <button
                  type="button"
                  onClick={resetSubmissionForm}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-[#475569] dark:text-slate-300 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancelar edição</span>
                </button>
              )}
            </div>

            {/* Minimal step progress indicator */}
            <div className="flex items-center gap-2">
              {([1, 2, 3] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    if (s < step || (s === 2 && title.trim() && institution.trim() && officialUrl.trim())) {
                      setStep(s);
                    }
                  }}
                  className={`flex-1 h-1.5 rounded-full transition-colors cursor-pointer ${
                    s <= step ? 'bg-[#123D65] dark:bg-[#2583C5]' : 'bg-slate-200 dark:bg-slate-800'
                  }`}
                  aria-label={`Ir para passo ${s}`}
                />
              ))}
            </div>

            {step === 1 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Título oficial *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Bolsa de Mérito em Engenharia de Software 2027"
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white border border-transparent focus:border-[#2583C5] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Instituição / Entidade *
                  </label>
                  <input
                    type="text"
                    required
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="Ex.: INAGBE, MINTTICS, Sonangol..."
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white border border-transparent focus:border-[#2583C5] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Ligação oficial (HTTPS) *
                  </label>
                  <input
                    type="url"
                    required
                    value={officialUrl}
                    onChange={(e) => setOfficialUrl(e.target.value)}
                    placeholder="https://instituicao.gov.ao/edital"
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white border border-transparent focus:border-[#2583C5] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Tipo de publicação
                  </label>
                  <select
                    value={itemType}
                    onChange={(e) => {
                      const next = e.target.value as 'opportunity' | 'important_info';
                      setItemType(next);
                      setCategory(
                        next === 'important_info'
                          ? IMPORTANT_INFO_CATEGORIES[0]
                          : OPPORTUNITY_CATEGORIES[0],
                      );
                    }}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  >
                    <option value="opportunity">Oportunidade</option>
                    <option value="important_info">Notícia / Informação Importante</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Categoria
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  >
                    {categoryList.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Área principal
                  </label>
                  <select
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  >
                    {BROAD_TRAINING_AREAS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Âmbito
                  </label>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  >
                    {OPPORTUNITY_SCOPES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Modalidade
                  </label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  >
                    {OPPORTUNITY_MODALITIES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Localização
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Prazo / Data limite
                  </label>
                  <input
                    type="text"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    placeholder="Ex.: 2027-03-31 ou Aberto"
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  />
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Descrição detalhada (requisitos, benefícios e instruções) *
                  </label>
                  <textarea
                    required
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Descreva os requisitos, benefícios e critérios oficiais da oportunidade..."
                    className="w-full rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 text-sm text-[#172B40] dark:text-white border border-transparent focus:border-[#2583C5] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Imagem de capa (PNG/JPG/WebP até 3 MB)
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-[#64748B] file:mr-3 file:rounded-full file:border-0 file:bg-[#2583C5]/10 file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-[#123D65] cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Documento de suporte (PDF/PNG/JPG até 2 MB)
                  </label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                    onChange={(e) => setSupportDocFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-[#64748B] file:mr-3 file:rounded-full file:border-0 file:bg-[#2583C5]/10 file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-[#123D65] cursor-pointer"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                    Ou URL oficial da imagem (opcional)
                  </label>
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-5 py-2 text-sm font-medium text-[#172B40] dark:text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Anterior</span>
                </button>
              ) : (
                <span />
              )}

              {step < 3 ? (
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-6 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  <span>Seguinte</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submittingSub}
                  className="min-h-[46px] inline-flex items-center gap-2 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer"
                >
                  {submittingSub ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>A enviar...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>
                        {editingSubmissionId ? 'Guardar e reenviar' : 'Enviar para verificação'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </form>

          {/* User submission status tracker */}
          <div className="pt-4 space-y-4">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#2583C5]" />
              <span>Estado das minhas submissões</span>
            </h3>

            {loadingLists ? (
              <p className="text-xs text-[#64748B]">A carregar histórico...</p>
            ) : submissions.length === 0 ? (
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Ainda não submeteu nenhuma oportunidade para revisão
              </p>
            ) : (
              <div className="space-y-3">
                {submissions.map((sub) => {
                  const badge = getSubmissionDisplayBadge(sub.status);
                  const needsFix = sub.status === 'Precisa de ajuste';
                  return (
                    <div
                      key={sub.id}
                      className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className={`font-semibold px-2.5 py-0.5 rounded-full ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="text-[#64748B] dark:text-slate-400">
                            {sub.category} · {sub.institution}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-[#172B40] dark:text-white">
                          {sub.title}
                        </p>
                        {sub.adminNotes && (
                          <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed">
                            Nota da moderação: {sub.adminNotes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {needsFix && (
                          <button
                            type="button"
                            onClick={() => handleStartEditSubmission(sub)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#123D65] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar e reenviar</span>
                          </button>
                        )}
                        {sub.publishedOpportunityId && onOpenOpportunity && (
                          <button
                            type="button"
                            onClick={() => onOpenOpportunity(sub.publishedOpportunityId!)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 px-4 py-1.5 text-xs font-semibold text-[#123D65] dark:text-sky-300 cursor-pointer"
                          >
                            <span>Ver publicada</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PARCERIAS */}
      {tab === 'partnership' && (
        <div className="space-y-8">
          <form onSubmit={handleSubmitPartnership} className="space-y-4">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#2583C5]" />
              <span>Propor Parceria Institucional</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Nome da instituição / empresa *
                </label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Universidade, empresa ou ONG"
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Pessoa de contacto *
                </label>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  E-mail institucional *
                </label>
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="parcerias@instituicao.ao"
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Telefone (+244)
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Tipo de parceria
                </label>
                <select
                  value={partnershipType}
                  onChange={(e) => setPartnershipType(e.target.value)}
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                >
                  {PARTNERSHIP_TYPES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Método de integração
                </label>
                <select
                  value={integrationMethod}
                  onChange={(e) => setIntegrationMethod(e.target.value)}
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                >
                  <option value="API / Web Share">API / Web Share</option>
                  <option value="Feed RSS / Atom">Feed RSS / Atom</option>
                  <option value="Portal Web / Formulário">Portal Web / Formulário</option>
                  <option value="Contacto Direto">Contacto Direto</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Website oficial (opcional)
                </label>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                  Resumo da proposta *
                </label>
                <textarea
                  required
                  rows={4}
                  value={proposalSummary}
                  onChange={(e) => setProposalSummary(e.target.value)}
                  placeholder="Descreva os programas, bolsas ou vagas a divulgar..."
                  className="w-full rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 text-sm text-[#172B40] dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingPartner}
                className="min-h-[46px] inline-flex items-center gap-2 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {submittingPartner ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>Enviar proposta</span>
              </button>
            </div>
          </form>

          {partnerships.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
                Propostas registadas
              </h3>
              <div className="space-y-3">
                {partnerships.map((p) => (
                  <div key={p.id} className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900/70 p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#172B40] dark:text-white">
                        {p.organizationName}
                      </span>
                      <span className={`text-[11px] font-bold ${getPartnershipStatusClass(p.status)}`}>
                        {p.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B]">
                      {p.partnershipType} · {p.integrationMethod}
                    </p>
                    {p.adminNotes && (
                      <p className="text-xs text-[#475569] dark:text-slate-300">
                        Resposta: {p.adminNotes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PARTILHA DIRETA & API */}
      {tab === 'share' && (
        <div className="space-y-5">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#2583C5]" />
              <span>Partilha Direta & Integração Externa</span>
            </h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
              Partilhe ligações oficiais diretamente de outras aplicações ou gere um link rápido
              para enviar conteúdo diretamente à fila de verificação do River Radar.
            </p>
          </div>

          <form onSubmit={handleIngestShare} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                URL partilhado *
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
                <input
                  type="url"
                  required
                  value={shareUrl}
                  onChange={(e) => setShareUrl(e.target.value)}
                  placeholder="https://portal.exemplo.ao/oportunidade"
                  className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 pl-11 pr-4 py-2.5 text-sm text-[#172B40] dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                Título / Assunto
              </label>
              <input
                type="text"
                value={shareTitle}
                onChange={(e) => setShareTitle(e.target.value)}
                placeholder="Título da oportunidade ou notícia"
                className="w-full min-h-[46px] rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-2.5 text-sm text-[#172B40] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] dark:text-slate-300 mb-1.5">
                Notas ou texto partilhado
              </label>
              <textarea
                rows={3}
                value={shareText}
                onChange={(e) => setShareText(e.target.value)}
                placeholder="Contexto extra sobre a publicação..."
                className="w-full rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 px-4 py-3 text-sm text-[#172B40] dark:text-white"
              />
            </div>

            {quickShareLink && (
              <div className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 space-y-2 text-xs">
                <p className="font-semibold text-[#123D65] dark:text-sky-300">
                  Link rápido de partilha gerado:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate font-mono text-[11px] text-[#475569] dark:text-slate-300">
                    {quickShareLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyQuickLink()}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-full bg-[#123D65] px-3 py-1 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                  >
                    {copiedQuickLink ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedQuickLink ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingShare}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-6 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {submittingShare ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
                <span>Enviar ligação para validação</span>
              </button>
            </div>
          </form>

          <div className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 text-xs text-[#475569] dark:text-slate-300 space-y-1.5">
            <p className="font-bold text-[#123D65] dark:text-sky-300">
              Endpoint técnico para parceiros:
            </p>
            <code className="block font-mono text-[11px] text-[#172B40] dark:text-slate-200 break-all">
              POST /api/ingest/share {'{ "title": "...", "text": "...", "url": "https://..." }'}
            </code>
          </div>
        </div>
      )}
    </section>
  );
};
