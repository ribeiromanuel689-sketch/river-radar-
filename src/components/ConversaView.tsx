import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Link2,
  Loader2,
  MessageSquarePlus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation.ts';
import { authFetch, getActiveAuthToken } from '../lib/firebase.ts';
import type {
  ChatConversationItem,
  ChatMessageItem,
  ChatPeer,
  Opportunity,
  UserProfile,
} from '../types/riverRadar.ts';

interface ConversaViewProps {
  profile: UserProfile | null;
  opportunities: Opportunity[];
  onUnreadCountChange?: (unread: number) => void;
}

export const ConversaView: React.FC<ConversaViewProps> = ({
  profile,
  opportunities,
  onUnreadCountChange,
}) => {
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [peers, setPeers] = useState<ChatPeer[]>([]);
  const [peerSearch, setPeerSearch] = useState('');
  const [showNewChat, setShowNewChat] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [attachedOpp, setAttachedOpp] = useState<Opportunity | null>(null);
  const [showOppPicker, setShowOppPicker] = useState(false);

  useBackHandler(showNewChat, () => setShowNewChat(false), 'chat-new');
  useBackHandler(showOppPicker, () => setShowOppPicker(false), 'chat-opp-picker');
  useBackHandler(activeConvId !== null, () => setActiveConvId(null), 'chat-thread');

  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeConvIdRef = useRef<number | null>(null);
  activeConvIdRef.current = activeConvId;

  const loadConversations = useCallback(async () => {
    try {
      const res = await authFetch('/api/chat/conversations');
      if (res.ok) {
        const data = await res.json();
        const list = (data.conversations ?? []) as ChatConversationItem[];
        setConversations(list);
        const totalUnread = list.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
        onUnreadCountChange?.(totalUnread);
      }
    } catch {
      // ignore transient poll error
    } finally {
      setLoadingConvs(false);
    }
  }, [onUnreadCountChange]);

  const loadPeers = useCallback(async (query = '') => {
    try {
      const res = await authFetch(`/api/chat/peers?q=${encodeURIComponent(query)}`);
      if (res.ok) {
        const data = await res.json();
        setPeers((data.peers ?? []) as ChatPeer[]);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadMessages = useCallback(
    async (convId: number) => {
      setLoadingMessages(true);
      try {
        const res = await authFetch(`/api/chat/conversations/${convId}/messages`);
        if (res.ok) {
          const data = await res.json();
          setMessages((data.messages ?? []) as ChatMessageItem[]);
          setConversations((prev) =>
            prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)),
          );
          void loadConversations();
        }
      } catch {
        setErrorMsg('Não foi possível carregar as mensagens.');
      } finally {
        setLoadingMessages(false);
      }
    },
    [loadConversations],
  );

  // Connect WebSocket /ws/chat with auth token
  useEffect(() => {
    if (!profile) return;
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectWs = async () => {
      if (closed) return;
      try {
        const token = await getActiveAuthToken(false);

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const qs = token ? `?token=${encodeURIComponent(token)}` : '';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws/chat${qs}`);
        wsRef.current = ws;

        ws.onopen = () => {
          setWsConnected(true);
        };

        ws.onmessage = (evt) => {
          try {
            const payload = JSON.parse(String(evt.data));
            if (payload.type === 'message:new' && payload.message) {
              const incoming = payload.message as ChatMessageItem;
              if (activeConvIdRef.current === incoming.conversationId) {
                setMessages((prev) =>
                  prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
                );
              }
              void loadConversations();
            } else if (payload.type === 'message:read') {
              if (activeConvIdRef.current === payload.conversationId) {
                setMessages((prev) =>
                  prev.map((m) => ({
                    ...m,
                    readAt: m.readAt || payload.readAt || new Date().toISOString(),
                  })),
                );
              }
            } else if (payload.type === 'typing') {
              if (
                activeConvIdRef.current === payload.conversationId &&
                payload.senderId !== profile.id
              ) {
                setTypingUser(payload.isTyping ? payload.senderName || 'A escrever...' : null);
              }
            }
          } catch {
            // ignore malformed ws message
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (!closed) {
            reconnectTimer = setTimeout(() => void connectWs(), 3500);
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    void connectWs();
    void loadConversations();
    void loadPeers();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [profile, loadConversations, loadPeers]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!showNewChat) return;
    const t = setTimeout(() => void loadPeers(peerSearch), 180);
    return () => clearTimeout(t);
  }, [peerSearch, showNewChat, loadPeers]);

  const handleSelectConversation = (convId: number) => {
    setActiveConvId(convId);
    setTypingUser(null);
    void loadMessages(convId);
  };

  const handleStartDirectChat = async (peerId: number) => {
    setErrorMsg(null);
    try {
      const res = await authFetch('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({ peerUserId: peerId, targetUserId: peerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível iniciar a conversa.');
        return;
      }
      setShowNewChat(false);
      await loadConversations();
      if (data.conversation?.id) {
        handleSelectConversation(data.conversation.id);
      }
    } catch {
      setErrorMsg('Erro de ligação ao abrir conversa.');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId) return;
    const cleanText = composerText.trim();
    if (!cleanText && !attachedOpp) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await authFetch(`/api/chat/conversations/${activeConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: cleanText,
          sharedOpportunityId: attachedOpp?.id ?? null,
          sharedTitle: attachedOpp?.title ?? null,
          sharedUrl: attachedOpp?.sourceUrl ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Erro ao enviar mensagem.');
        return;
      }
      if (data.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message],
        );
      }
      setComposerText('');
      setAttachedOpp(null);
      setShowOppPicker(false);
      void loadConversations();
    } catch {
      setErrorMsg('Falha de ligação ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  };

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  const handleTypingNotify = (isTyping: boolean) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !activeConv) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'typing',
        conversationId: activeConv.id,
        recipientIds: activeConv.peers.map((p) => p.id),
        recipientUserIds: activeConv.peers.map((p) => p.id),
        isTyping,
      }),
    );
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-[#172B40] dark:text-white">
            Mensagens diretas
          </h3>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Conversa privada em tempo real com colegas e equipa.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowNewChat((v) => !v);
            void loadPeers(peerSearch);
          }}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#123D65] to-[#2583C5] px-4 py-2 text-xs font-semibold text-white shadow-xs cursor-pointer"
        >
          <MessageSquarePlus className="h-4 w-4" />
          <span>Nova conversa</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-4 py-2.5 text-xs text-red-700 dark:text-red-200">
          {errorMsg}
        </div>
      )}

      {/* New Direct Conversation Picker */}
      {showNewChat && (
        <div className="rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#172B40] dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[#2583C5]" />
              <span>Iniciar conversa direta</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowNewChat(false)}
              className="p-1 text-[#64748B] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
            <input
              type="search"
              value={peerSearch}
              onChange={(e) => setPeerSearch(e.target.value)}
              placeholder="Procurar estudante, área ou província..."
              className="w-full rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1">
            {peers.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#64748B]">
                Nenhum utilizador encontrado.
              </p>
            ) : (
              peers.map((peer) => (
                <button
                  key={peer.id}
                  type="button"
                  onClick={() => void handleStartDirectChat(peer.id)}
                  className="w-full py-2.5 px-2 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] dark:hover:bg-slate-800/50 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#172B40] dark:text-white flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${peer.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`}
                      />
                      <span className="truncate">{peer.fullName}</span>
                      {peer.role === 'admin' && (
                        <span className="rounded-full bg-[#123D65]/10 text-[#123D65] dark:text-sky-300 px-2 py-0.5 text-[10px]">
                          Equipa
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[#64748B] truncate">
                      {peer.primaryArea} · {peer.province}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#2583C5] shrink-0">Conversar</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main Split Chat Container */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-h-[480px] max-h-[72vh] shadow-xs">
        {/* Conversations List */}
        <aside
          className={`lg:col-span-4 border-r border-[#E2E8F0] dark:border-slate-800 flex flex-col ${
            activeConvId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-bold text-[#172B40] dark:text-white">Mensagens</span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                wsConnected ? 'text-emerald-600' : 'text-[#64748B]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-400'}`}
              />
              {wsConnected ? 'Em tempo real' : 'Sincronização'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 p-2">
            {loadingConvs ? (
              <div className="p-6 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
                <span>A carregar conversas...</span>
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs font-semibold text-[#172B40] dark:text-white">
                  Ainda sem conversas
                </p>
                <p className="text-[11px] text-[#64748B]">
                  Toque em &ldquo;Nova conversa&rdquo; para falar com colegas ou com a equipa River
                  Radar.
                </p>
              </div>
            ) : (
              conversations.map((conv) => {
                const peer = conv.peers[0];
                const title = peer?.fullName || conv.title || 'Conversa';
                const selected = conv.id === activeConvId;

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelectConversation(conv.id)}
                    className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#2583C5]/10 dark:bg-sky-950/30'
                        : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative h-10 w-10 rounded-full bg-gradient-to-br from-[#123D65] to-[#2583C5] text-white flex items-center justify-center text-xs font-bold shrink-0">
                        {title.slice(0, 2).toUpperCase()}
                        {peer?.isOnline && (
                          <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#172B40] dark:text-white truncate">
                          {title}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {conv.lastMessage?.body || 'Sem mensagens ainda'}
                        </p>
                      </div>
                    </div>

                    {conv.unreadCount > 0 && (
                      <span className="h-5 min-w-[20px] rounded-full bg-[#2583C5] px-1.5 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                        {conv.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Conversation Thread */}
        <div
          className={`lg:col-span-8 flex flex-col bg-[#F8FAFC] dark:bg-slate-950 ${
            activeConvId ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
              <p className="font-display text-base font-bold text-[#172B40] dark:text-white">
                Seleciona uma conversa
              </p>
              <p className="text-xs text-[#64748B] max-w-xs">
                Troca oportunidades, tira dúvidas sobre bolsas ou conversa diretamente com outros
                utilizadores do River Radar.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveConvId(null)}
                    aria-label="Voltar às conversas"
                    className="lg:hidden h-8 w-8 inline-flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#172B40] dark:text-white truncate">
                      {activeConv.peers[0]?.fullName || activeConv.title}
                    </p>
                    <p className="text-[11px] text-[#64748B] truncate">
                      {typingUser
                        ? typingUser
                        : activeConv.peers[0]?.isOnline
                          ? 'Online agora'
                          : `${activeConv.peers[0]?.primaryArea || 'River Radar'} · ${activeConv.peers[0]?.province || 'Angola'}`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                {loadingMessages ? (
                  <div className="flex items-center justify-center py-8 gap-2 text-xs text-[#64748B]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2583C5]" />
                    <span>A carregar mensagens...</span>
                  </div>
                ) : messages.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B]">
                    Envia a primeira mensagem para iniciar a conversa.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === profile?.id;
                    const timeStr = new Date(msg.createdAt).toLocaleTimeString('pt-PT', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm space-y-1 shadow-xs ${
                            isMine
                              ? 'bg-[#123D65] text-white rounded-br-sm'
                              : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-[#172B40] dark:text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {msg.sharedTitle && (
                            <div
                              className={`rounded-xl px-2.5 py-1.5 text-[11px] mb-1 ${
                                isMine ? 'bg-white/15 text-sky-100' : 'bg-[#F8FAFC] dark:bg-slate-800'
                              }`}
                            >
                              <p className="font-semibold truncate">{msg.sharedTitle}</p>
                              {msg.sharedUrl && (
                                <a
                                  href={msg.sharedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="underline break-all"
                                >
                                  Abrir ligação oficial
                                </a>
                              )}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>
                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] ${
                              isMine ? 'text-sky-200' : 'text-[#64748B]'
                            }`}
                          >
                            <span>{timeStr}</span>
                            {isMine &&
                              (msg.readAt ? (
                                <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Attach Opportunity Picker */}
              {showOppPicker && (
                <div className="px-4 py-2 border-t border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 max-h-44 overflow-y-auto space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                    <span>Partilhar oportunidade da lista:</span>
                    <button
                      type="button"
                      onClick={() => setShowOppPicker(false)}
                      className="text-xs underline cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  {opportunities.slice(0, 10).map((opp) => (
                    <button
                      key={opp.id}
                      type="button"
                      onClick={() => {
                        setAttachedOpp(opp);
                        setShowOppPicker(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-xs truncate cursor-pointer"
                    >
                      {opp.title} · <span className="text-[#64748B]">{opp.institution}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Attached Opportunity Pill */}
              {attachedOpp && (
                <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[#123D65] dark:text-sky-300">
                    Anexo: {attachedOpp.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedOpp(null)}
                    className="p-1 text-[#64748B] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSendMessage}
                className="p-3 border-t border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setShowOppPicker((v) => !v)}
                  title="Partilhar oportunidade"
                  aria-label="Partilhar oportunidade"
                  className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-full border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] hover:text-[#123D65] cursor-pointer"
                >
                  <Link2 className="h-4 w-4" />
                </button>
                <input
                  type="text"
                  value={composerText}
                  onFocus={() => handleTypingNotify(true)}
                  onBlur={() => handleTypingNotify(false)}
                  onChange={(e) => setComposerText(e.target.value)}
                  placeholder="Escrever mensagem..."
                  className="flex-1 min-h-[40px] rounded-full border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-4 py-2 text-sm focus:border-[#2583C5] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || (!composerText.trim() && !attachedOpp)}
                  aria-label="Enviar mensagem"
                  className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-full bg-gradient-to-r from-[#123D65] to-[#2583C5] text-white disabled:opacity-50 cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
