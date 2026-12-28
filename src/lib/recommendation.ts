import {
  BROAD_TRAINING_AREAS,
  findTaxonomySpecialty,
  findTaxonomySubarea,
  inferAreaAndSpecialtiesFromText,
  normalizeBroadArea,
} from '../shared/constants.ts';
import type { Opportunity, UserProfile } from '../types/riverRadar.ts';

export interface RecommendationEvaluation {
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

const OBJECTIVE_CATEGORY_MAP: Record<string, string[]> = {
  'Conseguir uma bolsa': ['Bolsas de estudo'],
  'Encontrar um estágio': ['Estágios profissionais e curriculares'],
  'Participar em formações': [
    'Formações, cursos e academias',
    'Programas de aprendizagem',
    'Actividades de aprendizagem e desenvolvimento de competências',
  ],
  'Conseguir emprego': ['Empregos júnior'],
  'Participar em hackathons': ['Hackathons e concursos'],
  'Frequentar eventos tecnológicos': [
    'Eventos tecnológicos e empresariais',
    'Conferências, palestras e workshops',
  ],
  'Desenvolver projectos': [
    'Hackathons e concursos',
    'Programas de aprendizagem',
    'Actividades de aprendizagem e desenvolvimento de competências',
  ],
  'Fazer networking': ['Meetups, tertúlias e networking'],
  'Iniciar ou desenvolver um negócio': ['Programas de empreendedorismo e inovação'],
};

const SIMPLIFIED_TYPE_KEYWORDS: Record<string, RegExp> = {
  Bolsas: /\b(bolsa|scholarship|fellowship|mérito|inagbe)\b/i,
  Estágios: /\b(estágio|intern|internship|trainee|curricular)\b/i,
  Empregos: /\b(emprego|vaga|job|recrutamento|carreira|júnior)\b/i,
  Concursos: /\b(concurso|hackathon|desafio|competição|challenge|prémio)\b/i,
  Eventos: /\b(evento|conferência|palestra|workshop|meetup|summit|tertúlia)\b/i,
  Atividades: /\b(atividade|actividade|voluntariado|aprendizagem|bootcamp|comunidade)\b/i,
  Formações: /\b(formação|curso|academia|training|certificação|capacitação)\b/i,
};

function tokenizeSignificantWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['para', 'sobre', 'curso', 'ensino', 'area', 'outras'].includes(w));
}

export function isDeadlineExpired(deadline?: string | null, status?: string | null): boolean {
  if (status === 'Expirada' || status === 'Suspeita ou rejeitada') return true;
  if (!deadline) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(deadline.trim())) {
    const todayIso = new Date().toISOString().slice(0, 10);
    return deadline.trim() < todayIso;
  }
  return false;
}

