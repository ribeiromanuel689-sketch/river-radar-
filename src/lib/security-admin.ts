import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, count, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import {
  auditLogs,
  authSessions,
  categoriesConfig,
  mediaAssets,
  opportunities,
  securityAppDocs,
  securityCodeChanges,
  securityCodeModules,
  securityCredentialRefs,
  securityDbBackups,
  securityDocuments,
  securityIncidents,
  sources,
  systemSettings,
  users,
} from '../db/schema.ts';
import { recordSecurityAuditLog } from '../db/queries.ts';
import { getLastCollectionTimestamp, isAutomatedCollectionRunning } from './collector.ts';
import { validateTechDocumentBuffer } from './security.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';

const OWNER_ADMIN_EMAIL = 'ribeiromanuel689@gmail.com';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '../..');
export const SECURITY_DOCS_DIR = path.resolve(WORKSPACE_ROOT, 'private_security_docs');
export const SECURITY_BACKUPS_DIR = path.resolve(WORKSPACE_ROOT, 'private_security_backups');

fs.mkdirSync(SECURITY_DOCS_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(SECURITY_BACKUPS_DIR, { recursive: true, mode: 0o700 });

export function resolveConfinedSecurityPath(baseDir: string, storedName: string): string {
  const safeBase = path.basename(storedName);
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de ficheiro inválido.');
  }
  return resolved;
}

const SECRET_VALUE_PATTERNS = [
  /AIza[0-9A-Za-z_-]{20,}/,
  /sk-[0-9A-Za-z]{16,}/,
  /ghp_[0-9A-Za-z]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /postgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@/i,
];

function containsPossibleSecretLiteral(value: string): boolean {
  return SECRET_VALUE_PATTERNS.some((re) => re.test(value));
}

const CHECKABLE_ENV_ALLOWLIST = new Set([
  'GEMINI_API_KEY',
  'APP_URL',
  'SQL_HOST',
  'SQL_USER',
  'SQL_PASSWORD',
  'SQL_DB_NAME',
  'SQL_ADMIN_USER',
  'SQL_ADMIN_PASSWORD',
  'PORT',
  'NODE_ENV',
]);

let baselineSeedPromise: Promise<void> | null = null;

export async function ensureSecurityBaselineSeeded(): Promise<void> {
  if (!baselineSeedPromise) {
    baselineSeedPromise = runSecurityBaselineSeed().catch((err) => {
      baselineSeedPromise = null;
      throw err;
    });
  }
  return baselineSeedPromise;
}

