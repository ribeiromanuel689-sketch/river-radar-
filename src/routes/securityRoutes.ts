import fs from 'fs';
import { Router } from 'express';
import { recordSecurityAuditLog } from '../db/queries.ts';
import {
  createLogicalSecurityBackup,
  createOrUpdateCodeModule,
  createSecurityDocument,
  createSecurityIncident,
  deleteSecurityDocumentAdmin,
  getAppDocsList,
  getBackupRecordById,
  getDatabaseInspectionData,
  getRuntimeTechnicalSummary,
  getSafeWorkspaceFilesSummary,
  getSecurityDocumentForDownload,
  getSecurityMonitoringOverview,
  listCodeModulesAndChanges,
  listCredentialRefsSafe,
  listSecurityDocumentsForActor,
  markCredentialRefRotated,
  recordCodeChange,
  resolveConfinedSecurityPath,
  SECURITY_BACKUPS_DIR,
  SECURITY_DOCS_DIR,
  updateAppDocSection,
  updateSecurityDocumentAdmin,
  updateSecurityIncident,
  upsertCredentialRef,
  verifyBackupIntegrityAdmin,
} from '../lib/security-admin.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { requireAdmin, requireSecurityAdmin } from '../middleware/guards.ts';

export function createSecurityRouter() {
  const router = Router();

  router.use(requireAuth, requireAdmin, requireSecurityAdmin);

  router.get('/overview', async (req: AuthRequest, res) => {
    try {
      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'SECURITY_AREA_ACCESSED',
        'security_area',
        'overview',
        'Consultou o Centro de Controlo SEGURANÇA e monitorização do sistema.',
      );
      const [monitoring, runtime] = await Promise.all([
        getSecurityMonitoringOverview(),
        Promise.resolve(getRuntimeTechnicalSummary()),
      ]);
      res.json({ monitoring, runtime });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar Centro de Controlo de Segurança.' });
    }
  });

  router.get('/app-docs', async (_req, res) => {
    try {
      const [docs, runtime] = await Promise.all([
        getAppDocsList(),
        Promise.resolve(getRuntimeTechnicalSummary()),
      ]);
      res.json({ docs, runtime });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar documentação da aplicação.' });
    }
  });

  router.patch('/app-docs/:sectionKey', async (req: AuthRequest, res) => {
    try {
      const sectionKey = String(req.params['sectionKey'] || '').slice(0, 64);
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!sectionKey || !content.trim()) {
        res.status(400).json({ error: 'O conteúdo da secção técnica não pode ficar vazio.' });
        return;
      }
      const updated = await updateAppDocSection(
        sectionKey,
        {
          title: typeof req.body?.title === 'string' ? req.body.title : undefined,
          summary: typeof req.body?.summary === 'string' ? req.body.summary : undefined,
          content,
          version: typeof req.body?.version === 'string' ? req.body.version : undefined,
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      if (!updated) {
        res.status(404).json({ error: 'Secção de documentação não encontrada.' });
        return;
      }
      res.json({ doc: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar documentação técnica.' });
    }
  });

  router.get('/code-catalog', async (_req, res) => {
    try {
      const [catalog, files] = await Promise.all([
        listCodeModulesAndChanges(),
        Promise.resolve(getSafeWorkspaceFilesSummary()),
      ]);
      res.json({ ...catalog, files });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar catálogo de construção.' });
    }
  });

  router.post('/code-modules', async (req: AuthRequest, res) => {
    try {
      const {
        id,
        moduleName,
        filesSummary,
        purpose,
        documentation,
        version,
        gitRepoUrl,
        ownerName,
        ownerEmail,
      } = req.body ?? {};
      if (!moduleName || !filesSummary || !purpose || !ownerName || !ownerEmail) {
        res.status(400).json({
          error: 'Preencha nome do módulo, ficheiros, função e responsável técnico.',
        });
        return;
      }
      const mod = await createOrUpdateCodeModule(
        {
          id: typeof id === 'number' ? id : undefined,
          moduleName: String(moduleName),
          filesSummary: String(filesSummary),
          purpose: String(purpose),
          documentation: typeof documentation === 'string' ? documentation : '',
          version: typeof version === 'string' ? version : '1.0.0',
          gitRepoUrl: typeof gitRepoUrl === 'string' ? gitRepoUrl : '',
          ownerName: String(ownerName),
          ownerEmail: String(ownerEmail),
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(id ? 200 : 201).json({ module: mod });
    } catch (error) {
      const msg =
        error instanceof Error && error.message.includes('repositório Git')
          ? error.message
          : 'Erro ao guardar módulo técnico.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/code-changes', async (req: AuthRequest, res) => {
    try {
      const {
        moduleId,
        moduleName,
        version,
        changeType,
        changeSummary,
        commitRef,
        authorName,
        authorEmail,
      } = req.body ?? {};
      if (!moduleName || !version || !changeSummary || !authorName) {
        res.status(400).json({
          error: 'Indique módulo, versão, resumo da alteração e responsável.',
        });
        return;
      }
      const change = await recordCodeChange(
        {
          moduleId: typeof moduleId === 'number' ? moduleId : null,
          moduleName: String(moduleName),
          version: String(version),
          changeType: typeof changeType === 'string' ? changeType : 'feature',
          changeSummary: String(changeSummary),
          commitRef: typeof commitRef === 'string' ? commitRef : '',
          authorName: String(authorName),
          authorEmail:
            typeof authorEmail === 'string' && authorEmail ? authorEmail : req.user!.email ?? '',
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(201).json({ change });
    } catch {
      res.status(400).json({ error: 'Erro ao registar alteração técnica.' });
    }
  });

  router.get('/credentials', async (_req, res) => {
    try {
      const credentials = await listCredentialRefsSafe();
      res.json({ credentials });
    } catch {
      res.status(500).json({ error: 'Erro ao listar referências de credenciais.' });
    }
  });

  router.post('/credentials', async (req: AuthRequest, res) => {
    try {
      const { serviceName, envVarName, environment, purpose, rotationPolicy, notes } =
        req.body ?? {};
      if (!serviceName || !envVarName || !purpose) {
        res.status(400).json({
          error: 'Indique serviço, nome da variável de ambiente e finalidade.',
        });
        return;
      }
      const ref = await upsertCredentialRef(
        {
          serviceName: String(serviceName),
          envVarName: String(envVarName),
          environment: typeof environment === 'string' ? environment : 'Produção',
          purpose: String(purpose),
          rotationPolicy: typeof rotationPolicy === 'string' ? rotationPolicy : 'A cada 90 dias',
          notes: typeof notes === 'string' ? notes : '',
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(201).json({ credential: ref });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('variável') || error.message.includes('Recusado'))
          ? error.message
          : 'Erro ao guardar referência de credencial.';
      res.status(400).json({ error: msg });
    }
  });

  router.post('/credentials/:id/rotate', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const updated = await markCredentialRefRotated(id, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (!updated) {
        res.status(404).json({ error: 'Referência não encontrada.' });
        return;
      }
      res.json({ credential: updated });
    } catch {
      res.status(500).json({ error: 'Erro ao registar rotação.' });
    }
  });

  router.get('/database', async (_req, res) => {
    try {
      const database = await getDatabaseInspectionData();
      res.json({ database });
    } catch {
      res.status(500).json({ error: 'Erro ao inspecionar base de dados.' });
    }
  });

  router.post('/backups', async (req: AuthRequest, res) => {
    try {
      const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
      const backup = await createLogicalSecurityBackup(notes, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      res.status(201).json({
        backup: {
          ...backup,
          hasDownloadableFile: Boolean(backup.storedFileName),
          storedFileName: undefined,
        },
      });
    } catch {
      res.status(500).json({ error: 'Erro ao gerar cópia de segurança lógica.' });
    }
  });

  router.get('/backups/:id/download', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const backup = await getBackupRecordById(id);
      if (!backup || !backup.storedFileName) {
        res.status(404).json({ error: 'Ficheiro de backup não disponível para descarga.' });
        return;
      }
      const targetPath = resolveConfinedSecurityPath(SECURITY_BACKUPS_DIR, backup.storedFileName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Cópia indisponível no armazenamento privado.' });
        return;
      }
      await recordSecurityAuditLog(
        { uid: req.user!.uid, email: req.user!.email ?? '' },
        'SECURITY_BACKUP_DOWNLOADED',
        'security_db_backups',
        String(backup.id),
        `Descarregou snapshot lógico sanitizado #${backup.id}.`,
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="river_radar_backup_${backup.id}.json"`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(targetPath);
    } catch {
      res.status(500).json({ error: 'Erro ao descarregar cópia de segurança.' });
    }
  });

  router.post('/backups/:id/verify-recovery', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const confirmationPhrase =
        typeof req.body?.confirmationPhrase === 'string' ? req.body.confirmationPhrase : '';
      const updated = await verifyBackupIntegrityAdmin(id, confirmationPhrase, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (!updated) {
        res.status(404).json({ error: 'Cópia não encontrada.' });
        return;
      }
      res.json({ backup: updated });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('restrita') || error.message.includes('CONFIRMAR'))
          ? error.message
          : 'Erro ao verificar recuperação.';
      res.status(403).json({ error: msg });
    }
  });

  router.post('/incidents', async (req: AuthRequest, res) => {
    try {
      const { title, category, severity, description } = req.body ?? {};
      if (!title || !description) {
        res.status(400).json({ error: 'Título e descrição do incidente são obrigatórios.' });
        return;
      }
      const incident = await createSecurityIncident(
        {
          title: String(title),
          category: typeof category === 'string' ? category : 'Acesso e Autenticação',
          severity: typeof severity === 'string' ? severity : 'Média',
          description: String(description),
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(201).json({ incident });
    } catch {
      res.status(400).json({ error: 'Erro ao registar incidente de segurança.' });
    }
  });

  router.patch('/incidents/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const incident = await updateSecurityIncident(
        id,
        {
          status: typeof req.body?.status === 'string' ? req.body.status : undefined,
          resolutionNotes:
            typeof req.body?.resolutionNotes === 'string'
              ? req.body.resolutionNotes
              : undefined,
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      if (!incident) {
        res.status(404).json({ error: 'Incidente não encontrado.' });
        return;
      }
      res.json({ incident });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar incidente.' });
    }
  });

  router.get('/documents', async (req: AuthRequest, res) => {
    try {
      const documents = await listSecurityDocumentsForActor(req.user!.email ?? '');
      res.json({ documents });
    } catch {
      res.status(500).json({ error: 'Erro ao listar documentos técnicos.' });
    }
  });

  router.post('/documents', async (req: AuthRequest, res) => {
    try {
      const {
        title,
        category,
        description,
        version,
        fileName,
        base64Content,
        allowAllSecurityAdmins,
        allowedViewEmails,
        allowedEditEmails,
        allowedDownloadEmails,
      } = req.body ?? {};
      if (!title || !fileName || !base64Content) {
        res.status(400).json({
          error: 'Indique o título e selecione um documento técnico (PDF, PNG, JPG, MD ou TXT).',
        });
        return;
      }
      const doc = await createSecurityDocument(
        {
          title: String(title),
          category: typeof category === 'string' ? category : 'Especificação',
          description: typeof description === 'string' ? description : '',
          version: typeof version === 'string' ? version : '1.0',
          fileName: String(fileName),
          base64Content: String(base64Content),
          allowAllSecurityAdmins: allowAllSecurityAdmins !== false,
          allowedViewEmails: Array.isArray(allowedViewEmails) ? allowedViewEmails : [],
          allowedEditEmails: Array.isArray(allowedEditEmails) ? allowedEditEmails : [],
          allowedDownloadEmails: Array.isArray(allowedDownloadEmails)
            ? allowedDownloadEmails
            : [],
        },
        { uid: req.user!.uid, email: req.user!.email ?? '' },
      );
      res.status(201).json({
        document: {
          ...doc,
          storedName: undefined,
          canEdit: true,
          canDownload: true,
        },
      });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('Formato') ||
          error.message.includes('4 MB') ||
          error.message.includes('marcação'))
          ? error.message
          : 'Erro ao guardar documento técnico.';
      res.status(400).json({ error: msg });
    }
  });

  router.patch('/documents/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const result = await updateSecurityDocumentAdmin(id, req.body ?? {}, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Documento não encontrado.' });
        return;
      }
      if (result.status === 'forbidden') {
        res.status(403).json({ error: 'Sem permissão de edição para este documento.' });
        return;
      }
      res.json({
        document: { ...result.document, storedName: undefined },
      });
    } catch {
      res.status(500).json({ error: 'Erro ao atualizar documento técnico.' });
    }
  });

  router.get('/documents/:id/download', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const result = await getSecurityDocumentForDownload(id, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Documento não encontrado.' });
        return;
      }
      if (result.status === 'forbidden') {
        res.status(403).json({ error: 'Sem permissão de descarga para este documento.' });
        return;
      }
      const targetPath = resolveConfinedSecurityPath(
        SECURITY_DOCS_DIR,
        result.document.storedName,
      );
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Ficheiro indisponível no armazenamento privado.' });
        return;
      }
      res.setHeader('Content-Type', result.document.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${result.document.originalName}"`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(targetPath);
    } catch {
      res.status(500).json({ error: 'Erro ao descarregar documento técnico.' });
    }
  });

  router.delete('/documents/:id', async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const result = await deleteSecurityDocumentAdmin(id, {
        uid: req.user!.uid,
        email: req.user!.email ?? '',
      });
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Documento não encontrado.' });
        return;
      }
      if (result.status === 'forbidden') {
        res.status(403).json({ error: 'Sem permissão para remover este documento.' });
        return;
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'Erro ao remover documento técnico.' });
    }
  });

  return router;
}
