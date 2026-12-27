import type { Opportunity } from '../types/riverRadar.ts';

const COVER_SCHOLARSHIP = '/src/assets/images/cover_scholarship_academic_1797319805538.jpg';
const COVER_INTERNSHIP = '/src/assets/images/cover_internship_office_1797319806454.jpg';
const COVER_HACKATHON = '/src/assets/images/cover_hackathon_coding_1797319807346.jpg';
const COVER_CONFERENCE = '/src/assets/images/cover_conference_workshop_1797319806298.jpg';
const COVER_TECH_SCIENCE = '/src/assets/images/cover_tech_science_1797319807345.jpg';

export function getMatchedCoverImage(opp: Pick<Opportunity, 'itemType' | 'category' | 'title'>): {
  src: string;
  isIllustrative: true;
} {
  const cat = (opp.category || '').toLowerCase();
  const title = (opp.title || '').toLowerCase();

  if (opp.itemType === 'important_info') {
    if (cat.includes('educação') || title.includes('estudante') || title.includes('universit')) {
      return { src: COVER_SCHOLARSHIP, isIllustrative: true };
    }
    if (cat.includes('eventos') || cat.includes('avisos')) {
      return { src: COVER_CONFERENCE, isIllustrative: true };
    }
    return { src: COVER_TECH_SCIENCE, isIllustrative: true };
  }

  if (
    cat.includes('bolsa') ||
    cat.includes('aprendizagem') ||
    cat.includes('formações') ||
    cat.includes('curso') ||
    title.includes('scholarship') ||
    title.includes('fellowship') ||
    title.includes('bolsa')
  ) {
    return { src: COVER_SCHOLARSHIP, isIllustrative: true };
  }

  if (
    cat.includes('estágio') ||
    cat.includes('emprego') ||
    title.includes('intern') ||
    title.includes('estágio') ||
    title.includes('developer') ||
    title.includes('engineer')
  ) {
    return { src: COVER_INTERNSHIP, isIllustrative: true };
  }

  if (
    cat.includes('hackathon') ||
    cat.includes('concurso') ||
    cat.includes('empreendedorismo') ||
    title.includes('hackathon') ||
    title.includes('challenge') ||
    title.includes('startup')
  ) {
    return { src: COVER_HACKATHON, isIllustrative: true };
  }

  if (
    cat.includes('conferência') ||
    cat.includes('meetup') ||
    cat.includes('workshop') ||
    cat.includes('evento') ||
    title.includes('devfest') ||
    title.includes('summit') ||
    title.includes('conference')
  ) {
    return { src: COVER_CONFERENCE, isIllustrative: true };
  }

  return { src: COVER_TECH_SCIENCE, isIllustrative: true };
}
