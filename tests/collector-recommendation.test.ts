import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeContentHash } from '../src/db/seed.ts';
import {
  extractImageFromHtml,
  extractImageFromRssBlock,
  extractImageFromWordPressPost,
  extractYouTubeThumbnail,
  sanitizeExtractedImageUrl,
} from '../src/lib/imageExtractor.ts';
import { evaluateOpportunityMatch, isDeadlineExpired } from '../src/lib/recommendation.ts';
import {
  detectContentLanguage,
  isPortugueseText,
  resolvePortugueseDisplayText,
} from '../src/lib/translator.ts';
import {
  doesItemMatchUserNotificationPrefs,
  getNotificationMatchPriority,
} from '../src/lib/web-push.ts';
import {
  AREA_SPECIALTIES_MAP,
  BROAD_TRAINING_AREAS,
  OFFICIAL_SPECIALTIES_FLAT,
  OFFICIAL_SUBAREAS_FLAT,
  getSpecialtiesForAreas,
  inferAreaAndSpecialtiesFromText,
  normalizeBroadArea,
  searchTaxonomy,
} from '../src/shared/constants.ts';
import {
  assessOpportunitySecurity,
  cleanOpportunityText,
  cleanOpportunityTitle,
} from '../src/shared/sanitize.ts';
import type { Opportunity, UserProfile } from '../src/types/riverRadar.ts';

