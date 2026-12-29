export interface UserExperienceRecord {
  id: string;
  type: string;
  title: string;
  organization: string;
  description: string;
}

export interface UserSkillRecord {
  name: string;
  category: string;
  level: 'Iniciante' | 'Intermédio' | 'Avançado';
}

export interface UserQualificationRecord {
  id: string;
  type: string;
  title: string;
  issuer: string;
  url: string;
}

export interface UserNotificationPreferences {
  opportunities: boolean;
  importantInfo: boolean;
  deadlines: boolean;
  inAppEnabled?: boolean;
  frequency?: 'imediata' | 'diaria' | 'semanal';
  categories: string[];
  areas?: string[];
  subareas?: string[];
  specialties?: string[];
  scopes?: string[];
  modalities?: string[];
}

export interface Opportunity {
  id: number;
  itemType: 'opportunity' | 'important_info';
  language: string;
  title: string;
  slug: string;
  description: string;
  institution: string;
  category: string;
  area?: string;
  specialties?: string[];
  scope: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  modality: string;
  experienceLevel: string;
  requirements: string[];
  benefits: string[];
  interests: string[];
  deadline: string;
  publishedAt: string | null;
  lastVerifiedAt: string;
  status: string;
  verificationStatus: string;
  sourceId: number | null;
  sourceUrl: string;
  sourceChannel: string;
  contentHash: string;
  imageUrl: string | null;
  imageOrigin: string | null;
  imageRights: string | null;
  translatedTitlePt?: string | null;
  translatedDescriptionPt?: string | null;
  translatedRequirementsPt?: string[];
  translatedBenefitsPt?: string[];
  translatedAt?: string | null;
  featured: boolean;
  createdAt: string;
}

export interface HiddenSourceItem {
  feedbackId: number;
  institution: string;
  createdAt: string;
}

export interface OpportunityReportAdminItem {
  id: number;
  opportunityId: number;
  opportunityTitle: string;
  opportunityInstitution: string;
  reporterEmail: string;
  reason: string;
  details: string;
  status: 'Pendente' | 'Em análise' | 'Resolvida' | 'Rejeitada';
  createdAt: string;
}

export interface RecommendationMatch {
  opportunityId: number;
  compatibilityLabel:
    | 'Elevada compatibilidade'
    | 'Compatível com o seu perfil'
    | 'Adequada a principiantes'
    | 'Informação insuficiente para confirmar elegibilidade';
  canConfirmEligibility: boolean;
  explanation: string;
  score: number;
  isAreaCompatible?: boolean;
}

export interface SourceItem {
  id: number;
  name: string;
  platform: string;
  url: string;
  regionFocus: string;
  originType?: 'official_direct' | 'indirect_aggregated' | 'restricted_platform' | string;
  credibilityScore: number;
  status: string;
  collectionStatus?: string;
  supportsAutoCollection?: boolean;
  lastCheckedAt: string;
  lastSuccessAt?: string | null;
  lastError?: string;
  consecutiveFailures?: number;
  itemsCollected: number;
}

export interface SourceCollectionRunItem {
  id: number;
  sourceId: number | null;
  sourceName: string;
  originType: string;
  status: string;
  itemsEvaluated: number;
  itemsAdded: number;
  duplicatesSkipped: number;
  errorMessage: string;
  durationMs: number;
  createdAt: string;
}

export interface PushDeliveryLogItem {
  id: number;
  userId: number | null;
  subscriptionId: number | null;
  opportunityId: number | null;
  title: string;
  status: string;
  httpStatus: number | null;
  errorMessage: string;
  createdAt: string;
}

export interface PushDiagnosticsSummary {
  vapidConfigured: boolean;
  activeSubscriptionsCount: number;
  usersWithPushEnabled: number;
  recentLogs: PushDeliveryLogItem[];
}

export interface MediaAsset {
  id: number;
  slot: 'home_hero' | 'opportunity_cover' | 'institutional_banner';
  opportunityId: number | null;
  title: string;
  imageUrl: string;
  sourceOrigin: string;
  usageRights: string;
  uploadedByEmail: string;
  isActive: boolean;
  createdAt: string;
}

export interface CategoryConfig {
  id: number;
  name: string;
  kind: 'opportunity_category' | 'acting_area' | 'specialty';
  parentArea?: string | null;
  isActive: boolean;
}

export interface SystemSetting {
  key: string;
  value: string;
  updatedAt: string;
}

