import React, { useMemo, useState } from 'react';
import { Globe, MapPin, Navigation } from 'lucide-react';
import { cleanOpportunityTitle } from '../shared/sanitize.ts';
import type { Opportunity } from '../types/riverRadar.ts';
import { formatDatePt } from './OpportunityCard.tsx';

interface InteractiveMapViewProps {
  opportunities: Opportunity[];
  onSelectOpportunity: (opp: Opportunity) => void;
}

interface HubNode {
  id: string;
  label: string;
  region: 'Angola' | 'Global';
  x: number;
  y: number;
  matchKeywords: string[];
}

const ANGOLA_HUBS: HubNode[] = [
  { id: 'cabinda', label: 'Cabinda', region: 'Angola', x: 24, y: 12, matchKeywords: ['cabinda'] },
  { id: 'luanda', label: 'Luanda', region: 'Angola', x: 29, y: 31, matchKeywords: ['luanda'] },
  { id: 'benguela', label: 'Benguela & Lobito', region: 'Angola', x: 30, y: 55, matchKeywords: ['benguela', 'lobito'] },
  { id: 'huambo', label: 'Huambo', region: 'Angola', x: 46, y: 56, matchKeywords: ['huambo'] },
  { id: 'huila', label: 'Lubango · Huíla', region: 'Angola', x: 33, y: 74, matchKeywords: ['lubango', 'huíla', 'huila'] },
];

const GLOBAL_HUBS: HubNode[] = [
  { id: 'luanda-g', label: 'Angola (Hub Nacional)', region: 'Global', x: 47, y: 58, matchKeywords: ['angola', 'luanda', 'benguela', 'huambo', 'lubango', 'cabinda'] },
  { id: 'africa-east-west', label: 'África (Hubs Regionais)', region: 'Global', x: 58, y: 52, matchKeywords: ['áfrica', 'africa', 'nairobi', 'quénia', 'alx', 'nigeria', 'uganda', 'ghana', 'kigali', 'ruanda'] },
  { id: 'capetown', label: 'África Austral · África do Sul', region: 'Global', x: 50, y: 79, matchKeywords: ['cidade do cabo', 'áfrica do sul', 'south africa', 'johannesburg', 'southern africa'] },
  { id: 'europe', label: 'Europa & Internacional', region: 'Global', x: 42, y: 24, matchKeywords: ['lisboa', 'berlim', 'portugal', 'alemanha', 'erasmus', 'europe', 'europa', 'vienna', 'austria', 'italy', 'uk', 'united kingdom', 'internacional', 'online', 'worldwide', 'remoto'] },
];

