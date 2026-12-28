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

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onStart,
  onGoToLogin,
}) => {
  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-hidden bg-[#FFFFFF] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      {/* Partially visible full-screen background photograph with measured readability scrim */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={WELCOME_BG_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-[center_22%] opacity-35 dark:opacity-28 scale-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#FFFFFF]/80 via-[#FFFFFF]/68 to-[#F8FAFC]/94 dark:from-[#0B1120]/78 dark:via-[#0B1120]/66 dark:to-[#0B1120]/95" />
      </div>

      {/* Institutional Header */}
      <header className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <RiverRadarLogo mode="full" size="md" />
        <PWAInstallButton />
      </header>

      {/* Open, uncluttered main welcome area */}
      <main className="relative z-10 mx-auto w-full max-w-2xl px-6 sm:px-8 py-12 flex flex-col items-center text-center gap-5">
        <p className="text-xs font-semibold tracking-wider text-[#123D65] dark:text-sky-300">
          Angola · África · Internacional
        </p>

        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#172B40] dark:text-white leading-[1.1] [text-wrap:balance]">
          Informação que antecipa oportunidades.
        </h1>

        <p className="text-sm sm:text-base text-[#334155] dark:text-slate-300 leading-relaxed max-w-md [text-wrap:balance]">
          Bolsas, estágios, empregos, eventos e novidades organizados de acordo com as tuas áreas de
          formação.
        </p>

        <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full max-w-[280px] sm:max-w-none">
          <button
            type="button"
            onClick={onStart}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#123D65] via-[#1B5F96] to-[#2583C5] hover:brightness-105 px-6 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#123D65]/20 transition-all whitespace-nowrap cursor-pointer"
          >
            <span>Começar</span>
            <Send className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onGoToLogin}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-[#123D65]/40 dark:border-sky-400/40 bg-white/80 dark:bg-slate-900/70 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 backdrop-blur-sm px-5 py-2.5 text-sm font-medium text-[#123D65] dark:text-sky-200 transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Já tenho conta · Entrar</span>
            <LogIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pb-6 pt-3 flex items-center justify-center text-xs font-medium text-[#475569] dark:text-slate-400">
        <span>Acompanhar. Validar. Avançar.</span>
      </footer>
    </div>
  );
};
