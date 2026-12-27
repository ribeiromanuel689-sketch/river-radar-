import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Calendar,
  ExternalLink,
  HelpCircle,
  Loader2,
  MessageCircle,
  Radio,
  Send,
  Share2,
  Shield,
  Users,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { authFetch, getActiveAuthToken } from '../lib/firebase.ts';
import { isSafeHttpUrl } from '../shared/sanitize.ts';
import type {
  LiveSessionItem,
  LiveSessionMessageItem,
  Opportunity,
  UserProfile,
} from '../types/riverRadar.ts';
import { ConversaView } from './ConversaView.tsx';
import { DisponibilizarView } from './DisponibilizarView.tsx';

type HubSection = 'encontro' | 'disponibilizar';

interface HubViewProps {
  profile: UserProfile | null;
  opportunities: Opportunity[];
  initialTab?: HubSection;
  initialLiveSessionId?: number | null;
  initialShareData?: { title?: string; text?: string; url?: string } | null;
  onClearInitialShare?: () => void;
  onUnreadCountChange?: (unread: number) => void;
  onOpenOpportunity?: (opportunityId: number) => void;
  onOpenAdmin?: () => void;
}

const QUICK_REACTIONS = ['👏', '💡', '🔥', '👍'] as const;

function parseEmbedUrl(rawUrl: string | null | undefined): {
  type: 'iframe' | 'video' | 'audio' | 'external' | 'none';
  src: string | null;
} {
  if (!rawUrl) return { type: 'none', src: null };
  const safe = isSafeHttpUrl(rawUrl.trim());
  if (!safe) return { type: 'none', src: null };

  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();

    if (host.includes('youtube.com')) {
      const videoId = parsed.searchParams.get('v');
      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        return { type: 'iframe', src: `https://www.youtube.com/embed/${videoId}` };
      }
      const liveMatch = parsed.pathname.match(/\/(?:live|embed|shorts)\/([a-zA-Z0-9_-]{6,20})/);
      if (liveMatch) {
        return { type: 'iframe', src: `https://www.youtube.com/embed/${liveMatch[1]}` };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return { type: 'iframe', src: `https://www.youtube.com/embed/${id}` };
      }
    }

    if (host.includes('vimeo.com')) {
      const idMatch = parsed.pathname.match(/\/(\d{6,14})/);
      if (idMatch) {
        return { type: 'iframe', src: `https://player.vimeo.com/video/${idMatch[1]}` };
      }
    }

    if (/\.(mp4|webm|ogg|m3u8)(?:$|\?)/i.test(parsed.pathname)) {
      return { type: 'video', src: safe };
    }

    if (/\.(mp3|wav|aac|m4a)(?:$|\?)/i.test(parsed.pathname)) {
      return { type: 'audio', src: safe };
    }

    return { type: 'external', src: safe };
  } catch {
    return { type: 'none', src: null };
  }
}

