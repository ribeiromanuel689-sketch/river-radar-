import React from 'react';
import {
  Bell,
  Bookmark,
  Compass,
  Globe,
  HelpCircle,
  Home,
  Lock,
  LogOut,
  MessageCircle,
  Moon,
  Newspaper,
  Settings,
  Share2,
  Shield,
  Sun,
  User,
  X,
} from 'lucide-react';
import type { AppView } from '../types/riverRadar.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RiverRadarLogo } from './RiverRadarLogo.tsx';

interface LeftNavigationDrawerProps {
  open: boolean;
  activeView: AppView;
  isAdmin: boolean;
  isAuthenticated: boolean;
  unreadNotifications: number;
  unreadChat?: number;
  isDarkTheme: boolean;
  onToggleQuickTheme: () => void;
  onSignOut: () => void;
  onClose: () => void;
  onSelectView: (view: AppView) => void;
}

export const LeftNavigationDrawer: React.FC<LeftNavigationDrawerProps> = ({
  open,
  activeView,
  isAdmin,
  isAuthenticated,
  unreadNotifications,
  unreadChat = 0,
  isDarkTheme,
  onToggleQuickTheme,
  onSignOut,
  onClose,
  onSelectView,
}) => {
  if (!open) return null;

  const isProfileSection =
    activeView === 'profile' ||
    activeView === 'profile-photo-bio' ||
    activeView === 'profile-personal' ||
    activeView === 'profile-primary-area' ||
    activeView === 'profile-areas-specialties' ||
    activeView === 'profile-opportunity-types' ||
    activeView === 'profile-education' ||
    activeView === 'profile-experience' ||
    activeView === 'profile-skills' ||
    activeView === 'profile-qualifications' ||
    activeView === 'profile-preferences';

  const navGroups: Array<{
    title: string;
    items: Array<{
      id: AppView;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: number;
      isActive?: boolean;
    }>;
  }> = [
    {
      title: 'Explorar',
      items: [
        { id: 'home', label: 'Oportunidades', icon: Home },
        { id: 'important-info', label: 'News', icon: Newspaper },
        {
          id: 'hub',
          label: 'Hub',
          icon: MessageCircle,
          badge: unreadChat > 0 ? unreadChat : undefined,
          isActive: activeView === 'hub' || activeView === 'chat' || activeView === 'disponibilizar',
        },
        { id: 'explore', label: 'Explorar todas', icon: Compass },
        { id: 'map', label: 'Mapa', icon: Globe },
        { id: 'saved', label: 'Guardadas', icon: Bookmark },
        {
          id: 'notifications',
          label: 'Notificações',
          icon: Bell,
          badge: unreadNotifications > 0 ? unreadNotifications : undefined,
        },
      ],
    },
    {
      title: 'Conta',
      items: [
        { id: 'profile', label: 'Meu Perfil', icon: User, isActive: isProfileSection },
        { id: 'settings', label: 'Definições e Privacidade', icon: Settings },
        { id: 'help', label: 'Ajuda', icon: HelpCircle },
        ...(isAdmin
          ? [{ id: 'admin' as AppView, label: 'Administração', icon: Shield }]
          : []),
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex bg-slate-900/45 dark:bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        aria-label="Menu lateral de navegação"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-80 max-w-[85vw] flex-col bg-white dark:bg-[#0B1120] border-r border-[#E2E8F0] dark:border-slate-800 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-5 py-4">
          <RiverRadarLogo size="md" mode="symbol-with-title" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {navGroups.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-3 text-xs font-medium text-[#64748B] dark:text-slate-500">
                {group.title}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = item.isActive ?? activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      onClose();
                    }}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2583C5]/10 dark:bg-sky-950/60 text-[#123D65] dark:text-[#38BDF8]'
                        : 'text-[#172B40] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-900 hover:text-[#123D65] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-[#123D65] dark:bg-[#2583C5] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          <div className="px-3">
            <PWAInstallButton variant="subtle" />
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleQuickTheme}
            className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900 px-3 py-2 text-xs font-medium text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {isDarkTheme ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span>Claro</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[#123D65]" />
                <span>Escuro</span>
              </>
            )}
          </button>

          {isAuthenticated && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSignOut();
              }}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-200/80 dark:border-red-900/50 bg-red-50/60 dark:bg-red-950/30 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Terminar sessão</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
};