export interface UserDocumentItem {
  id: number;
  title: string;
  docType: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  username?: string | null;
  phone?: string | null;
  emailVerified?: boolean;
  authProvider?: string;
  fullName: string;
  bio?: string;
  avatarUrl?: string | null;
  role: 'student' | 'admin';
  securityAccess?: boolean;
  primaryArea: string;
  specialty?: string;
  areasOfInterest: string[];
  specialties?: string[];
  preferredCategories?: string[];
  educationLevel: string;
  institutionName: string;
  courseName: string;
  studyStatus: string;
  province: string;
  municipality?: string;
  preferredLanguage?: string;
  dataSaverMode?: boolean;
  interests: string[];
  experiences: UserExperienceRecord[];
  skills: UserSkillRecord[];
  qualifications: UserQualificationRecord[];
  objectives: string[];
  privacyShareQualifications: boolean;
  onboardingCompleted: boolean;
  notifyEmail: boolean;
  notifyPush: boolean;
  notificationPreferences?: UserNotificationPreferences;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number | null;
  opportunityId: number | null;
  itemType?: 'opportunity' | 'important_info';
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  isHidden?: boolean;
  createdAt: string;
  institution?: string | null;
  category?: string | null;
  scope?: string | null;
  modality?: string | null;
  imageUrl?: string | null;
  sourceUrl?: string | null;
  deadline?: string | null;
  verificationStatus?: string | null;
  language?: string | null;
  translatedTitlePt?: string | null;
  translatedDescriptionPt?: string | null;
  opportunityTitle?: string | null;
  opportunitySummary?: string | null;
}

