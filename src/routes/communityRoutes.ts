import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  chatMessages,
  conversationParticipants,
  conversations,
  liveSessionMessages,
  liveSessionReminders,
  liveSessions,
  notifications,
  opportunities,
  opportunitySubmissions,
  partnershipProposals,
  shareIngestLogs,
  users,
} from '../db/schema.ts';
import { getOrCreateUser, recordSecurityAuditLog } from '../db/queries.ts';
import { computeContentHash } from '../db/seed.ts';
import { validateCertificateBuffer } from '../lib/security.ts';
import { sendPushToUser } from '../lib/web-push.ts';
import {
  broadcastChatEvent,
  broadcastLiveSessionEvent,
  isUserOnline,
} from '../lib/ws-chat.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { PARTNERSHIP_TYPES } from '../shared/constants.ts';
import { isPrivateOrInternalHost, isSafeHttpUrl } from '../shared/sanitize.ts';

function validateSubmissionImageBuffer(
  buffer: Buffer,
  originalName: string,
): { extension: '.png' | '.jpg' | '.webp'; mimeType: string; safeName: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Imagem vazia.');
  }
  if (buffer.length > 3 * 1024 * 1024) {
    throw new Error('A imagem excede o limite de 3 MB.');
  }
  const safeName = originalName
    .replace(/^.*[\\/]/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);

  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (isPng) return { extension: '.png', mimeType: 'image/png', safeName };
  if (isJpeg) return { extension: '.jpg', mimeType: 'image/jpeg', safeName };
  if (isWebp) return { extension: '.webp', mimeType: 'image/webp', safeName };

  throw new Error('Apenas imagens PNG, JPG ou WebP válidas até 3 MB são aceites.');
}

function validateSafeExternalUrl(raw: unknown): string | null {
  const safe = isSafeHttpUrl(typeof raw === 'string' ? raw : '');
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (isPrivateOrInternalHost(parsed.hostname)) return null;
    return safe;
  } catch {
    return null;
  }
}