async function runSecurityBaselineSeed(): Promise<void> {
  const existingDocs = await db.select({ total: count() }).from(securityAppDocs);
  if ((existingDocs[0]?.total ?? 0) === 0) {
    const defaultSections = [
      {
        sectionKey: 'project_overview',
        title: 'Nome e Descrição do Projecto',
        summary: 'Identidade, missão e âmbito geográfico do River Radar.',
        content:
          'River Radar — "Informação que antecipa oportunidades." Plataforma tecnológica orientada a jovens estudantes e interessados em tecnologia, concebida para descobrir, verificar, organizar e divulgar oportunidades reais (bolsas, estágios, formações, hackathons, eventos, tertúlias e empregos júnior), com prioridade para Angola, África e mercado internacional.',
        version: '1.2.0',
      },
      {
        sectionKey: 'architecture',
        title: 'Arquitectura da Aplicação',
        summary: 'SPA React + API Express + Cloud SQL PostgreSQL + Firebase Auth / Sessões Argon2id.',
        content:
          'Arquitectura em 3 camadas:\n1. Camada de Apresentação: React 19 + Vite + Tailwind CSS v4 (PWA instalável, temas claro/escuro, navegação por vista).\n2. Camada de Aplicação & Segurança: Servidor Node.js/Express (tsx) com middleware de autenticação dupla (Firebase ID Token + Sessão Opaca HttpOnly), limitadores de pedidos, validação SSRF e RBAC no servidor.\n3. Camada de Persistência: Cloud SQL (PostgreSQL, europe-west2) gerida com Drizzle ORM + armazenamento local privado confinado para documentos.',
        version: '1.2.0',
      },
      {
        sectionKey: 'tech_stack',
        title: 'Tecnologias Utilizadas',
        summary: 'Frontend, Backend, Segurança, Base de Dados e Integrações.',
        content:
          '• Frontend: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion, vite-plugin-pwa.\n• Backend: Node.js, Express 4, tsx, Argon2id (argon2).\n• Base de Dados: Cloud SQL PostgreSQL + Drizzle ORM + pg.\n• Autenticação & IA: Firebase Auth (Web + Admin SDK), Google GenAI (@google/genai) para análise textual opcional de oportunidades.',
        version: '1.2.0',
      },
      {
        sectionKey: 'folder_structure',
        title: 'Estrutura de Pastas e Ficheiros',
        summary: 'Organização modular do código e áreas privadas fora da raiz pública.',
        content:
          '• server.ts — Servidor HTTP, cabeçalhos CSP/CORS, rotas públicas, rotas de estudante e rotas administrativas.\n• src/components/ — Componentes de UI (Feed, Mapa, Perfil, Painel Administrativo e Área SEGURANÇA).\n• src/db/ — Definição de esquema relacional (schema.ts), ligação ao pool (index.ts), consultas parametrizadas (queries.ts) e inicialização (seed.ts).\n• src/lib/ — Camada de segurança (Argon2id, SSRF, uploads), recolha automatizada, recomendações e gestão técnica de segurança.\n• src/middleware/ — Verificação de sessão, CSRF e controlo de acesso.\n• private_uploads/ & private_security_docs/ & private_security_backups/ — Diretórios privados fora da pasta pública e ignorados pelo Git.',
        version: '1.2.0',
      },
      {
        sectionKey: 'technical_config',
        title: 'Configurações Técnicas e Políticas',
        summary: 'Cabeçalhos HTTP, políticas de sessão, uploads e limites.',
        content:
          '• Palavras-passe: Hash Argon2id (19 MiB, timeCost 2), mínimo 8 caracteres com letras e números, bloqueio temporário após 5 falhas.\n• Sessões: Tokens aleatórios SHA-256 em base de dados, cookies HttpOnly + Secure + SameSite=None + Partitioned.\n• Rede: CORS restrito a origens autorizadas, CSP rigorosa, proteção SSRF com resolução DNS e bloqueio de redes internas.\n• Uploads: Validação de assinatura binária real (magic bytes), limite de 2 MB (estudantes) e 4 MB (documentação técnica).',
        version: '1.2.0',
      },
      {
        sectionKey: 'services_integrations',
        title: 'Serviços e Integrações Externas',
        summary: 'Serviços cloud e canais públicos autorizados.',
        content:
          '• Cloud SQL (PostgreSQL europe-west2): Base de dados principal da aplicação.\n• Firebase Authentication: Autenticação federada com Google e verificação de tokens no servidor.\n• Fontes Públicas Oficiais (RSS, Atom, WP-JSON, YouTube Feeds, CNCF Bevy): Recolha contínua respeitando restrições das plataformas.\n• Gemini API (@google/genai): Classificação assistida de comunicados colados pelo administrador.',
        version: '1.2.0',
      },
      {
        sectionKey: 'modules_docs',
        title: 'Documentação dos Módulos',
        summary: 'Resumo funcional dos módulos principais da plataforma.',
        content:
          'Cada módulo do River Radar possui catálogo próprio na sub-área "Códigos de Construção", detalhando responsabilidades, ficheiros associados, versões, responsáveis e referências Git sem duplicar código-fonte na base de dados.',
        version: '1.2.0',
      },
      {
        sectionKey: 'servers_environments',
        title: 'Servidores e Ambientes',
        summary: 'Ambientes de execução, porta e regras de isolamento.',
        content:
          '• Porta padrão: 3000 (0.0.0.0).\n• Desenvolvimento: Vite em modo middleware acoplado ao Express (npm run dev).\n• Produção: Build estático em dist/ servido pelo Express (npm run build && npm start).\n• Base de Dados: Ligação privada via variáveis de ambiente geridas no servidor (SQL_HOST, SQL_DB_NAME, SQL_USER).',
        version: '1.2.0',
      },
      {
        sectionKey: 'setup_maintenance',
        title: 'Instalação, Execução e Manutenção',
        summary: 'Procedimentos operacionais para arranque, esquema e cópias de segurança.',
        content:
          '1. Instalar dependências com npm install.\n2. Garantir variáveis de ambiente seguras no gestor de segredos (nunca em ficheiros versionados).\n3. Sincronizar alterações de esquema com Drizzle Push.\n4. Executar npm run lint && npm run build antes de publicar.\n5. Gerar snapshot lógico regular na secção Base de Dados & Backups e auditar alertas semanalmente.',
        version: '1.2.0',
      },
    ];

    for (const doc of defaultSections) {
      await db
        .insert(securityAppDocs)
        .values({
          ...doc,
          updatedByEmail: OWNER_ADMIN_EMAIL,
        })
        .onConflictDoNothing();
    }
  }

  const existingModules = await db.select({ total: count() }).from(securityCodeModules);
  if ((existingModules[0]?.total ?? 0) === 0) {
    const initialModules = [
      {
        moduleName: 'Servidor API & Camada HTTP',
        filesSummary: 'server.ts, src/middleware/auth.ts, src/lib/security.ts',
        purpose:
          'Gestão de rotas REST, autenticação dupla (Firebase + Argon2id), RBAC administrativo e de segurança, rate limiting, CORS, CSP e cofre de ficheiros.',
        documentation:
          'Centraliza a segurança de perímetro. Todas as rotas /api/admin/security/* exigem requireAuth -> requireAdmin -> requireSecurityAdmin.',
        version: '1.3.0',
        gitRepoUrl: 'https://github.com/river-radar/river-radar-platform',
        ownerName: 'Manuel Ribeiro',
        ownerEmail: OWNER_ADMIN_EMAIL,
      },
      {
        moduleName: 'Base de Dados & Consultas Parametrizadas',
        filesSummary: 'src/db/schema.ts, src/db/index.ts, src/db/queries.ts, src/db/seed.ts',
        purpose:
          'Modelagem PostgreSQL com Drizzle ORM, saneamento de respostas de utilizador, gestão de perfis, oportunidades, auditoria e controlo de acessos.',
        documentation:
          'Todas as consultas utilizam Drizzle query builder parametrizado sem concatenação SQL. Campos sensíveis (passwordHash) são removidos antes da serialização.',
        version: '1.3.0',
        gitRepoUrl: 'https://github.com/river-radar/river-radar-platform',
        ownerName: 'Manuel Ribeiro',
        ownerEmail: OWNER_ADMIN_EMAIL,
      },
      {
        moduleName: 'Motor de Recolha & Verificação de Fontes',
        filesSummary: 'src/lib/collector.ts, src/lib/gemini-analyzer.ts, src/shared/sanitize.ts',
        purpose:
          'Ingestão automatizada de feeds públicos oficiais (RSS, WP-JSON, YouTube, CNCF), deduplicação por hash, limpeza de texto e proteção contra SSRF.',
        documentation:
          'Utiliza safeOutboundFetch com verificação DNS e bloqueio de endereços internos. Não contorna paredes de login de redes fechadas.',
        version: '1.2.1',
        gitRepoUrl: 'https://github.com/river-radar/river-radar-platform',
        ownerName: 'Manuel Ribeiro',
        ownerEmail: OWNER_ADMIN_EMAIL,
      },
      {
        moduleName: 'Interface Web & Painel Administrativo',
        filesSummary: 'src/App.tsx, src/components/AdminPanelView.tsx, src/components/SecurityControlCenter.tsx',
        purpose:
          'Experiência Mobile-First PWA, autenticação de entrada, exploração personalizada, mapa interactivo, tema claro/escuro e centro de controlo SEGURANÇA.',
        documentation:
          'Separação estrita entre vistas de estudante e ferramentas administrativas. A área SEGURANÇA só é montada quando o servidor confirma securityAccess.',
        version: '1.3.0',
        gitRepoUrl: 'https://github.com/river-radar/river-radar-platform',
        ownerName: 'Manuel Ribeiro',
        ownerEmail: OWNER_ADMIN_EMAIL,
      },
    ];

    const insertedModules = await db
      .insert(securityCodeModules)
      .values(initialModules)
      .returning();

    await db.insert(securityCodeChanges).values([
      {
        moduleId: insertedModules[0]?.id ?? null,
        moduleName: 'Servidor API & Camada HTTP',
        version: '1.3.0',
        changeType: 'security',
        changeSummary:
          'Integração da camada de permissões específicas SEGURANÇA, gestão de credenciais sem segredos, auditoria e cofre documental técnico.',
        commitRef: 'sec-center-v1.3',
        authorName: 'Manuel Ribeiro',
        authorEmail: OWNER_ADMIN_EMAIL,
      },
      {
        moduleId: insertedModules[2]?.id ?? null,
        moduleName: 'Motor de Recolha & Verificação de Fontes',
        version: '1.2.1',
        changeType: 'feature',
        changeSummary:
          'Adição de protecção SSRF com validação DNS e expansão de fontes oficiais de eventos, tertúlias e formações em Angola, África e mundo.',
        commitRef: 'collector-ssrf-v1.2',
        authorName: 'Manuel Ribeiro',
        authorEmail: OWNER_ADMIN_EMAIL,
      },
    ]);
  }

  const existingCreds = await db.select({ total: count() }).from(securityCredentialRefs);
  if ((existingCreds[0]?.total ?? 0) === 0) {
    const defaultRefs = [
      {
        serviceName: 'Cloud SQL PostgreSQL (Host)',
        envVarName: 'SQL_HOST',
        environment: 'Produção',
        purpose: 'Endereço privado da instância PostgreSQL europe-west2.',
        rotationPolicy: 'Gerido pela infraestrutura Cloud SQL',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Apenas referência de ligação; nunca expor no cliente.',
      },
      {
        serviceName: 'Cloud SQL PostgreSQL (Utilizador Aplicação)',
        envVarName: 'SQL_USER',
        environment: 'Produção',
        purpose: 'Conta de privilégio mínimo usada pelo servidor Express.',
        rotationPolicy: 'A cada 90 dias',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Sem permissões de alteração estrutural DDL em runtime.',
      },
      {
        serviceName: 'Cloud SQL PostgreSQL (Palavra-passe Aplicação)',
        envVarName: 'SQL_PASSWORD',
        environment: 'Produção',
        purpose: 'Credencial secreta de autenticação da pool PostgreSQL.',
        rotationPolicy: 'A cada 90 dias',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Armazenada exclusivamente no gestor de segredos do servidor.',
      },
      {
        serviceName: 'Cloud SQL PostgreSQL (Base de Dados)',
        envVarName: 'SQL_DB_NAME',
        environment: 'Produção',
        purpose: 'Nome lógico da base de dados River Radar.',
        rotationPolicy: 'Estático',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Ligação interna isolada.',
      },
      {
        serviceName: 'Cloud SQL PostgreSQL (Admin Migrações)',
        envVarName: 'SQL_ADMIN_PASSWORD',
        environment: 'Produção',
        purpose: 'Utilizada apenas em comandos controlados de atualização de esquema.',
        rotationPolicy: 'A cada 90 dias',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Restrita a manutenção de esquema.',
      },
      {
        serviceName: 'Motor Inteligente Gemini API',
        envVarName: 'GEMINI_API_KEY',
        environment: 'Partilhado',
        purpose: 'Chave de servidor usada para análise textual de oportunidades no painel.',
        rotationPolicy: 'A cada 90 dias',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Executada exclusivamente no backend; nunca enviada ao navegador.',
      },
      {
        serviceName: 'URL Pública da Aplicação',
        envVarName: 'APP_URL',
        environment: 'Produção',
        purpose: 'Origem autorizada para CORS e validação de callbacks da aplicação.',
        rotationPolicy: 'Conforme domínio',
        ownerEmail: OWNER_ADMIN_EMAIL,
        notes: 'Define a política de origem autorizada no servidor.',
      },
    ];

    for (const ref of defaultRefs) {
      await db.insert(securityCredentialRefs).values(ref).onConflictDoNothing();
    }
  }

  const existingBackups = await db.select({ total: count() }).from(securityDbBackups);
  if ((existingBackups[0]?.total ?? 0) === 0) {
    const stats = await getDatabaseTableSummaryInternal();
    const fingerprint = crypto
      .createHash('sha256')
      .update(JSON.stringify(stats.map((t) => ({ name: t.tableName, count: t.rowCount }))))
      .digest('hex');

    await db.insert(securityDbBackups).values({
      backupType: 'Verificação Inicial Cloud SQL',
      status: 'Concluída',
      recoveryStatus: 'Integridade validada',
      checksumSha256: fingerprint,
      sizeBytes: 0,
      tableCount: stats.length,
      recordCount: stats.reduce((acc, t) => acc + t.rowCount, 0),
      storedFileName: null,
      notes: 'Registo base criado na activação da área SEGURANÇA com validação do esquema PostgreSQL.',
      createdByEmail: OWNER_ADMIN_EMAIL,
    });
  }
}

