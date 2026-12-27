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

const SHOWCASE_HIGHLIGHTS = [
  { label: 'Bolsas', image: '/images/areas/bolsas.jpg' },
  { label: 'Saúde', image: '/images/areas/saude.jpg' },
  { label: 'Tecnologia', image: '/images/areas/tecnologia.jpg' },
  { label: 'Estágios', image: '/images/areas/estagios.jpg' },
  { label: 'Empregos', image: '/images/areas/empregos.jpg' },
  { label: 'Eventos', image: '/images/areas/eventos.jpg' },
] as const;

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  heroAsset,
  onStart,
  onGoToLogin,
}) => {
  const heroBgUrl = heroAsset?.imageUrl || '/images/angola-students-welcome.jpg';

  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-hidden bg-[#FFFFFF] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      {/* Real/admin-configurable background photograph with measured readability scrim */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={heroBgUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover opacity-18 dark:opacity-14"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#FFFFFF]/92 via-[#F8FAFC]/88 to-[#EDF4FB]/96 dark:from-[#0B1120]/94 dark:via-[#0F172A]/90 dark:to-[#0B1524]/98" />
      </div>

      {/* Institutional Header */}
      <header className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-6 flex items-center justify-between gap-4">
        <RiverRadarLogo mode="full" size="md" />
        <PWAInstallButton />
      </header>

      {/* Main Content: 2-column balanced layout on desktop, clean single column on mobile */}
      <main className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <p className="text-xs font-semibold tracking-wider uppercase text-[#123D65] dark:text-sky-300">
            Angola · África · Internacional
          </p>

          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[#172B40] dark:text-white leading-[1.08] [text-wrap:balance]">
            Informação que antecipa oportunidades.
          </h1>

          <p className="text-base sm:text-lg text-[#475569] dark:text-slate-300 leading-relaxed max-w-xl">
            Uma plataforma académica e profissional. Acompanha bolsas, estágios, empregos,
            atividades, eventos e novidades relevantes num só espaço, organizado de acordo com as
            tuas áreas de formação.
          </p>

          <p className="text-sm sm:text-base font-medium italic text-[#2583C5] dark:text-sky-400">
            Acompanhar. Validar. Avançar.
          </p>

          <div className="pt-2 flex flex-col gap-3 max-w-md">
            <button
              type="button"
              onClick={onStart}
              className="min-h-[52px] w-full inline-flex items-center justify-center gap-3 rounded-full bg-gradient-to-r from-[#123D65] via-[#1B5F96] to-[#2583C5] hover:brightness-105 px-7 py-3.5 text-base font-semibold text-white shadow-md shadow-[#123D65]/20 transition-all cursor-pointer"
            >
              <span>Começar</span>
              <Send className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onGoToLogin}
              className="min-h-[48px] w-full inline-flex items-center justify-center gap-2.5 rounded-full border border-[#123D65]/50 dark:border-sky-400/40 bg-white/80 dark:bg-slate-900/70 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 px-6 py-3 text-sm font-semibold text-[#123D65] dark:text-sky-200 transition-colors cursor-pointer"
            >
              <span>Já tenho conta · Iniciar Sessão</span>
              <LogIn className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Strictly Non-Interactive Visual Showcase of Platform Areas & Features */}
        <div
          aria-hidden="true"
          className="lg:col-span-6 pointer-events-none select-none space-y-5"
        >
          <div className="relative overflow-hidden rounded-3xl aspect-[16/10] bg-[#123D65]">
            <img
              src={heroBgUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1524]/85 via-[#0B1524]/25 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5 text-white space-y-1">
              <p className="text-xs font-medium text-sky-300">
                Personalização · Alertas · Notícias · Comunidade
              </p>
              <p className="font-display text-lg font-bold leading-snug">
                Oportunidades filtradas pelas tuas áreas e especialidades
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-3 gap-2.5">
            {SHOWCASE_HIGHLIGHTS.map((item) => (
              <div
                key={item.label}
                className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-200 dark:bg-slate-800"
              >
                <img
                  src={item.image}
                  alt=""
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                <span className="absolute inset-x-2 bottom-2 text-xs font-semibold text-white">
                  {item.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pb-6 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400">
        <span>River Radar · Informação que antecipa oportunidades</span>
        <span>Angola · África · Internacional</span>
      </footer>
    </div>
  );
};