export function createCommunityRouter(privateUploadsDir: string) {
  const router = Router();

  function resolveConfinedUploadPath(storedName: string): string {
    const safeBase = path.basename(storedName);
    const resolved = path.resolve(privateUploadsDir, safeBase);
    if (!resolved.startsWith(privateUploadsDir + path.sep)) {
      throw new Error('Caminho de ficheiro inválido.');
    }
    return resolved;
  }

  // =========================================================================
  // 1. SOLICITAR PUBLICAÇÃO (SUBMISSIONS)
  // =========================================================================

  router.get('/submissions/mine', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const rows = await db
        .select()
        .from(opportunitySubmissions)
        .where(eq(opportunitySubmissions.userId, user.id))
        .orderBy(desc(opportunitySubmissions.createdAt))
        .limit(50);

      res.json({
        submissions: rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          itemType: r.itemType === 'important_info' ? 'important_info' : 'opportunity',
          category: r.category,
          title: r.title,
          area: r.area,
          description: r.description,
          institution: r.institution,
          officialUrl: r.officialUrl,
          deadline: r.deadline,
          location: r.location,
          scope: r.scope,
          modality: r.modality,
          imageUrl: r.storedImageName ? `/api/submissions/${r.id}/image` : r.imageUrl,
          supportDocumentName: r.supportDocumentName,
          status: r.status,
          adminNotes: r.adminNotes,
          publishedOpportunityId: r.publishedOpportunityId,
          reviewedByEmail: r.reviewedByEmail,
          reviewedAt: r.reviewedAt,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar as suas solicitações.' });
    }
  });

  router.post('/submissions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      const title = typeof body['title'] === 'string' ? body['title'].trim().slice(0, 180) : '';
      const institution =
        typeof body['institution'] === 'string' ? body['institution'].trim().slice(0, 140) : '';
      const description =
        typeof body['description'] === 'string' ? body['description'].trim().slice(0, 3000) : '';
      const category =
        typeof body['category'] === 'string' && body['category'].trim()
          ? body['category'].trim().slice(0, 90)
          : 'Bolsas de estudo';
      const area = typeof body['area'] === 'string' ? body['area'].trim().slice(0, 80) : 'Informática';
      const itemType = body['itemType'] === 'important_info' ? 'important_info' : 'opportunity';
      const deadline =
        typeof body['deadline'] === 'string' && body['deadline'].trim()
          ? body['deadline'].trim().slice(0, 40)
          : 'Aberto';
      const location =
        typeof body['location'] === 'string' && body['location'].trim()
          ? body['location'].trim().slice(0, 100)
          : user.province || 'Luanda, Angola';
      const scope =
        body['scope'] === 'África' || body['scope'] === 'Internacional' ? body['scope'] : 'Angola';
      const modality =
        body['modality'] === 'Presencial' || body['modality'] === 'Híbrido'
          ? body['modality']
          : 'Online';

      const safeOfficialUrl = validateSafeExternalUrl(body['officialUrl']);
      if (!title || title.length < 6) {
        res.status(400).json({ error: 'Indique um título claro (mínimo 6 caracteres).' });
        return;
      }
      if (!institution || institution.length < 2) {
        res.status(400).json({ error: 'Indique o nome da instituição ou fonte responsável.' });
        return;
      }
      if (!description || description.length < 20) {
        res.status(400).json({ error: 'Descreva a oportunidade ou informação (mínimo 20 caracteres).' });
        return;
      }
      if (!safeOfficialUrl) {
        res.status(400).json({ error: 'Indique um link oficial HTTP/HTTPS público válido.' });
        return;
      }

      const externalImageUrl = validateSafeExternalUrl(body['imageUrl']);
      let storedImageName: string | null = null;
      let storedDocumentName: string | null = null;
      let supportDocumentName: string | null = null;

      const imageFile = body['imageFile'] as
        | { fileName?: unknown; base64Content?: unknown }
        | undefined;
      const flatImageB64 =
        typeof body['imageBase64'] === 'string' ? body['imageBase64'] : '';
      const flatImageName =
        typeof body['imageFileName'] === 'string' ? body['imageFileName'] : 'capa.jpg';

      const resolvedImgB64 =
        imageFile && typeof imageFile.base64Content === 'string' && imageFile.base64Content.trim()
          ? imageFile.base64Content
          : flatImageB64.trim();
      const resolvedImgName =
        imageFile && typeof imageFile.fileName === 'string'
          ? imageFile.fileName
          : flatImageName;

      if (resolvedImgB64) {
        const rawB64 = resolvedImgB64.includes(',') ? resolvedImgB64.split(',')[1] : resolvedImgB64;
        const imgBuf = Buffer.from(rawB64, 'base64');
        const validImg = validateSubmissionImageBuffer(imgBuf, resolvedImgName);
        storedImageName = `sub_img_${user.id}_${crypto.randomUUID()}${validImg.extension}`;
        fs.writeFileSync(resolveConfinedUploadPath(storedImageName), imgBuf, { mode: 0o600 });
      }

      const docFile = body['supportDocument'] as
        | { fileName?: unknown; base64Content?: unknown }
        | undefined;
      const flatDocB64 =
        typeof body['supportDocumentBase64'] === 'string' ? body['supportDocumentBase64'] : '';
      const flatDocName =
        typeof body['supportDocumentName'] === 'string'
          ? body['supportDocumentName']
          : 'documento.pdf';

      const resolvedDocB64 =
        docFile && typeof docFile.base64Content === 'string' && docFile.base64Content.trim()
          ? docFile.base64Content
          : flatDocB64.trim();
      const resolvedDocName =
        docFile && typeof docFile.fileName === 'string' ? docFile.fileName : flatDocName;

      if (resolvedDocB64) {
        const rawB64 = resolvedDocB64.includes(',') ? resolvedDocB64.split(',')[1] : resolvedDocB64;
        const docBuf = Buffer.from(rawB64, 'base64');
        const validDoc = validateCertificateBuffer(docBuf, resolvedDocName);
        storedDocumentName = `sub_doc_${user.id}_${crypto.randomUUID()}${validDoc.extension}`;
        supportDocumentName = validDoc.safeOriginalName;
        fs.writeFileSync(resolveConfinedUploadPath(storedDocumentName), docBuf, { mode: 0o600 });
      }

      const [created] = await db
        .insert(opportunitySubmissions)
        .values({
          userId: user.id,
          itemType,
          category,
          title,
          area,
          description,
          institution,
          officialUrl: safeOfficialUrl,
          deadline,
          location,
          scope,
          modality,
          imageUrl: storedImageName ? null : externalImageUrl,
          storedImageName,
          supportDocumentName,
          storedDocumentName,
          status: 'Recebido',
        })
        .returning();

      let finalImageUrl = created.imageUrl;
      if (storedImageName) {
        finalImageUrl = `/api/submissions/${created.id}/image`;
        await db
          .update(opportunitySubmissions)
          .set({ imageUrl: finalImageUrl })
          .where(eq(opportunitySubmissions.id, created.id));
      }

      await recordSecurityAuditLog(
        { uid: user.uid, email: user.email },
        'SUBMISSION_CREATED',
        'opportunity_submission',
        String(created.id),
        `Solicitou publicação "${created.title}" (${created.institution}).`,
      );

      res.status(201).json({
        submission: {
          ...created,
          imageUrl: finalImageUrl,
        },
        message: 'Solicitação recebida com sucesso. A equipa irá validar e publicar.',
      });
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message.includes('imagem') ||
          error.message.includes('Formato') ||
          error.message.includes('2 MB') ||
          error.message.includes('3 MB'))
          ? error.message
          : 'Não foi possível submeter a solicitação.';
      res.status(400).json({ error: msg });
    }
  });

  router.patch('/submissions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const existingRows = await db
        .select()
        .from(opportunitySubmissions)
        .where(eq(opportunitySubmissions.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        res.status(404).json({ error: 'Submissão não encontrada.' });
        return;
      }
      if (existing.userId !== user.id) {
        res.status(403).json({ error: 'Sem permissão para editar esta submissão.' });
        return;
      }
      if (existing.status === 'Publicado') {
        res.status(400).json({ error: 'Publicações já aprovadas não podem ser reenviadas.' });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const title =
        typeof body['title'] === 'string' && body['title'].trim().length >= 6
          ? body['title'].trim().slice(0, 180)
          : existing.title;
      const institution =
        typeof body['institution'] === 'string' && body['institution'].trim().length >= 2
          ? body['institution'].trim().slice(0, 140)
          : existing.institution;
      const description =
        typeof body['description'] === 'string' && body['description'].trim().length >= 20
          ? body['description'].trim().slice(0, 3000)
          : existing.description;
      const safeOfficialUrl =
        typeof body['officialUrl'] === 'string'
          ? validateSafeExternalUrl(body['officialUrl']) ?? existing.officialUrl
          : existing.officialUrl;
      const category =
        typeof body['category'] === 'string' && body['category'].trim()
          ? body['category'].trim().slice(0, 90)
          : existing.category;
      const area =
        typeof body['area'] === 'string' && body['area'].trim()
          ? body['area'].trim().slice(0, 80)
          : existing.area;
      const scope =
        body['scope'] === 'Angola' || body['scope'] === 'África' || body['scope'] === 'Internacional'
          ? body['scope']
          : existing.scope;
      const modality =
        body['modality'] === 'Presencial' || body['modality'] === 'Online' || body['modality'] === 'Híbrido'
          ? body['modality']
          : existing.modality;
      const location =
        typeof body['location'] === 'string' && body['location'].trim()
          ? body['location'].trim().slice(0, 100)
          : existing.location;
      const deadline =
        typeof body['deadline'] === 'string' && body['deadline'].trim()
          ? body['deadline'].trim().slice(0, 40)
          : existing.deadline;

      const [updated] = await db
        .update(opportunitySubmissions)
        .set({
          title,
          institution,
          description,
          officialUrl: safeOfficialUrl,
          category,
          area,
          scope,
          modality,
          location,
          deadline,
          status: 'Recebido',
          adminNotes: '',
          updatedAt: new Date(),
        })
        .where(eq(opportunitySubmissions.id, id))
        .returning();

      res.json({
        submission: {
          ...updated,
          imageUrl: updated.storedImageName ? `/api/submissions/${updated.id}/image` : updated.imageUrl,
        },
        message: 'Submissão atualizada e reenviada para verificação.',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao reenviar submissão.' });
    }
  });

  router.get('/submissions/:id/image', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const rows = await db
        .select()
        .from(opportunitySubmissions)
        .where(eq(opportunitySubmissions.id, id))
        .limit(1);
      const sub = rows[0];
      if (!sub || !sub.storedImageName) {
        res.status(404).json({ error: 'Imagem não encontrada.' });
        return;
      }

      if (sub.status !== 'Publicado') {
        if (!req.user) {
          res.status(401).json({ error: 'Autenticação necessária.' });
          return;
        }
        const viewer = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
        if (viewer.id !== sub.userId && viewer.role !== 'admin') {
          res.status(403).json({ error: 'Sem permissão para aceder a esta imagem.' });
          return;
        }
      }

      const targetPath = resolveConfinedUploadPath(sub.storedImageName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Ficheiro indisponível.' });
        return;
      }
      const ext = path.extname(sub.storedImageName).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.sendFile(targetPath);
    } catch {
      res.status(500).json({ error: 'Erro ao carregar imagem.' });
    }
  });

  router.get('/submissions/:id/document', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      const viewer = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const rows = await db
        .select()
        .from(opportunitySubmissions)
        .where(eq(opportunitySubmissions.id, id))
        .limit(1);
      const sub = rows[0];
      if (!sub || !sub.storedDocumentName) {
        res.status(404).json({ error: 'Documento de apoio não encontrado.' });
        return;
      }
      if (viewer.id !== sub.userId && viewer.role !== 'admin') {
        res.status(403).json({ error: 'Sem permissão para descarregar este documento.' });
        return;
      }
      const targetPath = resolveConfinedUploadPath(sub.storedDocumentName);
      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Ficheiro indisponível.' });
        return;
      }
      res.setHeader('Content-Disposition', `attachment; filename="${sub.supportDocumentName || 'documento'}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(targetPath);
    } catch {
      res.status(500).json({ error: 'Erro ao descarregar documento.' });
    }
  });

  // =========================================================================
  // 2. PARCERIAS (PARTNERSHIP PROPOSALS)
  // =========================================================================

  router.get('/partnerships/mine', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const rows = await db
        .select()
        .from(partnershipProposals)
        .where(eq(partnershipProposals.userId, user.id))
        .orderBy(desc(partnershipProposals.createdAt))
        .limit(30);
      res.json({ proposals: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar propostas de parceria.' });
    }
  });

  router.post('/partnerships', optionalAuth, async (req: AuthRequest, res) => {
    try {
      let userId: number | null = null;
      let actor = { uid: 'anonymous', email: 'parceiro@externo' };
      if (req.user) {
        const u = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
        userId = u.id;
        actor = { uid: u.uid, email: u.email };
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const organizationName =
        typeof body['organizationName'] === 'string'
          ? body['organizationName'].trim().slice(0, 140)
          : '';
      const contactName =
        typeof body['contactName'] === 'string' ? body['contactName'].trim().slice(0, 120) : '';
      const contactEmail =
        typeof body['contactEmail'] === 'string'
          ? body['contactEmail'].trim().toLowerCase().slice(0, 200)
          : '';
      const contactPhone =
        typeof body['contactPhone'] === 'string' ? body['contactPhone'].trim().slice(0, 40) : '';
      const partnershipType =
        typeof body['partnershipType'] === 'string' &&
        (PARTNERSHIP_TYPES as readonly string[]).includes(body['partnershipType'])
          ? body['partnershipType']
          : PARTNERSHIP_TYPES[0];
      const websiteUrl = validateSafeExternalUrl(body['websiteUrl']) || '';
      const proposalSummary =
        typeof body['proposalSummary'] === 'string'
          ? body['proposalSummary'].trim().slice(0, 3000)
          : '';
      const integrationMethod =
        typeof body['integrationMethod'] === 'string' && body['integrationMethod'].trim()
          ? body['integrationMethod'].trim().slice(0, 100)
          : 'API / Web Share';

      if (!organizationName || !contactName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail)) {
        res.status(400).json({ error: 'Indique a instituição, pessoa de contacto e e-mail válido.' });
        return;
      }
      if (!proposalSummary || proposalSummary.length < 20) {
        res.status(400).json({ error: 'Apresente o resumo da proposta de parceria (mínimo 20 caracteres).' });
        return;
      }

      const [proposal] = await db
        .insert(partnershipProposals)
        .values({
          userId,
          organizationName,
          contactName,
          contactEmail,
          contactPhone,
          partnershipType,
          websiteUrl,
          proposalSummary,
          integrationMethod,
          status: 'Recebido',
        })
        .returning();

      await recordSecurityAuditLog(
        actor,
        'PARTNERSHIP_SUBMITTED',
        'partnership_proposal',
        String(proposal.id),
        `Nova proposta de parceria de "${organizationName}" (${partnershipType}).`,
      );

      res.status(201).json({
        proposal,
        message: 'Proposta de parceria registada. A equipa de parcerias entrará em contacto.',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao registar proposta de parceria.' });
    }
  });

  // =========================================================================
  // 3. SHARE TARGET / INGESTÃO PARTILHADA (POST /api/ingest/share)
  // =========================================================================

  router.post('/ingest/share', optionalAuth, async (req: AuthRequest, res) => {
    try {
      let userId: number | null = null;
      if (req.user) {
        const u = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
        userId = u.id;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawTitle = typeof body['title'] === 'string' ? body['title'].trim().slice(0, 180) : '';
      const rawText = typeof body['text'] === 'string' ? body['text'].trim().slice(0, 2000) : '';
      const rawUrlInput = typeof body['url'] === 'string' ? body['url'].trim() : '';
      const channel =
        typeof body['channel'] === 'string' && body['channel'].trim()
          ? body['channel'].trim().slice(0, 60)
          : 'web_share_target';

      const extractedUrlFromText = rawText.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
      const candidateUrl = rawUrlInput || extractedUrlFromText;
      const safeUrl = validateSafeExternalUrl(candidateUrl);

      if (!safeUrl) {
        res.status(400).json({
          error: 'Link inválido ou ausente. Partilhe um endereço HTTP/HTTPS público válido.',
        });
        return;
      }

      let hostLabel = 'Fonte partilhada';
      try {
        hostLabel = new URL(safeUrl).hostname.replace(/^www\./, '');
      } catch {
        // Fallback label
      }

      const resolvedTitle =
        rawTitle ||
        (rawText.replace(safeUrl, '').trim().slice(0, 140) || `Oportunidade partilhada (${hostLabel})`);
      const contentHash = computeContentHash(resolvedTitle, hostLabel);

      const [existingOpp, existingSub, existingLog] = await Promise.all([
        db
          .select({ id: opportunities.id })
          .from(opportunities)
          .where(or(eq(opportunities.contentHash, contentHash), eq(opportunities.sourceUrl, safeUrl)))
          .limit(1),
        db
          .select({ id: opportunitySubmissions.id })
          .from(opportunitySubmissions)
          .where(eq(opportunitySubmissions.officialUrl, safeUrl))
          .limit(1),
        db
          .select({ id: shareIngestLogs.id })
          .from(shareIngestLogs)
          .where(eq(shareIngestLogs.contentHash, contentHash))
          .limit(1),
      ]);

      const isDuplicate =
        existingOpp.length > 0 || existingSub.length > 0 || existingLog.length > 0;

      let submission: typeof opportunitySubmissions.$inferSelect | null = null;
      if (!isDuplicate && userId) {
        const [createdSub] = await db
          .insert(opportunitySubmissions)
          .values({
            userId,
            itemType: 'opportunity',
            category: 'Bolsas de estudo',
            title: resolvedTitle,
            area: 'Informática',
            description:
              rawText.length >= 20
                ? rawText
                : `Conteúdo recebido via partilha direta (${channel}) de ${safeUrl}. Aguardar validação editorial.`,
            institution: hostLabel,
            officialUrl: safeUrl,
            deadline: 'Aberto',
            location: 'Angola',
            scope: 'Angola',
            modality: 'Online',
            status: 'Recebido',
          })
          .returning();
        submission = createdSub;
      }

      const [log] = await db
        .insert(shareIngestLogs)
        .values({
          userId,
          sourceChannel: channel,
          sharedTitle: resolvedTitle,
          sharedText: rawText,
          sharedUrl: safeUrl,
          contentHash,
          submissionId: submission?.id ?? null,
          status: isDuplicate ? 'duplicate' : 'received',
        })
        .returning();

      res.status(isDuplicate ? 200 : 201).json({
        duplicate: isDuplicate,
        log,
        submission,
        message: isDuplicate
          ? 'Este conteúdo já tinha sido recebido ou publicado anteriormente.'
          : 'Conteúdo partilhado recebido e encaminhado para validação.',
      });
    } catch {
      res.status(500).json({ error: 'Erro ao processar partilha recebida.' });
    }
  });

  // =========================================================================
  // 4. CONVERSA — MENSAGENS EM TEMPO REAL (POSTGRES + WEBSOCKET)
  // =========================================================================

  router.get('/chat/peers', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';

      const baseCond = ne(users.id, me.id);
      const searchCond = q
        ? and(
            baseCond,
            or(
              ilike(users.fullName, `%${q}%`),
              ilike(users.province, `%${q}%`),
              ilike(users.primaryArea, `%${q}%`),
            ),
          )
        : baseCond;

      const rows = await db
        .select({
          id: users.id,
          uid: users.uid,
          fullName: users.fullName,
          role: users.role,
          province: users.province,
          primaryArea: users.primaryArea,
          specialty: users.specialty,
        })
        .from(users)
        .where(searchCond)
        .orderBy(asc(users.fullName))
        .limit(60);

      res.json({
        peers: rows.map((u) => ({
          ...u,
          role: u.role === 'admin' ? 'admin' : 'student',
          isOnline: isUserOnline(u.id),
        })),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao listar utilizadores disponíveis.' });
    }
  });

  router.get('/chat/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const myParticipations = await db
        .select({ conversationId: conversationParticipants.conversationId })
        .from(conversationParticipants)
        .where(eq(conversationParticipants.userId, me.id));

      const convIds = myParticipations.map((p) => p.conversationId);
      if (convIds.length === 0) {
        res.json({ conversations: [] });
        return;
      }

      const [convRows, allParticipants, allMessages] = await Promise.all([
        db
          .select()
          .from(conversations)
          .where(inArray(conversations.id, convIds))
          .orderBy(desc(conversations.lastMessageAt)),
        db
          .select({
            conversationId: conversationParticipants.conversationId,
            id: users.id,
            uid: users.uid,
            fullName: users.fullName,
            role: users.role,
            province: users.province,
            primaryArea: users.primaryArea,
            specialty: users.specialty,
          })
          .from(conversationParticipants)
          .innerJoin(users, eq(conversationParticipants.userId, users.id))
          .where(inArray(conversationParticipants.conversationId, convIds)),
        db
          .select({
            id: chatMessages.id,
            conversationId: chatMessages.conversationId,
            senderId: chatMessages.senderId,
            senderName: users.fullName,
            body: chatMessages.body,
            sharedUrl: chatMessages.sharedUrl,
            sharedTitle: chatMessages.sharedTitle,
            sharedOpportunityId: chatMessages.sharedOpportunityId,
            deliveredAt: chatMessages.deliveredAt,
            readAt: chatMessages.readAt,
            createdAt: chatMessages.createdAt,
          })
          .from(chatMessages)
          .innerJoin(users, eq(chatMessages.senderId, users.id))
          .where(inArray(chatMessages.conversationId, convIds))
          .orderBy(desc(chatMessages.createdAt)),
      ]);

      const enriched = convRows.map((c) => {
        const peers = allParticipants
          .filter((p) => p.conversationId === c.id && p.id !== me.id)
          .map((p) => ({
            id: p.id,
            uid: p.uid,
            fullName: p.fullName,
            role: p.role === 'admin' ? 'admin' : 'student',
            province: p.province,
            primaryArea: p.primaryArea,
            specialty: p.specialty,
            isOnline: isUserOnline(p.id),
          }));

        const convMsgs = allMessages.filter((m) => m.conversationId === c.id);
        const lastMessage = convMsgs[0] ?? null;
        const unreadCount = convMsgs.filter(
          (m) => m.senderId !== me.id && m.readAt === null,
        ).length;

        return {
          id: c.id,
          type: c.type === 'support' ? 'support' : 'direct',
          title: c.title || peers.map((p) => p.fullName).join(', ') || 'Conversa',
          lastMessageAt: c.lastMessageAt,
          createdAt: c.createdAt,
          peers,
          lastMessage,
          unreadCount,
        };
      });

      res.json({ conversations: enriched });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar conversas.' });
    }
  });

  router.post('/chat/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const me = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const peerUserId = Number(req.body?.peerUserId ?? req.body?.targetUserId);
      if (!Number.isInteger(peerUserId) || peerUserId <= 0 || peerUserId === me.id) {
        res.status(400).json({ error: 'Destinatário inválido.' });
        return;
      }

      const peerRows = await db
        .select({
          id: users.id,
          uid: users.uid,
          fullName: users.fullName,
          role: users.role,
          province: users.province,
          primaryArea: users.primaryArea,
          specialty: users.specialty,
        })
        .from(users)
        .where(eq(users.id, peerUserId))
        .limit(1);

      if (peerRows.length === 0) {
        res.status(404).json({ error: 'Utilizador não encontrado.' });
        return;
      }

      // Check existing 1-to-1 conversation
      const myConvs = await db
        .select({ conversationId: conversationParticipants.conversationId })
        .from(conversationParticipants)
        .where(eq(conversationParticipants.userId, me.id));
      const myConvIds = myConvs.map((c) => c.conversationId);

      let existingConvId: number | null = null;
      if (myConvIds.length > 0) {
        const shared = await db
          .select({ conversationId: conversationParticipants.conversationId })
          .from(conversationParticipants)
          .where(
            and(
              inArray(conversationParticipants.conversationId, myConvIds),
              eq(conversationParticipants.userId, peerUserId),
            ),
          )
          .limit(1);
        if (shared.length > 0) {
          existingConvId = shared[0].conversationId;
        }
      }

      if (existingConvId) {
        const [conv] = await db
          .select()
          .from(conversations)
          .where(eq(conversations.id, existingConvId))
          .limit(1);
        res.json({
          conversation: {
            ...conv,
            peers: [{ ...peerRows[0], isOnline: isUserOnline(peerUserId) }],
          },
        });
        return;
      }

      const [created] = await db
        .insert(conversations)
        .values({
          type: 'direct',
          title: '',
          lastMessageAt: new Date(),
        })
        .returning();

      await db.insert(conversationParticipants).values([
        { conversationId: created.id, userId: me.id },
        { conversationId: created.id, userId: peerUserId },
      ]);

      res.status(201).json({
        conversation: {
          ...created,
          peers: [{ ...peerRows[0], isOnline: isUserOnline(peerUserId) }],
          lastMessage: null,
          unreadCount: 0,
        },
      });
    } catch {
      res.status(500).json({ error: 'Erro ao iniciar conversa.' });
    }
  });

  router.get('/chat/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const convId = Number(req.params['id']);
      if (!Number.isInteger(convId) || convId <= 0) {
        res.status(400).json({ error: 'Conversa inválida.' });
        return;
      }
      const me = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const participants = await db
        .select()
        .from(conversationParticipants)
        .where(eq(conversationParticipants.conversationId, convId));

      if (!participants.some((p) => p.userId === me.id)) {
        res.status(403).json({ error: 'Sem acesso a esta conversa.' });
        return;
      }

      const now = new Date();
      const markedRead = await db
        .update(chatMessages)
        .set({ readAt: now })
        .where(
          and(
            eq(chatMessages.conversationId, convId),
            ne(chatMessages.senderId, me.id),
            isNull(chatMessages.readAt),
          ),
        )
        .returning({ id: chatMessages.id });

      if (markedRead.length > 0) {
        broadcastChatEvent(
          participants.map((p) => p.userId),
          {
            type: 'message:read',
            conversationId: convId,
            readerId: me.id,
            readAt: now.toISOString(),
          },
        );
      }

      const rows = await db
        .select({
          id: chatMessages.id,
          conversationId: chatMessages.conversationId,
          senderId: chatMessages.senderId,
          senderName: users.fullName,
          body: chatMessages.body,
          sharedUrl: chatMessages.sharedUrl,
          sharedTitle: chatMessages.sharedTitle,
          sharedOpportunityId: chatMessages.sharedOpportunityId,
          deliveredAt: chatMessages.deliveredAt,
          readAt: chatMessages.readAt,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .innerJoin(users, eq(chatMessages.senderId, users.id))
        .where(eq(chatMessages.conversationId, convId))
        .orderBy(asc(chatMessages.createdAt))
        .limit(120);

      res.json({ messages: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar mensagens.' });
    }
  });

  router.post('/chat/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const convId = Number(req.params['id']);
      if (!Number.isInteger(convId) || convId <= 0) {
        res.status(400).json({ error: 'Conversa inválida.' });
        return;
      }
      const me = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const participants = await db
        .select()
        .from(conversationParticipants)
        .where(eq(conversationParticipants.conversationId, convId));

      if (!participants.some((p) => p.userId === me.id)) {
        res.status(403).json({ error: 'Sem acesso a esta conversa.' });
        return;
      }

      const bodyText = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 2000) : '';
      const sharedUrl = validateSafeExternalUrl(req.body?.sharedUrl);
      const sharedTitle =
        typeof req.body?.sharedTitle === 'string' ? req.body.sharedTitle.trim().slice(0, 180) : null;
      const sharedOpportunityId =
        req.body?.sharedOpportunityId && Number.isInteger(Number(req.body.sharedOpportunityId))
          ? Number(req.body.sharedOpportunityId)
          : null;

      if (!bodyText && !sharedUrl) {
        res.status(400).json({ error: 'Escreva uma mensagem ou partilhe um link.' });
        return;
      }

      const now = new Date();
      const [inserted] = await db
        .insert(chatMessages)
        .values({
          conversationId: convId,
          senderId: me.id,
          body: bodyText || sharedTitle || sharedUrl || '',
          sharedUrl,
          sharedTitle,
          sharedOpportunityId,
          deliveredAt: now,
        })
        .returning();

      await db
        .update(conversations)
        .set({ lastMessageAt: now })
        .where(eq(conversations.id, convId));

      const messagePayload = {
        ...inserted,
        senderName: me.fullName,
      };

      const participantIds = participants.map((p) => p.userId);
      broadcastChatEvent(participantIds, {
        type: 'message:new',
        conversationId: convId,
        message: messagePayload,
      });

      // Notify offline recipients inside notification center AND via real Web Push
      for (const recipientId of participantIds) {
        if (recipientId !== me.id && !isUserOnline(recipientId)) {
          const notifTitle = `Nova mensagem de ${me.fullName}`;
          const notifBody = (bodyText || sharedTitle || 'Partilhou uma oportunidade').slice(0, 180);
          await db.insert(notifications).values({
            userId: recipientId,
            opportunityId: sharedOpportunityId,
            title: notifTitle,
            message: notifBody,
            type: 'chat_message',
            itemType: 'opportunity',
          });
          void sendPushToUser(recipientId, {
            title: notifTitle,
            body: notifBody,
            url: '/?view=hub',
            tag: `rr-chat-${convId}`,
          });
        }
      }

      res.status(201).json({ message: messagePayload });
    } catch {
      res.status(500).json({ error: 'Erro ao enviar mensagem.' });
    }
  });

  // =========================================================================
  // 5. PALESTRAS & ATIVIDADES EM DIRETO (HUB)
  // =========================================================================

  router.get('/live-sessions', optionalAuth, async (req: AuthRequest, res) => {
    try {
      let currentUserId: number | null = null;
      if (req.user) {
        const viewer = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
        currentUserId = viewer.id;
      }

      const [sessions, allReminders, allMsgs] = await Promise.all([
        db
          .select()
          .from(liveSessions)
          .orderBy(desc(liveSessions.createdAt))
          .limit(40),
        db.select().from(liveSessionReminders),
        db
          .select({ sessionId: liveSessionMessages.sessionId })
          .from(liveSessionMessages),
      ]);

      const orderRank = (status: string) =>
        status === 'live' ? 0 : status === 'scheduled' ? 1 : 2;
      const sorted = [...sessions].sort((a, b) => {
        const rankDiff = orderRank(a.status) - orderRank(b.status);
        if (rankDiff !== 0) return rankDiff;
        const aTime = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
        const bTime = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
        return a.status === 'scheduled' ? aTime - bTime : bTime - aTime;
      });

      const msgCountMap = new Map<number, number>();
      for (const m of allMsgs) {
        msgCountMap.set(m.sessionId, (msgCountMap.get(m.sessionId) ?? 0) + 1);
      }

      res.json({
        sessions: sorted.map((s) => {
          const sRems = allReminders.filter((r) => r.sessionId === s.id);
          return {
            ...s,
            reminderSet: currentUserId
              ? sRems.some((r) => r.userId === currentUserId)
              : false,
            reminderCount: sRems.length,
            messageCount: msgCountMap.get(s.id) ?? 0,
          };
        }),
      });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar palestras e atividades em direto.' });
    }
  });

  router.post('/live-sessions/:id/remind', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params['id']);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        res.status(400).json({ error: 'Sessão inválida.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const sessionRows = await db
        .select()
        .from(liveSessions)
        .where(eq(liveSessions.id, sessionId))
        .limit(1);
      if (sessionRows.length === 0) {
        res.status(404).json({ error: 'Atividade não encontrada.' });
        return;
      }

      const existing = await db
        .select()
        .from(liveSessionReminders)
        .where(
          and(
            eq(liveSessionReminders.sessionId, sessionId),
            eq(liveSessionReminders.userId, user.id),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        await db
          .delete(liveSessionReminders)
          .where(eq(liveSessionReminders.id, existing[0].id));
        res.json({ reminderSet: false });
        return;
      }

      await db.insert(liveSessionReminders).values({
        sessionId,
        userId: user.id,
      });
      res.status(201).json({ reminderSet: true });
    } catch {
      res.status(500).json({ error: 'Erro ao guardar lembrete da palestra.' });
    }
  });

  router.get('/live-sessions/:id/messages', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params['id']);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        res.status(400).json({ error: 'Sessão inválida.' });
        return;
      }
      const rows = await db
        .select({
          id: liveSessionMessages.id,
          sessionId: liveSessionMessages.sessionId,
          userId: liveSessionMessages.userId,
          userName: users.fullName,
          userAvatarUrl: users.avatarUrl,
          body: liveSessionMessages.body,
          messageType: liveSessionMessages.messageType,
          emoji: liveSessionMessages.emoji,
          createdAt: liveSessionMessages.createdAt,
        })
        .from(liveSessionMessages)
        .innerJoin(users, eq(liveSessionMessages.userId, users.id))
        .where(eq(liveSessionMessages.sessionId, sessionId))
        .orderBy(asc(liveSessionMessages.createdAt))
        .limit(180);

      res.json({ messages: rows });
    } catch {
      res.status(500).json({ error: 'Erro ao carregar mensagens da sala.' });
    }
  });

  router.post('/live-sessions/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params['id']);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        res.status(400).json({ error: 'Sessão inválida.' });
        return;
      }
      const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
      const sessionRows = await db
        .select()
        .from(liveSessions)
        .where(eq(liveSessions.id, sessionId))
        .limit(1);
      if (sessionRows.length === 0) {
        res.status(404).json({ error: 'Sala não encontrada.' });
        return;
      }

      const messageType: 'comment' | 'question' | 'reaction' =
        req.body?.messageType === 'question'
          ? 'question'
          : req.body?.messageType === 'reaction'
            ? 'reaction'
            : 'comment';
      const allowedEmojis = new Set(['👏', '💡', '🔥', '👍', '❤️', '🙌']);
      const emoji =
        typeof req.body?.emoji === 'string' && allowedEmojis.has(req.body.emoji.trim())
          ? req.body.emoji.trim()
          : null;
      const bodyText =
        typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 600) : '';

      if (messageType === 'reaction' && !emoji) {
        res.status(400).json({ error: 'Reação inválida.' });
        return;
      }
      if (messageType !== 'reaction' && !bodyText) {
        res.status(400).json({ error: 'Escreva um comentário ou pergunta.' });
        return;
      }

      const [inserted] = await db
        .insert(liveSessionMessages)
        .values({
          sessionId,
          userId: user.id,
          body: messageType === 'reaction' ? emoji || '' : bodyText,
          messageType,
          emoji: messageType === 'reaction' ? emoji : null,
        })
        .returning();

      const payload = {
        ...inserted,
        userName: user.fullName,
        userAvatarUrl: user.avatarUrl ?? null,
      };

      broadcastLiveSessionEvent(sessionId, {
        type: 'live:message',
        sessionId,
        message: payload,
      });

      res.status(201).json({ message: payload });
    } catch {
      res.status(500).json({ error: 'Erro ao publicar na sala em direto.' });
    }
  });

  return router;
}