export async function getAppDocsList() {
  await ensureSecurityBaselineSeeded();
  return db.select().from(securityAppDocs).orderBy(securityAppDocs.id);
}

export async function updateAppDocSection(
  sectionKey: string,
  payload: { title?: string; summary?: string; content: string; version?: string },
  actor: { uid: string; email: string },
) {
  await ensureSecurityBaselineSeeded();
  const existing = await db
    .select()
    .from(securityAppDocs)
    .where(eq(securityAppDocs.sectionKey, sectionKey))
    .limit(1);

  if (existing.length === 0) return null;

  const updated = await db
    .update(securityAppDocs)
    .set({
      title: payload.title?.trim().slice(0, 140) || existing[0].title,
      summary:
        typeof payload.summary === 'string'
          ? payload.summary.trim().slice(0, 260)
          : existing[0].summary,
      content: payload.content.trim().slice(0, 12000),
      version: payload.version?.trim().slice(0, 32) || existing[0].version,
      updatedByEmail: actor.email,
      updatedAt: new Date(),
    })
    .where(eq(securityAppDocs.sectionKey, sectionKey))
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_APP_DOC_UPDATED',
    'security_app_docs',
    sectionKey,
    `Atualizou documentação técnica "${updated[0].title}" (v${updated[0].version}).`,
  );

  return updated[0];
}