export function evaluateOpportunityMatch(
  user: UserProfile | null,
  opp: Opportunity,
): RecommendationEvaluation {
  if (isDeadlineExpired(opp.deadline, opp.verificationStatus)) {
    return {
      opportunityId: opp.id,
      compatibilityLabel: 'Informação insuficiente para confirmar elegibilidade',
      canConfirmEligibility: false,
      explanation: 'Esta oportunidade encontra-se expirada ou indisponível.',
      score: 0,
      isAreaCompatible: false,
    };
  }

  if (!user) {
    return {
      opportunityId: opp.id,
      compatibilityLabel: 'Informação insuficiente para confirmar elegibilidade',
      canConfirmEligibility: false,
      explanation:
        'Selecione as suas áreas de formação e especialidades para personalizar as recomendações.',
      score: 0,
      isAreaCompatible: true,
    };
  }

  const userBroadAreas = Array.from(
    new Set(
      [...(user.areasOfInterest ?? []), user.primaryArea]
        .filter(Boolean)
        .map((a) => normalizeBroadArea(a))
        .filter((a) => (BROAD_TRAINING_AREAS as readonly string[]).includes(a)),
    ),
  );

  const userSpecialties = Array.from(
    new Set([...(user.specialties ?? []), user.specialty ?? '', ...(user.interests ?? [])]),
  )
    .map((s) => s.trim())
    .filter(Boolean);

  const userDesiredTypes = Array.from(
    new Set([
      ...(user.preferredCategories ?? []),
      ...(user.notificationPreferences?.categories ?? []),
    ]),
  ).filter(Boolean);

  const hasAnyInterestSetup =
    user.onboardingCompleted ||
    userBroadAreas.length > 0 ||
    userSpecialties.length > 0 ||
    userDesiredTypes.length > 0;

  if (!hasAnyInterestSetup) {
    return {
      opportunityId: opp.id,
      compatibilityLabel: 'Informação insuficiente para confirmar elegibilidade',
      canConfirmEligibility: false,
      explanation:
        'Escolha as suas áreas de formação e especialidades para receber recomendações personalizadas.',
      score: 0,
      isAreaCompatible: true,
    };
  }

  const oppInferred =
    opp.area && (BROAD_TRAINING_AREAS as readonly string[]).includes(opp.area)
      ? {
          area: opp.area,
          specialties: Array.isArray(opp.specialties) ? opp.specialties : [],
        }
      : inferAreaAndSpecialtiesFromText(
          opp.title,
          opp.description,
          opp.category,
          opp.interests ?? [],
        );

  const oppText = `${opp.title} ${opp.description} ${opp.category} ${opp.area ?? ''} ${(opp.specialties ?? []).join(' ')} ${(opp.interests ?? []).join(' ')} ${(opp.requirements ?? []).join(' ')} ${(opp.benefits ?? []).join(' ')}`.toLowerCase();

  const reasons: string[] = [];
  let score = 0;

  // 3-Tier Official Taxonomy Priority:
  // Especialidade/Ofício exato (+42) -> Subárea (+26) -> Grande Área (+16)
  const oppSpecsCanonical = [...(opp.specialties ?? []), ...oppInferred.specialties, ...(opp.interests ?? [])]
    .map((s) => s.trim())
    .filter(Boolean);
  const oppSpecsLower = new Set(oppSpecsCanonical.map((s) => s.toLowerCase()));
  const oppCanonicalSpecIds = new Set(
    oppSpecsCanonical
      .map((s) => findTaxonomySpecialty(s)?.id)
      .filter((id): id is string => Boolean(id)),
  );
  const oppSubareaIds = new Set<string>();
  const oppSubareaLabelsById = new Map<string, string>();
  for (const s of oppSpecsCanonical) {
    const found = findTaxonomySpecialty(s);
    if (found) {
      oppSubareaIds.add(found.subareaId);
      oppSubareaLabelsById.set(found.subareaId, found.subareaLabel);
    }
  }

  // 1. Especialidade / Ofício exato (+42)
  const matchedSpecialties = userSpecialties.filter((spec) => {
    const lower = spec.toLowerCase();
    const specTax = findTaxonomySpecialty(spec);
    if (oppSpecsLower.has(lower)) return true;
    if (specTax && oppCanonicalSpecIds.has(specTax.id)) return true;
    if (specTax && oppText.includes(specTax.label.toLowerCase())) return true;
    return oppText.includes(lower);
  });

  // 2. Subárea (+26): explicit notificationPreferences.subareas OR sibling specialty in same subárea
  const userSubareaIds = new Set<string>();
  const userSubareaLabels = user.notificationPreferences?.subareas ?? [];
  for (const subLabel of userSubareaLabels) {
    const subTax = findTaxonomySubarea(subLabel);
    if (subTax) userSubareaIds.add(subTax.id);
  }
  for (const spec of userSpecialties) {
    const specTax = findTaxonomySpecialty(spec);
    if (specTax) userSubareaIds.add(specTax.subareaId);
  }

  const matchedSubareaLabels: string[] = [];
  for (const subId of userSubareaIds) {
    if (oppSubareaIds.has(subId)) {
      matchedSubareaLabels.push(oppSubareaLabelsById.get(subId) ?? subId);
    }
  }
  const hasExplicitSubareaTextMatch = userSubareaLabels.some((lbl) =>
    oppText.includes(lbl.toLowerCase()),
  );
  const matchedSubarea = matchedSubareaLabels.length > 0 || hasExplicitSubareaTextMatch;

  // 3. Grande Área (+16)
  const exactAreaMatch = userBroadAreas.some(
    (area) => area.toLowerCase() === oppInferred.area.toLowerCase(),
  );

  if (matchedSpecialties.length > 0) {
    score += 42;
    reasons.push(`corresponde diretamente à especialidade ${matchedSpecialties.slice(0, 2).join(', ')}`);
  }
  if (matchedSubarea) {
    score += 26;
    if (matchedSpecialties.length === 0) {
      const subDisplay = matchedSubareaLabels[0] ?? userSubareaLabels[0] ?? 'da sua área';
      reasons.push(`alinha com a subárea "${subDisplay}"`);
    }
  }
  if (exactAreaMatch) {
    score += 16;
    reasons.push(`alinha com a área "${oppInferred.area}"`);
  }

  // 3. Tipos de oportunidades desejados & objetivos
  const matchedTypes = userDesiredTypes.filter((t) => {
    if (opp.category.toLowerCase().includes(t.toLowerCase())) return true;
    const re = SIMPLIFIED_TYPE_KEYWORDS[t];
    return re ? re.test(`${opp.category} ${opp.title}`) : false;
  });
  const matchedObjectives = (user.objectives ?? []).filter((obj) =>
    (OBJECTIVE_CATEGORY_MAP[obj] ?? []).includes(opp.category),
  );
  if (matchedTypes.length > 0) {
    score += 18;
    reasons.push(`corresponde ao tipo "${matchedTypes[0]}"`);
  } else if (matchedObjectives.length > 0) {
    score += 16;
    reasons.push(`alinha com o objetivo "${matchedObjectives[0]}"`);
  }

  // 4. Localização, província e modalidade
  const locationLower = opp.location.toLowerCase();
  const preferredScopes = user.notificationPreferences?.scopes ?? [];
  const preferredModalities = user.notificationPreferences?.modalities ?? [];

  if (preferredModalities.length > 0 && preferredModalities.includes(opp.modality)) {
    score += 6;
  }
  if (opp.modality === 'Online' || opp.modality === 'Híbrido') {
    score += 10;
    reasons.push(`disponível ${opp.modality.toLowerCase()}`);
  } else if (user.province && locationLower.includes(user.province.toLowerCase())) {
    score += 18;
    reasons.push(`localizada em ${user.province}`);
  } else if (opp.scope === 'Angola') {
    score += 10;
    reasons.push('prioridade nacional em Angola');
  } else if (preferredScopes.length > 0 && preferredScopes.includes(opp.scope)) {
    score += 6;
  }

  // 5. Nível de escolaridade / curso
  const courseTokens = tokenizeSignificantWords(user.courseName || '');
  const matchedCourse = courseTokens.some((token) => oppText.includes(token));
  const edLevelLower = (user.educationLevel || '').toLowerCase();
  const matchesAcademicContext =
    (edLevelLower.includes('superior') &&
      /(universit|licenciatura|undergraduate|bachelor|master|mestrado|estudante)/i.test(oppText)) ||
    (edLevelLower.includes('médio') &&
      /(ensino médio|técnico|secundário|high school|principiante|iniciante)/i.test(oppText));

  if (matchedCourse) {
    score += 12;
    reasons.push(`relaciona-se com "${user.courseName}"`);
  } else if (matchesAcademicContext) {
    score += 6;
  }

  // 6. Requisitos de elegibilidade, competências e experiência
  const userSkills = user.skills ?? [];
  const matchedSkills = userSkills.filter((s) => oppText.includes(s.name.toLowerCase()));
  if (matchedSkills.length > 0) {
    score += 14;
    reasons.push(
      `aproveita competências (${matchedSkills.map((s) => s.name).slice(0, 2).join(', ')})`,
    );
  }

  const userExperiences = user.experiences ?? [];
  const hasProfessionalExp = userExperiences.some((e) => e.type === 'Experiência profissional');
  const isBeginnerOpp =
    opp.experienceLevel === 'Principiante / Sem experiência' ||
    opp.experienceLevel === 'Todos os níveis';

  if (!hasProfessionalExp && isBeginnerOpp) {
    score += 10;
  }

  // 7. Prazos e disponibilidade (privilégio para prazos abertos/próximos dentro da janela ativa)
  if (/^\d{4}-\d{2}-\d{2}$/.test((opp.deadline || '').trim())) {
    const daysLeft = Math.ceil(
      (new Date(opp.deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );
    if (daysLeft >= 0 && daysLeft <= 30) {
      score += 8;
    }
  }

  // Penalização clara para conteúdos de outra área completamente incompatível
  const isAreaCompatible =
    userBroadAreas.length === 0 ||
    exactAreaMatch ||
    matchedSubarea ||
    matchedSpecialties.length > 0 ||
    matchedCourse ||
    matchedSkills.length > 0;

  if (!isAreaCompatible) {
    score = Math.max(0, score - 25);
  }

  const hasEnoughForEligibility =
    isAreaCompatible &&
    (exactAreaMatch || matchedSubarea || matchedSpecialties.length > 0) &&
    score >= 40;
  const hasRequirementsListed = (opp.requirements ?? []).length > 0;
  const canConfirmEligibility = hasEnoughForEligibility && hasRequirementsListed;

  if (reasons.length === 0 || !isAreaCompatible) {
    return {
      opportunityId: opp.id,
      compatibilityLabel: 'Informação insuficiente para confirmar elegibilidade',
      canConfirmEligibility: false,
      explanation: isAreaCompatible
        ? 'Adicione mais especialidades ou competências ao seu perfil para confirmar os requisitos.'
        : `Publicação da área "${oppInferred.area}", fora das áreas que selecionou.`,
      score,
      isAreaCompatible,
    };
  }

  let compatibilityLabel: RecommendationEvaluation['compatibilityLabel'] =
    'Compatível com o seu perfil';
  if (!hasProfessionalExp && isBeginnerOpp && score >= 35) {
    compatibilityLabel = 'Adequada a principiantes';
  }
  if (score >= 65) {
    compatibilityLabel = 'Elevada compatibilidade';
  }

  const caveat = canConfirmEligibility
    ? ''
    : ' Confirme os requisitos específicos na fonte oficial.';

  return {
    opportunityId: opp.id,
    compatibilityLabel,
    canConfirmEligibility,
    explanation: `Recomendada porque ${reasons.join('; ')}.${caveat}`,
    score,
    isAreaCompatible,
  };
}
