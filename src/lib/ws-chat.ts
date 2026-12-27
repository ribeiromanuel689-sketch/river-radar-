import type { IncomingMessage, Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from '../db/index.ts';
import { authSessions, users } from '../db/schema.ts';
import { adminAuth } from './firebase-admin.ts';
import { hashOpaqueToken, SESSION_COOKIE_NAME } from './security.ts';

interface WsAuthedSocket extends WebSocket {
  userId?: number;
  uid?: string;
  fullName?: string;
  isAlive?: boolean;
}

const userSockets = new Map<number, Set<WsAuthedSocket>>();
const liveRoomSockets = new Map<number, Set<WsAuthedSocket>>();
const socketLiveRooms = new WeakMap<WsAuthedSocket, Set<number>>();
let chatWss: WebSocketServer | null = null;

function parseCookieHeader(rawCookie: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawCookie) return result;
  for (const part of rawCookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

async function resolveWsUser(
  req: IncomingMessage,
): Promise<{ userId: number; uid: string; fullName: string } | null> {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const queryToken = url.searchParams.get('token')?.trim() || '';
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
    const token = queryToken || cookieToken;
    if (!token) return null;

    if (token.startsWith('rr_')) {
      const tokenHash = hashOpaqueToken(token);
      const rows = await db
        .select({
          userId: users.id,
          uid: users.uid,
          fullName: users.fullName,
        })
        .from(authSessions)
        .innerJoin(users, eq(authSessions.userId, users.id))
        .where(
          and(
            eq(authSessions.tokenHash, tokenHash),
            isNull(authSessions.revokedAt),
            gt(authSessions.expiresAt, new Date()),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const rows = await db
      .select({
        userId: users.id,
        uid: users.uid,
        fullName: users.fullName,
      })
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

export function isUserOnline(userId: number): boolean {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return false;
  for (const sock of set) {
    if (sock.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

export function getOnlineUserIds(): number[] {
  const ids: number[] = [];
  for (const [uid, set] of userSockets.entries()) {
    for (const sock of set) {
      if (sock.readyState === WebSocket.OPEN) {
        ids.push(uid);
        break;
      }
    }
  }
  return ids;
}

export function broadcastChatEvent(userIds: number[], payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const userId of userIds) {
    const sockets = userSockets.get(userId);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
}

export function broadcastLiveSessionEvent(sessionId: number, payload: unknown): void {
  const room = liveRoomSockets.get(sessionId);
  if (!room || room.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const sock of room) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(serialized);
    }
  }
}

export function getLiveRoomViewerCount(sessionId: number): number {
  const room = liveRoomSockets.get(sessionId);
  if (!room) return 0;
  let active = 0;
  for (const sock of room) {
    if (sock.readyState === WebSocket.OPEN) active += 1;
  }
  return active;
}

function leaveAllLiveRooms(sock: WsAuthedSocket) {
  const rooms = socketLiveRooms.get(sock);
  if (!rooms) return;
  for (const sessionId of rooms) {
    const room = liveRoomSockets.get(sessionId);
    if (room) {
      room.delete(sock);
      if (room.size === 0) liveRoomSockets.delete(sessionId);
    }
  }
  rooms.clear();
}

export function attachChatWebSocketServer(httpServer: HttpServer): WebSocketServer {
  if (chatWss) return chatWss;

  const wss = new WebSocketServer({ noServer: true });
  chatWss = wss;

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as WsAuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, 30_000);
  heartbeat.unref();

  wss.on('connection', (rawSocket: WebSocket) => {
    const sock = rawSocket as WsAuthedSocket;
    sock.isAlive = true;

    const uid = sock.userId;
    if (typeof uid === 'number') {
      const set = userSockets.get(uid) ?? new Set<WsAuthedSocket>();
      set.add(sock);
      userSockets.set(uid, set);

      sock.send(
        JSON.stringify({
          type: 'connected',
          userId: uid,
          onlineUserIds: getOnlineUserIds(),
        }),
      );
    }

    sock.on('pong', () => {
      sock.isAlive = true;
    });

    sock.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString()) as {
          type?: string;
          conversationId?: number;
          sessionId?: number;
          recipientIds?: number[];
          recipientUserIds?: number[];
          isTyping?: boolean;
        };
        if (parsed.type === 'ping') {
          sock.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        } else if (parsed.type === 'typing' && typeof parsed.conversationId === 'number' && typeof sock.userId === 'number') {
          const rawRecipients = Array.isArray(parsed.recipientIds)
            ? parsed.recipientIds
            : Array.isArray(parsed.recipientUserIds)
              ? parsed.recipientUserIds
              : [];
          const targets = rawRecipients
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n !== sock.userId);
          broadcastChatEvent(targets, {
            type: 'typing',
            conversationId: parsed.conversationId,
            userId: sock.userId,
            senderId: sock.userId,
            senderName: sock.fullName || 'Utilizador',
            isTyping: parsed.isTyping !== false,
          });
        } else if (parsed.type === 'live:join' && Number.isInteger(Number(parsed.sessionId))) {
          const sessionId = Number(parsed.sessionId);
          if (sessionId > 0) {
            const room = liveRoomSockets.get(sessionId) ?? new Set<WsAuthedSocket>();
            room.add(sock);
            liveRoomSockets.set(sessionId, room);
            const myRooms = socketLiveRooms.get(sock) ?? new Set<number>();
            myRooms.add(sessionId);
            socketLiveRooms.set(sock, myRooms);
            sock.send(
              JSON.stringify({
                type: 'live:joined',
                sessionId,
                viewerCount: getLiveRoomViewerCount(sessionId),
              }),
            );
          }
        } else if (parsed.type === 'live:leave' && Number.isInteger(Number(parsed.sessionId))) {
          const sessionId = Number(parsed.sessionId);
          const room = liveRoomSockets.get(sessionId);
          if (room) {
            room.delete(sock);
            if (room.size === 0) liveRoomSockets.delete(sessionId);
          }
          socketLiveRooms.get(sock)?.delete(sessionId);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    sock.on('close', () => {
      leaveAllLiveRooms(sock);
      if (typeof sock.userId === 'number') {
        const set = userSockets.get(sock.userId);
        if (set) {
          set.delete(sock);
          if (set.size === 0) {
            userSockets.delete(sock.userId);
          }
        }
      }
    });
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }

    // Leave Vite HMR and other non-chat WebSocket upgrades untouched
    if (pathname !== '/ws/chat') {
      return;
    }

    void resolveWsUser(req).then((principal) => {
      if (!principal) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        const authed = ws as WsAuthedSocket;
        authed.userId = principal.userId;
        authed.uid = principal.uid;
        authed.fullName = principal.fullName;
        wss.emit('connection', authed, req);
      });
    });
  });

  return wss;
}