export function getRuntimeTechnicalSummary() {
  let pkgName = 'river-radar';
  let pkgDependencies: Array<{ name: string; version: string }> = [];
  try {
    const rawPkg = fs.readFileSync(path.join(WORKSPACE_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(rawPkg) as {
      name?: string;
      dependencies?: Record<string, string>;
    };
    pkgName = parsed.name || 'river-radar';
    pkgDependencies = Object.entries(parsed.dependencies ?? {}).map(([name, version]) => ({
      name,
      version,
    }));
  } catch {
    // Ignore read failure
  }

  return {
    projectName: pkgName,
    nodeVersion: process.version,
    platform: process.platform,
    environmentMode: process.env['NODE_ENV'] === 'production' ? 'Produção' : 'Desenvolvimento',
    port: Number(process.env['PORT'] || 3000),
    uptimeSeconds: Math.round(process.uptime()),
    dependencies: pkgDependencies,
  };
}

export function getSafeWorkspaceFilesSummary() {
  const results: Array<{ path: string; sizeBytes: number; area: string }> = [];
  const rootEntries = ['server.ts', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json'];
  for (const rel of rootEntries) {
    const abs = path.join(WORKSPACE_ROOT, rel);
    if (fs.existsSync(abs)) {
      const stat = fs.statSync(abs);
      results.push({ path: rel, sizeBytes: stat.size, area: 'Raiz / Servidor' });
    }
  }

  const walkSrc = (dirAbs: string, relPrefix: string) => {
    if (!fs.existsSync(dirAbs)) return;
    const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dirAbs, entry.name);
      const rel = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walkSrc(full, rel);
      } else if (/\.(ts|tsx|css|json)$/i.test(entry.name)) {
        const stat = fs.statSync(full);
        results.push({
          path: rel,
          sizeBytes: stat.size,
          area: relPrefix.split('/').slice(0, 2).join('/'),
        });
      }
    }
  };

  walkSrc(path.join(WORKSPACE_ROOT, 'src'), 'src');
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

export async function listCodeModulesAndChanges() {
  await ensureSecurityBaselineSeeded();
  const [modules, changes] = await Promise.all([
    db.select().from(securityCodeModules).orderBy(desc(securityCodeModules.updatedAt)),
    db.select().from(securityCodeChanges).orderBy(desc(securityCodeChanges.createdAt)).limit(80),
  ]);
  return { modules, changes };
}

export async function createOrUpdateCodeModule(
  payload: {
    id?: number;
    moduleName: string;
    filesSummary: string;
    purpose: string;
    documentation: string;
    version: string;
    gitRepoUrl: string;
    ownerName: string;
    ownerEmail: string;
  },
  actor: { uid: string; email: string },
) {
  await ensureSecurityBaselineSeeded();
  const repoUrlTrimmed = payload.gitRepoUrl.trim();
  let safeRepoUrl = '';
  if (repoUrlTrimmed) {
    const httpValid = isSafeHttpUrl(repoUrlTrimmed);
    const sshValid = /^git@[a-zA-Z0-9.-]+:[a-zA-Z0-9._/-]+\.git$/.test(repoUrlTrimmed);
    if (!httpValid && !sshValid) {
      throw new Error('URL do repositório Git inválido. Utilize HTTPS público ou formato SSH git@.');
    }
    safeRepoUrl = httpValid || repoUrlTrimmed;
  }

  if (payload.id) {
    const updated = await db
      .update(securityCodeModules)
      .set({
        moduleName: payload.moduleName.trim().slice(0, 120),
        filesSummary: payload.filesSummary.trim().slice(0, 400),
        purpose: payload.purpose.trim().slice(0, 600),
        documentation: payload.documentation.trim().slice(0, 4000),
        version: payload.version.trim().slice(0, 32) || '1.0.0',
        gitRepoUrl: safeRepoUrl.slice(0, 300),
        ownerName: payload.ownerName.trim().slice(0, 100),
        ownerEmail: payload.ownerEmail.trim().toLowerCase().slice(0, 160),
        updatedAt: new Date(),
      })
      .where(eq(securityCodeModules.id, payload.id))
      .returning();

    if (updated.length === 0) return null;

    await recordSecurityAuditLog(
      actor,
      'SECURITY_CODE_MODULE_UPDATED',
      'security_code_modules',
      String(updated[0].id),
      `Atualizou módulo "${updated[0].moduleName}" para v${updated[0].version}.`,
    );
    return updated[0];
  }

  const inserted = await db
    .insert(securityCodeModules)
    .values({
      moduleName: payload.moduleName.trim().slice(0, 120),
      filesSummary: payload.filesSummary.trim().slice(0, 400),
      purpose: payload.purpose.trim().slice(0, 600),
      documentation: payload.documentation.trim().slice(0, 4000),
      version: payload.version.trim().slice(0, 32) || '1.0.0',
      gitRepoUrl: safeRepoUrl.slice(0, 300),
      ownerName: payload.ownerName.trim().slice(0, 100),
      ownerEmail: payload.ownerEmail.trim().toLowerCase().slice(0, 160),
    })
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_CODE_MODULE_CREATED',
    'security_code_modules',
    String(inserted[0].id),
    `Registou módulo "${inserted[0].moduleName}" (v${inserted[0].version}).`,
  );
  return inserted[0];
}

export async function recordCodeChange(
  payload: {
    moduleId?: number | null;
    moduleName: string;
    version: string;
    changeType: string;
    changeSummary: string;
    commitRef: string;
    authorName: string;
    authorEmail: string;
  },
  actor: { uid: string; email: string },
) {
  await ensureSecurityBaselineSeeded();
  const allowedTypes = new Set(['feature', 'security', 'fix', 'infra', 'refactor']);
  const safeType = allowedTypes.has(payload.changeType) ? payload.changeType : 'feature';

  const inserted = await db
    .insert(securityCodeChanges)
    .values({
      moduleId: payload.moduleId ?? null,
      moduleName: payload.moduleName.trim().slice(0, 120),
      version: payload.version.trim().slice(0, 32),
      changeType: safeType,
      changeSummary: payload.changeSummary.trim().slice(0, 1000),
      commitRef: payload.commitRef.trim().slice(0, 80),
      authorName: payload.authorName.trim().slice(0, 100),
      authorEmail: payload.authorEmail.trim().toLowerCase().slice(0, 160),
    })
    .returning();

  if (payload.moduleId) {
    await db
      .update(securityCodeModules)
      .set({ version: payload.version.trim().slice(0, 32), updatedAt: new Date() })
      .where(eq(securityCodeModules.id, payload.moduleId));
  }

  await recordSecurityAuditLog(
    actor,
    'SECURITY_CODE_CHANGE_RECORDED',
    'security_code_changes',
    String(inserted[0].id),
    `Registou alteração v${inserted[0].version} em "${inserted[0].moduleName}" por ${inserted[0].authorName}.`,
  );

  return inserted[0];
}

export async function listCredentialRefsSafe() {
  await ensureSecurityBaselineSeeded();
  const rows = await db
    .select()
    .from(securityCredentialRefs)
    .orderBy(securityCredentialRefs.serviceName);

  // Strictly return presence boolean ONLY — never secret values or partial prefixes
  return rows.map((row) => ({
    id: row.id,
    serviceName: row.serviceName,
    envVarName: row.envVarName,
    environment: row.environment,
    purpose: row.purpose,
    rotationPolicy: row.rotationPolicy,
    lastRotatedAt: row.lastRotatedAt,
    ownerEmail: row.ownerEmail,
    notes: row.notes,
    isConfigured:
      CHECKABLE_ENV_ALLOWLIST.has(row.envVarName) || /^[A-Z][A-Z0-9_]{2,63}$/.test(row.envVarName)
        ? Boolean(process.env[row.envVarName] && process.env[row.envVarName]!.trim().length > 0)
        : false,
    createdAt: row.createdAt,
  }));
}

