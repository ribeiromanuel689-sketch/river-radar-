import React from 'react';
import { LogIn, Send } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RiverRadarLogo } from './RiverRadarLogo.tsx';
import type { MediaAsset } from '../types/riverRadar.ts';

interface WelcomeScreenProps {
  heroAsset?: MediaAsset | null;
  onStart: () => void;
  onGoToLogin: () => void;
}

const WELCOME_BG_IMAGE = '/assets/aistudio/FB_IMG_17984704098371960_cd54cb94.jpg';

const PLATFORM_PILLARS = [
  {
    title: 'Bolsas e estágios',
    detail: 'Filtrados pelas tuas áreas',
  },
  {
    title: 'Empregos e eventos',
    detail: 'Com prazos e fontes oficiais',
  },
  {
    title: 'Notícias e alertas',
    detail: 'Traduzidos para português',
  },
] as const;

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onStart,
  onGoToLogin,
}) => {
  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-hidden bg-[#08192E] text-white">
      {/* Crisp, full-color background photograph with measured directional navy scrim (no box, no haze) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={WELCOME_BG_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-[center_18%] sm:object-[64%_20%]"
        />
        {/* Desktop left-to-right gradient keeps students bright and crisp on the right */}
        <div className="hidden sm:block absolute inset-0 bg-gradient-to-r from-[#08192E]/90 via-[#0B2340]/60 to-[#08192E]/16" />
        {/* Mobile bottom-to-top gradient keeps students clearly visible above the headline */}
        <div className="sm:hidden absolute inset-0 bg-gradient-to-t from-[#08192E]/94 via-[#0B2340]/64 to-[#08192E]/22" />
        {/* Soft top/bottom edge vignette to anchor header/footer and blend photo corners cleanly */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#08192E]/48 via-transparent to-[#08192E]/88" />
      </div>

      {/* Institutional Header */}
      <header className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <RiverRadarLogo mode="full" size="md" />
        <PWAInstallButton />
      </header>

      {/* Free, unboxed editorial welcome typography floating directly over the background photograph */}
      <main className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-24 sm:pt-12 pb-8 flex flex-col justify-end sm:justify-center flex-1">
        <div className="max-w-xl text-left space-y-4">
          <p className="text-xs font-semibold tracking-wider text-sky-300">
            Angola · África · Internacional
          </p>

          <h1 className="font-display text-[2rem] sm:text-5xl lg:text-[3.25rem] font-bold tracking-[-0.025em] text-white leading-[1.08] [text-wrap:balance]">
            Informação que antecipa oportunidades.
          </h1>

          <p className="text-sm sm:text-base text-slate-100/90 leading-relaxed max-w-md">
            Uma plataforma académica e profissional para acompanhar oportunidades verificadas e
            novidades relevantes num só lugar, adaptadas ao teu perfil.
          </p>

          {/* Subtle, unboxed 3-point summary */}
          <div className="pt-4 mt-1 border-t border-white/20 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-5 max-w-lg">
            {PLATFORM_PILLARS.map((item) => (
              <div key={item.title} className="space-y-0.5">
                <p className="text-xs font-semibold text-white">{item.title}</p>
                <p className="text-[11px] leading-snug text-slate-200/80">{item.detail}</p>
              </div>
            ))}
          </div>

          <div className="pt-3 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onStart}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-full bg-[#2583C5] hover:bg-[#3194D9] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Começar</span>
              <Send className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onGoToLogin}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-full border border-white/45 bg-white/10 hover:bg-white/20 backdrop-blur-sm px-4 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Já tenho conta · Entrar</span>
              <LogIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pb-6 pt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-white/75">
        <span>Acompanhar. Validar. Avançar.</span>
        <span className="text-white/60">River Radar</span>
      </footer>
    </div>
  );
};
