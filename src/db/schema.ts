import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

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

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  username: text('username'),
  phone: text('phone'),
  passwordHash: text('password_hash'),
  emailVerified: boolean('email_verified').notNull().default(false),
  authProvider: text('auth_provider').notNull().default('google'),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  fullName: text('full_name').notNull().default('Utilizador River Radar'),
  bio: text('bio').notNull().default(''),
  avatarUrl: text('avatar_url'),
  storedAvatarName: text('stored_avatar_name'),
  role: text('role').notNull().default('student'),
  securityAccess: boolean('security_access').notNull().default(false),
  primaryArea: text('primary_area')
    .notNull()
    .default('Ciências Exatas, Engenharias e Tecnologia'),
  specialty: text('specialty').notNull().default(''),
  areasOfInterest: jsonb('areas_of_interest').$type<string[]>().notNull().default([]),
  specialties: jsonb('specialties').$type<string[]>().notNull().default([]),
  preferredCategories: jsonb('preferred_categories').$type<string[]>().notNull().default([]),
  educationLevel: text('education_level').notNull().default('Ensino superior'),
  institutionName: text('institution_name').notNull().default(''),
  courseName: text('course_name').notNull().default(''),
  studyStatus: text('study_status').notNull().default('A frequentar'),
  province: text('province').notNull().default('Luanda'),
  municipality: text('municipality').notNull().default(''),
  preferredLanguage: text('preferred_language').notNull().default('pt-AO'),
  dataSaverMode: boolean('data_saver_mode').notNull().default(false),
  interests: jsonb('interests').$type<string[]>().notNull().default([]),
  experiences: jsonb('experiences').$type<UserExperienceRecord[]>().notNull().default([]),
  skills: jsonb('skills').$type<UserSkillRecord[]>().notNull().default([]),
  qualifications: jsonb('qualifications')
    .$type<UserQualificationRecord[]>()
    .notNull()
    .default([]),
  objectives: jsonb('objectives').$type<string[]>().notNull().default([]),
  privacyShareQualifications: boolean('privacy_share_qualifications')
    .notNull()
    .default(false),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  notifyEmail: boolean('notify_email').notNull().default(true),
  notifyPush: boolean('notify_push').notNull().default(true),
  notificationPreferences: jsonb('notification_preferences')
    .$type<UserNotificationPreferences>()
    .notNull()
    .default({ opportunities: true, importantInfo: true, deadlines: true, categories: [] }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('auth_sessions_user_idx').on(table.userId, table.revokedAt, table.expiresAt)],
);

