import React from 'react';

export const RIVER_RADAR_FULL_LOGO_SRC = '/assets/aistudio/IMG_20261227_123740_45f5978b.jpg';
export const RIVER_RADAR_SYMBOL_SRC = '/assets/aistudio/IMG_20261227_123803_6a672157.jpg';

interface RiverRadarLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'hero';
  variant?: 'default' | 'light';
  mode?: 'full' | 'symbol' | 'symbol-with-title';
  showTagline?: boolean;
  className?: string;
}

export const RiverRadarLogo: React.FC<RiverRadarLogoProps> = ({
  size = 'md',
  variant = 'default',
  mode = 'symbol-with-title',
  showTagline = false,
  className = '',
}) => {
  const isLight = variant === 'light';

  if (mode === 'full') {
    const heightClass =
      size === 'hero'
        ? 'h-14 sm:h-16'
        : size === 'lg'
          ? 'h-12'
          : size === 'sm'
            ? 'h-8'
            : 'h-10';

    return (
      <span
        className={`inline-flex items-center rounded-xl bg-white px-2.5 py-1.5 shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-700/80 select-none ${className}`}
      >
        <img
          src={RIVER_RADAR_FULL_LOGO_SRC}
          alt="River Radar — Angola · África · Internacional"
          className={`${heightClass} w-auto object-contain`}
        />
      </span>
    );
  }

  const symbolBox =
    size === 'hero'
      ? 'h-14 w-14 rounded-2xl p-1.5'
      : size === 'lg'
        ? 'h-11 w-11 rounded-xl p-1'
        : size === 'sm'
          ? 'h-8 w-8 rounded-lg p-1'
          : 'h-9 w-9 rounded-xl p-1';

  if (mode === 'symbol') {
    return (
      <span
        className={`inline-flex items-center justify-center bg-white shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-700/80 overflow-hidden select-none ${symbolBox} ${className}`}
      >
        <img
          src={RIVER_RADAR_SYMBOL_SRC}
          alt="River Radar"
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  const titleClass =
    size === 'hero'
      ? 'text-2xl sm:text-3xl font-extrabold tracking-tight'
      : size === 'lg'
        ? 'text-xl font-extrabold tracking-tight'
        : size === 'sm'
          ? 'text-[15px] font-bold tracking-tight'
          : 'text-lg font-extrabold tracking-tight';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span
        className={`${symbolBox} shrink-0 flex items-center justify-center bg-white shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-700/80 overflow-hidden`}
      >
        <img
          src={RIVER_RADAR_SYMBOL_SRC}
          alt="Símbolo River Radar"
          className="h-full w-full object-contain"
        />
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={`font-display ${titleClass} ${
            isLight ? 'text-white' : 'text-[#172B40] dark:text-white'
          }`}
        >
          River Radar
        </span>
        {showTagline && (
          <span
            className={`mt-1 text-[11px] font-medium tracking-wide ${
              isLight ? 'text-sky-100/90' : 'text-[#64748B] dark:text-slate-400'
            }`}
          >
            Angola · África · Internacional
          </span>
        )}
      </span>
    </span>
  );
};