describe('Colector, Higienização, Idioma e Recomendações', () => {
  it('limpa ruído RSS/WordPress e emojis sem alterar factos principais', () => {
    const cleanedTitle = cleanOpportunityTitle('🚀 URGENTE: Bolsa de Engenharia de Software');
    assert.equal(cleanedTitle, 'Bolsa de Engenharia de Software');

    const cleanedText = cleanOpportunityText(
      'Bolsa anual para estudantes de informática em Luanda. The post Bolsa anual appeared first on PortalExemplo.com. Continue Lendo "Bolsa anual"',
    );
    assert.equal(cleanedText, 'Bolsa anual para estudantes de informática em Luanda.');
  });

  it('sinaliza links encurtados, burlas financeiras e bloqueia XSS', () => {
    const shortenerCheck = assessOpportunitySecurity(
      'Estágio Tech',
      'Candidaturas abertas',
      'https://bit.ly/estagio-luanda',
    );
    assert.equal(shortenerCheck.safe, true);
    assert.equal(shortenerCheck.suspicious, true);

    const scamCheck = assessOpportunitySecurity(
      'Bolsa Global',
      'Envie dinheiro via Western Union para garantir inscrição.',
      'https://exemplo-oficial.org/bolsa',
    );
    assert.equal(scamCheck.suspicious, true);

    const xssCheck = assessOpportunitySecurity(
      'Evento <script>alert(1)</script>',
      'Descrição',
      'https://exemplo-oficial.org',
    );
    assert.equal(xssCheck.safe, false);
  });

  it('deteta corretamente o idioma da publicação (PT, EN, FR, ES)', () => {
    assert.equal(
      detectContentLanguage(
        'Bolsas de estudo para estudantes de informática em Angola',
        'Inscrições abertas para formação técnica em desenvolvimento de software.',
      ),
      'pt',
    );
    assert.equal(
      detectContentLanguage(
        'Mastercard Foundation Scholars Program Applications Open',
        'Full scholarship for African undergraduate students in computer science.',
      ),
      'en',
    );
    assert.equal(
      detectContentLanguage(
        'Bourse de formation pour les étudiants en informatique',
        'Les candidatures sont ouvertes pour les jeunes développeurs.',
      ),
      'fr',
    );
    assert.equal(
      isPortugueseText('Scholarship for Computer Science', 'Apply now before the deadline.'),
      false,
    );
    assert.equal(
      isPortugueseText('Bolsa de Engenharia Informática', 'Candidaturas abertas em Luanda.'),
      true,
    );
    const localized = resolvePortugueseDisplayText({
      title: 'Software Engineering Fellowship',
      description: 'Apply now for students in Africa.',
      translatedTitlePt: 'Bolsa de Engenharia de Software',
      translatedDescriptionPt: 'Candidate-se agora para estudantes em África.',
    });
    assert.equal(localized.isTranslated, true);
    assert.equal(localized.title, 'Bolsa de Engenharia de Software');
    assert.equal(localized.description, 'Candidate-se agora para estudantes em África.');
  });

  it('calcula hash consistente para deteção de duplicados', () => {
    const h1 = computeContentHash('Hackathon Luanda 2026', 'GDG Luanda');
    const h2 = computeContentHash('  hackathon luanda 2026 ', 'gdg luanda  ');
    assert.equal(h1, h2);
  });

  it('extrai e valida imagens reais das publicações sem usar logótipos genéricos nem placeholders', () => {
    assert.equal(
      sanitizeExtractedImageUrl('http://pti.ao/wp-content/uploads/2026/12/curso-ia.jpg'),
      'https://pti.ao/wp-content/uploads/2026/12/curso-ia.jpg',
    );
    assert.equal(
      sanitizeExtractedImageUrl('//devpost-s3.amazonaws.com/uploads/hackathon-banner.png'),
      'https://devpost-s3.amazonaws.com/uploads/hackathon-banner.png',
    );
    assert.equal(
      sanitizeExtractedImageUrl('https://lh3.googleusercontent.com/J6_coFbogxhRI9iM864NL_liGXvsQp2AupsKei7z0cNNfDvGUmWUy20nuUhkREQyrpY4bEeIBuc=s0-w300'),
      null,
    );
    assert.equal(sanitizeExtractedImageUrl('https://exemplo.ao/icon.svg'), null);
    assert.equal(sanitizeExtractedImageUrl('https://pixel.example.com/1x1.gif'), null);

    assert.equal(
      extractYouTubeThumbnail('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );

    const rssImg = extractImageFromRssBlock(
      '<item><title>Workshop</title><media:content url="http://portal.ao/capa.jpg" medium="image" width="800" /></item>',
      'https://portal.ao/workshop',
    );
    assert.equal(rssImg, 'https://portal.ao/capa.jpg');

    const wpImg = extractImageFromWordPressPost({
      link: 'https://pti.ao/post-1',
      _embedded: {
        'wp:featuredmedia': [
          {
            source_url: 'https://pti.ao/wp-content/uploads/destaque.jpg',
            media_details: {
              sizes: {
                medium_large: { source_url: 'https://pti.ao/wp-content/uploads/destaque-768.jpg' },
              },
            },
          },
        ],
      },
    });
    assert.equal(wpImg, 'https://pti.ao/wp-content/uploads/destaque-768.jpg');

    const ogImg = extractImageFromHtml(
      '<html><head><meta property="og:image" content="/assets/bolsa-2026.webp" /></head></html>',
      'https://ciencia.ao/bolsa-2026',
    );
    assert.equal(ogImg, 'https://ciencia.ao/assets/bolsa-2026.webp');
  });

  it('mantém exatamente 11 grandes áreas oficiais, subáreas e especialidades em 3 níveis com normalização/inferência automática', () => {
    assert.equal(BROAD_TRAINING_AREAS.length, 11);
    assert.equal(OFFICIAL_SUBAREAS_FLAT.length, 36);
    assert.ok(OFFICIAL_SPECIALTIES_FLAT.length >= 170);
    const totalSpecialties = Object.values(AREA_SPECIALTIES_MAP).reduce(
      (sum, list) => sum + list.length,
      0,
    );
    assert.equal(totalSpecialties, OFFICIAL_SPECIALTIES_FLAT.length);

    assert.equal(normalizeBroadArea('Informática'), 'Ciências Exatas, Engenharias e Tecnologia');
    assert.equal(normalizeBroadArea('Saúde'), 'Ciências da Saúde');
    assert.equal(normalizeBroadArea('Ofícios'), 'Indústria, Construção e Manutenção');

    const healthSpecs = getSpecialtiesForAreas(['Ciências da Saúde']);
    assert.ok(healthSpecs.includes('Enfermagem'));
    assert.ok(healthSpecs.includes('Análises Clínicas'));
    assert.ok(!healthSpecs.includes('Cibersegurança'));

    const inferred = inferAreaAndSpecialtiesFromText(
      'Vaga para Enfermagem e Análises Clínicas em Luanda',
      'Hospital central recruta licenciados em enfermagem.',
      'Empregos',
    );
    assert.equal(inferred.area, 'Ciências da Saúde');
    assert.ok(inferred.specialties.includes('Enfermagem'));
    assert.ok(inferred.specialties.includes('Análises Clínicas'));

    const solarInferred = inferAreaAndSpecialtiesFromText(
      'Técnico de Energia Solar e Fotovoltaica',
      'Instalação de painéis solares e sistemas de energias renováveis.',
      'Formações',
    );
    assert.equal(solarInferred.area, 'Indústria, Construção e Manutenção');
    assert.ok(solarInferred.specialties.includes('Energias Renováveis (Solar/Eólica)'));
  });

  it('pesquisa taxonomia em tempo real ignorando acentos, ordem de palavras e siglas curtas', () => {
    const analiseHits = searchTaxonomy('analise');
    assert.ok(analiseHits.some((r) => r.label.includes('Análise de Dados')));
    assert.ok(analiseHits.some((r) => r.label === 'Análises Clínicas'));

    const redesHits = searchTaxonomy('redes');
    assert.ok(redesHits.some((r) => r.label === 'Redes de Computadores'));

    const tiHits = searchTaxonomy('ti');
    assert.ok(tiHits.some((r) => r.label === 'Suporte Técnico e Helpdesk'));

    const suporteHits = searchTaxonomy('suporte');
    assert.ok(suporteHits.some((r) => r.label === 'Suporte Técnico e Helpdesk'));

    const solarHits = searchTaxonomy('solar');
    assert.ok(solarHits.some((r) => r.label === 'Energias Renováveis (Solar/Eólica)'));

    const petroleoHits = searchTaxonomy('petroleo');
    assert.ok(petroleoHits.some((r) => r.label === 'Engenharia de Petróleos e Gás'));
    assert.ok(petroleoHits.some((r) => r.label === 'Direito Petrolífero e Ambiental'));

    const multiWord = searchTaxonomy('dados ciencia');
    assert.ok(multiWord.some((r) => r.label === 'Ciência de Dados (Data Science)'));
    assert.equal(searchTaxonomy('zzzzTermoInexistente999').length, 0);
  });

  it('prioriza recomendação e alertas por Especialidade/Ofício exato > Subárea > Grande Área', () => {
    const user: UserProfile = {
      id: 9,
      uid: 'u9',
      email: 'redes@isptec.ao',
      fullName: 'Carlos Neto',
      role: 'student',
      primaryArea: 'Ciências Exatas, Engenharias e Tecnologia',
      areasOfInterest: ['Ciências Exatas, Engenharias e Tecnologia'],
      specialties: ['Redes de Computadores'],
      preferredCategories: [],
      educationLevel: 'Ensino superior',
      institutionName: 'ISPTEC',
      courseName: 'Telecomunicações',
      studyStatus: 'A frequentar',
      province: 'Luanda',
      interests: [],
      experiences: [],
      skills: [],
      qualifications: [],
      objectives: [],
      privacyShareQualifications: false,
      onboardingCompleted: true,
      notifyEmail: true,
      notifyPush: true,
      notificationPreferences: {
        opportunities: true,
        importantInfo: true,
        deadlines: true,
        categories: [],
        areas: ['Ciências Exatas, Engenharias e Tecnologia'],
        subareas: ['Infraestrutura e Segurança'],
        specialties: ['Redes de Computadores'],
      },
      createdAt: '2026-12-01T00:00:00Z',
    };

    const baseOpp: Opportunity = {
      id: 1,
      itemType: 'opportunity',
      language: 'pt',
      title: 'Oportunidade Técnica',
      slug: 'opp-base',
      description: 'Vaga técnica aberta.',
      institution: 'Entidade X',
      category: 'Empregos júnior',
      area: 'Ciências Exatas, Engenharias e Tecnologia',
      specialties: [],
      scope: 'Angola',
      location: 'Cabinda',
      modality: 'Presencial',
      experienceLevel: 'Intermédio',
      requirements: ['Formação técnica'],
      benefits: [],
      interests: [],
      deadline: '2027-08-30',
      publishedAt: '2026-12-01',
      lastVerifiedAt: '2026-12-10T00:00:00Z',
      status: 'Confirmada',
      verificationStatus: 'Confirmada',
      sourceId: null,
      sourceUrl: 'https://exemplo.ao/vaga',
      sourceChannel: 'Website Oficial',
      contentHash: 'h1',
      latitude: null,
      longitude: null,
      imageUrl: null,
      imageOrigin: null,
      imageRights: null,
      featured: false,
      createdAt: '2026-12-01T00:00:00Z',
    };

    const exactOpp: Opportunity = {
      ...baseOpp,
      id: 1,
      title: 'Analista de Redes de Computadores',
      specialties: ['Redes de Computadores'],
    };
    const subareaOpp: Opportunity = {
      ...baseOpp,
      id: 2,
      title: 'Técnico de Cibersegurança',
      specialties: ['Cibersegurança'],
    };
    const areaOnlyOpp: Opportunity = {
      ...baseOpp,
      id: 3,
      title: 'Assistente de Matemática Aplicada',
      specialties: ['Matemática Aplicada'],
    };

    const sExact = evaluateOpportunityMatch(user, exactOpp).score;
    const sSub = evaluateOpportunityMatch(user, subareaOpp).score;
    const sArea = evaluateOpportunityMatch(user, areaOnlyOpp).score;

    assert.ok(sExact > sSub, `Esperado exact (${sExact}) > subarea (${sSub})`);
    assert.ok(sSub > sArea, `Esperado subarea (${sSub}) > area (${sArea})`);

    assert.equal(getNotificationMatchPriority(user, exactOpp), 3);
    assert.equal(getNotificationMatchPriority(user, subareaOpp), 2);
    assert.equal(getNotificationMatchPriority(user, areaOnlyOpp), 1);
  });

  it('avalia compatibilidade honestamente conforme completude do perfil', () => {
    const opp: Opportunity = {
      id: 101,
      itemType: 'opportunity',
      language: 'pt',
      title: 'Bolsa de Programação e Inteligência Artificial',
      slug: 'bolsa-ia',
      description: 'Formação prática em Python e Programação para estudantes em Luanda.',
      institution: 'Academia Angola',
      category: 'Bolsas de estudo',
      area: 'Ciências Exatas, Engenharias e Tecnologia',
      specialties: ['Programação', 'Inteligência Artificial'],
      scope: 'Angola',
      location: 'Luanda, Angola',
      modality: 'Híbrido',
      experienceLevel: 'Principiante / Sem experiência',
      requirements: ['Estudante universitário em Angola'],
      benefits: ['Propina 100% financiada'],
      interests: ['Programação', 'Inteligência Artificial'],
      deadline: '2027-12-30',
      publishedAt: '2026-12-01',
      lastVerifiedAt: '2026-12-10T00:00:00Z',
      status: 'Confirmada',
      verificationStatus: 'Confirmada',
      sourceId: null,
      sourceUrl: 'https://academia.ao/bolsa',
      sourceChannel: 'Website Oficial',
      contentHash: 'abc123',
      latitude: null,
      longitude: null,
      imageUrl: null,
      imageOrigin: null,
      imageRights: null,
      featured: true,
      createdAt: '2026-12-01T00:00:00Z',
    };

    const incompleteResult = evaluateOpportunityMatch(null, opp);
    assert.equal(incompleteResult.canConfirmEligibility, false);
    assert.equal(
      incompleteResult.compatibilityLabel,
      'Informação insuficiente para confirmar elegibilidade',
    );

    const completeProfile: UserProfile = {
      id: 1,
      uid: 'u1',
      email: 'aluno@uan.ao',
      fullName: 'João Manuel',
      role: 'student',
      primaryArea: 'Ciências Exatas, Engenharias e Tecnologia',
      areasOfInterest: ['Ciências Exatas, Engenharias e Tecnologia'],
      specialties: ['Programação', 'Inteligência Artificial'],
      preferredCategories: ['Bolsas'],
      educationLevel: 'Ensino superior',
      institutionName: 'UAN',
      courseName: 'Informática',
      studyStatus: 'A frequentar',
      province: 'Luanda',
      interests: ['Programação'],
      experiences: [],
      skills: [{ name: 'Python', category: 'Linguagens de programação', level: 'Iniciante' }],
      qualifications: [],
      objectives: ['Conseguir uma bolsa'],
      privacyShareQualifications: false,
      onboardingCompleted: true,
      notifyEmail: true,
      notifyPush: true,
      createdAt: '2026-12-01T00:00:00Z',
    };

    const matched = evaluateOpportunityMatch(completeProfile, opp);
    assert.equal(matched.canConfirmEligibility, true);
    assert.equal(matched.isAreaCompatible, true);
    assert.equal(matched.compatibilityLabel, 'Elevada compatibilidade');
    assert.ok(matched.score >= 65);

    const unrelatedProfile: UserProfile = {
      ...completeProfile,
      primaryArea: 'Ciências da Saúde',
      areasOfInterest: ['Ciências da Saúde'],
      specialties: ['Medicina', 'Enfermagem'],
      interests: ['Medicina'],
      courseName: 'Medicina',
      skills: [],
    };
    const unrelatedResult = evaluateOpportunityMatch(unrelatedProfile, opp);
    assert.equal(unrelatedResult.isAreaCompatible, false);
    assert.equal(unrelatedResult.canConfirmEligibility, false);

    assert.equal(isDeadlineExpired('2020-01-01', 'Confirmada'), true);
    const expiredResult = evaluateOpportunityMatch(completeProfile, {
      ...opp,
      deadline: '2020-01-01',
    });
    assert.equal(expiredResult.score, 0);
    assert.equal(expiredResult.isAreaCompatible, false);
  });

  it('considera curso, habilitações, experiências e nível de competências no cálculo de compatibilidade', () => {
    const opp: Opportunity = {
      id: 202,
      itemType: 'opportunity',
      language: 'pt',
      title: 'Estágio de Engenharia Informática e Programação em Python',
      slug: 'estagio-dados-python',
      description:
        'Procuramos estudantes de Engenharia Informática com conhecimentos em Python, SQL e análise de dados.',
      institution: 'Sonangol Digital',
      category: 'Estágios',
      area: 'Ciências Exatas, Engenharias e Tecnologia',
      specialties: ['Engenharia Informática', 'Programação'],
      scope: 'Angola',
      location: 'Luanda, Angola',
      modality: 'Presencial',
      experienceLevel: 'Intermédio',
      requirements: ['Licenciatura em Engenharia Informática', 'Experiência com SQL'],
      benefits: ['Subvenção mensal'],
      interests: ['Dados', 'Programação'],
      deadline: '2027-03-15',
      publishedAt: '2026-12-10',
      lastVerifiedAt: '2026-12-15T00:00:00Z',
      status: 'Confirmada',
      verificationStatus: 'Confirmada',
      sourceId: null,
      sourceUrl: 'https://sonangol.co.ao/estagio',
      sourceChannel: 'Website Oficial',
      contentHash: 'hash-202',
      latitude: null,
      longitude: null,
      imageUrl: null,
      imageOrigin: null,
      imageRights: null,
      featured: false,
      createdAt: '2026-12-10T00:00:00Z',
    };

    const strongProfile: UserProfile = {
      id: 2,
      uid: 'u2',
      email: 'maria@isptec.co.ao',
      fullName: 'Maria António',
      role: 'student',
      primaryArea: 'Ciências Exatas, Engenharias e Tecnologia',
      areasOfInterest: ['Ciências Exatas, Engenharias e Tecnologia'],
      specialties: ['Engenharia Informática', 'Programação'],
      preferredCategories: ['Estágios'],
      educationLevel: 'Ensino superior',
      institutionName: 'ISPTEC',
      courseName: 'Engenharia Informática',
      studyStatus: 'A frequentar',
      province: 'Luanda',
      interests: ['Programação'],
      experiences: [
        {
          id: 'exp1',
          type: 'Projeto',
          title: 'Pipeline ETL Académico',
          organization: 'ISPTEC Lab',
          description: 'Análise de dados com Python e SQL.',
        },
      ],
      skills: [
        { name: 'Python', category: 'Linguagens', level: 'Avançado' },
        { name: 'SQL', category: 'Bases de Dados', level: 'Intermédio' },
      ],
      qualifications: [
        {
          id: 'q1',
          type: 'Certificado',
          title: 'Fundamentos de Engenharia de Dados',
          issuer: 'Zindi',
          url: '',
        },
      ],
      objectives: ['Encontrar um estágio'],
      privacyShareQualifications: false,
      onboardingCompleted: true,
      notifyEmail: true,
      notifyPush: true,
      createdAt: '2026-12-01T00:00:00Z',
    };

    const result = evaluateOpportunityMatch(strongProfile, opp);
    assert.equal(result.canConfirmEligibility, true);
    assert.equal(result.compatibilityLabel, 'Elevada compatibilidade');
    assert.ok(result.score >= 70);
  });

  it('filtra rigorosamente notificações Push e In-App por área, especialidade, tipo e frequência', () => {
    const healthItem = {
      id: 301,
      itemType: 'opportunity',
      category: 'Estágios',
      area: 'Ciências da Saúde',
      specialties: ['Enfermagem'],
      scope: 'Angola',
      modality: 'Presencial',
      title: 'Estágio de Enfermagem Hospitalar em Luanda',
      description: 'Oportunidade em Angola para finalistas de enfermagem.',
      institution: 'Hospital Central',
      deadline: '2027-06-30',
      verificationStatus: 'Confirmada',
    };

    const techUser = {
      notifyPush: true,
      areasOfInterest: ['Ciências Exatas, Engenharias e Tecnologia'],
      specialties: ['Programação'],
      notificationPreferences: {
        opportunities: true,
        importantInfo: true,
        deadlines: true,
        inAppEnabled: true,
        frequency: 'imediata' as const,
        categories: ['Estágios'],
        areas: ['Ciências Exatas, Engenharias e Tecnologia'],
        specialties: ['Programação'],
        scopes: ['Angola'],
        modalities: ['Presencial', 'Online'],
      },
    };

    // Mesmo sendo em Angola, item de Saúde não deve notificar utilizador de Tecnologia
    assert.equal(doesItemMatchUserNotificationPrefs(techUser, healthItem, 'push'), false);
    assert.equal(doesItemMatchUserNotificationPrefs(techUser, healthItem, 'in_app'), false);

    const healthUser = {
      ...techUser,
      areasOfInterest: ['Ciências da Saúde'],
      specialties: ['Enfermagem'],
      notificationPreferences: {
        ...techUser.notificationPreferences,
        areas: ['Ciências da Saúde'],
        specialties: ['Enfermagem'],
      },
    };
    assert.equal(doesItemMatchUserNotificationPrefs(healthUser, healthItem, 'push'), true);
    assert.equal(doesItemMatchUserNotificationPrefs(healthUser, healthItem, 'in_app'), true);

    // Frequência diária bloqueia push imediato, mas mantém visível no centro in-app
    const digestHealthUser = {
      ...healthUser,
      notificationPreferences: {
        ...healthUser.notificationPreferences,
        frequency: 'diaria' as const,
      },
    };
    assert.equal(doesItemMatchUserNotificationPrefs(digestHealthUser, healthItem, 'push'), false);
    assert.equal(doesItemMatchUserNotificationPrefs(digestHealthUser, healthItem, 'in_app'), true);
  });
});
