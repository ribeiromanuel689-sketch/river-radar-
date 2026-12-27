import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'default' | 'subtle';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'default' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'default'
            ? 'min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 px-4 py-2.5 text-sm font-medium text-[#0066FF] dark:text-[#38BDF8] border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
            : 'min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className="h-4 w-4" />
        <span>Instalar Aplicação</span>
      </button>
    );
  }

  if (isIOS || variant === 'subtle') {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
          <span>{isIOS ? 'Instalar no iPhone' : 'Instalar App (PWA)'}</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/65 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0B1120] p-6 shadow-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    Instalar River Radar no dispositivo
                  </h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Aceda rapidamente a oportunidades verificadas diretamente a partir do ecrã inicial.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Fechar janela de instalação"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                <p>
                  <strong className="font-semibold text-slate-900 dark:text-white">No iPhone / iPad (Safari):</strong>{' '}
                  Toque no ícone <strong>Partilhar</strong> na barra inferior e selecione{' '}
                  <strong>Adicionar ao ecrã principal</strong>.
                </p>
                <p>
                  <strong className="font-semibold text-slate-900 dark:text-white">No Android / Computador (Chrome ou Edge):</strong>{' '}
                  Abra o menu do navegador e selecione <strong>Instalar aplicação</strong> ou toque no ícone de instalação na barra de endereço.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-6 w-full rounded-xl bg-[#0066FF] py-2.5 px-4 text-sm font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
