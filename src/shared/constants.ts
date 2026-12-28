import {
  findTaxonomyArea,
  getSpecialtiesByAreaLabel,
} from './taxonomy.ts';

export * from './taxonomy.ts';

export const OPPORTUNITY_CATEGORIES = [
  'Bolsas de estudo',
  'Estágios profissionais e curriculares',
  'Formações, cursos e academias',
  'Programas de aprendizagem',
  'Eventos tecnológicos e empresariais',
  'Hackathons e concursos',
  'Conferências, palestras e workshops',
  'Meetups, tertúlias e networking',
  'Programas de empreendedorismo e inovação',
  'Empregos júnior',
  'Actividades de aprendizagem e desenvolvimento de competências',
] as const;

export const SIMPLIFIED_OPPORTUNITY_TYPES = [
  'Bolsas',
  'Estágios',
  'Empregos',
  'Concursos',
  'Eventos',
  'Atividades',
  'Formações',
] as const;

export const EXTENDED_OPPORTUNITY_TYPES = [
  'Bolsas de estudo',
  'Estágios curriculares',
  'Estágios profissionais',
  'Empregos & Trainees',
  'Formações & Cursos',
  'Bootcamps intensivos',
  'Hackathons & Desafios',
  'Concursos & Prémios',
  'Conferências & Palestras',
  'Workshops & Seminários',
  'Meetups & Networking',
  'Empreendedorismo & Incubação',
  'Voluntariado & Programas Juvenis',
  'Investigação & Mobilidade Académica',
  'Certificações Técnicas',
] as const;

export const OPPORTUNITY_SCOPES = ['Angola', 'África', 'Internacional'] as const;

export const OPPORTUNITY_MODALITIES = ['Presencial', 'Online', 'Híbrido'] as const;

export const OPPORTUNITY_EXPERIENCE_LEVELS = [
  'Principiante / Sem experiência',
  'Estudante / Júnior',
  'Intermédio',
  'Todos os níveis',
] as const;

export const VERIFICATION_STATES = [
  'Confirmada',
  'Pendente de verificação',
  'Expirada',
  'Suspeita ou rejeitada',
] as const;

export const ANGOLA_PROVINCES = [
  'Luanda',
  'Benguela',
  'Huambo',
  'Huíla',
  'Cabinda',
  'Namibe',
  'Cuanza Sul',
  'Malanje',
  'Uíge',
  'Bié',
  'Cunene',
  'Lunda Norte',
  'Lunda Sul',
  'Moxico',
  'Zaire',
  'Bengo',
  'Cuanza Norte',
  'Cuando Cubango',
] as const;

export const BROAD_TRAINING_AREAS = [
  'Ciências Exatas, Engenharias e Tecnologia',
  'Ciências da Saúde',
  'Ciências Sociais, Gestão e Direito',
  'Ciências Humanas, Artes e Educação',
  'Ciências Agrárias e Biológicas',
  'Comunicação, Marketing e Mídias Digitais',
  'Turismo, Hotelaria e Restauração',
  'Segurança, Defesa e Serviços Públicos',
  'Logística, Transportes e Comércio Internacional',
  'Estética, Bem-estar e Desporto',
  'Indústria, Construção e Manutenção',
] as const;

export type BroadTrainingArea = (typeof BROAD_TRAINING_AREAS)[number];

export const ACTING_AREAS = BROAD_TRAINING_AREAS;

export const AREA_SPECIALTIES_MAP: Record<BroadTrainingArea, readonly string[]> = (() => {
  const result = {} as Record<BroadTrainingArea, readonly string[]>;
  for (const area of BROAD_TRAINING_AREAS) {
    result[area] = getSpecialtiesByAreaLabel(area);
  }
  return result;
})();

