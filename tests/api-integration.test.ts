import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  conversations,
  liveSessions,
  opportunityReports,
  opportunitySubmissions,
  partnershipProposals,
  shareIngestLogs,
  users,
} from '../src/db/schema.ts';

const BASE_URL = process.env['TEST_BASE_URL'] || 'http://127.0.0.1:3000';
const TS = Date.now();
const TEST_EMAIL = `river.test.${TS}@riverradar.ao`;
const TEST_PHONE = `+24492${String(TS).slice(-7)}`;
const TEST_USERNAME = `estudante_${String(TS).slice(-6)}`;
const TEST_PASSWORD = 'TesteSeguranca2026!';

// Valid 1x1 PNG header + data
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function isServerAlive(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

describe('Integração API River Radar (RBAC, Sessões, Comunidade, Parcerias, Share & Conversa)', async () => {
  const alive = await isServerAlive();
  const createdConversationIds: number[] = [];
  const createdLiveSessionIds: number[] = [];
  const createdSubmissionIds: number[] = [];

  after(async () => {
    try {
      await db
        .delete(opportunityReports)
        .where(eq(opportunityReports.details, 'Teste automatizado de integração'));
      await db
        .delete(partnershipProposals)
        .where(eq(partnershipProposals.contactEmail, TEST_EMAIL));
      await db
        .delete(shareIngestLogs)
        .where(eq(shareIngestLogs.sharedUrl, `https://portal.gov.ao/teste-${TS}`));
      if (createdSubmissionIds.length > 0) {
        await db
          .delete(opportunitySubmissions)
          .where(inArray(opportunitySubmissions.id, createdSubmissionIds));
      }
      if (createdLiveSessionIds.length > 0) {
        await db.delete(liveSessions).where(inArray(liveSessions.id, createdLiveSessionIds));
      }
      if (createdConversationIds.length > 0) {
        await db.delete(conversations).where(inArray(conversations.id, createdConversationIds));
      }
      await db
        .delete(users)
        .where(
          inArray(users.email, [
            TEST_EMAIL,
            `tel_${TEST_PHONE.replace(/[^0-9]/g, '')}@phone.riverradar.ao`,
          ]),
        );
    } catch {
      // Ignore cleanup failure if test DB unavailable
    }
  });

  it('responde em /api/health e lista oportunidades e informações importantes', async (t) => {
    if (!alive) {
      t.skip('Servidor local não está ativo na porta 3000.');
      return;
    }

    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthData = (await healthRes.json()) as { status: string };
    assert.equal(healthData.status, 'ok');

    const oppsRes = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity`);
    assert.equal(oppsRes.status, 200);
    const oppsData = (await oppsRes.json()) as {
      opportunities: Array<{ id: number; itemType: string; language: string }>;
    };
    assert.ok(Array.isArray(oppsData.opportunities));
    for (const item of oppsData.opportunities) {
      assert.equal(item.itemType, 'opportunity');
    }

    const infoRes = await fetch(`${BASE_URL}/api/opportunities?itemType=important_info`);
    assert.equal(infoRes.status, 200);
    const infoData = (await infoRes.json()) as {
      opportunities: Array<{ id: number; itemType: string }>;
    };
    assert.ok(Array.isArray(infoData.opportunities));
    for (const item of infoData.opportunities) {
      assert.equal(item.itemType, 'important_info');
    }

    const page1Res = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity&limit=5&offset=0`);
    assert.equal(page1Res.status, 200);
    const page1 = (await page1Res.json()) as {
      opportunities: Array<{ id: number }>;
      hasMore?: boolean;
      nextOffset?: number;
    };
    assert.ok(Array.isArray(page1.opportunities));
    assert.ok(page1.opportunities.length <= 5);
    assert.equal(typeof page1.hasMore, 'boolean');
    assert.equal(typeof page1.nextOffset, 'number');

    const newestRes = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity&limit=10&sort=newest`);
    assert.equal(newestRes.status, 200);
    const newestData = (await newestRes.json()) as {
      opportunities: Array<{ publishedAt: string }>;
    };
    for (let i = 1; i < newestData.opportunities.length; i += 1) {
      assert.ok(newestData.opportunities[i - 1].publishedAt >= newestData.opportunities[i].publishedAt);
    }

    const oldestRes = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity&limit=10&sort=oldest`);
    assert.equal(oldestRes.status, 200);
    const oldestData = (await oldestRes.json()) as {
      opportunities: Array<{ publishedAt: string }>;
    };
    for (let i = 1; i < oldestData.opportunities.length; i += 1) {
      assert.ok(oldestData.opportunities[i - 1].publishedAt <= oldestData.opportunities[i].publishedAt);
    }

    const deadlineRes = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity&limit=10&sort=deadline`);
    assert.equal(deadlineRes.status, 200);

    const priorityRes = await fetch(`${BASE_URL}/api/opportunities?itemType=opportunity&limit=10&sort=priority`);
    assert.equal(priorityRes.status, 200);
  });

  it('gere registo, RBAC administrativo (403), submissões, parcerias, share ingest, conversa e logout', async (t) => {
    if (!alive) {
      t.skip('Servidor local não está ativo na porta 3000.');
      return;
    }

    // 1. Registo de conta estudante principal (email)
    const regRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'RiverRadar',
      },
      body: JSON.stringify({
        email: TEST_EMAIL,
        password: TEST_PASSWORD,
        fullName: 'Estudante Teste Automatizado',
        province: 'Luanda',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as {
      sessionToken?: string;
      user?: { id: number; role: string; email: string };
    };
    assert.ok(regData.sessionToken);
    assert.equal(regData.user?.role, 'student');

    const authHeaders = {
      Authorization: `Bearer ${regData.sessionToken}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'RiverRadar',
    };

    // 1b. Registo da 2ª conta via telefone +244 e username + login com username
    const phoneRegRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'RiverRadar',
      },
      body: JSON.stringify({
        contact: TEST_PHONE,
        username: TEST_USERNAME,
        password: TEST_PASSWORD,
        fullName: 'Colega Telefone Angola',
        province: 'Benguela',
        municipality: 'Lobito',
        primaryArea: 'Tecnologia',
        specialty: 'Redes',
        completedWizard: true,
      }),
    });
    assert.equal(phoneRegRes.status, 201);
    const phoneRegData = (await phoneRegRes.json()) as {
      sessionToken?: string;
      user?: { id: number; username: string; phone: string };
    };
    assert.ok(phoneRegData.sessionToken);
    assert.equal(phoneRegData.user?.username, TEST_USERNAME);

    const usernameLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RiverRadar' },
      body: JSON.stringify({ identifier: TEST_USERNAME, password: TEST_PASSWORD }),
    });
    assert.equal(usernameLoginRes.status, 200);
    const usernameLoginData = (await usernameLoginRes.json()) as { sessionToken?: string };
    assert.ok(usernameLoginData.sessionToken);

    const peerHeaders = {
      Authorization: `Bearer ${usernameLoginData.sessionToken}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'RiverRadar',
    };

    // 2. Mensagem genérica em erro de login (sem enumeração de contas)
    const badLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RiverRadar' },
      body: JSON.stringify({ email: TEST_EMAIL, password: 'WrongPassword123' }),
    });
    assert.equal(badLoginRes.status, 401);
    const badLoginErr = (await badLoginRes.json()) as { error: string };
    assert.ok(badLoginErr.error.toLowerCase().includes('credenciais inválidas'));

    // 3. Bloqueio rigoroso de rotas administrativas (incluindo moderação de submissões/parcerias)
    const adminOverviewRes = await fetch(`${BASE_URL}/api/admin/overview`, { headers: authHeaders });
    assert.equal(adminOverviewRes.status, 403);

    const securityOverviewRes = await fetch(`${BASE_URL}/api/admin/security/overview`, {
      headers: authHeaders,
    });
    assert.equal(securityOverviewRes.status, 403);

    const adminSubmissionsRbacRes = await fetch(`${BASE_URL}/api/admin/submissions`, {
      headers: authHeaders,
    });
    assert.equal(adminSubmissionsRbacRes.status, 403);

    const adminPartnershipsRbacRes = await fetch(`${BASE_URL}/api/admin/partnerships`, {
      headers: authHeaders,
    });
    assert.equal(adminPartnershipsRbacRes.status, 403);

    // 4. Endpoint VAPID public key protegido por autenticação & validação Push
    const unauthPushRes = await fetch(`${BASE_URL}/api/push/public-key`);
    assert.equal(unauthPushRes.status, 401);

    const pushKeyRes = await fetch(`${BASE_URL}/api/push/public-key`, { headers: authHeaders });
    assert.equal(pushKeyRes.status, 200);
    const pushKeyData = (await pushKeyRes.json()) as { publicKey: string };
    assert.ok(typeof pushKeyData.publicKey === 'string' && pushKeyData.publicKey.length > 20);

    const badSubRes = await fetch(`${BASE_URL}/api/push/subscribe`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ subscription: {} }),
    });
    assert.equal(badSubRes.status, 400);

    const noDevicePushTestRes = await fetch(`${BASE_URL}/api/push/test`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(noDevicePushTestRes.status, 400);

    // 5. Feedback (ocultar fonte) + restauro e validação de denúncia
    const oppsListRes = await fetch(`${BASE_URL}/api/opportunities?itemType=all`);
    const oppsList = (await oppsListRes.json()) as { opportunities: Array<{ id: number }> };
    const sampleId = oppsList.opportunities[0]?.id;
    if (sampleId) {
      // 5a. Deep-link fetch individual opportunity
      const singleOppRes = await fetch(`${BASE_URL}/api/opportunities/${sampleId}`);
      assert.equal(singleOppRes.status, 200);
      const singleOppData = (await singleOppRes.json()) as { opportunity: { id: number } };
      assert.equal(singleOppData.opportunity.id, sampleId);
      const fbRes = await fetch(`${BASE_URL}/api/opportunities/${sampleId}/feedback`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ feedbackType: 'hide_source' }),
      });
      assert.equal(fbRes.status, 201);
      const fbData = (await fbRes.json()) as { feedback: { id: number } };

      const restoreRes = await fetch(`${BASE_URL}/api/feedback/${fbData.feedback.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      assert.equal(restoreRes.status, 200);

      const invalidReportRes = await fetch(`${BASE_URL}/api/opportunities/${sampleId}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ reason: '' }),
      });
      assert.equal(invalidReportRes.status, 400);

      const validReportRes = await fetch(`${BASE_URL}/api/opportunities/${sampleId}/report`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          reason: 'Link quebrado ou suspeito',
          details: 'Teste automatizado de integração',
        }),
      });
      assert.equal(validReportRes.status, 201);
    }

    // 5b. Preferências avançadas, áreas, especialidades, frequência e modo economia de dados
    const catsRes = await fetch(`${BASE_URL}/api/categories`);
    assert.equal(catsRes.status, 200);
    const catsData = (await catsRes.json()) as {
      categories: Array<{ name: string; kind: string; parentArea?: string | null }>;
    };
    const actingAreas = catsData.categories.filter((c) => c.kind === 'acting_area');
    const specialtyCats = catsData.categories.filter((c) => c.kind === 'specialty');
    assert.ok(actingAreas.length >= 11);
    assert.ok(specialtyCats.length >= 51);

    const prefRes = await fetch(`${BASE_URL}/api/me`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        bio: 'Estudante de engenharia focado em bolsas e tecnologia em Angola.',
        dataSaverMode: true,
        municipality: 'Talatona',
        primaryArea: 'Ciências Exatas, Engenharias e Tecnologia',
        areasOfInterest: [
          'Ciências Exatas, Engenharias e Tecnologia',
          'Comunicação, Marketing e Mídias Digitais',
        ],
        specialties: ['Programação', 'Inteligência Artificial', 'Design'],
        preferredCategories: ['Bolsas', 'Estágios'],
        specialty: 'Programação',
        preferredLanguage: 'pt-AO',
        notifyPush: true,
        notificationPreferences: {
          opportunities: true,
          importantInfo: true,
          deadlines: true,
          inAppEnabled: true,
          frequency: 'semanal',
          categories: ['Bolsas', 'Estágios'],
          areas: ['Ciências Exatas, Engenharias e Tecnologia'],
          specialties: ['Programação', 'Inteligência Artificial'],
          scopes: ['Angola', 'África'],
          modalities: ['Online', 'Híbrido'],
        },
      }),
    });
    assert.equal(prefRes.status, 200);
    const prefData = (await prefRes.json()) as {
      user: {
        dataSaverMode?: boolean;
        municipality?: string;
        primaryArea?: string;
        areasOfInterest?: string[];
        specialties?: string[];
        preferredCategories?: string[];
        notificationPreferences?: {
          inAppEnabled?: boolean;
          frequency?: string;
          areas?: string[];
          specialties?: string[];
          scopes?: string[];
          modalities?: string[];
        };
      };
    };
    assert.equal(prefData.user.dataSaverMode, true);
    assert.equal(prefData.user.municipality, 'Talatona');
    assert.equal(prefData.user.primaryArea, 'Ciências Exatas, Engenharias e Tecnologia');
    assert.deepEqual(prefData.user.areasOfInterest, [
      'Ciências Exatas, Engenharias e Tecnologia',
      'Comunicação, Marketing e Mídias Digitais',
    ]);
    assert.deepEqual(prefData.user.specialties, [
      'Programação',
      'Inteligência Artificial',
      'Design',
    ]);
    assert.deepEqual(prefData.user.preferredCategories, ['Bolsas', 'Estágios']);
    assert.equal(prefData.user.notificationPreferences?.inAppEnabled, true);
    assert.equal(prefData.user.notificationPreferences?.frequency, 'semanal');
    assert.deepEqual(prefData.user.notificationPreferences?.areas, [
      'Ciências Exatas, Engenharias e Tecnologia',
    ]);
    assert.deepEqual(prefData.user.notificationPreferences?.specialties, [
      'Programação',
      'Inteligência Artificial',
    ]);
    assert.deepEqual(prefData.user.notificationPreferences?.scopes, ['Angola', 'África']);
    assert.deepEqual(prefData.user.notificationPreferences?.modalities, ['Online', 'Híbrido']);

    // 5c. Foto de perfil (avatar): valida magic bytes, serve imagem e apaga
    const badAvatarRes = await fetch(`${BASE_URL}/api/me/avatar`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        fileName: 'falso.png',
        base64Content: 'data:image/png;base64,aGVsbG8td29ybGQ=',
      }),
    });
    assert.equal(badAvatarRes.status, 400);

    const avatarUploadRes = await fetch(`${BASE_URL}/api/me/avatar`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        fileName: 'perfil.png',
        base64Content: TINY_PNG_DATA_URL,
      }),
    });
    assert.equal(avatarUploadRes.status, 200);
    const avatarData = (await avatarUploadRes.json()) as { avatarUrl: string };
    assert.ok(avatarData.avatarUrl.includes('/api/avatars/'));

    const avatarFetchRes = await fetch(`${BASE_URL}${avatarData.avatarUrl}`);
    assert.equal(avatarFetchRes.status, 200);

    const avatarDelRes = await fetch(`${BASE_URL}/api/me/avatar`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    assert.equal(avatarDelRes.status, 200);

    // 6. Disponibilizar: submissão comunitária + imagem privada do proprietário
    const subCreateRes = await fetch(`${BASE_URL}/api/submissions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        itemType: 'opportunity',
        category: 'Estágios profissionais e curriculares',
        title: `Estágio Técnico Angola ${TS}`,
        area: 'Informática',
        description:
          'Programa real de estágio curricular em Luanda com acompanhamento técnico em sistemas e redes.',
        institution: 'Instituto Tecnológico Teste',
        officialUrl: `https://exemplo.ao/estagio-${TS}`,
        deadline: '2026-12-30',
        location: 'Luanda, Angola',
        scope: 'Angola',
        modality: 'Híbrido',
        imageFile: {
          fileName: 'capa-teste.png',
          base64Content: TINY_PNG_DATA_URL,
        },
      }),
    });
    assert.equal(subCreateRes.status, 201);
    const subCreated = (await subCreateRes.json()) as {
      submission: { id: number; imageUrl: string | null };
    };
    assert.ok(subCreated.submission.id > 0);
    assert.equal(subCreated.submission.imageUrl, `/api/submissions/${subCreated.submission.id}/image`);

    const subMineRes = await fetch(`${BASE_URL}/api/submissions/mine`, { headers: authHeaders });
    assert.equal(subMineRes.status, 200);
    const subMineData = (await subMineRes.json()) as { submissions: Array<{ id: number }> };
    assert.ok(subMineData.submissions.some((s) => s.id === subCreated.submission.id));

    // Imagem de submissão pendente protegida: proprietário lê (200), terceiro bloqueado (403)
    const ownerImgRes = await fetch(`${BASE_URL}/api/submissions/${subCreated.submission.id}/image`, {
      headers: authHeaders,
    });
    assert.equal(ownerImgRes.status, 200);
    const thirdPartyImgRes = await fetch(
      `${BASE_URL}/api/submissions/${subCreated.submission.id}/image`,
      { headers: peerHeaders },
    );
    assert.equal(thirdPartyImgRes.status, 403);
    createdSubmissionIds.push(subCreated.submission.id);

    // 6b. Owner edit & resubmit after moderator marks "Precisa de ajuste" (third party blocked 403)
    await db
      .update(opportunitySubmissions)
      .set({ status: 'Precisa de ajuste', adminNotes: 'Completar prazo.' })
      .where(eq(opportunitySubmissions.id, subCreated.submission.id));

    const forbiddenEditRes = await fetch(
      `${BASE_URL}/api/submissions/${subCreated.submission.id}`,
      {
        method: 'PATCH',
        headers: peerHeaders,
        body: JSON.stringify({ title: 'Tentativa não autorizada' }),
      },
    );
    assert.equal(forbiddenEditRes.status, 403);

    const resubmitRes = await fetch(`${BASE_URL}/api/submissions/${subCreated.submission.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        title: `Estágio Técnico Angola Revisto ${TS}`,
        officialUrl: `https://exemplo.ao/estagio-revisto-${TS}`,
      }),
    });
    assert.equal(resubmitRes.status, 200);
    const resubmittedData = (await resubmitRes.json()) as {
      submission: { status: string; title: string };
    };
    assert.equal(resubmittedData.submission.status, 'Recebido');
    assert.ok(resubmittedData.submission.title.includes('Revisto'));

    // 7. Parcerias institucionais
    const partnerCreateRes = await fetch(`${BASE_URL}/api/partnerships`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        organizationName: `Universidade Teste ${TS}`,
        contactName: 'Coordenador Académico',
        contactEmail: TEST_EMAIL,
        contactPhone: '+244923111222',
        partnershipType: 'Divulgação Académica',
        websiteUrl: 'https://universidade.ao',
        integrationMethod: 'API / Web Share',
        proposalSummary:
          'Proposta de integração de bolsas e programas académicos anuais para estudantes angolanos.',
      }),
    });
    assert.equal(partnerCreateRes.status, 201);

    const partnerMineRes = await fetch(`${BASE_URL}/api/partnerships/mine`, {
      headers: authHeaders,
    });
    assert.equal(partnerMineRes.status, 200);
    const partnerMineData = (await partnerMineRes.json()) as {
      proposals: Array<{ organizationName: string }>;
    };
    assert.ok(partnerMineData.proposals.some((p) => p.organizationName.includes(String(TS))));

    // 8. Share Target / Ingestão partilhada com deduplicação
    const shareUrl = `https://portal.gov.ao/teste-${TS}`;
    const shareRes1 = await fetch(`${BASE_URL}/api/ingest/share`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: `Convocatória Inovação ${TS}`,
        text: 'Link oficial partilhado para validação editorial no River Radar.',
        url: shareUrl,
        channel: 'web_share_target',
      }),
    });
    assert.equal(shareRes1.status, 201);
    const shareData1 = (await shareRes1.json()) as { duplicate: boolean };
    assert.equal(shareData1.duplicate, false);

    const shareRes2 = await fetch(`${BASE_URL}/api/ingest/share`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: `Convocatória Inovação ${TS}`,
        text: 'Reenvio duplicado.',
        url: shareUrl,
      }),
    });
    assert.equal(shareRes2.status, 200);
    const shareData2 = (await shareRes2.json()) as { duplicate: boolean };
    assert.equal(shareData2.duplicate, true);

    // 9. Conversa (Chat em tempo real API + estado de leitura)
    const peersRes = await fetch(`${BASE_URL}/api/chat/peers`, { headers: authHeaders });
    assert.equal(peersRes.status, 200);
    const peersData = (await peersRes.json()) as { peers: Array<{ id: number }> };
    assert.ok(peersData.peers.some((p) => p.id === phoneRegData.user?.id));

    const convRes = await fetch(`${BASE_URL}/api/chat/conversations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ peerUserId: phoneRegData.user?.id }),
    });
    assert.equal(convRes.status, 201);
    const convData = (await convRes.json()) as { conversation: { id: number } };
    createdConversationIds.push(convData.conversation.id);

    const sendMsgRes = await fetch(
      `${BASE_URL}/api/chat/conversations/${convData.conversation.id}/messages`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          body: 'Olá! Partilho contigo esta bolsa de tecnologia.',
          sharedUrl: 'https://inagbe.gov.ao',
          sharedTitle: 'Bolsas INAGBE',
        }),
      },
    );
    assert.equal(sendMsgRes.status, 201);

    // Destinatário lê a conversa e marca mensagem como lida
    const peerMsgsRes = await fetch(
      `${BASE_URL}/api/chat/conversations/${convData.conversation.id}/messages`,
      { headers: peerHeaders },
    );
    assert.equal(peerMsgsRes.status, 200);
    const peerMsgsData = (await peerMsgsRes.json()) as {
      messages: Array<{ body: string; sharedUrl: string | null }>;
    };
    assert.equal(peerMsgsData.messages.length, 1);
    assert.equal(peerMsgsData.messages[0].sharedUrl, 'https://inagbe.gov.ao/');

    // 9b. Hub Palestras ao Vivo: bloqueio RBAC admin (403), lembretes e mensagens/reações na sala
    const adminLiveRbacRes = await fetch(`${BASE_URL}/api/admin/live-sessions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Sessão não autorizada' }),
    });
    assert.equal(adminLiveRbacRes.status, 403);

    const [testSession] = await db
      .insert(liveSessions)
      .values({
        title: `Palestra Teste ${TS}`,
        description: 'Sessão temporária criada apenas para validação automatizada.',
        speaker: 'Orador de Teste',
        institution: 'River Radar',
        area: 'Ciências Exatas, Engenharias e Tecnologia',
        streamUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        mediaType: 'video',
        status: 'scheduled',
        scheduledAt: new Date(Date.now() + 3600_000),
      })
      .returning();
    createdLiveSessionIds.push(testSession.id);

    const liveListRes = await fetch(`${BASE_URL}/api/live-sessions`, { headers: authHeaders });
    assert.equal(liveListRes.status, 200);
    const liveListData = (await liveListRes.json()) as {
      sessions: Array<{ id: number; speaker: string; reminderSet: boolean }>;
    };
    assert.ok(liveListData.sessions.some((s) => s.id === testSession.id && s.speaker === 'Orador de Teste'));

    const remindOnRes = await fetch(`${BASE_URL}/api/live-sessions/${testSession.id}/remind`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(remindOnRes.status, 201);
    const remindOnData = (await remindOnRes.json()) as { reminderSet: boolean };
    assert.equal(remindOnData.reminderSet, true);

    const liveCommentRes = await fetch(`${BASE_URL}/api/live-sessions/${testSession.id}/messages`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        body: 'Excelente iniciativa!',
        messageType: 'question',
      }),
    });
    assert.equal(liveCommentRes.status, 201);

    const liveReactionRes = await fetch(`${BASE_URL}/api/live-sessions/${testSession.id}/messages`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        body: '👏',
        messageType: 'reaction',
        emoji: '👏',
      }),
    });
    assert.equal(liveReactionRes.status, 201);

    const liveMsgsRes = await fetch(`${BASE_URL}/api/live-sessions/${testSession.id}/messages`, {
      headers: authHeaders,
    });
    assert.equal(liveMsgsRes.status, 200);
    const liveMsgsData = (await liveMsgsRes.json()) as {
      messages: Array<{ messageType: string; emoji: string | null; userName: string }>;
    };
    assert.equal(liveMsgsData.messages.length, 2);
    assert.equal(liveMsgsData.messages[1].emoji, '👏');

    // 10. Logout revoga sessão imediatamente
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await fetch(`${BASE_URL}/api/me`, { headers: authHeaders });
    assert.equal(afterLogoutMe.status, 401);
  });
});
