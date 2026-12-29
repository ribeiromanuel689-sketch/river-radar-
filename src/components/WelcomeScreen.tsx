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
    <div className="relative min-h-screen flex flex-col justify-between overflow-hidden bg-[#F8FAFC] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      {/* Background photograph cleanly visible behind a subtle, balanced scrim */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={WELCOME_BG_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-[center_18%] sm:object-[64%_20%] opacity-62 dark:opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#F8FAFC]/68 via-[#FFFFFF]/42 to-[#E8F1FA]/55 dark:from-[#0B1120]/76 dark:via-[#0B1120]/52 dark:to-[#0B1524]/70" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#FFFFFF]/65 via-transparent to-[#F8FAFC]/88 dark:from-[#0B1120]/65 dark:via-transparent dark:to-[#0B1120]/90" />
      </div>

      {/* Institutional Header */}
      <header className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <RiverRadarLogo mode="full" size="md" />
        <PWAInstallButton />
      </header>

      {/* Refined translucent content panel floating cleanly over the visible photograph */}
      <main className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 py-10 sm:py-12 flex items-center flex-1">
        <div className="w-full max-w-xl rounded-3xl border border-white/75 dark:border-slate-700/60 bg-white/82 dark:bg-[#0F172A]/82 backdrop-blur-md p-6 sm:p-9 shadow-xl shadow-slate-900/8 dark:shadow-black/30 text-left space-y-5">
          <p className="text-xs font-semibold tracking-wider text-[#123D65] dark:text-sky-300">
            Angola · África · Internacional
          </p>

          <h1 className="font-display text-[1.9rem] sm:text-[2.65rem] font-bold tracking-[-0.025em] text-[#0F243B] dark:text-white leading-[1.1] [text-wrap:balance]">
            Informação que antecipa oportunidades.
          </h1>

          <p className="text-sm sm:text-base text-[#334155] dark:text-slate-300 leading-relaxed max-w-lg">
            Uma plataforma académica e profissional para acompanhar oportunidades verificadas e
            novidades relevantes num só lugar, adaptadas ao teu perfil.
          </p>

          {/* Subtle, slightly more informative 3-column summary separated by hairline divider */}
          <div className="pt-4 border-t border-slate-200/80 dark:border-slate-700/70 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            {PLATFORM_PILLARS.map((item) => (
              <div key={item.title} className="space-y-0.5">
                <p className="text-xs font-semibold text-[#0F243B] dark:text-slate-100">
                  {item.title}
                </p>
                <p className="text-[11px] leading-snug text-[#475569] dark:text-slate-400">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onStart}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full bg-[#123D65] hover:bg-[#1B5F96] px-5 py-2 text-sm font-semibold text-white shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Começar</span>
              <Send className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onGoToLogin}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full border border-[#123D65]/35 dark:border-sky-300/40 bg-white/90 dark:bg-slate-900/80 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 px-4 py-2 text-sm font-medium text-[#123D65] dark:text-sky-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Já tenho conta · Entrar</span>
              <LogIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pb-6 pt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#475569] dark:text-slate-300">
        <span>Acompanhar. Validar. Avançar.</span>
        <span className="text-[#64748B] dark:text-slate-400">River Radar</span>
      </footer>
    </div>
  );
};