export async function upsertCredentialRef(
  payload: {
    serviceName: string;
    envVarName: string;
    environment: string;
    purpose: string;
    rotationPolicy: string;
    notes: string;
  },
  actor: { uid: string; email: string },
) {
  await ensureSecurityBaselineSeeded();
  const cleanVar = payload.envVarName.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(cleanVar)) {
    throw new Error(
      'O nome da variável de ambiente deve usar apenas letras maiúsculas, números e sublinhado (ex.: SMTP_PASSWORD).',
    );
  }
  const combined = `${payload.serviceName} ${payload.purpose} ${payload.notes}`;
  if (containsPossibleSecretLiteral(combined)) {
    throw new Error(
      'Recusado por segurança: nunca introduza chaves privadas, senhas ou tokens reais nos campos descritivos.',
    );
  }

  const allowedEnvs = new Set(['Produção', 'Desenvolvimento', 'Partilhado']);
  const safeEnv = allowedEnvs.has(payload.environment) ? payload.environment : 'Produção';

  const res = await db
    .insert(securityCredentialRefs)
    .values({
      serviceName: payload.serviceName.trim().slice(0, 120),
      envVarName: cleanVar,
      environment: safeEnv,
      purpose: payload.purpose.trim().slice(0, 300),
      rotationPolicy: payload.rotationPolicy.trim().slice(0, 80) || 'A cada 90 dias',
      ownerEmail: actor.email,
      notes: payload.notes.trim().slice(0, 400),
    })
    .onConflictDoUpdate({
      target: securityCredentialRefs.envVarName,
      set: {
        serviceName: payload.serviceName.trim().slice(0, 120),
        environment: safeEnv,
        purpose: payload.purpose.trim().slice(0, 300),
        rotationPolicy: payload.rotationPolicy.trim().slice(0, 80) || 'A cada 90 dias',
        notes: payload.notes.trim().slice(0, 400),
      },
    })
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_CREDENTIAL_REF_SAVED',
    'security_credential_refs',
    cleanVar,
    `Registou/atualizou referência da variável ${cleanVar} (${safeEnv}) sem armazenar segredos.`,
  );

  return res[0];
}

export async function markCredentialRefRotated(
  id: number,
  actor: { uid: string; email: string },
) {
  const updated = await db
    .update(securityCredentialRefs)
    .set({ lastRotatedAt: new Date() })
    .where(eq(securityCredentialRefs.id, id))
    .returning();

  if (updated.length === 0) return null;

  await recordSecurityAuditLog(
    actor,
    'SECURITY_CREDENTIAL_ROTATION_LOGGED',
    'security_credential_refs',
    updated[0].envVarName,
    `Registou rotação de credencial referenciada por ${updated[0].envVarName}.`,
  );
  return updated[0];
}

async function getDatabaseTableSummaryInternal() {
  const colsResult = await db.execute(sql`
    SELECT table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `);

  const fkResult = await db.execute(sql`
    SELECT
      tc.table_name AS source_table,
      kcu.column_name AS source_column,
      ccu.table_name AS target_table,
      ccu.column_name AS target_column
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
  `);

  const statsResult = await db.execute(sql`
    SELECT relname AS table_name, n_live_tup::bigint AS row_count
    FROM pg_stat_user_tables
    WHERE schemaname = 'public'
  `);

  const countsMap = new Map<string, number>();
  for (const r of statsResult.rows as Array<{ table_name: string; row_count: string | number }>) {
    countsMap.set(String(r.table_name), Number(r.row_count ?? 0));
  }

  const fkMap = new Map<
    string,
    Array<{ column: string; referencesTable: string; referencesColumn: string }>
  >();
  for (const r of fkResult.rows as Array<{
    source_table: string;
    source_column: string;
    target_table: string;
    target_column: string;
  }>) {
    const arr = fkMap.get(r.source_table) ?? [];
    arr.push({
      column: r.source_column,
      referencesTable: r.target_table,
      referencesColumn: r.target_column,
    });
    fkMap.set(r.source_table, arr);
  }

  const tableMap = new Map<
    string,
    {
      tableName: string;
      columns: Array<{ name: string; dataType: string; nullable: boolean }>;
      rowCount: number;
      foreignKeys: Array<{ column: string; referencesTable: string; referencesColumn: string }>;
    }
  >();

  for (const r of colsResult.rows as Array<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
  }>) {
    const existing = tableMap.get(r.table_name) ?? {
      tableName: r.table_name,
      columns: [],
      rowCount: countsMap.get(r.table_name) ?? 0,
      foreignKeys: fkMap.get(r.table_name) ?? [],
    };
    existing.columns.push({
      name: r.column_name,
      dataType: r.data_type,
      nullable: r.is_nullable === 'YES',
    });
    tableMap.set(r.table_name, existing);
  }

  return Array.from(tableMap.values());
}

export async function getDatabaseInspectionData() {
  await ensureSecurityBaselineSeeded();
  const pool = createPool();
  const started = Date.now();
  await db.execute(sql`SELECT 1`);
  const latencyMs = Date.now() - started;

  const activeConnRes = await db.execute(sql`
    SELECT count(*)::int AS active_connections
    FROM pg_stat_activity
    WHERE datname = current_database()
  `);

  const tables = await getDatabaseTableSummaryInternal();
  const backups = await db
    .select()
    .from(securityDbBackups)
    .orderBy(desc(securityDbBackups.createdAt))
    .limit(30);

  return {
    connection: {
      status: 'Ligada e saudável',
      latencyMs,
      poolTotal: pool.totalCount,
      poolIdle: pool.idleCount,
      poolWaiting: pool.waitingCount,
      activeDbConnections: Number(
        (activeConnRes.rows[0] as { active_connections?: number } | undefined)
          ?.active_connections ?? 1,
      ),
    },
    tables,
    backups: backups.map((b) => ({
      id: b.id,
      backupType: b.backupType,
      status: b.status,
      recoveryStatus: b.recoveryStatus,
      checksumSha256: b.checksumSha256,
      sizeBytes: b.sizeBytes,
      tableCount: b.tableCount,
      recordCount: b.recordCount,
      hasDownloadableFile: Boolean(b.storedFileName),
      notes: b.notes,
      createdByEmail: b.createdByEmail,
      createdAt: b.createdAt,
    })),
  };
}