export const authTokens = pgTable('auth_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  purpose: text('purpose').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userDocuments = pgTable('user_documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  docType: text('doc_type').notNull().default('Certificados de formação'),
  originalName: text('original_name').notNull(),
  storedName: text('stored_name').notNull().unique(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sources = pgTable('sources', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  platform: text('platform').notNull(),
  url: text('url').notNull(),
  regionFocus: text('region_focus').notNull().default('Angola'),
  originType: text('origin_type').notNull().default('official_direct'),
  credibilityScore: integer('credibility_score').notNull().default(95),
  status: text('status').notNull().default('active'),
  collectionStatus: text('collection_status').notNull().default('idle'),
  supportsAutoCollection: boolean('supports_auto_collection').notNull().default(true),
  lastCheckedAt: timestamp('last_checked_at').defaultNow().notNull(),
  lastSuccessAt: timestamp('last_success_at'),
  lastError: text('last_error').notNull().default(''),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  itemsCollected: integer('items_collected').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const opportunities = pgTable(
  'opportunities',
  {
    id: serial('id').primaryKey(),
    itemType: text('item_type').notNull().default('opportunity'),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    institution: text('institution').notNull(),
    category: text('category').notNull(),
    area: text('area').notNull().default(''),
    specialties: jsonb('specialties').$type<string[]>().notNull().default([]),
    scope: text('scope').notNull().default('Angola'),
    location: text('location').notNull(),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    modality: text('modality').notNull().default('Presencial'),
    experienceLevel: text('experience_level').notNull().default('Todos os níveis'),
    requirements: jsonb('requirements').$type<string[]>().notNull().default([]),
    benefits: jsonb('benefits').$type<string[]>().notNull().default([]),
    interests: jsonb('interests').$type<string[]>().notNull().default([]),
    deadline: text('deadline').notNull(),
    publishedAt: text('published_at'),
    lastVerifiedAt: timestamp('last_verified_at').defaultNow().notNull(),
    status: text('status').notNull().default('Confirmada'),
    verificationStatus: text('verification_status').notNull().default('Confirmada'),
    sourceId: integer('source_id').references(() => sources.id, { onDelete: 'set null' }),
    sourceUrl: text('source_url').notNull(),
    sourceChannel: text('source_channel').notNull(),
    contentHash: text('content_hash').notNull(),
    language: text('language').notNull().default('pt'),
    translatedTitlePt: text('translated_title_pt'),
    translatedDescriptionPt: text('translated_description_pt'),
    translatedRequirementsPt: jsonb('translated_requirements_pt')
      .$type<string[]>()
      .notNull()
      .default([]),
    translatedBenefitsPt: jsonb('translated_benefits_pt').$type<string[]>().notNull().default([]),
    translatedAt: timestamp('translated_at'),
    imageUrl: text('image_url'),
    imageOrigin: text('image_origin'),
    imageRights: text('image_rights'),
    featured: boolean('featured').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('opps_feed_filter_idx').on(
      table.itemType,
      table.verificationStatus,
      table.scope,
      table.featured,
      table.createdAt,
    ),
    index('opps_content_hash_idx').on(table.contentHash),
    index('opps_category_idx').on(table.category),
    index('opps_area_idx').on(table.area),
  ],
);

export const mediaAssets = pgTable('media_assets', {
  id: serial('id').primaryKey(),
  slot: text('slot').notNull().default('home_hero'),
  opportunityId: integer('opportunity_id').references(() => opportunities.id, {
    onDelete: 'cascade',
  }),
  title: text('title').notNull(),
  imageUrl: text('image_url').notNull(),
  sourceOrigin: text('source_origin').notNull(),
  usageRights: text('usage_rights').notNull(),
  uploadedByEmail: text('uploaded_by_email').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const categoriesConfig = pgTable('categories_config', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  kind: text('kind').notNull().default('opportunity_category'),
  parentArea: text('parent_area'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const savedOpportunities = pgTable(
  'saved_opportunities',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    opportunityId: integer('opportunity_id')
      .references(() => opportunities.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('saved_user_opp_idx').on(table.userId, table.opportunityId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    opportunityId: integer('opportunity_id').references(() => opportunities.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull().default('new_opportunity'),
    itemType: text('item_type').notNull().default('opportunity'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_created_idx').on(table.userId, table.createdAt)],
);

export const userNotificationStates = pgTable(
  'user_notification_states',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    notificationId: integer('notification_id')
      .references(() => notifications.id, { onDelete: 'cascade' })
      .notNull(),
    isRead: boolean('is_read').notNull().default(false),
    isHidden: boolean('is_hidden').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_notif_state_idx').on(table.userId, table.notificationId)],
);

export const sourceCollectionRuns = pgTable('source_collection_runs', {
  id: serial('id').primaryKey(),
  sourceId: integer('source_id').references(() => sources.id, { onDelete: 'set null' }),
  sourceName: text('source_name').notNull(),
  originType: text('origin_type').notNull().default('official_direct'),
  status: text('status').notNull(),
  itemsEvaluated: integer('items_evaluated').notNull().default(0),
  itemsAdded: integer('items_added').notNull().default(0),
  duplicatesSkipped: integer('duplicates_skipped').notNull().default(0),
  errorMessage: text('error_message').notNull().default(''),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pushDeliveryLogs = pgTable('push_delivery_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  subscriptionId: integer('subscription_id').references(() => pushSubscriptions.id, {
    onDelete: 'set null',
  }),
  opportunityId: integer('opportunity_id').references(() => opportunities.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  status: text('status').notNull(),
  httpStatus: integer('http_status'),
  errorMessage: text('error_message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userOpportunityFeedback = pgTable(
  'user_opportunity_feedback',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    opportunityId: integer('opportunity_id').references(() => opportunities.id, {
      onDelete: 'cascade',
    }),
    sourceId: integer('source_id').references(() => sources.id, {
      onDelete: 'cascade',
    }),
    sourceLabel: text('source_label').notNull().default(''),
    feedbackType: text('feedback_type').notNull(), // 'not_interested' | 'hide_source'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('user_feedback_user_idx').on(table.userId, table.feedbackType)],
);

export const opportunityReports = pgTable('opportunity_reports', {
  id: serial('id').primaryKey(),
  opportunityId: integer('opportunity_id')
    .references(() => opportunities.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reason: text('reason').notNull(),
  details: text('details').notNull().default(''),
  status: text('status').notNull().default('Pendente'),
  reviewedByEmail: text('reviewed_by_email'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  lastUsedAt: timestamp('last_used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityAppDocs = pgTable('security_app_docs', {
  id: serial('id').primaryKey(),
  sectionKey: text('section_key').notNull().unique(),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  content: text('content').notNull(),
  version: text('version').notNull().default('1.0.0'),
  updatedByEmail: text('updated_by_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const securityCodeModules = pgTable('security_code_modules', {
  id: serial('id').primaryKey(),
  moduleName: text('module_name').notNull(),
  filesSummary: text('files_summary').notNull(),
  purpose: text('purpose').notNull(),
  documentation: text('documentation').notNull().default(''),
  version: text('version').notNull().default('1.0.0'),
  gitRepoUrl: text('git_repo_url').notNull().default(''),
  ownerName: text('owner_name').notNull(),
  ownerEmail: text('owner_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityCodeChanges = pgTable('security_code_changes', {
  id: serial('id').primaryKey(),
  moduleId: integer('module_id').references(() => securityCodeModules.id, {
    onDelete: 'set null',
  }),
  moduleName: text('module_name').notNull(),
  version: text('version').notNull(),
  changeType: text('change_type').notNull().default('feature'),
  changeSummary: text('change_summary').notNull(),
  commitRef: text('commit_ref').notNull().default(''),
  authorName: text('author_name').notNull(),
  authorEmail: text('author_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityCredentialRefs = pgTable('security_credential_refs', {
  id: serial('id').primaryKey(),
  serviceName: text('service_name').notNull(),
  envVarName: text('env_var_name').notNull().unique(),
  environment: text('environment').notNull().default('Produção'),
  purpose: text('purpose').notNull(),
  rotationPolicy: text('rotation_policy').notNull().default('A cada 90 dias'),
  lastRotatedAt: timestamp('last_rotated_at'),
  ownerEmail: text('owner_email').notNull(),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityDbBackups = pgTable('security_db_backups', {
  id: serial('id').primaryKey(),
  backupType: text('backup_type').notNull(),
  status: text('status').notNull().default('Concluída'),
  recoveryStatus: text('recovery_status').notNull().default('Verificado'),
  checksumSha256: text('checksum_sha256').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  tableCount: integer('table_count').notNull().default(0),
  recordCount: integer('record_count').notNull().default(0),
  storedFileName: text('stored_file_name'),
  notes: text('notes').notNull().default(''),
  createdByEmail: text('created_by_email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityIncidents = pgTable('security_incidents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Acesso e Autenticação'),
  severity: text('severity').notNull().default('Média'),
  status: text('status').notNull().default('Aberto'),
  description: text('description').notNull(),
  resolutionNotes: text('resolution_notes').notNull().default(''),
  reportedByEmail: text('reported_by_email').notNull(),
  resolvedByEmail: text('resolved_by_email'),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityDocuments = pgTable('security_documents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Especificação'),
  description: text('description').notNull().default(''),
  originalName: text('original_name').notNull(),
  storedName: text('stored_name').notNull().unique(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  version: text('version').notNull().default('1.0'),
  allowAllSecurityAdmins: boolean('allow_all_security_admins').notNull().default(true),
  allowedViewEmails: jsonb('allowed_view_emails').$type<string[]>().notNull().default([]),
  allowedEditEmails: jsonb('allowed_edit_emails').$type<string[]>().notNull().default([]),
  allowedDownloadEmails: jsonb('allowed_download_emails').$type<string[]>().notNull().default([]),
  uploadedByEmail: text('uploaded_by_email').notNull(),
  updatedByEmail: text('updated_by_email').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const opportunitySubmissions = pgTable(
  'opportunity_submissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    itemType: text('item_type').notNull().default('opportunity'),
    category: text('category').notNull(),
    title: text('title').notNull(),
    area: text('area').notNull().default(''),
    description: text('description').notNull(),
    institution: text('institution').notNull(),
    officialUrl: text('official_url').notNull(),
    deadline: text('deadline').notNull().default('Aberto'),
    location: text('location').notNull().default('Angola'),
    scope: text('scope').notNull().default('Angola'),
    modality: text('modality').notNull().default('Online'),
    imageUrl: text('image_url'),
    storedImageName: text('stored_image_name'),
    supportDocumentName: text('support_document_name'),
    storedDocumentName: text('stored_document_name'),
    status: text('status').notNull().default('Recebido'),
    adminNotes: text('admin_notes').notNull().default(''),
    publishedOpportunityId: integer('published_opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    reviewedByEmail: text('reviewed_by_email'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('submissions_user_status_idx').on(table.userId, table.status, table.createdAt)],
);

export const partnershipProposals = pgTable('partnership_proposals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  organizationName: text('organization_name').notNull(),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone').notNull().default(''),
  partnershipType: text('partnership_type').notNull().default('Integração de Conteúdos'),
  websiteUrl: text('website_url').notNull().default(''),
  proposalSummary: text('proposal_summary').notNull(),
  integrationMethod: text('integration_method').notNull().default('API / Web Share'),
  status: text('status').notNull().default('Recebido'),
  adminNotes: text('admin_notes').notNull().default(''),
  reviewedByEmail: text('reviewed_by_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shareIngestLogs = pgTable(
  'share_ingest_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    sourceChannel: text('source_channel').notNull().default('web_share_target'),
    sharedTitle: text('shared_title').notNull().default(''),
    sharedText: text('shared_text').notNull().default(''),
    sharedUrl: text('shared_url').notNull(),
    contentHash: text('content_hash').notNull(),
    submissionId: integer('submission_id').references(() => opportunitySubmissions.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('received'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('share_ingest_hash_idx').on(table.contentHash, table.createdAt)],
);

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  type: text('type').notNull().default('direct'),
  title: text('title').notNull().default(''),
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('conv_part_unique_idx').on(table.conversationId, table.userId)],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    senderId: integer('sender_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull(),
    sharedUrl: text('shared_url'),
    sharedTitle: text('shared_title'),
    sharedOpportunityId: integer('shared_opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    deliveredAt: timestamp('delivered_at').defaultNow().notNull(),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_messages_conv_created_idx').on(table.conversationId, table.createdAt)],
);

export const liveSessions = pgTable(
  'live_sessions',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    speaker: text('speaker').notNull().default(''),
    institution: text('institution').notNull().default('River Radar'),
    area: text('area').notNull().default('Ciências Exatas, Engenharias e Tecnologia'),
    streamUrl: text('stream_url').notNull().default(''),
    mediaType: text('media_type').notNull().default('video'), // 'video' | 'audio'
    status: text('status').notNull().default('scheduled'), // 'live' | 'scheduled' | 'ended'
    scheduledAt: timestamp('scheduled_at'),
    startedAt: timestamp('started_at'),
    endedAt: timestamp('ended_at'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('live_sessions_status_sched_idx').on(table.status, table.scheduledAt)],
);

export const liveSessionMessages = pgTable(
  'live_session_messages',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => liveSessions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull().default(''),
    messageType: text('message_type').notNull().default('comment'), // 'comment' | 'question' | 'reaction'
    emoji: text('emoji'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('live_session_msgs_idx').on(table.sessionId, table.createdAt)],
);

export const liveSessionReminders = pgTable(
  'live_session_reminders',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => liveSessions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    notifiedAt: timestamp('notified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('live_session_rem_unique_idx').on(table.sessionId, table.userId)],
);