export const HubView: React.FC<HubViewProps> = ({
  profile,
  opportunities,
  initialTab = 'encontro',
  initialLiveSessionId = null,
  initialShareData,
  onClearInitialShare,
  onUnreadCountChange,
  onOpenOpportunity,
  onOpenAdmin,
}) => {
  const [section, setSection] = useState<HubSection>(
    initialShareData?.url || initialShareData?.title ? 'disponibilizar' : initialTab,
  );
  const [showMessages, setShowMessages] = useState(false);

  const [sessions, setSessions] = useState<LiveSessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(initialLiveSessionId);
  const [remindingId, setRemindingId] = useState<number | null>(null);

  useBackHandler(
    section === 'disponibilizar' && initialTab !== 'disponibilizar' && !initialShareData?.url && !initialShareData?.title,
    () => setSection('encontro'),
    'hub-disponibilizar',
  );
  useBackHandler(
    section === 'encontro' && showMessages && activeSessionId === null,
    () => setShowMessages(false),
    'hub-messages',
  );
  useBackHandler(
    activeSessionId !== null,
    () => setActiveSessionId(null),
    'hub-live-room',
  );

  // Live room state
  const [roomMessages, setRoomMessages] = useState<LiveSessionMessageItem[]>([]);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [isQuestion, setIsQuestion] = useState(false);
  const [sendingComment, setSendingComment] = useState(false);
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialShareData?.url || initialShareData?.title) {
      setSection('disponibilizar');
    }
  }, [initialShareData]);

  useEffect(() => {
    if (initialLiveSessionId) {
      setSection('encontro');
      setActiveSessionId(initialLiveSessionId);
    }
  }, [initialLiveSessionId]);

  const loadSessions = useCallback(async () => {
    try {
      const res = await authFetch('/api/live-sessions');
      if (res.ok) {
        const data = await res.json();
        setSessions((data.sessions ?? []) as LiveSessionItem[]);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadRoomMessages = useCallback(async (sessionId: number) => {
    setLoadingRoom(true);
    setRoomError(null);
    try {
      const res = await authFetch(`/api/live-sessions/${sessionId}/messages`);
      if (res.ok) {
        const data = await res.json();
        setRoomMessages((data.messages ?? []) as LiveSessionMessageItem[]);
      } else {
        setRoomError('Não foi possível carregar as mensagens da sala.');
      }
    } catch {
      setRoomError('Falha de ligação à sala em direto.');
    } finally {
      setLoadingRoom(false);
    }
  }, []);

  // Join WebSocket room for real-time comments, reactions & viewer count
  useEffect(() => {
    if (!activeSessionId || !profile) return;
    let closed = false;

    void loadRoomMessages(activeSessionId);

    const connectLiveWs = async () => {
      if (closed) return;
      try {
        const token = await getActiveAuthToken(false);
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const qs = token ? `?token=${encodeURIComponent(token)}` : '';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat${qs}`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'live:join', sessionId: activeSessionId }));
        };

        ws.onmessage = (evt) => {
          try {
            const payload = JSON.parse(String(evt.data));
            if (payload.sessionId !== activeSessionId && payload.message?.sessionId !== activeSessionId) {
              return;
            }
            if (payload.type === 'live:message' && payload.message) {
              const incoming = payload.message as LiveSessionMessageItem;
              setRoomMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
              );
            } else if (payload.type === 'live:viewers' && typeof payload.viewerCount === 'number') {
              setViewerCount(payload.viewerCount);
            } else if (payload.type === 'live:status' && payload.status) {
              setSessions((prev) =>
                prev.map((s) =>
                  s.id === activeSessionId ? { ...s, status: payload.status } : s,
                ),
              );
            }
          } catch {
            // ignore malformed
          }
        };
      } catch {
        // ignore ws fallback to HTTP
      }
    };

    void connectLiveWs();

    return () => {
      closed = true;
      if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'live:leave', sessionId: activeSessionId }));
        }
        wsRef.current.close();
        wsRef.current = null;
      }
      setViewerCount(null);
    };
  }, [activeSessionId, profile, loadRoomMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomMessages.length]);

  const handleToggleReminder = async (session: LiveSessionItem) => {
    setRemindingId(session.id);
    try {
      const res = await authFetch(`/api/live-sessions/${session.id}/remind`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        setSessions((prev) =>
          prev.map((s) =>
            s.id === session.id
              ? {
                  ...s,
                  reminderSet: Boolean(data.reminderSet),
                  reminderCount: Math.max(
                    0,
                    (s.reminderCount ?? 0) + (data.reminderSet ? 1 : -1),
                  ),
                }
              : s,
          ),
        );
      }
    } finally {
      setRemindingId(null);
    }
  };

  const postRoomMessage = async (
    text: string,
    msgType: 'comment' | 'question' | 'reaction',
    reactionEmoji?: string,
  ) => {
    if (!activeSessionId) return;
    setSendingComment(true);
    setRoomError(null);
    try {
      const res = await authFetch(`/api/live-sessions/${activeSessionId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: text,
          messageType: msgType,
          emoji: reactionEmoji ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRoomError(data.error || 'Erro ao enviar mensagem.');
        return;
      }
      if (data.message) {
        setRoomMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message],
        );
      }
      if (msgType !== 'reaction') {
        setCommentText('');
        setIsQuestion(false);
      }
    } catch {
      setRoomError('Falha ao enviar para a sala.');
    } finally {
      setSendingComment(false);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commentText.trim();
    if (!clean) return;
    await postRoomMessage(clean, isQuestion ? 'question' : 'comment');
  };

  const liveNowSessions = useMemo(
    () => sessions.filter((s) => s.status === 'live'),
    [sessions],
  );
  const scheduledSessions = useMemo(
    () => sessions.filter((s) => s.status === 'scheduled'),
    [sessions],
  );
  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  // If inside a Live Lecture Room
  if (activeSession) {
    const media = parseEmbedUrl(activeSession.streamUrl);
    return (
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveSessionId(null)}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar ao Hub</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-[#64748B] dark:text-slate-400">
            <span
              className={`font-semibold ${
                activeSession.status === 'live'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-[#2583C5]'
              }`}
            >
              {activeSession.status === 'live' ? 'Em Direto' : 'Sessão agendada'}
            </span>
            {viewerCount !== null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="h-3.5 w-3.5" />
                {viewerCount}
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172B40] dark:text-white">
            {activeSession.title}
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            {activeSession.speaker}
            {activeSession.institution ? ` · ${activeSession.institution}` : ''}
          </p>
        </div>

        {/* Media Player */}
        <div className="overflow-hidden rounded-3xl bg-slate-950 aspect-[16/9] flex items-center justify-center">
          {media.type === 'iframe' && media.src ? (
            <iframe
              src={media.src}
              title={activeSession.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full"
            />
          ) : media.type === 'video' && media.src ? (
            <video src={media.src} controls className="h-full w-full" />
          ) : media.type === 'audio' && media.src ? (
            <div className="p-8 w-full max-w-md space-y-4 text-center text-white">
              <Radio className="h-10 w-10 mx-auto text-[#38BDF8]" />
              <p className="text-sm font-medium">Transmissão de áudio em direto</p>
              <audio src={media.src} controls className="w-full" />
            </div>
          ) : media.type === 'external' && media.src ? (
            <div className="p-8 text-center text-white space-y-3">
              <Radio className="h-10 w-10 mx-auto text-[#38BDF8]" />
              <p className="text-sm max-w-sm">
                Esta transmissão abre numa plataforma externa oficial.
              </p>
              <a
                href={media.src}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-2 rounded-full bg-[#2583C5] px-5 py-2 text-xs font-semibold text-white"
              >
                <span>Abrir transmissão</span>
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          ) : (
            <div className="p-8 text-center text-slate-300 space-y-2">
              <Radio className="h-9 w-9 mx-auto text-slate-400" />
              <p className="text-sm">Transmissão de vídeo será iniciada em breve.</p>
            </div>
          )}
        </div>

        {activeSession.description && (
          <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
            {activeSession.description}
          </p>
        )}

        {/* Unified Live Room Chat */}
        <div className="rounded-3xl bg-[#F8FAFC] dark:bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#172B40] dark:text-white">
              Interação em direto
            </h3>
            <div className="flex items-center gap-1.5">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={sendingComment}
                  onClick={() => void postRoomMessage(emoji, 'reaction', emoji)}
                  aria-label={`Reagir com ${emoji}`}
                  className="min-h-[38px] min-w-[38px] rounded-full bg-white dark:bg-slate-800 text-base hover:scale-105 transition-transform cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {roomError && (
            <p className="text-xs text-red-600 dark:text-red-400">{roomError}</p>
          )}

          <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
            {loadingRoom ? (
              <div className="flex items-center gap-2 py-6 text-xs text-[#64748B]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
                <span>A carregar comentários...</span>
              </div>
            ) : roomMessages.length === 0 ? (
              <p className="py-6 text-xs text-[#64748B] dark:text-slate-400 text-center">
                Ainda sem comentários. Partilhe a primeira pergunta ou reação.
              </p>
            ) : (
              roomMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                    msg.messageType === 'question'
                      ? 'bg-sky-50 dark:bg-sky-950/40'
                      : 'bg-white dark:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#123D65] dark:text-sky-300">
                      {msg.userName}
                      {msg.messageType === 'question' ? ' · Pergunta ao orador' : ''}
                    </span>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString('pt-PT', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[#1E293B] dark:text-slate-200 break-words">
                    {msg.messageType === 'reaction' ? msg.emoji || msg.body : msg.body}
                  </p>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleCommentSubmit} className="space-y-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-[#475569] dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isQuestion}
                onChange={(e) => setIsQuestion(e.target.checked)}
                className="h-4 w-4 accent-[#123D65]"
              />
              <HelpCircle className="h-3.5 w-3.5 text-[#2583C5]" />
              <span>Marcar como pergunta ao orador</span>
            </label>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  isQuestion
                    ? 'Escreva a sua pergunta ao orador...'
                    : 'Escreva um comentário na sala...'
                }
                className="flex-1 min-h-[44px] rounded-full bg-white dark:bg-slate-800 px-4 py-2 text-sm text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2583C5]"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim()}
                aria-label="Enviar comentário"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#123D65] text-white disabled:opacity-50 cursor-pointer"
              >
                {sendingComment ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#2583C5]">
            Ponto de encontro
          </p>
          <h2 className="font-display text-2xl font-bold text-[#172B40] dark:text-white">
            Hub
          </h2>
        </div>

        {profile?.role === 'admin' && onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 cursor-pointer"
          >
            <Shield className="h-3.5 w-3.5" />
            <span>Gerir no Admin</span>
          </button>
        )}
      </div>

      {/* Primary Hub Switcher (clean, no card nesting) */}
      <div className="flex items-center gap-6 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSection('encontro')}
          className={`min-h-[44px] inline-flex items-center gap-2 pb-1 text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            section === 'encontro'
              ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
              : 'border-transparent text-[#64748B] hover:text-[#172B40] dark:hover:text-white'
          }`}
        >
          <Radio className="h-4 w-4" />
          <span>Palestras & Conversa</span>
        </button>

        <button
          type="button"
          onClick={() => setSection('disponibilizar')}
          className={`min-h-[44px] inline-flex items-center gap-2 pb-1 text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            section === 'disponibilizar'
              ? 'border-[#123D65] dark:border-sky-400 text-[#123D65] dark:text-sky-300'
              : 'border-transparent text-[#64748B] hover:text-[#172B40] dark:hover:text-white'
          }`}
        >
          <Share2 className="h-4 w-4" />
          <span>Disponibilizar</span>
        </button>
      </div>

      {section === 'disponibilizar' ? (
        <DisponibilizarView
          profile={profile}
          initialShareData={initialShareData}
          onClearInitialShare={onClearInitialShare}
          onOpenOpportunity={onOpenOpportunity}
        />
      ) : (
        <div className="space-y-8">
          {/* Sub-toggle between Live Lectures and 1-on-1 Messages */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMessages(false)}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                !showMessages
                  ? 'bg-[#123D65] text-white'
                  : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Palestras ao vivo</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMessages(true)}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                showMessages
                  ? 'bg-[#123D65] text-white'
                  : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#475569] dark:text-slate-300'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Mensagens diretas</span>
            </button>
          </div>

          {showMessages ? (
            <ConversaView
              profile={profile}
              opportunities={opportunities}
              onUnreadCountChange={onUnreadCountChange}
            />
          ) : (
            <div className="space-y-8">
              {/* Em Direto Agora */}
              <div className="space-y-3">
                <h3 className="font-display text-lg font-bold text-[#172B40] dark:text-white flex items-center gap-2">
                  <Radio className="h-4.5 w-4.5 text-red-600 dark:text-red-400" />
                  <span>Em Direto Agora</span>
                </h3>

                {loadingSessions ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-[#64748B]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
                    <span>A verificar sessões em direto...</span>
                  </div>
                ) : liveNowSessions.length === 0 ? (
                  <p className="text-sm text-[#64748B] dark:text-slate-400">
                    Nenhuma palestra em direto neste momento.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {liveNowSessions.map((session) => (
                      <div
                        key={session.id}
                        className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                            Em Direto{session.area ? ` · ${session.area}` : ''}
                          </p>
                          <h4 className="font-display text-base font-bold text-[#172B40] dark:text-white">
                            {session.title}
                          </h4>
                          <p className="text-xs text-[#64748B] dark:text-slate-400">
                            {session.speaker}
                            {session.institution ? ` · ${session.institution}` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveSessionId(session.id)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-[#123D65] hover:bg-[#1a5285] px-5 py-2 text-xs font-semibold text-white shrink-0 cursor-pointer"
                        >
                          <Radio className="h-4 w-4" />
                          <span>Entrar na sala</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Próximas atividades agendadas */}
              <div className="space-y-3">
                <h3 className="font-display text-lg font-bold text-[#172B40] dark:text-white flex items-center gap-2">
                  <Calendar className="h-4.5 w-4.5 text-[#2583C5]" />
                  <span>Próximas atividades agendadas</span>
                </h3>

                {loadingSessions ? null : scheduledSessions.length === 0 ? (
                  <p className="text-sm text-[#64748B] dark:text-slate-400">
                    Ainda não existem palestras agendadas.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {scheduledSessions.map((session) => (
                      <div
                        key={session.id}
                        className="rounded-2xl bg-[#F8FAFC] dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-semibold text-[#2583C5] tabular-nums">
                            {session.scheduledAt
                              ? new Date(session.scheduledAt).toLocaleString('pt-PT', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Data a confirmar'}
                          </p>
                          <h4 className="font-display text-base font-bold text-[#172B40] dark:text-white">
                            {session.title}
                          </h4>
                          <p className="text-xs text-[#64748B] dark:text-slate-400">
                            {session.speaker}
                            {session.institution ? ` · ${session.institution}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={remindingId === session.id}
                            onClick={() => void handleToggleReminder(session)}
                            className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${
                              session.reminderSet
                                ? 'bg-[#2583C5]/15 text-[#123D65] dark:text-sky-300'
                                : 'bg-white dark:bg-slate-800 text-[#172B40] dark:text-slate-200'
                            }`}
                          >
                            {session.reminderSet ? (
                              <BellRing className="h-3.5 w-3.5" />
                            ) : (
                              <Bell className="h-3.5 w-3.5" />
                            )}
                            <span>{session.reminderSet ? 'Lembrete ativo' : 'Lembrar-me'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveSessionId(session.id)}
                            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-[#172B40] dark:text-slate-200 cursor-pointer"
                          >
                            <span>Abrir</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