export const LEGACY_AREA_TO_BROAD_AREA: Record<string, BroadTrainingArea> = {
  Informática: 'Ciências Exatas, Engenharias e Tecnologia',
  Programação: 'Ciências Exatas, Engenharias e Tecnologia',
  'Redes de computadores': 'Ciências Exatas, Engenharias e Tecnologia',
  Electrónica: 'Indústria, Construção e Manutenção',
  Eletrónica: 'Indústria, Construção e Manutenção',
  Telecomunicações: 'Ciências Exatas, Engenharias e Tecnologia',
  'Inteligência Artificial': 'Ciências Exatas, Engenharias e Tecnologia',
  Cibersegurança: 'Ciências Exatas, Engenharias e Tecnologia',
  Engenharia: 'Ciências Exatas, Engenharias e Tecnologia',
  Tecnologia: 'Ciências Exatas, Engenharias e Tecnologia',
  Design: 'Comunicação, Marketing e Mídias Digitais',
  Empreendedorismo: 'Ciências Sociais, Gestão e Direito',
  Gestão: 'Ciências Sociais, Gestão e Direito',
  Saúde: 'Ciências da Saúde',
  Agro: 'Ciências Agrárias e Biológicas',
  Ofícios: 'Indústria, Construção e Manutenção',
};