export interface AuditLogItem {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface AdminOverview {
  totalOpportunities: number;
  importantInfoCount?: number;
  confirmedOpportunities: number;
  pendingOpportunities: number;
  suspiciousOrExpired: number;
  pendingReports?: number;
  totalSources: number;
  activeSources: number;
  totalUsers: number;
  totalAuditLogs: number;
  totalMediaAssets: number;
}

export interface AnalyzedResult {
  title: string;
  institution: string;
  description: string;
  category: string;
  area?: string;
  specialties?: string[];
  scope: string;
  location: string;
  modality: string;
  experienceLevel: string;
  deadline: string;
  publishedAt: string | null;
  requirements: string[];
  benefits: string[];
  interests: string[];
  verificationStatus:
    | 'Confirmada'
    | 'Pendente de verificação'
    | 'Expirada'
    | 'Suspeita ou rejeitada';
  credibilityRationale: string;
  isDuplicate: boolean;
  duplicateReason: string | null;
}

export type OpportunitySortOrder = 'priority' | 'newest' | 'oldest' | 'deadline';

export type AppView =
  | 'home'
  | 'explore'
  | 'important-info'
  | 'hub'
  | 'chat'
  | 'map'
  | 'saved'
  | 'notifications'
  | 'help'
  | 'profile'
  | 'profile-photo-bio'
  | 'profile-personal'
  | 'profile-primary-area'
  | 'profile-areas-specialties'
  | 'profile-opportunity-types'
  | 'profile-education'
  | 'profile-experience'
  | 'profile-skills'
  | 'profile-qualifications'
  | 'profile-preferences'
  | 'settings'
  | 'disponibilizar'
  | 'privacy'
  | 'admin';

export type SubmissionStatus =
  | 'Recebido'
  | 'Em análise'
  | 'Publicado'
  | 'Precisa de ajuste'
  | 'Recusado';

export interface OpportunitySubmissionItem {
  id: number;
  userId: number;
  submitterName?: string;
  submitterEmail?: string;
  itemType: 'opportunity' | 'important_info';
  category: string;
  title: string;
  area: string;
  description: string;
  institution: string;
  officialUrl: string;
  deadline: string;
  location: string;
  scope: string;
  modality: string;
  imageUrl: string | null;
  supportDocumentName: string | null;
  status: SubmissionStatus;
  adminNotes: string;
  publishedOpportunityId: number | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PartnershipProposalItem {
  id: number;
  userId: number | null;
  organizationName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  partnershipType: string;
  websiteUrl: string;
  proposalSummary: string;
  integrationMethod: string;
  status: 'Recebido' | 'Em análise' | 'Aprovado' | 'Recusado';
  adminNotes: string;
  reviewedByEmail: string | null;
  createdAt: string;
}

export interface ChatPeer {
  id: number;
  uid: string;
  fullName: string;
  role: 'student' | 'admin';
  province: string;
  primaryArea: string;
  specialty?: string;
  isOnline?: boolean;
}

export interface ChatMessageItem {
  id: number;
  conversationId: number;
  senderId: number;
  senderName: string;
  body: string;
  sharedUrl: string | null;
  sharedTitle: string | null;
  sharedOpportunityId: number | null;
  deliveredAt: string;
  readAt: string | null;
  createdAt: string;
}

export interface ChatConversationItem {
  id: number;
  type: 'direct' | 'support';
  title: string;
  lastMessageAt: string;
  createdAt: string;
  peers: ChatPeer[];
  lastMessage: ChatMessageItem | null;
  unreadCount: number;
}

export interface LiveSessionItem {
  id: number;
  title: string;
  description: string;
  speaker: string;
  institution: string;
  area: string;
  streamUrl: string;
  mediaType: 'video' | 'audio';
  status: 'live' | 'scheduled' | 'ended';
  scheduledAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  reminderSet?: boolean;
  reminderCount?: number;
  messageCount?: number;
}

export interface LiveSessionMessageItem {
  id: number;
  sessionId: number;
  userId: number;
  userName: string;
  userAvatarUrl?: string | null;
  body: string;
  messageType: 'comment' | 'question' | 'reaction';
  emoji: string | null;
  createdAt: string;
}

export interface SecurityAppDocItem {
  id: number;
  sectionKey: string;
  title: string;
  summary: string;
  content: string;
  version: string;
  updatedByEmail: string;
  updatedAt: string;
}

export interface SecurityCodeModuleItem {
  id: number;
  moduleName: string;
  filesSummary: string;
  purpose: string;
  documentation: string;
  version: string;
  gitRepoUrl: string;
  ownerName: string;
  ownerEmail: string;
  updatedAt: string;
  createdAt: string;
}

export interface SecurityCodeChangeItem {
  id: number;
  moduleId: number | null;
  moduleName: string;
  version: string;
  changeType: 'feature' | 'security' | 'fix' | 'infra' | 'refactor';
  changeSummary: string;
  commitRef: string;
  authorName: string;
  authorEmail: string;
  createdAt: string;
}

export interface SecurityCredentialRefItem {
  id: number;
  serviceName: string;
  envVarName: string;
  environment: string;
  purpose: string;
  rotationPolicy: string;
  lastRotatedAt: string | null;
  ownerEmail: string;
  notes: string;
  isConfigured: boolean;
  createdAt: string;
}

export interface SecurityDbBackupItem {
  id: number;
  backupType: string;
  status: string;
  recoveryStatus: string;
  checksumSha256: string;
  sizeBytes: number;
  tableCount: number;
  recordCount: number;
  hasDownloadableFile: boolean;
  notes: string;
  createdByEmail: string;
  createdAt: string;
}

export interface SecurityIncidentItem {
  id: number;
  title: string;
  category: string;
  severity: 'Baixa' | 'Média' | 'Alta' | 'Crítica';
  status: 'Aberto' | 'Em análise' | 'Resolvido';
  description: string;
  resolutionNotes: string;
  reportedByEmail: string;
  resolvedByEmail: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface SecurityDocumentItem {
  id: number;
  title: string;
  category: string;
  description: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  version: string;
  allowAllSecurityAdmins: boolean;
  allowedViewEmails: string[];
  allowedEditEmails: string[];
  allowedDownloadEmails: string[];
  uploadedByEmail: string;
  updatedByEmail: string;
  updatedAt: string;
  createdAt: string;
  canEdit: boolean;
  canDownload: boolean;
}

export interface SecurityDatabaseTableInfo {
  tableName: string;
  columns: Array<{ name: string; dataType: string; nullable: boolean }>;
  rowCount: number;
  foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
}

export interface SecurityMonitoringData {
  services: Array<{
    name: string;
    status: 'Operacional' | 'Atenção' | 'Crítico';
    detail: string;
  }>;
  metrics: {
    activeSessions: number;
    lockedAccounts: number;
    unauthorizedAttempts24h: number;
    criticalIncidentsOpen: number;
    securityAdminsCount: number;
  };
  recentSecurityAudits: AuditLogItem[];
  incidents: SecurityIncidentItem[];
}

export interface AdminUserDetailData {
  user: UserProfile;
  metrics: {
    savedCount: number;
    submissionsCount: number;
    sharesCount: number;
    reportsCount: number;
    feedbackCount: number;
    partnershipsCount: number;
    notificationsCount: number;
    unreadNotificationsCount: number;
    chatMessagesCount: number;
    liveMessagesCount: number;
    activeSessionsCount: number;
    pushDevicesCount: number;
  };
  savedOpportunities: Array<{
    id: number;
    title: string;
    institution: string;
    category: string;
    scope: string;
    itemType: string;
    savedAt: string;
  }>;
  submissions: Array<{
    id: number;
    title: string;
    institution: string;
    category: string;
    itemType: string;
    status: string;
    officialUrl: string;
    createdAt: string;
  }>;
  shares: Array<{
    id: number;
    sourceChannel: string;
    sharedTitle: string;
    sharedUrl: string;
    status: string;
    submissionId: number | null;
    createdAt: string;
  }>;
  reports: Array<{
    id: number;
    opportunityId: number;
    opportunityTitle: string;
    reason: string;
    details: string;
    status: string;
    createdAt: string;
  }>;
  feedback: Array<{
    id: number;
    feedbackType: string;
    opportunityId: number | null;
    opportunityTitle: string | null;
    sourceLabel: string;
    createdAt: string;
  }>;
  partnerships: Array<{
    id: number;
    organizationName: string;
    partnershipType: string;
    status: string;
    createdAt: string;
  }>;
  auditLogs: AuditLogItem[];
}
