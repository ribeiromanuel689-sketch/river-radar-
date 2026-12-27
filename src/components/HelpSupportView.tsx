import React from 'react';
import {
  BellRing,
  CheckCircle2,
  Globe,
  HelpCircle,
  Languages,
  Lock,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import type { AppView } from '../types/riverRadar.ts';

interface HelpSupportViewProps {
  onNavigate: (view: AppView) => void;
}

export const HelpSupportView: React.FC<HelpSupportViewProps> = ({ onNavigate }) => {
  const faqs = [
    {
      icon: CheckCircle2,
      title: 'Como o River Radar verifica a credibilidade das oportunidades?',
      answer:
        'Cada publicação recolhida passa por validação de domínio oficial (HTTPS), deteção de duplicados, análise de sinais suspeitos (encurtadores desconhecidos, pedidos de pagamento ou promessas irreais) e estado de validade por prazo.',
    },
    {
      icon: Languages,
      title: 'Como funciona a tradução de informações estrangeiras?',
      answer:
        'Publicações recolhidas em inglês, francês ou espanhol apresentam o botão "Traduzir para Português" diretamente no cartão e na gaveta de detalhes. A tradução é gerada no servidor mantendo datas, nomes institucionais e valores originais intactos, com opção de alternar para o texto original a qualquer momento.',
    },
    {
      icon: BellRing,
      title: 'Como receber alertas mesmo com a aplicação fechada?',
      answer:
        'Aceda a Ajustes e tema e clique em "Ativar notificações no dispositivo". Pode escolher separadamente receber alertas de novas oportunidades, informações importantes e avisos de prazos de inscrição.',
    },
    {
      icon: ShieldAlert,
      title: 'O que fazer ao encontrar uma publicação suspeita ou expirada?',
      answer:
        'Abra o menu de três pontos (⋮) no cartão da publicação e escolha "Denunciar". A equipa administrativa analisa todas as denúncias e pode remover ou sinalizar imediatamente a publicação.',
    },
    {
      icon: Lock,
      title: 'Os meus certificados e documentos enviados são privados?',
      answer:
        'Sim. Todos os documentos enviados no seu Cofre Privado são validados por assinatura de ficheiro, armazenados fora da pasta pública e acessíveis exclusivamente pela sua sessão autenticada.',
    },
  ];

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#38BDF8]">
            <HelpCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Ajuda e Suporte
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Orientações de utilização, transparência de verificação e apoio técnico aos estudantes.
            </p>
          </div>
        </div>

        <div className="pt-2 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="min-h-[42px] rounded-xl bg-[#0066FF] hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Configurar notificações push
          </button>
          <button
            type="button"
            onClick={() => onNavigate('privacy')}
            className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Gerir fontes ocultadas e privacidade
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {faqs.map((item) => {
          const Icon = item.icon;
          return (
            <article
              key={item.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex items-start gap-4"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800 text-[#0066FF] dark:text-[#38BDF8]">
                <Icon className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {item.answer}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
            <span>Equipa Técnica River Radar — Angola</span>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Para parcerias académicas, correção de fontes oficiais ou suporte de conta, contacte a administração.
          </p>
        </div>
        <a
          href="mailto:ribeiromanuel689@gmail.com?subject=Suporte%20River%20Radar"
          className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          <Mail className="h-4 w-4 text-[#0066FF] dark:text-[#38BDF8]" />
          <span>ribeiromanuel689@gmail.com</span>
        </a>
      </div>
    </section>
  );
};