export const InteractiveMapView: React.FC<InteractiveMapViewProps> = ({
  opportunities,
  onSelectOpportunity,
}) => {
  const [mapMode, setMapMode] = useState<'Angola' | 'Global'>('Angola');
  const [selectedHubId, setSelectedHubId] = useState<string>('luanda');

  const hubs = mapMode === 'Angola' ? ANGOLA_HUBS : GLOBAL_HUBS;

  const hubOpportunities = useMemo(() => {
    const map = new Map<string, Opportunity[]>();
    for (const hub of hubs) {
      const matched = opportunities.filter((opp) => {
        const hay = `${opp.location} ${opp.institution} ${opp.title}`.toLowerCase();
        return hub.matchKeywords.some((kw) => hay.includes(kw));
      });
      map.set(hub.id, matched);
    }
    return map;
  }, [hubs, opportunities]);

  const activeHub = hubs.find((h) => h.id === selectedHubId) ?? hubs[0];
  const activeOpps = hubOpportunities.get(activeHub.id) ?? [];

  const handleModeChange = (mode: 'Angola' | 'Global') => {
    setMapMode(mode);
    setSelectedHubId(mode === 'Angola' ? 'luanda' : 'luanda-g');
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Mapa Geográfico de Oportunidades
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Explore oportunidades por província em Angola, polos africanos e destinos internacionais.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 dark:border dark:border-slate-800 p-1 self-start">
          <button
            type="button"
            onClick={() => handleModeChange('Angola')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mapMode === 'Angola'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Navigation className="h-3.5 w-3.5 text-[#0066FF] dark:text-[#38BDF8]" />
            <span>Angola (Prioridade)</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('Global')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mapMode === 'Global'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-[#0066FF] dark:text-[#38BDF8]" />
            <span>África & Internacional</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 relative min-h-[420px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-sky-50/60 via-white to-blue-50/40 dark:from-slate-900 dark:via-[#0B1120] dark:to-slate-900 overflow-hidden p-5">
          {/* Stylized minimalist cartographic contour */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
            className="absolute inset-0 h-full w-full pointer-events-none opacity-80 dark:opacity-35"
          >
            <defs>
              <pattern id="radarGrid" width="10" height="10" patternUnits="userSpaceOnUse">
                <path
                  d="M 10 0 L 0 0 0 10"
                  fill="none"
                  stroke="#94A3B8"
                  strokeOpacity="0.28"
                  strokeWidth="0.3"
                />
              </pattern>
            </defs>
            <rect width="100" height="100" fill="url(#radarGrid)" />

            {mapMode === 'Angola' ? (
              <g>
                <path
                  d="M 22 9 L 26 9 L 26 16 L 22 17 Z"
                  fill="#0EA5E9"
                  fillOpacity="0.16"
                  stroke="#38BDF8"
                  strokeWidth="0.6"
                />
                <path
                  d="M 27 21 L 46 21 L 58 24 L 74 23 L 78 36 L 74 52 L 66 56 L 67 74 L 78 86 L 52 86 L 34 84 L 24 76 L 27 56 L 27 32 Z"
                  fill="#0066FF"
                  fillOpacity="0.1"
                  stroke="#60A5FA"
                  strokeWidth="0.7"
                />
                <circle cx="29" cy="31" r="18" fill="none" stroke="#38BDF8" strokeOpacity="0.45" strokeDasharray="1.5 1.5" strokeWidth="0.4" />
                <circle cx="29" cy="31" r="34" fill="none" stroke="#60A5FA" strokeOpacity="0.35" strokeDasharray="1.5 1.5" strokeWidth="0.4" />
              </g>
            ) : (
              <g>
                <path
                  d="M 34 15 L 55 12 L 62 24 L 46 29 L 36 27 Z"
                  fill="#0066FF"
                  fillOpacity="0.1"
                  stroke="#60A5FA"
                  strokeWidth="0.6"
                />
                <path
                  d="M 32 35 L 56 34 L 68 46 L 64 66 L 52 84 L 44 82 L 42 56 L 28 48 Z"
                  fill="#0EA5E9"
                  fillOpacity="0.14"
                  stroke="#38BDF8"
                  strokeWidth="0.7"
                />
              </g>
            )}
          </svg>

          <div className="relative z-10 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {mapMode === 'Angola' ? 'Cobertura Nacional · Angola' : 'Corredor África & Europa'}
            </span>
            <span className="tabular-nums">
              {hubs.length} polos monitorizados
            </span>
          </div>

          {hubs.map((hub) => {
            const count = hubOpportunities.get(hub.id)?.length ?? 0;
            const isSelected = hub.id === activeHub.id;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => setSelectedHubId(hub.id)}
                style={{ left: `${hub.x}%`, top: `${hub.y}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-sm ${
                  isSelected
                    ? 'bg-[#0066FF] text-white scale-105 shadow-blue-500/25 ring-4 ring-blue-100 dark:ring-blue-900/60'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-sky-500 hover:text-[#0066FF] dark:hover:text-[#38BDF8]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{hub.label}</span>
                <span
                  className={`tabular-nums text-[11px] font-mono ${
                    isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-100 dark:border-slate-800 px-6 py-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-[#0066FF] dark:text-[#38BDF8]">Polo selecionado</p>
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {activeHub.label}
              </h3>
            </div>
            <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {activeOpps.length} {activeOpps.length === 1 ? 'registo' : 'registos'}
            </span>
          </div>

          <div className="flex-1 divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[380px]">
            {activeOpps.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Ainda sem oportunidades ativas nesta localização
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Selecione outro polo no mapa ou explore oportunidades online disponíveis em todo o país.
                </p>
              </div>
            ) : (
              activeOpps.map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  onClick={() => onSelectOpportunity(opp)}
                  className="w-full text-left px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-[#0066FF] dark:text-[#38BDF8]">{opp.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{opp.modality}</span>
                  </div>
                  <p className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {cleanOpportunityTitle(opp.title) || opp.title}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate max-w-[200px]">{opp.institution}</span>
                    <span className="tabular-nums font-mono">
                      {formatDatePt(opp.deadline)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
