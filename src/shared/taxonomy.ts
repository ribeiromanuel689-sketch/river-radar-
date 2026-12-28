export interface TaxonomySpecialty {
  id: string;
  label: string;
  areaId: string;
  areaLabel: string;
  subareaId: string;
  subareaLabel: string;
  keywords: readonly string[];
}

export interface TaxonomySubarea {
  id: string;
  label: string;
  areaId: string;
  areaLabel: string;
  specialties: readonly TaxonomySpecialty[];
  keywords: readonly string[];
}

export interface TaxonomyArea {
  id: string;
  order: number;
  label: string;
  subareas: readonly TaxonomySubarea[];
  keywords: readonly string[];
}

export type TaxonomySearchLevel = 'area' | 'subarea' | 'specialty';

export interface TaxonomySearchResult {
  level: TaxonomySearchLevel;
  id: string;
  label: string;
  areaId: string;
  areaLabel: string;
  subareaId?: string;
  subareaLabel?: string;
  pathLabel: string;
  score: number;
}

export function slugifyTaxonomyId(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeSearchText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s/()-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface RawTaxonomyArea {
  label: string;
  keywords?: readonly string[];
  subareas: readonly {
    label: string;
    keywords?: readonly string[];
    specialties: readonly string[];
  }[];
}

const RAW_OFFICIAL_TAXONOMY: readonly RawTaxonomyArea[] = [
  {
    label: 'Ciências Exatas, Engenharias e Tecnologia',
    keywords: ['ti', 'it', 'tech', 'tecnologia', 'engenharia', 'exatas', 'informatica', 'digital'],
    subareas: [
      {
        label: 'Engenharia e Desenvolvimento',
        keywords: ['ti', 'engenharia', 'petroleo', 'gas', 'minas', 'software', 'quimica', 'eletrotecnica'],
        specialties: [
          'Engenharia Informática',
          'Engenharia de Software',
          'Engenharia Eletrotécnica',
          'Engenharia Química',
          'Engenharia de Petróleos e Gás',
          'Engenharia de Minas',
        ],
      },
      {
        label: 'Desenvolvimento e Dados',
        keywords: ['ti', 'dev', 'codigo', 'programador', 'developer', 'analise', 'bi', 'dados', 'ia', 'ai', 'ml', 'sql', 'python'],
        specialties: [
          'Programação Web e Mobile',
          'Ciência de Dados (Data Science)',
          'Análise de Dados (Business Intelligence)',
          'Inteligência Artificial e Machine Learning',
          'Engenharia de Dados',
          'Banco de Dados',
        ],
      },
      {
        label: 'Infraestrutura e Segurança',
        keywords: ['ti', 'redes', 'infraestrutura', 'suporte', 'helpdesk', 'cyber', 'cloud', 'nuvem', 'telecom', 'devops', 'cisco'],
        specialties: [
          'Redes de Computadores',
          'Cibersegurança',
          'Cloud Computing (Computação em Nuvem)',
          'Telecomunicações',
          'Suporte Técnico e Helpdesk',
          'DevOps',
        ],
      },
      {
        label: 'Matemática e Ciências',
        keywords: ['exatas', 'matematica', 'estatistica', 'fisica', 'quimica', 'analise'],
        specialties: [
          'Matemática Aplicada',
          'Estatística',
          'Física',
          'Química Industrial',
        ],
      },
    ],
  },
  {
    label: 'Ciências da Saúde',
    keywords: ['saude', 'clinica', 'hospital', 'medico', 'medica', 'health'],
    subareas: [
      {
        label: 'Medicina e Especialidades',
        keywords: ['medico', 'doutor', 'clinica', 'saude', 'hospital', 'epidemiologia'],
        specialties: [
          'Medicina Geral',
          'Pediatria',
          'Ginecologia e Obstetrícia',
          'Cardiologia',
          'Cirurgia Geral',
          'Saúde Pública e Epidemiologia',
        ],
      },
      {
        label: 'Cuidados e Terapias',
        keywords: ['enfermeiro', 'enfermeira', 'terapia', 'psicologo', 'nutricao', 'reabilitacao'],
        specialties: [
          'Enfermagem',
          'Fisioterapia',
          'Terapia Ocupacional',
          'Fonoaudiologia',
          'Psicologia Clínica',
          'Nutrição e Dietética',
        ],
      },
      {
        label: 'Diagnóstico e Farmácia',
        keywords: ['laboratorio', 'analise', 'analises', 'farmaceutico', 'dente', 'dentista', 'imagem', 'visao'],
        specialties: [
          'Farmácia',
          'Análises Clínicas',
          'Radiologia e Imagiologia',
          'Biomedicina',
          'Estomatologia (Odontologia)',
          'Optometria',
        ],
      },
      {
        label: 'Gestão em Saúde',
        keywords: ['hospital', 'emergencia', 'socorro', 'administracao'],
        specialties: [
          'Administração Hospitalar',
          'Socorrismo e Emergências Médicas',
        ],
      },
    ],
  },
  {
    label: 'Ciências Sociais, Gestão e Direito',
    keywords: ['gestao', 'negocios', 'direito', 'financas', 'economia', 'sociais', 'rh'],
    subareas: [
      {
        label: 'Direito e Justiça',
        keywords: ['advogado', 'juridico', 'lei', 'petroleo', 'petrolifero', 'fiscal', 'justica'],
        specialties: [
          'Direito Civil',
          'Direito Penal',
          'Direito do Trabalho',
          'Direito Empresarial e Fiscal',
          'Direito Petrolífero e Ambiental',
          'Notariado e Registos',
        ],
      },
      {
        label: 'Gestão e Negócios',
        keywords: ['administracao', 'empresa', 'projetos', 'vendas', 'banco', 'seguros', 'startup'],
        specialties: [
          'Gestão de Empresas',
          'Administração Pública',
          'Gestão de Projetos',
          'Empreendedorismo e Inovação',
          'Gestão Comercial e Vendas',
          'Gestão Bancária e Seguros',
        ],
      },
      {
        label: 'Economia e Finanças',
        keywords: ['contabilidade', 'auditoria', 'fiscal', 'dinheiro', 'investimento', 'bolsa', 'analise'],
        specialties: [
          'Economia',
          'Contabilidade e Auditoria',
          'Finanças Empresariais',
          'Fiscalidade',
          'Mercado de Capitais e Investimentos',
        ],
      },
      {
        label: 'Pessoas e Sociedade',
        keywords: ['rh', 'humanos', 'recrutamento', 'diplomacia', 'politica', 'social'],
        specialties: [
          'Recursos Humanos',
          'Sociologia',
          'Serviço Social',
          'Relações Internacionais',
          'Ciência Política',
        ],
      },
    ],
  },
  {
    label: 'Ciências Humanas, Artes e Educação',
    keywords: ['educacao', 'ensino', 'professor', 'artes', 'cultura', 'humanas', 'linguas'],
    subareas: [
      {
        label: 'Educação e Ensino',
        keywords: ['professor', 'docencia', 'escola', 'idiomas', 'ingles', 'frances', 'pedagogia'],
        specialties: [
          'Pedagogia',
          'Ensino Primário',
          'Educação Especial e Inclusiva',
          'Gestão Escolar',
          'Psicopedagogia',
          'Ensino de Línguas',
        ],
      },
      {
        label: 'Humanidades e Cultura',
        keywords: ['historia', 'geografia', 'filosofia', 'arquivo', 'biblioteca', 'tradutor', 'idiomas'],
        specialties: [
          'História',
          'Geografia',
          'Filosofia',
          'Antropologia',
          'Biblioteconomia e Arquivologia',
          'Tradução e Interpretação',
        ],
      },
      {
        label: 'Artes e Expressão',
        keywords: ['musica', 'teatro', 'danca', 'pintura', 'cultura', 'arte'],
        specialties: [
          'Música',
          'Teatro e Artes Cênicas',
          'Artes Plásticas',
          'Dança',
          'Curadoria e Gestão Cultural',
        ],
      },
    ],
  },
  {
    label: 'Ciências Agrárias e Biológicas',
    keywords: ['agro', 'agricultura', 'biologia', 'ambiente', 'veterinaria', 'natureza'],
    subareas: [
      {
        label: 'Produção Agrícola e Animal',
        keywords: ['agro', 'agricultura', 'pecuaria', 'pesca', 'animal', 'veterinario'],
        specialties: [
          'Agronomia',
          'Engenharia Agronómica',
          'Medicina Veterinária',
          'Zootecnia',
          'Produção Animal',
          'Aquicultura e Pescas',
        ],
      },
      {
        label: 'Ambiente e Recursos Naturais',
        keywords: ['ecologia', 'sustentabilidade', 'floresta', 'mar', 'geologia', 'biologia'],
        specialties: [
          'Biologia',
          'Gestão Ambiental',
          'Engenharia Florestal',
          'Biotecnologia',
          'Geologia',
          'Oceanografia e Ciências do Mar',
        ],
      },
      {
        label: 'Indústria Alimentar',
        keywords: ['alimentos', 'comida', 'qualidade', 'agroindustria'],
        specialties: [
          'Engenharia Alimentar',
          'Controlo de Qualidade Alimentar',
          'Agroindústria',
        ],
      },
    ],
  },
  {
    label: 'Comunicação, Marketing e Mídias Digitais',
    keywords: ['comunicacao', 'marketing', 'midia', 'media', 'design', 'audiovisual', 'redes'],
    subareas: [
      {
        label: 'Comunicação e Mídia',
        keywords: ['jornalista', 'imprensa', 'radio', 'tv', 'comunicacao', 'rp'],
        specialties: [
          'Jornalismo',
          'Comunicação Social',
          'Relações Públicas',
          'Assessoria de Imprensa',
          'Locução e Apresentação',
        ],
      },
      {
        label: 'Marketing e Vendas Digitais',
        keywords: ['redes', 'social media', 'seo', 'trafego', 'ads', 'marca', 'branding', 'publicidade'],
        specialties: [
          'Marketing Digital',
          'Gestão de Tráfego Pago',
          'Gestão de Redes Sociais (Social Media)',
          'SEO e Marketing de Conteúdo',
          'Publicidade e Propaganda',
          'Branding e Gestão de Marca',
        ],
      },
      {
        label: 'Design e Produção',
        keywords: ['ui', 'ux', 'figma', 'video', 'foto', 'fotografia', 'motion', 'animacao', '3d', '2d', 'grafico'],
        specialties: [
          'Design Gráfico',
          'Design de Interface e Experiência (UI/UX)',
          'Design de Produto',
          'Produção Audiovisual',
          'Fotografia',
          'Edição de Vídeo e Motion Graphics',
          'Animação 2D/3D',
        ],
      },
    ],
  },
  {
    label: 'Turismo, Hotelaria e Restauração',
    keywords: ['turismo', 'hotel', 'gastronomia', 'restaurante', 'eventos', 'viagens'],
    subareas: [
      {
        label: 'Alojamento e Gestão',
        keywords: ['hotel', 'recepcao', 'rececao', 'governanca'],
        specialties: [
          'Gestão Hoteleira',
          'Receção e Atendimento',
          'Governança Hoteleira',
        ],
      },
      {
        label: 'Alimentos e Bebidas',
        keywords: ['chef', 'cozinha', 'pastelaria', 'padaria', 'bar', 'vinho', 'culinaria'],
        specialties: [
          'Gastronomia e Artes Culinárias',
          'Pastelaria e Panificação',
          'Gestão de Restaurantes e Bares',
          'Enologia e Sommelier',
        ],
      },
      {
        label: 'Turismo e Eventos',
        keywords: ['guia', 'viagem', 'agencia', 'eventos', 'protocolo', 'cerimonial'],
        specialties: [
          'Gestão Turística',
          'Guia Turístico',
          'Agenciamento de Viagens',
          'Organização e Produção de Eventos',
          'Protocolo e Cerimonial',
        ],
      },
    ],
  },
  {
    label: 'Segurança, Defesa e Serviços Públicos',
    keywords: ['seguranca', 'defesa', 'policia', 'protecao', 'hst', 'publico'],
    subareas: [
      {
        label: 'Segurança e Investigação',
        keywords: ['policia', 'crime', 'investigacao', 'vigilancia', 'inteligencia'],
        specialties: [
          'Ciências Policiais',
          'Criminologia',
          'Investigação Criminal',
          'Segurança Privada e Patrimonial',
          'Inteligência e Estratégia',
        ],
      },
      {
        label: 'Prevenção e Emergência',
        keywords: ['hst', 'higiene', 'bombeiro', 'salvamento', 'risco', 'desastre', 'trabalho'],
        specialties: [
          'Proteção Civil',
          'Bombeiros e Salvamento',
          'Higiene, Saúde e Segurança no Trabalho (HST)',
          'Gestão de Riscos e Desastres',
        ],
      },
      {
        label: 'Setor Público',
        keywords: ['autarquia', 'diplomacia', 'governo', 'estado', 'politicas'],
        specialties: [
          'Administração Autárquica',
          'Diplomacia',
          'Gestão de Políticas Públicas',
        ],
      },
    ],
  },
  {
    label: 'Logística, Transportes e Comércio Internacional',
    keywords: ['logistica', 'transporte', 'comercio', 'alfandega', 'porto', 'supply chain'],
    subareas: [
      {
        label: 'Cadeia de Suprimentos',
        keywords: ['supply', 'stock', 'estoque', 'armazem', 'compras', 'procurement'],
        specialties: [
          'Gestão Logística',
          'Gestão da Cadeia de Suprimentos (Supply Chain)',
          'Gestão de Stocks e Armazéns',
          'Compras e Aprovisionamento (Procurement)',
        ],
      },
      {
        label: 'Comércio e Alfândega',
        keywords: ['importacao', 'exportacao', 'despachante', 'aduana', 'porto', 'maritimo', 'carga'],
        specialties: [
          'Comércio Exterior',
          'Despacho Aduaneiro',
          'Gestão Portuária e Marítima',
          'Agenciamento de Carga',
        ],
      },
      {
        label: 'Transportes',
        keywords: ['aviacao', 'aeroporto', 'ferroviario', 'rodoviario', 'frota'],
        specialties: [
          'Gestão de Transportes',
          'Aviação Civil e Gestão Aeroportuária',
          'Transporte Ferroviário e Rodoviário',
          'Gestão de Frotas',
        ],
      },
    ],
  },
  {
    label: 'Estética, Bem-estar e Desporto',
    keywords: ['estetica', 'beleza', 'desporto', 'esporte', 'fitness', 'bem-estar', 'spa'],
    subareas: [
      {
        label: 'Desporto e Fitness',
        keywords: ['treino', 'ginastica', 'atleta', 'personal', 'exercicio', 'arbitro'],
        specialties: [
          'Educação Física',
          'Treino Desportivo',
          'Gestão Desportiva',
          'Personal Training',
          'Fisiologia do Exercício',
          'Arbitragem',
        ],
      },
      {
        label: 'Estética e Cuidados Pessoais',
        keywords: ['beleza', 'salao', 'barbeiro', 'cabelo', 'maquilhagem', 'unhas', 'cosmetica'],
        specialties: [
          'Estética Facial e Corporal',
          'Cosmetologia',
          'Cabeleireiro e Barbearia',
          'Maquilhagem Profissional',
          'Manicure e Pedicure',
        ],
      },
      {
        label: 'Terapias e Bem-estar',
        keywords: ['massagem', 'spa', 'podologia', 'holistica'],
        specialties: [
          'Massoterapia',
          'Terapias Holísticas e Spa',
          'Podologia',
        ],
      },
    ],
  },
  {
    label: 'Indústria, Construção e Manutenção',
    keywords: ['industria', 'construcao', 'manutencao', 'oficios', 'oficio', 'tecnico', 'obra', 'energia'],
    subareas: [
      {
        label: 'Construção e Arquitetura',
        keywords: ['obra', 'civil', 'arquiteto', 'cad', 'topografia', 'fiscalizacao'],
        specialties: [
          'Construção Civil',
          'Arquitetura e Urbanismo',
          'Engenharia Civil',
          'Topografia e Agrimensura',
          'Desenho Técnico (CAD)',
          'Fiscalização de Obras',
        ],
      },
      {
        label: 'Indústria e Energia',
        keywords: ['eletricidade', 'eletrica', 'solar', 'eolica', 'renovavel', 'automacao', 'mecatronica', 'mecanica'],
        specialties: [
          'Eletricidade Industrial e Residencial',
          'Energias Renováveis (Solar/Eólica)',
          'Automação Industrial',
          'Mecatrónica',
          'Engenharia Mecânica',
        ],
      },
      {
        label: 'Manutenção e Ofícios',
        keywords: ['soldador', 'serralharia', 'avac', 'climatizacao', 'ar condicionado', 'auto', 'canalizador', 'carpinteiro', 'maquinas'],
        specialties: [
          'Soldadura e Serralharia',
          'Refrigeração e Climatização (AVAC)',
          'Mecânica Automóvel',
          'Canalização e Hidráulica',
          'Carpintaria e Marcenaria',
          'Operação de Máquinas Pesadas',
        ],
      },
    ],
  },
];

function buildExtraSpecialtyKeywords(label: string): string[] {
  const norm = normalizeSearchText(label);
  const extras = new Set<string>();
  if (norm.includes('analise')) extras.add('analise');
  if (norm.includes('redes')) extras.add('redes');
  if (norm.includes('suporte') || norm.includes('helpdesk')) {
    extras.add('ti');
    extras.add('suporte');
  }
  if (norm.includes('solar')) extras.add('solar');
  if (norm.includes('petroleo') || norm.includes('petrolifero')) extras.add('petroleo');
  if (norm.includes('informatica') || norm.includes('software') || norm.includes('cloud') || norm.includes('devops')) {
    extras.add('ti');
  }
  return Array.from(extras);
}

export const OFFICIAL_TAXONOMY: readonly TaxonomyArea[] = RAW_OFFICIAL_TAXONOMY.map((rawArea, idx) => {
  const areaId = slugifyTaxonomyId(rawArea.label);
  const subareas: TaxonomySubarea[] = rawArea.subareas.map((rawSub) => {
    const subareaId = slugifyTaxonomyId(rawSub.label);
    const specialties: TaxonomySpecialty[] = rawSub.specialties.map((specLabel) => ({
      id: slugifyTaxonomyId(specLabel),
      label: specLabel,
      areaId,
      areaLabel: rawArea.label,
      subareaId,
      subareaLabel: rawSub.label,
      keywords: Array.from(
        new Set([...(rawSub.keywords ?? []), ...buildExtraSpecialtyKeywords(specLabel)]),
      ),
    }));
    return {
      id: subareaId,
      label: rawSub.label,
      areaId,
      areaLabel: rawArea.label,
      specialties,
      keywords: rawSub.keywords ?? [],
    };
  });

  return {
    id: areaId,
    order: idx + 1,
    label: rawArea.label,
    subareas,
    keywords: rawArea.keywords ?? [],
  };
});

export const OFFICIAL_AREA_LABELS = OFFICIAL_TAXONOMY.map((a) => a.label);
export const OFFICIAL_SUBAREAS_FLAT: readonly TaxonomySubarea[] = OFFICIAL_TAXONOMY.flatMap(
  (a) => a.subareas,
);
export const OFFICIAL_SPECIALTIES_FLAT: readonly TaxonomySpecialty[] = OFFICIAL_SUBAREAS_FLAT.flatMap(
  (s) => s.specialties,
);

const AREA_BY_ID_OR_LABEL = new Map<string, TaxonomyArea>();
const SUBAREA_BY_ID_OR_LABEL = new Map<string, TaxonomySubarea>();
const SPECIALTY_BY_ID_OR_LABEL = new Map<string, TaxonomySpecialty>();

for (const area of OFFICIAL_TAXONOMY) {
  AREA_BY_ID_OR_LABEL.set(area.id, area);
  AREA_BY_ID_OR_LABEL.set(normalizeSearchText(area.label), area);
  for (const sub of area.subareas) {
    SUBAREA_BY_ID_OR_LABEL.set(sub.id, sub);
    SUBAREA_BY_ID_OR_LABEL.set(normalizeSearchText(sub.label), sub);
    for (const sp of sub.specialties) {
      SPECIALTY_BY_ID_OR_LABEL.set(sp.id, sp);
      SPECIALTY_BY_ID_OR_LABEL.set(normalizeSearchText(sp.label), sp);
    }
  }
}

export const LEGACY_SPECIALTY_ALIASES: Record<string, string> = {
  programacao: 'Programação Web e Mobile',
  'inteligencia artificial': 'Inteligência Artificial e Machine Learning',
  redes: 'Redes de Computadores',
  medicina: 'Medicina Geral',
  direito: 'Direito Civil',
  gestao: 'Gestão de Empresas',
  contabilidade: 'Contabilidade e Auditoria',
  linguas: 'Ensino de Línguas',
  veterinaria: 'Medicina Veterinária',
  marketing: 'Marketing Digital',
  publicidade: 'Publicidade e Propaganda',
  design: 'Design Gráfico',
  audiovisual: 'Produção Audiovisual',
  hotelaria: 'Gestão Hoteleira',
  gastronomia: 'Gastronomia e Artes Culinárias',
  turismo: 'Gestão Turística',
  'organizacao de eventos': 'Organização e Produção de Eventos',
  'seguranca no trabalho': 'Higiene, Saúde e Segurança no Trabalho (HST)',
  transportes: 'Gestão de Transportes',
  'gestao portuaria': 'Gestão Portuária e Marítima',
  estetica: 'Estética Facial e Corporal',
  cosmetica: 'Cosmetologia',
  eletricidade: 'Eletricidade Industrial e Residencial',
  mecanica: 'Mecânica Automóvel',
  soldadura: 'Soldadura e Serralharia',
  refrigeracao: 'Refrigeração e Climatização (AVAC)',
};

export function findTaxonomyArea(value: string): TaxonomyArea | null {
  const norm = normalizeSearchText(value);
  return AREA_BY_ID_OR_LABEL.get(value) ?? AREA_BY_ID_OR_LABEL.get(norm) ?? null;
}

export function findTaxonomySubarea(value: string): TaxonomySubarea | null {
  const norm = normalizeSearchText(value);
  return SUBAREA_BY_ID_OR_LABEL.get(value) ?? SUBAREA_BY_ID_OR_LABEL.get(norm) ?? null;
}

export function findTaxonomySpecialty(value: string): TaxonomySpecialty | null {
  const norm = normalizeSearchText(value);
  const direct = SPECIALTY_BY_ID_OR_LABEL.get(value) ?? SPECIALTY_BY_ID_OR_LABEL.get(norm);
  if (direct) return direct;
  const aliasTarget = LEGACY_SPECIALTY_ALIASES[norm];
  if (aliasTarget) {
    return SPECIALTY_BY_ID_OR_LABEL.get(normalizeSearchText(aliasTarget)) ?? null;
  }
  return null;
}

export function getAreaAndSubareaForSpecialty(
  specialtyNameOrId: string,
): { area: string; subarea: string; specialty: string } | null {
  const found = findTaxonomySpecialty(specialtyNameOrId);
  if (!found) return null;
  return {
    area: found.areaLabel,
    subarea: found.subareaLabel,
    specialty: found.label,
  };
}

export function getSpecialtiesByAreaLabel(areaLabel: string): string[] {
  const found = findTaxonomyArea(areaLabel);
  if (!found) return [];
  return found.subareas.flatMap((s) => s.specialties.map((sp) => sp.label));
}

export function getSubareasForAreaLabel(areaLabel: string): readonly TaxonomySubarea[] {
  const found = findTaxonomyArea(areaLabel);
  return found ? found.subareas : [];
}

function tokenMatchesText(token: string, normText: string): boolean {
  if (!token) return true;
  if (token.length <= 2) {
    // Avoid noisy matches for short acronyms like "ti" or "ia" inside unrelated words
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|\\s|/|-|\\()${escaped}`, 'i').test(normText);
  }
  return normText.includes(token);
}

function computeSearchScore(
  queryNorm: string,
  tokens: string[],
  labelNorm: string,
  contextNorm: string,
  keywordsNorm: string,
  levelBonus: number,
): number {
  const combined = `${labelNorm} ${contextNorm} ${keywordsNorm}`.trim();
  const allMatch = tokens.every((t) => tokenMatchesText(t, combined));
  if (!allMatch) return 0;

  let score = 0;
  // Exact or prefix match on item title ranks highest
  if (labelNorm === queryNorm) score += 1000;
  else if (labelNorm.startsWith(queryNorm)) score += 700;
  else if (tokens.every((t) => tokenMatchesText(t, labelNorm))) {
    if (tokens.some((t) => labelNorm.split(/\s+/).some((w) => w.startsWith(t)))) {
      score += 520;
    } else {
      score += 420;
    }
  } else if (labelNorm.includes(queryNorm)) {
    score += 360;
  } else if (tokens.some((t) => tokenMatchesText(t, labelNorm))) {
    score += 240;
  } else if (tokens.every((t) => tokenMatchesText(t, `${labelNorm} ${keywordsNorm}`))) {
    score += 180;
  } else {
    // Context (subárea / grande área) match
    score += 110;
  }

  return score + levelBonus;
}

export function searchTaxonomy(
  rawQuery: string,
  extraSpecialtiesByArea?: Map<string, string[]>,
  maxResults = 60,
): TaxonomySearchResult[] {
  const queryNorm = normalizeSearchText(rawQuery);
  if (!queryNorm) return [];
  const tokens = queryNorm.split(' ').filter(Boolean);
  if (tokens.length === 0) return [];

  const results: TaxonomySearchResult[] = [];
  const seenSpecialtyKeys = new Set<string>();

  for (const area of OFFICIAL_TAXONOMY) {
    const areaNorm = normalizeSearchText(area.label);
    const areaKwNorm = normalizeSearchText(area.keywords.join(' '));
    const areaScore = computeSearchScore(queryNorm, tokens, areaNorm, '', areaKwNorm, 12);
    if (areaScore > 0) {
      results.push({
        level: 'area',
        id: area.id,
        label: area.label,
        areaId: area.id,
        areaLabel: area.label,
        pathLabel: 'Grande Área',
        score: areaScore,
      });
    }

    for (const sub of area.subareas) {
      const subNorm = normalizeSearchText(sub.label);
      const subKwNorm = normalizeSearchText(sub.keywords.join(' '));
      const subContext = `${areaNorm} ${areaKwNorm}`;
      const subScore = computeSearchScore(queryNorm, tokens, subNorm, subContext, subKwNorm, 8);
      if (subScore > 0) {
        results.push({
          level: 'subarea',
          id: sub.id,
          label: sub.label,
          areaId: area.id,
          areaLabel: area.label,
          subareaId: sub.id,
          subareaLabel: sub.label,
          pathLabel: area.label,
          score: subScore,
        });
      }

      for (const sp of sub.specialties) {
        const spNorm = normalizeSearchText(sp.label);
        const spKwNorm = normalizeSearchText(sp.keywords.join(' '));
        const spContext = `${subNorm} ${areaNorm}`;
        const spScore = computeSearchScore(queryNorm, tokens, spNorm, spContext, spKwNorm, 16);
        seenSpecialtyKeys.add(`${area.label}::${spNorm}`);
        if (spScore > 0) {
          results.push({
            level: 'specialty',
            id: sp.id,
            label: sp.label,
            areaId: area.id,
            areaLabel: area.label,
            subareaId: sub.id,
            subareaLabel: sub.label,
            pathLabel: `${area.label} › ${sub.label}`,
            score: spScore,
          });
        }
      }
    }

    // Dynamic DB-added specialties
    const extras = extraSpecialtiesByArea?.get(area.label) ?? [];
    for (const extraLabel of extras) {
      const extraNorm = normalizeSearchText(extraLabel);
      if (!extraNorm || seenSpecialtyKeys.has(`${area.label}::${extraNorm}`)) continue;
      seenSpecialtyKeys.add(`${area.label}::${extraNorm}`);
      const score = computeSearchScore(queryNorm, tokens, extraNorm, areaNorm, '', 14);
      if (score > 0) {
        results.push({
          level: 'specialty',
          id: slugifyTaxonomyId(extraLabel),
          label: extraLabel,
          areaId: area.id,
          areaLabel: area.label,
          pathLabel: area.label,
          score,
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label, 'pt'))
    .slice(0, maxResults);
}