export async function createLogicalSecurityBackup(
  notes: string,
  actor: { uid: string; email: string },
) {
  await ensureSecurityBaselineSeeded();
  // Export sanitized logical snapshot — explicitly EXCLUDES password hashes, authSessions & authTokens
  const [
    safeUsers,
    srcRows,
    oppRows,
    catRows,
    setRows,
    mediaRows,
    appDocs,
    codeMods,
    codeChanges,
    credRefs,
    incidentRows,
  ] = await Promise.all([
    db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        securityAccess: users.securityAccess,
        fullName: users.fullName,
        province: users.province,
        createdAt: users.createdAt,
      })
      .from(users),
    db.select().from(sources),
    db.select().from(opportunities),
    db.select().from(categoriesConfig),
    db.select().from(systemSettings),
    db
      .select({
        id: mediaAssets.id,
        slot: mediaAssets.slot,
        title: mediaAssets.title,
        sourceOrigin: mediaAssets.sourceOrigin,
        usageRights: mediaAssets.usageRights,
        isActive: mediaAssets.isActive,
      })
      .from(mediaAssets),
    db.select().from(securityAppDocs),
    db.select().from(securityCodeModules),
    db.select().from(securityCodeChanges),
    db.select().from(securityCredentialRefs),
    db.select().from(securityIncidents),
  ]);

  const payload = {
    snapshotVersion: '1.0',
    generatedAt: new Date().toISOString(),
    generatedBy: actor.email,
    excludedSensitiveTables: ['auth_sessions', 'auth_tokens', 'users.password_hash'],
    data: {
      users: safeUsers,
      sources: srcRows,
      opportunities: oppRows,
      categoriesConfig: catRows,
      systemSettings: setRows,
      mediaAssets: mediaRows,
      securityAppDocs: appDocs,
      securityCodeModules: codeMods,
      securityCodeChanges: codeChanges,
      securityCredentialRefs: credRefs,
      securityIncidents: incidentRows,
    },
  };

  const jsonBuffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
  const checksum = crypto.createHash('sha256').update(jsonBuffer).digest('hex');
  const storedFileName = `rr_backup_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.json`;
  const targetPath = resolveConfinedSecurityPath(SECURITY_BACKUPS_DIR, storedFileName);
  fs.writeFileSync(targetPath, jsonBuffer, { mode: 0o600 });

  const totalRecords = Object.values(payload.data).reduce((sum, arr) => sum + arr.length, 0);

  const inserted = await db
    .insert(securityDbBackups)
    .values({
      backupType: 'Snapshot Lógico JSON (Sanitizado)',
      status: 'Concluída',
      recoveryStatus: 'Pronto para verificação',
      checksumSha256: checksum,
      sizeBytes: jsonBuffer.length,
      tableCount: Object.keys(payload.data).length,
      recordCount: totalRecords,
      storedFileName,
      notes: notes.trim().slice(0, 300) || 'Cópia lógica gerada no centro de segurança.',
      createdByEmail: actor.email,
    })
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_BACKUP_CREATED',
    'security_db_backups',
    String(inserted[0].id),
    `Gerou snapshot lógico seguro (${totalRecords} registos, SHA-256: ${checksum.slice(0, 12)}...).`,
  );

  return inserted[0];
}

export async function getBackupRecordById(id: number) {
  const rows = await db
    .select()
    .from(securityDbBackups)
    .where(eq(securityDbBackups.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function verifyBackupIntegrityAdmin(
  id: number,
  confirmationPhrase: string,
  actor: { uid: string; email: string },
) {
  if (actor.email.toLowerCase() !== OWNER_ADMIN_EMAIL.toLowerCase()) {
    throw new Error(
      'Operação de verificação/recuperação de backup restrita exclusivamente ao administrador principal.',
    );
  }
  if (confirmationPhrase.trim() !== 'CONFIRMAR VERIFICACAO') {
    throw new Error('Escreva exactamente "CONFIRMAR VERIFICACAO" para prosseguir.');
  }

  const backup = await getBackupRecordById(id);
  if (!backup) return null;

  let nextRecoveryStatus = 'Integridade confirmada';
  if (backup.storedFileName) {
    const filePath = resolveConfinedSecurityPath(SECURITY_BACKUPS_DIR, backup.storedFileName);
    if (!fs.existsSync(filePath)) {
      nextRecoveryStatus = 'Ficheiro ausente no armazenamento local';
    } else {
      const content = fs.readFileSync(filePath);
      const currentHash = crypto.createHash('sha256').update(content).digest('hex');
      nextRecoveryStatus =
        currentHash === backup.checksumSha256
          ? 'Checksum SHA-256 verificado (Pronto para recuperação)'
          : 'Divergência de integridade detectada';
    }
  }

  const updated = await db
    .update(securityDbBackups)
    .set({ recoveryStatus: nextRecoveryStatus })
    .where(eq(securityDbBackups.id, id))
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_BACKUP_VERIFIED',
    'security_db_backups',
    String(id),
    `Verificou integridade da cópia #${id}: ${nextRecoveryStatus}.`,
  );

  return updated[0];
}

export async function getSecurityMonitoringOverview() {
  await ensureSecurityBaselineSeeded();

  let dbHealthy = true;
  let dbDetail = 'Ligação Cloud SQL PostgreSQL ativa';
  try {
    const start = Date.now();
    await db.execute(sql`SELECT 1`);
    dbDetail = `Cloud SQL PostgreSQL operacional (${Date.now() - start} ms)`;
  } catch {
    dbHealthy = false;
    dbDetail = 'Falha na verificação da base de dados';
  }

  let vaultHealthy = true;
  try {
    fs.accessSync(SECURITY_DOCS_DIR, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    vaultHealthy = false;
  }

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [
    activeSessRows,
    lockedRows,
    secAdminRows,
    recentAudits,
    incidentRows,
    activeSourcesRows,
  ] = await Promise.all([
    db
      .select({ total: count() })
      .from(authSessions)
      .where(and(isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date()))),
    db.select({ total: count() }).from(users).where(gt(users.lockedUntil, new Date())),
    db
      .select({ total: count() })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.securityAccess, true))),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(80),
    db.select().from(securityIncidents).orderBy(desc(securityIncidents.createdAt)).limit(40),
    db.select({ total: count() }).from(sources).where(eq(sources.status, 'active')),
  ]);

  const unauthorizedAttempts24h = recentAudits.filter(
    (log) =>
      new Date(log.createdAt) >= since24h &&
      (log.action.includes('DENIED') ||
        log.action.includes('FAILED') ||
        log.action.includes('LOCKED')),
  ).length;

  const criticalIncidentsOpen = incidentRows.filter(
    (inc) => inc.status !== 'Resolvido' && (inc.severity === 'Alta' || inc.severity === 'Crítica'),
  ).length;

  const lastColTs = getLastCollectionTimestamp();
  const collectorDetail = isAutomatedCollectionRunning()
    ? 'A recolher fontes públicas autorizadas neste momento'
    : lastColTs > 0
      ? `Ativo (${activeSourcesRows[0]?.total ?? 0} fontes · última execução às ${new Date(lastColTs).toLocaleTimeString('pt-PT')})`
      : `Pronto (${activeSourcesRows[0]?.total ?? 0} fontes configuradas)`;

  return {
    services: [
      {
        name: 'Base de Dados Cloud SQL',
        status: (dbHealthy ? 'Operacional' : 'Crítico') as 'Operacional' | 'Atenção' | 'Crítico',
        detail: dbDetail,
      },
      {
        name: 'Autenticação & Sessões Argon2id',
        status: ((lockedRows[0]?.total ?? 0) > 5 ? 'Atenção' : 'Operacional') as
          | 'Operacional'
          | 'Atenção'
          | 'Crítico',
        detail: `${activeSessRows[0]?.total ?? 0} sessão(ões) ativa(s) · ${lockedRows[0]?.total ?? 0} conta(s) bloqueada(s)`,
      },
      {
        name: 'Motor de Recolha Automatizada',
        status: 'Operacional' as const,
        detail: collectorDetail,
      },
      {
        name: 'Cofre Documental Privado',
        status: (vaultHealthy ? 'Operacional' : 'Crítico') as 'Operacional' | 'Atenção' | 'Crítico',
        detail: vaultHealthy
          ? 'Armazenamento privado isolado e operacional'
          : 'Diretório privado inacessível',
      },
    ],
    metrics: {
      activeSessions: activeSessRows[0]?.total ?? 0,
      lockedAccounts: lockedRows[0]?.total ?? 0,
      unauthorizedAttempts24h,
      criticalIncidentsOpen,
      securityAdminsCount: secAdminRows[0]?.total ?? 1,
    },
    recentSecurityAudits: recentAudits,
    incidents: incidentRows,
  };
}