export function normalizeBroadArea(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return BROAD_TRAINING_AREAS[0];
  if ((BROAD_TRAINING_AREAS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  const byTax = findTaxonomyArea(trimmed);
  if (byTax) return byTax.label;
  const direct = LEGACY_AREA_TO_BROAD_AREA[trimmed];
  if (direct) return direct;
  const lower = trimmed.toLowerCase();
  for (const area of BROAD_TRAINING_AREAS) {
    if (area.toLowerCase() === lower) return area;
  }
  for (const [legacy, mapped] of Object.entries(LEGACY_AREA_TO_BROAD_AREA)) {
    if (lower.includes(legacy.toLowerCase())) return mapped;
  }
  return BROAD_TRAINING_AREAS[0];
}

export function getSpecialtiesForAreas(areas: string[]): string[] {
  const set = new Set<string>();
  for (const area of areas) {
    const specs = getSpecialtiesByAreaLabel(area);
    for (const spec of specs) set.add(spec);
  }
  return Array.from(set);
}

const AREA_KEYWORD_RULES: Array<{
  area: BroadTrainingArea;
  areaRe: RegExp;
  specialtyRules: Array<{ name: string; re: RegExp }>;
}> = [
  {
    area: 'Ciências da Saúde',
    areaRe:
      /\b(saúde|medicina|médic|enfermagem|enfermeir|farmácia|farmac|clínica|análises clínicas|fisioterapia|hospital|biomed|epidemiolog|nutrição|health|medical|nursing)\b/i,
    specialtyRules: [
      { name: 'Medicina Geral', re: /\b(medicina|médic|cirurgia|clínico|medical|doctor)\b/i },
      { name: 'Enfermagem', re: /\b(enfermagem|enfermeir|nursing|nurse)\b/i },
      { name: 'Farmácia', re: /\b(farmácia|farmacêutic|pharmacy|pharma)\b/i },
      { name: 'Análises Clínicas', re: /\b(análises clínicas|laboratório clínico|hematologia|diagnóstico)\b/i },
      { name: 'Fisioterapia', re: /\b(fisioterapia|reabilitação|physiotherapy)\b/i },
      { name: 'Nutrição e Dietética', re: /\b(nutrição|dietética|nutricionista)\b/i },
      { name: 'Psicologia Clínica', re: /\b(psicologia|psicólog)\b/i },
    ],
  },
  {
    area: 'Ciências Sociais, Gestão e Direito',
    areaRe:
      /\b(direito|jurídic|advocacia|economia|económ|gestão|administração|finanças|contabilidade|auditoria|recursos humanos|rh|empreendedorismo|negócios|business|management|finance|law|legal|mba)\b/i,
    specialtyRules: [
      { name: 'Direito Petrolífero e Ambiental', re: /\b(direito petrolífero|direito ambiental|oil and gas law)\b/i },
      { name: 'Direito Civil', re: /\b(direito|jurídic|advocacia|legal|law|tribunal)\b/i },
      { name: 'Economia', re: /\b(economia|económ|macroeconom|microeconom|financeir|economics)\b/i },
      { name: 'Gestão de Empresas', re: /\b(gestão|administração|management|empreendedor|liderança|business|startup)\b/i },
      { name: 'Contabilidade e Auditoria', re: /\b(contabilidade|auditoria|fiscal|accounting|audit)\b/i },
      { name: 'Recursos Humanos', re: /\b(recursos humanos|recrutamento|talentos|human resources|hr)\b/i },
    ],
  },
  {
    area: 'Ciências Agrárias e Biológicas',
    areaRe:
      /\b(agronomia|agricultura|agronegócio|agrícola|veterinária|zootecnia|biologia|biodiversidade|ambiente|ambiental|florestal|ecologia|pescas|aquicultura|agriculture|biology|environmental)\b/i,
    specialtyRules: [
      { name: 'Agronomia', re: /\b(agronomia|agricultura|agrícola|agro|cultivo|solos|agriculture)\b/i },
      { name: 'Medicina Veterinária', re: /\b(veterinária|zootecnia|pecuária|animal|veterinary)\b/i },
      { name: 'Biologia', re: /\b(biologia|biológic|biotecnologia|genética|biology)\b/i },
      { name: 'Gestão Ambiental', re: /\b(ambiental|ambiente|sustentabilidade|clima|ecologia|environmental)\b/i },
    ],
  },
  {
    area: 'Comunicação, Marketing e Mídias Digitais',
    areaRe:
      /\b(comunicação|jornalismo|marketing|publicidade|design|ui\/ux|gráfico|audiovisual|mídia|mídias digitais|redes sociais|conteúdo|fotografia|vídeo|media|branding)\b/i,
    specialtyRules: [
      { name: 'Jornalismo', re: /\b(jornalismo|imprensa|reportagem|redação|journalism)\b/i },
      { name: 'Marketing Digital', re: /\b(marketing|seo|tráfego|growth|branding)\b/i },
      { name: 'Publicidade e Propaganda', re: /\b(publicidade|propaganda|campanha|advertising)\b/i },
      { name: 'Design de Interface e Experiência (UI/UX)', re: /\b(ui\/ux|ux\/ui|product design|figma|interface)\b/i },
      { name: 'Design Gráfico', re: /\b(design|ilustração|gráfico)\b/i },
      { name: 'Produção Audiovisual', re: /\b(audiovisual|vídeo|cinema|produção multimédia|edição|fotografia)\b/i },
    ],
  },
  {
    area: 'Ciências Humanas, Artes e Educação',
    areaRe:
      /\b(pedagogia|educação|docência|professor|ensino|história|geografia|línguas|idiomas|tradução|filosofia|artes|cultura|sociologia|psicologia|humanas|education|teaching)\b/i,
    specialtyRules: [
      { name: 'Pedagogia', re: /\b(pedagogia|docência|professor|didática|ensino|edtech)\b/i },
      { name: 'História', re: /\b(história|património|arquivo|history)\b/i },
      { name: 'Geografia', re: /\b(geografia|cartografia|sig|gis|território)\b/i },
      { name: 'Ensino de Línguas', re: /\b(línguas|idiomas|inglês|francês|português|tradução|linguística)\b/i },
      { name: 'Filosofia', re: /\b(filosofia|ética|humanidades|philosophy)\b/i },
    ],
  },
  {
    area: 'Turismo, Hotelaria e Restauração',
    areaRe:
      /\b(turismo|hotelaria|restauração|gastronomia|culinária|hospitalidade|eventos|viagens|tourism|hospitality|culinary)\b/i,
    specialtyRules: [
      { name: 'Gestão Hoteleira', re: /\b(hotelaria|hotel|alojamento|receção)\b/i },
      { name: 'Gastronomia e Artes Culinárias', re: /\b(gastronomia|culinária|cozinha|restauração|pastelaria)\b/i },
      { name: 'Gestão Turística', re: /\b(turismo|guia turístico|agência de viagens|tourism)\b/i },
      { name: 'Organização e Produção de Eventos', re: /\b(organização de eventos|eventos|cerimonial|conferências)\b/i },
    ],
  },
  {
    area: 'Segurança, Defesa e Serviços Públicos',
    areaRe:
      /\b(polícia|policial|criminologia|proteção civil|bombeiros|defesa|militar|segurança no trabalho|higiene e segurança|hst|administração pública|serviços públicos)\b/i,
    specialtyRules: [
      { name: 'Ciências Policiais', re: /\b(ciências policiais|policial|polícia|ordem pública)\b/i },
      { name: 'Criminologia', re: /\b(criminologia|forense|investigação criminal)\b/i },
      { name: 'Proteção Civil', re: /\b(proteção civil|bombeiros|emergência|socorro)\b/i },
      { name: 'Higiene, Saúde e Segurança no Trabalho (HST)', re: /\b(segurança no trabalho|hst|higiene ocupacional|prevenção)\b/i },
    ],
  },
  {
    area: 'Logística, Transportes e Comércio Internacional',
    areaRe:
      /\b(logística|cadeia de suprimentos|supply chain|comércio exterior|comércio internacional|aduaneiro|despachante|portuária|porto|transportes|navegação|aviação|ferroviário)\b/i,
    specialtyRules: [
      { name: 'Comércio Exterior', re: /\b(comércio exterior|importação|exportação|aduaneir|alfândega)\b/i },
      { name: 'Gestão Logística', re: /\b(logística|armazém|supply chain|inventário|distribuição)\b/i },
      { name: 'Gestão Portuária e Marítima', re: /\b(portuária|porto|marítimo|terminais|navio)\b/i },
      { name: 'Gestão de Transportes', re: /\b(transportes|frota|mobilidade|rodoviário|aviação)\b/i },
    ],
  },
  {
    area: 'Estética, Bem-estar e Desporto',
    areaRe:
      /\b(educação física|desporto|esporte|treino|fitness|estética|cosmética|beleza|massoterapia|spa|bem-estar)\b/i,
    specialtyRules: [
      { name: 'Educação Física', re: /\b(educação física|desporto|treino|atletismo|fitness)\b/i },
      { name: 'Estética Facial e Corporal', re: /\b(estética|dermocosmética|cuidados faciais|beleza)\b/i },
      { name: 'Cosmetologia', re: /\b(cosmética|maquilhagem|cosmetologia)\b/i },
      { name: 'Massoterapia', re: /\b(massoterapia|massagem|terapia manual)\b/i },
    ],
  },
  {
    area: 'Indústria, Construção e Manutenção',
    areaRe:
      /\b(eletricidade|elétrica|eletrotecnia|energia solar|eólica|renováveis|mecânica|mecatrónica|soldadura|refrigeração|avac|climatização|construção civil|obra|engenharia civil|arquitetura|manutenção industrial|ofício|técnico industrial)\b/i,
    specialtyRules: [
      { name: 'Energias Renováveis (Solar/Eólica)', re: /\b(solar|eólica|fotovoltaic|renováveis|energia renovável)\b/i },
      { name: 'Eletricidade Industrial e Residencial', re: /\b(eletricidade|elétric|alta tensão|baixa tensão|instalações elétricas|eletrotecnia)\b/i },
      { name: 'Mecânica Automóvel', re: /\b(mecânica|automóvel|motores|tornearia|manutenção mecânica)\b/i },
      { name: 'Soldadura e Serralharia', re: /\b(soldadura|soldador|serralharia)\b/i },
      { name: 'Refrigeração e Climatização (AVAC)', re: /\b(refrigeração|avac|climatização|ar condicionado)\b/i },
      { name: 'Construção Civil', re: /\b(construção civil|pedreiro|obra|alvenaria|topografia|edificação)\b/i },
      { name: 'Arquitetura e Urbanismo', re: /\b(arquitetura|urbanismo|arquiteto)\b/i },
    ],
  },
  {
    area: 'Ciências Exatas, Engenharias e Tecnologia',
    areaRe:
      /\b(informática|programação|software|desenvolvedor|developer|full.?stack|backend|frontend|inteligência artificial|\bia\b|machine learning|data science|dados|business intelligence|redes|cisco|cibersegurança|cybersecurity|telecomunicações|cloud|devops|helpdesk|suporte técnico|petróleo|gás|minas|computação|engenharia|tecnologia|digital|hackathons?|python|javascript|typescript|java|sql|angosat|espacial|ggpen|minttics)\b/i,
    specialtyRules: [
      { name: 'Engenharia de Petróleos e Gás', re: /\b(petróleo|petroleos|gás natural|oil & gas|offshore)\b/i },
      { name: 'Engenharia Informática', re: /\b(engenharia informática|computação|arquitetura de software|sistemas)\b/i },
      { name: 'Programação Web e Mobile', re: /\b(programação|software|developer|desenvolvedor|coding|web|mobile|react|python|javascript|api|hackathon)\b/i },
      { name: 'Análise de Dados (Business Intelligence)', re: /\b(análise de dados|business intelligence|\bbi\b|power bi|tableau|analytics)\b/i },
      { name: 'Inteligência Artificial e Machine Learning', re: /\b(inteligência artificial|\bia\b|\bai\b|machine learning|deep learning|data science|zindi|llm)\b/i },
      { name: 'Cloud Computing (Computação em Nuvem)', re: /\b(cloud|nuvem|aws|azure|gcp|kubernetes)\b/i },
      { name: 'Suporte Técnico e Helpdesk', re: /\b(suporte técnico|helpdesk|service desk|apoio técnico)\b/i },
      { name: 'DevOps', re: /\b(devops|ci\/cd|docker|terraform)\b/i },
      { name: 'Redes de Computadores', re: /\b(redes|cisco|ccna|infraestrutura|tcp\/ip|mikrotik|roteamento)\b/i },
      { name: 'Cibersegurança', re: /\b(cibersegurança|cybersecurity|segurança da informação|pentest|soc|ethical hacking)\b/i },
      { name: 'Telecomunicações', re: /\b(telecomunicações|telecom|satélite|5g|fibra|angosat|ggpen|rádio)\b/i },
    ],
  },
];

export function inferAreaAndSpecialtiesFromText(
  title: string,
  description: string,
  category = '',
  interests: string[] = [],
): { area: BroadTrainingArea; specialties: string[] } {
  const text = `${title} ${category} ${interests.join(' ')} ${description}`.toLowerCase();

  let bestArea: BroadTrainingArea = 'Ciências Exatas, Engenharias e Tecnologia';
  let bestScore = 0;
  const matchedSpecialties: string[] = [];

  for (const rule of AREA_KEYWORD_RULES) {
    let score = 0;
    if (rule.areaRe.test(text)) score += 2;
    const ruleSpecs: string[] = [];
    for (const sp of rule.specialtyRules) {
      if (sp.re.test(text)) {
        score += 3;
        ruleSpecs.push(sp.name);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestArea = rule.area;
      matchedSpecialties.length = 0;
      matchedSpecialties.push(...ruleSpecs);
    }
  }

  return {
    area: bestArea,
    specialties: Array.from(new Set(matchedSpecialties)),
  };
}

export const NOTIFICATION_FREQUENCIES = [
  { value: 'imediata', label: 'Imediata (assim que surge)' },
  { value: 'diaria', label: 'Diária (resumo do dia)' },
  { value: 'semanal', label: 'Semanal (seleção da semana)' },
] as const;

export const EDUCATION_FORMATIONS = [
  'Ensino médio técnico',
  'Ensino médio geral',
  'Ensino superior',
  'Curso técnico ou profissional',
  'Formação complementar',
  'Formação autodidacta',
  'Outras formações',
] as const;

export const STUDY_STATUSES = [
  'A frequentar',
  'Concluído',
  'Finalista',
  'Em transição / Autodidacta',
] as const;

export const EXPERIENCE_TYPES = [
  'Sem experiência profissional',
  'Experiência académica',
  'Experiência profissional',
  'Projectos pessoais',
  'Participação em eventos e concursos',
  'Trabalhos práticos e actividades técnicas',
] as const;

export const SKILL_CATEGORIES = [
  'Competências técnicas',
  'Competências digitais',
  'Linguagens de programação',
  'Ferramentas e tecnologias dominadas',
  'Competências de comunicação e trabalho em equipa',
] as const;

export const SKILL_LEVELS = ['Iniciante', 'Intermédio', 'Avançado'] as const;

export const QUALIFICATION_TYPES = [
  'Diplomas',
  'Certificados de formação',
  'Certificações técnicas',
  'Cursos concluídos',
  'Portefólio',
  'Projectos realizados',
] as const;

export const USER_OBJECTIVES = [
  'Conseguir uma bolsa',
  'Encontrar um estágio',
  'Participar em formações',
  'Conseguir emprego',
  'Participar em hackathons',
  'Frequentar eventos tecnológicos',
  'Desenvolver projectos',
  'Fazer networking',
  'Iniciar ou desenvolver um negócio',
] as const;

export const SOURCE_PLATFORMS = [
  'Website Oficial',
  'API Oficial',
  'RSS',
  'LinkedIn',
  'Telegram',
  'Instagram',
  'Facebook',
  'X (Twitter)',
  'YouTube',
  'TikTok',
] as const;

export const IMPORTANT_INFO_CATEGORIES = [
  'Avanços Tecnológicos',
  'Desenvolvimento Científico',
  'Educação e Carreira Digital',
  'Eventos e Ecossistema Tech',
  'Avisos Institucionais',
] as const;

export const REPORT_REASONS = [
  'Informação falsa ou fraudulenta',
  'Link quebrado ou suspeito',
  'Prazo já expirado',
  'Publicação duplicada',
  'Conteúdo fora do âmbito académico/tecnológico',
] as const;

export const INITIAL_DISCOVERY_AREAS = [
  {
    id: 'Bolsas',
    label: 'Bolsas',
    imageUrl: '/images/areas/bolsas.jpg',
    mappedArea: 'Ciências Exatas, Engenharias e Tecnologia',
    keywords: ['bolsa', 'scholarship', 'fellowship', 'mérito', 'inagbe'],
  },
  {
    id: 'Saúde',
    label: 'Saúde',
    imageUrl: '/images/areas/saude.jpg',
    mappedArea: 'Ciências da Saúde',
    keywords: ['saúde', 'medicina', 'enfermagem', 'clínica', 'health', 'bio'],
  },
  {
    id: 'Gestão',
    label: 'Gestão',
    imageUrl: '/images/areas/gestao.jpg',
    mappedArea: 'Ciências Sociais, Gestão e Direito',
    keywords: ['gestão', 'administração', 'finanças', 'contabilidade', 'management', 'mba'],
  },
  {
    id: 'Tecnologia',
    label: 'Tecnologia',
    imageUrl: '/images/areas/tecnologia.jpg',
    mappedArea: 'Ciências Exatas, Engenharias e Tecnologia',
    keywords: ['tecnologia', 'software', 'programação', 'redes', 'dados', 'ia', 'tech', 'ti'],
  },
  {
    id: 'Empregos',
    label: 'Empregos',
    imageUrl: '/images/areas/empregos.jpg',
    mappedArea: 'Ciências Sociais, Gestão e Direito',
    keywords: ['emprego', 'vaga', 'job', 'recrutamento', 'carreira', 'trainee'],
  },
  {
    id: 'Agro',
    label: 'Agro',
    imageUrl: '/images/areas/agro.jpg',
    mappedArea: 'Ciências Agrárias e Biológicas',
    keywords: ['agro', 'agricultura', 'agronegócio', 'agrícola', 'rural'],
  },
  {
    id: 'Estágios',
    label: 'Estágios',
    imageUrl: '/images/areas/estagios.jpg',
    mappedArea: 'Ciências Exatas, Engenharias e Tecnologia',
    keywords: ['estágio', 'intern', 'internship', 'curricular', 'profissional'],
  },
  {
    id: 'Ofícios',
    label: 'Ofícios',
    imageUrl: '/images/areas/oficios.jpg',
    mappedArea: 'Indústria, Construção e Manutenção',
    keywords: ['ofício', 'técnico', 'mecânica', 'eletricidade', 'oficina', 'prático'],
  },
  {
    id: 'Atividades',
    label: 'Atividades',
    imageUrl: '/images/areas/atividades.jpg',
    mappedArea: 'Comunicação, Marketing e Mídias Digitais',
    keywords: ['atividade', 'workshop', 'voluntariado', 'bootcamp', 'academia', 'aprendizagem'],
  },
  {
    id: 'Eventos',
    label: 'Eventos',
    imageUrl: '/images/areas/eventos.jpg',
    mappedArea: 'Turismo, Hotelaria e Restauração',
    keywords: ['evento', 'conferência', 'palestra', 'meetup', 'hackathon', 'summit', 'concurso'],
  },
] as const;

export const HOME_FILTER_TOPICS = [
  'Bolsas',
  'Estágios',
  'Empregos',
  'Concursos',
  'Eventos',
  'Atividades',
  'Formações',
] as const;

export const SUBMISSION_STATUSES = [
  'Recebido',
  'Em análise',
  'Publicado',
  'Precisa de ajuste',
  'Recusado',
] as const;

export const PARTNERSHIP_TYPES = [
  'Integração de Conteúdos',
  'Divulgação Académica',
  'Estágios e Recrutamento',
  'Eventos e Hackathons',
  'Integração Técnica (API / Share)',
] as const;

export const SUPPORTED_LANGUAGES = [
  { code: 'pt-AO', label: 'Português (Angola)' },
  { code: 'pt-PT', label: 'Português (Internacional)' },
  { code: 'en', label: 'Inglês' },
  { code: 'fr', label: 'Francês' },
] as const;
