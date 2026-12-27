import React from 'react';

interface RiverRadarPlaceholderProps {
  label?: string;
  subtitle?: string;
  aspect?: 'hero' | 'card';
}

export const RiverRadarPlaceholder: React.FC<RiverRadarPlaceholderProps> = ({
  label = 'River Radar',
  subtitle = 'Espaço reservado para imagem oficial verificada',
  aspect = 'card',
}) => {
  return (
    <div
      className={`relative w-full overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-gradient-to-br from-slate-50 via-white to-sky-50/70 dark:from-slate-900 dark:via-[#0B1120] dark:to-slate-900 flex flex-col items-center justify-center text-center px-6 ${
        aspect === 'hero' ? 'h-full min-h-[280px] rounded-2xl py-10' : 'aspect-[16/9] py-6'
      }`}
    >
      <svg
        aria-hidden="true"
        className="w-12 h-12 text-[#0066FF] dark:text-[#38BDF8]"
        viewBox="0 0 64 64"
        fill="none"
      >
        <circle cx="32" cy="32" r="24" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
        <circle cx="32" cy="32" r="15" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
        <circle cx="32" cy="32" r="6" stroke="currentColor" strokeWidth="2" />
        <path d="M32 32L49 15" stroke="#0EA5E9" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="32" cy="32" r="3" fill="currentColor" />
      </svg>
      <p className="mt-3 font-display text-sm font-semibold text-slate-800 dark:text-slate-100 max-w-xs line-clamp-1">
        {label}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">{subtitle}</p>
    </div>
  );
};