export async function createSecurityIncident(
  payload: {
    title: string;
    category: string;
    severity: string;
    description: string;
  },
  actor: { uid: string; email: string },
) {
  const allowedSeverities = new Set(['Baixa', 'Média', 'Alta', 'Crítica']);
  const safeSeverity = allowedSeverities.has(payload.severity) ? payload.severity : 'Média';

  const inserted = await db
    .insert(securityIncidents)
    .values({
      title: payload.title.trim().slice(0, 140),
      category: payload.category.trim().slice(0, 80) || 'Acesso e Autenticação',
      severity: safeSeverity,
      status: 'Aberto',
      description: payload.description.trim().slice(0, 2000),
      reportedByEmail: actor.email,
    })
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_INCIDENT_CREATED',
    'security_incidents',
    String(inserted[0].id),
    `Registou incidente "${inserted[0].title}" (Severidade: ${inserted[0].severity}).`,
  );

  return inserted[0];
}

export async function updateSecurityIncident(
  id: number,
  payload: { status?: string; resolutionNotes?: string },
  actor: { uid: string; email: string },
) {
  const allowedStatuses = new Set(['Aberto', 'Em análise', 'Resolvido']);
  const existing = await db
    .select()
    .from(securityIncidents)
    .where(eq(securityIncidents.id, id))
    .limit(1);
  if (existing.length === 0) return null;

  const nextStatus =
    payload.status && allowedStatuses.has(payload.status) ? payload.status : existing[0].status;
  const isResolved = nextStatus === 'Resolvido';

  const updated = await db
    .update(securityIncidents)
    .set({
      status: nextStatus,
      resolutionNotes:
        typeof payload.resolutionNotes === 'string'
          ? payload.resolutionNotes.trim().slice(0, 2000)
          : existing[0].resolutionNotes,
      resolvedByEmail: isResolved ? actor.email : null,
      resolvedAt: isResolved ? new Date() : null,
    })
    .where(eq(securityIncidents.id, id))
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_INCIDENT_UPDATED',
    'security_incidents',
    String(id),
    `Atualizou incidente #${id} para estado "${nextStatus}".`,
  );

  return updated[0];
}

function normalizeEmailArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(
      input
        .filter((e): e is string => typeof e === 'string')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@') && e.length <= 160),
    ),
  ).slice(0, 30);
}

function checkSecurityDocPermissions(
  doc: typeof securityDocuments.$inferSelect,
  actorEmail: string,
) {
  const email = actorEmail.trim().toLowerCase();
  const isOwnerOrUploader =
    email === OWNER_ADMIN_EMAIL.toLowerCase() || email === doc.uploadedByEmail.toLowerCase();

  const canView =
    isOwnerOrUploader ||
    doc.allowAllSecurityAdmins ||
    doc.allowedViewEmails.map((e) => e.toLowerCase()).includes(email);

  const canEdit =
    isOwnerOrUploader ||
    doc.allowedEditEmails.map((e) => e.toLowerCase()).includes(email);

  const canDownload =
    isOwnerOrUploader ||
    (doc.allowAllSecurityAdmins && doc.allowedDownloadEmails.length === 0) ||
    doc.allowedDownloadEmails.map((e) => e.toLowerCase()).includes(email);

  return { canView, canEdit, canDownload };
}

