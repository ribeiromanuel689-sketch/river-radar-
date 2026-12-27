import { useEffect, useRef } from 'react';
import type { AppView } from '../types/riverRadar.ts';

export interface RiverRadarHistoryState {
  rrApp: true;
  rrDepth: number;
  rrView?: AppView;
  rrAuthStep?: 'welcome' | 'auth';
  rrAuthMode?: 'register' | 'login';
  rrHubTab?: 'encontro' | 'disponibilizar';
  rrPanelId?: number;
  rrPanelKey?: string;
}

interface BackHandlerEntry {
  id: number;
  key: string;
  onBack: () => void;
  closedByPop: boolean;
  consumedByNav: boolean;
}

type RootPopHandler = (state: RiverRadarHistoryState | null) => void;
type FallbackBackHandler = () => boolean;

let nextPanelId = 1;
let ignorePopCount = 0;
let installed = false;
const panelStack: BackHandlerEntry[] = [];
let rootPopHandler: RootPopHandler | null = null;
let fallbackBackHandler: FallbackBackHandler | null = null;

function isRiverState(raw: unknown): raw is RiverRadarHistoryState {
  return Boolean(raw && typeof raw === 'object' && (raw as { rrApp?: unknown }).rrApp === true);
}

function getCurrentState(): RiverRadarHistoryState | null {
  if (typeof window === 'undefined') return null;
  const raw = window.history.state;
  return isRiverState(raw) ? raw : null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"]')) return true;
  return false;
}

function onPopState(event: PopStateEvent) {
  if (ignorePopCount > 0) {
    ignorePopCount -= 1;
    return;
  }

  const top = panelStack.pop();
  if (top && !top.consumedByNav) {
    top.closedByPop = true;
    top.onBack();
    return;
  }

  if (rootPopHandler) {
    rootPopHandler(isRiverState(event.state) ? event.state : null);
  }
}

export function triggerAppBack(): boolean {
  if (typeof window === 'undefined') return false;

  const state = getCurrentState();
  const top = panelStack[panelStack.length - 1];

  if (top && !top.consumedByNav) {
    if (state?.rrPanelId === top.id && state.rrDepth > 0) {
      window.history.back();
      return true;
    }
    panelStack.pop();
    top.closedByPop = true;
    top.onBack();
    return true;
  }

  if (state && state.rrDepth > 0) {
    window.history.back();
    return true;
  }

  if (fallbackBackHandler) {
    return fallbackBackHandler();
  }

  return false;
}

function onKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented) return;

  // Escape always steps back / closes the topmost open panel
  if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const handled = triggerAppBack();
    if (handled) {
      event.preventDefault();
    }
    return;
  }

  // Alt + ArrowLeft (desktop Back shortcut)
  if (event.key === 'ArrowLeft' && event.altKey && !event.ctrlKey && !event.metaKey) {
    const handled = triggerAppBack();
    if (handled) {
      event.preventDefault();
    }
    return;
  }

  // Backspace outside editable inputs steps back like Android/desktop Back
  if (
    event.key === 'Backspace' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    !isEditableTarget(event.target)
  ) {
    const handled = triggerAppBack();
    if (handled) {
      event.preventDefault();
    }
  }
}

export function ensureBackNavigationInstalled() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', onPopState);
  window.addEventListener('keydown', onKeyDown);
}

export function registerRootNavigationHandlers(
  onPop: RootPopHandler,
  onFallback: FallbackBackHandler,
): () => void {
  ensureBackNavigationInstalled();
  rootPopHandler = onPop;
  fallbackBackHandler = onFallback;
  return () => {
    if (rootPopHandler === onPop) rootPopHandler = null;
    if (fallbackBackHandler === onFallback) fallbackBackHandler = null;
  };
}

export function getCurrentHistoryDepth(): number {
  return getCurrentState()?.rrDepth ?? 0;
}

export function hasActivePanelHandler(): boolean {
  return panelStack.some((entry) => !entry.consumedByNav);
}

export function consumeActivePanelsForNav(): boolean {
  let consumedAny = false;
  while (panelStack.length > 0) {
    const entry = panelStack.pop()!;
    entry.consumedByNav = true;
    consumedAny = true;
  }
  return consumedAny;
}

export function pushViewHistory(
  snapshot: Omit<RiverRadarHistoryState, 'rrApp' | 'rrDepth' | 'rrPanelId' | 'rrPanelKey'>,
  mode: 'push' | 'replace' = 'push',
) {
  if (typeof window === 'undefined') return;
  ensureBackNavigationInstalled();

  const current = getCurrentState();
  const baseDepth = current?.rrDepth ?? 0;
  const shouldReplace =
    mode === 'replace' ||
    !current ||
    (current.rrView === snapshot.rrView &&
      current.rrAuthStep === snapshot.rrAuthStep &&
      current.rrHubTab === snapshot.rrHubTab &&
      !current.rrPanelId);

  const nextState: RiverRadarHistoryState = {
    rrApp: true,
    rrDepth: shouldReplace ? baseDepth : baseDepth + 1,
    ...snapshot,
  };

  try {
    if (shouldReplace) {
      window.history.replaceState(nextState, '', window.location.pathname + window.location.search);
    } else {
      window.history.pushState(nextState, '', window.location.pathname + window.location.search);
    }
  } catch {
    // Ignore restricted sandbox history errors
  }
}

/**
 * Registers a LIFO back-navigation entry whenever `active` is true.
 * Works with mobile hardware Back, edge swipe, browser Back, Escape, Alt+Left, and Backspace.
 */
export function useBackHandler(active: boolean, onBack: () => void, key: string) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    ensureBackNavigationInstalled();

    const id = nextPanelId++;
    const entry: BackHandlerEntry = {
      id,
      key,
      onBack: () => onBackRef.current(),
      closedByPop: false,
      consumedByNav: false,
    };

    const current = getCurrentState();
    const nextState: RiverRadarHistoryState = {
      rrApp: true,
      rrDepth: (current?.rrDepth ?? 0) + 1,
      rrView: current?.rrView,
      rrAuthStep: current?.rrAuthStep,
      rrAuthMode: current?.rrAuthMode,
      rrHubTab: current?.rrHubTab,
      rrPanelId: id,
      rrPanelKey: key,
    };

    panelStack.push(entry);
    try {
      window.history.pushState(nextState, '', window.location.pathname + window.location.search);
    } catch {
      // Ignore restricted sandbox history errors
    }

    return () => {
      const idx = panelStack.indexOf(entry);
      if (idx !== -1) {
        panelStack.splice(idx, 1);
      }
      // Only pop browser history if closed via UI button while this exact entry is on top.
      if (!entry.closedByPop && !entry.consumedByNav) {
        const latest = getCurrentState();
        if (latest?.rrPanelId === id && latest.rrDepth > 0) {
          ignorePopCount += 1;
          try {
            window.history.back();
          } catch {
            ignorePopCount = Math.max(0, ignorePopCount - 1);
          }
        }
      }
    };
  }, [active, key]);
}