export async function listSecurityDocumentsForActor(actorEmail: string) {
  const rows = await db
    .select()
    .from(securityDocuments)
    .orderBy(desc(securityDocuments.updatedAt));

  return rows
    .map((doc) => {
      const perms = checkSecurityDocPermissions(doc, actorEmail);
      if (!perms.canView) return null;
      return {
        id: doc.id,
        title: doc.title,
        category: doc.category,
        description: doc.description,
        originalName: doc.originalName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        sha256: doc.sha256,
        version: doc.version,
        allowAllSecurityAdmins: doc.allowAllSecurityAdmins,
        allowedViewEmails: doc.allowedViewEmails,
        allowedEditEmails: doc.allowedEditEmails,
        allowedDownloadEmails: doc.allowedDownloadEmails,
        uploadedByEmail: doc.uploadedByEmail,
        updatedByEmail: doc.updatedByEmail,
        updatedAt: doc.updatedAt,
        createdAt: doc.createdAt,
        canEdit: perms.canEdit,
        canDownload: perms.canDownload,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);
}

export async function createSecurityDocument(
  payload: {
    title: string;
    category: string;
    description: string;
    version: string;
    fileName: string;
    base64Content: string;
    allowAllSecurityAdmins: boolean;
    allowedViewEmails: string[];
    allowedEditEmails: string[];
    allowedDownloadEmails: string[];
  },
  actor: { uid: string; email: string },
) {
  const rawBase64 = payload.base64Content.includes(',')
    ? payload.base64Content.split(',')[1]
    : payload.base64Content;
  const buffer = Buffer.from(rawBase64, 'base64');
  const validated = validateTechDocumentBuffer(buffer, payload.fileName);

  const storedName = `tech_${Date.now()}_${crypto.randomUUID()}${validated.extension}`;
  const targetPath = resolveConfinedSecurityPath(SECURITY_DOCS_DIR, storedName);
  fs.writeFileSync(targetPath, buffer, { mode: 0o600 });

  const allowedCats = new Set([
    'Manual',
    'Diagrama',
    'Especificação',
    'Relatório',
    'Política de Segurança',
  ]);
  const safeCat = allowedCats.has(payload.category) ? payload.category : 'Especificação';

  const inserted = await db
    .insert(securityDocuments)
    .values({
      title: payload.title.trim().slice(0, 140),
      category: safeCat,
      description: payload.description.trim().slice(0, 600),
      originalName: validated.safeOriginalName,
      storedName,
      mimeType: validated.mimeType,
      sizeBytes: buffer.length,
      sha256: validated.sha256,
      version: payload.version.trim().slice(0, 32) || '1.0',
      allowAllSecurityAdmins: Boolean(payload.allowAllSecurityAdmins),
      allowedViewEmails: normalizeEmailArray(payload.allowedViewEmails),
      allowedEditEmails: normalizeEmailArray(payload.allowedEditEmails),
      allowedDownloadEmails: normalizeEmailArray(payload.allowedDownloadEmails),
      uploadedByEmail: actor.email,
      updatedByEmail: actor.email,
    })
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_TECH_DOC_UPLOADED',
    'security_documents',
    String(inserted[0].id),
    `Carregou documento técnico "${inserted[0].title}" (${inserted[0].originalName}, v${inserted[0].version}).`,
  );

  return inserted[0];
}

export async function updateSecurityDocumentAdmin(
  id: number,
  payload: {
    title?: string;
    description?: string;
    version?: string;
    allowAllSecurityAdmins?: boolean;
    allowedViewEmails?: string[];
    allowedEditEmails?: string[];
    allowedDownloadEmails?: string[];
  },
  actor: { uid: string; email: string },
) {
  const existing = await db
    .select()
    .from(securityDocuments)
    .where(eq(securityDocuments.id, id))
    .limit(1);
  if (existing.length === 0) return { status: 'not_found' as const };

  const perms = checkSecurityDocPermissions(existing[0], actor.email);
  if (!perms.canEdit) {
    return { status: 'forbidden' as const };
  }

  const updated = await db
    .update(securityDocuments)
    .set({
      title: payload.title?.trim().slice(0, 140) || existing[0].title,
      description:
        typeof payload.description === 'string'
          ? payload.description.trim().slice(0, 600)
          : existing[0].description,
      version: payload.version?.trim().slice(0, 32) || existing[0].version,
      allowAllSecurityAdmins:
        typeof payload.allowAllSecurityAdmins === 'boolean'
          ? payload.allowAllSecurityAdmins
          : existing[0].allowAllSecurityAdmins,
      allowedViewEmails:
        payload.allowedViewEmails !== undefined
          ? normalizeEmailArray(payload.allowedViewEmails)
          : existing[0].allowedViewEmails,
      allowedEditEmails:
        payload.allowedEditEmails !== undefined
          ? normalizeEmailArray(payload.allowedEditEmails)
          : existing[0].allowedEditEmails,
      allowedDownloadEmails:
        payload.allowedDownloadEmails !== undefined
          ? normalizeEmailArray(payload.allowedDownloadEmails)
          : existing[0].allowedDownloadEmails,
      updatedByEmail: actor.email,
      updatedAt: new Date(),
    })
    .where(eq(securityDocuments.id, id))
    .returning();

  await recordSecurityAuditLog(
    actor,
    'SECURITY_TECH_DOC_UPDATED',
    'security_documents',
    String(id),
    `Atualizou permissões/metadados do documento técnico "${updated[0].title}" (v${updated[0].version}).`,
  );

  return { status: 'ok' as const, document: updated[0] };
}

export async function getSecurityDocumentForDownload(
  id: number,
  actor: { uid: string; email: string },
) {
  const existing = await db
    .select()
    .from(securityDocuments)
    .where(eq(securityDocuments.id, id))
    .limit(1);
  if (existing.length === 0) return { status: 'not_found' as const };

  const perms = checkSecurityDocPermissions(existing[0], actor.email);
  if (!perms.canView || !perms.canDownload) {
    await recordSecurityAuditLog(
      actor,
      'SECURITY_TECH_DOC_ACCESS_DENIED',
      'security_documents',
      String(id),
      `Tentativa sem permissão de descarregar o documento técnico "${existing[0].title}".`,
    );
    return { status: 'forbidden' as const };
  }

  await recordSecurityAuditLog(
    actor,
    'SECURITY_TECH_DOC_DOWNLOADED',
    'security_documents',
    String(id),
    `Descarregou documento técnico "${existing[0].title}" (${existing[0].originalName}).`,
  );

  return { status: 'ok' as const, document: existing[0] };
}

export async function deleteSecurityDocumentAdmin(
  id: number,
  actor: { uid: string; email: string },
) {
  const existing = await db
    .select()
    .from(securityDocuments)
    .where(eq(securityDocuments.id, id))
    .limit(1);
  if (existing.length === 0) return { status: 'not_found' as const };

  const perms = checkSecurityDocPermissions(existing[0], actor.email);
  if (!perms.canEdit) {
    return { status: 'forbidden' as const };
  }

  await db.delete(securityDocuments).where(eq(securityDocuments.id, id));
  try {
    const filePath = resolveConfinedSecurityPath(SECURITY_DOCS_DIR, existing[0].storedName);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore file unlink failure after DB record removal
  }

  await recordSecurityAuditLog(
    actor,
    'SECURITY_TECH_DOC_DELETED',
    'security_documents',
    String(id),
    `Removeu documento técnico "${existing[0].title}".`,
  );

  return { status: 'ok' as const };
}
