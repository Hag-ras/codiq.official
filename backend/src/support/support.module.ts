import { BadRequestException, Body, Controller, Delete, Get, Patch, Headers, HttpCode, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, Param, Post, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { clientIp } from '../common/client-ip';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { OnGatewayInit, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Role, SupportStatus } from '@prisma/client';
import type { Server, Socket } from 'socket.io';
import { MailService, PrismaService, StorageService } from '../common/infra.module';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import { avatarSrc } from '../common/avatar';
import { CHAT_TYPES } from '../learning/learning.module';
import { FileCheckService } from './file-check';
import type { FileCheck } from '@prisma/client';

const MAX_BODY = 2000;
const STAFF_ROOM = 'staff';
const ADMIN_ROOM = 'admins';
type Room = { id: string; userId: string | null; isTeam?: boolean; memberIds?: string[] };
/** Support chats go to their owner and all staff. Team groups go only to their members, plus admins (who manage every group). */
const roomsFor = (t: Room) => (t.isTeam ? [ADMIN_ROOM, ...(t.memberIds ?? []).map((id) => `member:${id}`)] : [ownerRoom(t), STAFF_ROOM]);
/** Admins and assistants answer the chat. */
const isStaff = (r: Role) => r === Role.ADMIN || r === Role.ASSISTANT;
const userSelect = { id: true, name: true, email: true, phone: true, role: true, avatarKey: true, avatarUrl: true } as const;
const shapeUser = ({ avatarKey, avatarUrl, ...u }: { id: string; name: string; email: string; phone: string | null; role: Role; avatarKey: string | null; avatarUrl: string | null }) => ({ ...u, avatar: avatarSrc({ id: u.id, avatarKey, avatarUrl }) });

type Msg = { id: string; threadId: string; senderId: string; fromStaff: boolean; body: string; createdAt: Date; fileKey?: string | null; fileName?: string | null; fileType?: string | null; fileSize?: number | null; fileCheck?: FileCheck | null; fileCheckNote?: string | null; reactions?: unknown };
/** The reactions people can pick (one each, like Instagram). The same list is in the chat box. */
const REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
/** What clients get about a message's file. The storage key never leaves the server; the file is opened through /support/files/:id, which checks access. */
const shapeMsg = ({ fileKey, fileName, fileType, fileSize, fileCheck, fileCheckNote, ...m }: Msg & Record<string, unknown>) => ({
  id: m.id, threadId: m.threadId, senderId: m.senderId, fromStaff: m.fromStaff, body: m.body, createdAt: m.createdAt,
  file: fileCheck ? { name: fileName ?? 'file', type: fileType ?? '', size: fileSize ?? 0, check: fileCheck, note: fileCheckNote ?? null, url: fileKey ? `/api/support/files/${m.id}` : null } : null,
});
type ChatFile = { key: string; name: string; type: string; size: number };
/** Adds the sender's name and picture to each message. Guests' messages use the thread id as senderId, so they get the guest's name. */
/** Names and pictures for people ids that may be users or (for visitors) thread ids. */
async function lookupNames(prisma: PrismaService, ids: string[]) {
  if (!ids.length) return new Map<string, { name: string; avatar: string | null }>();
  const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, avatarKey: true, avatarUrl: true } })).map((u) => [u.id, { name: u.name, avatar: avatarSrc(u) }]));
  const rest = ids.filter((id) => !users.has(id));
  const guests = rest.length ? new Map((await prisma.supportThread.findMany({ where: { id: { in: rest } }, select: { id: true, guestName: true } })).map((t) => [t.id, { name: t.guestName ?? 'Visitor', avatar: null as string | null }])) : new Map<string, { name: string; avatar: string | null }>();
  return new Map([...users, ...guests]);
}
const reactionMap = (raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, string>) : {});
/** A message's reactions with who made them. */
async function reactionsOut(prisma: PrismaService, raw: unknown) {
  const map = reactionMap(raw);
  const names = await lookupNames(prisma, Object.keys(map));
  return Object.entries(map).map(([id, emoji]) => ({ id, emoji, name: names.get(id)?.name ?? 'Someone' }));
}

async function withSenders(prisma: PrismaService, msgs: Msg[]) {
  const ids = [...new Set(msgs.map((m) => m.senderId))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, avatarKey: true, avatarUrl: true } })).map((u) => [u.id, { name: u.name, avatar: avatarSrc(u) }]));
  const guestIds = ids.filter((id) => !users.has(id));
  const guests = new Map(guestIds.length ? (await prisma.supportThread.findMany({ where: { id: { in: guestIds } }, select: { id: true, guestName: true } })).map((t) => [t.id, { name: t.guestName ?? 'Visitor', avatar: null as string | null }]) : []);
  const rxNames = await lookupNames(prisma, [...new Set(msgs.flatMap((m) => Object.keys(reactionMap(m.reactions))))]);
  return msgs.map((m) => ({
    ...shapeMsg(m),
    reactions: Object.entries(reactionMap(m.reactions)).map(([id, emoji]) => ({ id, emoji, name: rxNames.get(id)?.name ?? 'Someone' })),
    sender: users.get(m.senderId) ?? guests.get(m.senderId) ?? { name: m.fromStaff ? 'Codiq team' : 'Visitor', avatar: null },
  }));
}

type Receipt = { d?: string; r?: string };
/** Who has received and read a chat, with names and pictures, for the "Sent / Delivered / Read" marks. */
async function readers(prisma: PrismaService, raw: unknown) {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Receipt>;
  const ids = Object.keys(rec);
  if (!ids.length) return [];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, avatarKey: true, avatarUrl: true } })).map((u) => [u.id, { name: u.name, avatar: avatarSrc(u) }]));
  const guests = new Map((await prisma.supportThread.findMany({ where: { id: { in: ids.filter((i) => !users.has(i)) } }, select: { id: true, guestName: true } })).map((t) => [t.id, { name: t.guestName ?? 'Visitor', avatar: null as string | null }]));
  return ids.map((id) => ({ id, ...(users.get(id) ?? guests.get(id) ?? { name: 'Someone', avatar: null }), delivered: rec[id].d ?? null, read: rec[id].r ?? null }));
}

type ChatUser = { id: string; role: Role; name: string };
type Ack = (r: { ok: boolean; error?: string; guestKey?: string }) => void;
const GUEST_STARTS_PER_HOUR = 3;
const GUEST_MAX_MESSAGES = 300;
const ownerRoom = (t: { id: string; userId: string | null }) => (t.userId ? `user:${t.userId}` : `guest:${t.id}`);

/**
 * Live support chat. Everything here is plain socket.io, wired by hand in afterInit, so Nest's global HTTP
 * guards never run on it. Instead:
 *  - signed-in people authenticate with the access_token cookie (same JWT as the REST API); visitors who are not
 *    logged in can only open ONE conversation (rate limited per IP) and get a secret key to continue it,
 *  - staff actions (reply, read, resolve) re-read the role from the database on every event,
 *  - a minute timer drops sockets whose user was deleted or whose role changed.
 */
@Injectable()
// Generous heartbeat: a browser tab in the background answers late, and that must not look like leaving
@WebSocketGateway({ pingInterval: 20_000, pingTimeout: 60_000 })
export class SupportGateway implements OnGatewayInit, OnModuleDestroy {
  @WebSocketServer() server!: Server;
  private log = new Logger('SupportChat');
  private timer?: NodeJS.Timeout;
  private guestStarts = new Map<string, number[]>();
  /** Open connections per signed-in user, and which of them have a chat on screen. In memory: one server instance. */
  private online = new Map<string, number>();
  private chatOpen = new Map<string, Set<string>>();
  private guestsOnline = new Set<string>();
  private guestsInChat = new Set<string>();
  private presenceTimer?: NodeJS.Timeout;
  /** A person whose last connection dropped stays "online" for a minute, so a tab switch or a short network blip does not flicker them offline. */
  private leaving = new Map<string, NodeJS.Timeout>();
  constructor(private prisma: PrismaService, private jwt: JwtService, private config: ConfigService, private storage: StorageService, private checker: FileCheckService, private mail: MailService) {}

  onModuleDestroy() { clearInterval(this.timer); }

  afterInit(server: Server) {
    server.use(async (socket, next) => {
      try {
        const authToken = socket.handshake.auth?.token;
        const token = (typeof authToken === 'string' && authToken) || /(?:^|;\s*)access_token=([^;]+)/.exec(socket.handshake.headers.cookie ?? '')?.[1];
        const guestKey = typeof socket.handshake.auth?.guestKey === 'string' ? socket.handshake.auth.guestKey : null;
        if (token) {
          try {
            const { sub } = await this.jwt.verifyAsync<{ sub: string }>(decodeURIComponent(token), { secret: this.config.getOrThrow('JWT_ACCESS_SECRET') });
            const u = await this.prisma.user.findUnique({ where: { id: sub }, select: { id: true, role: true, name: true } });
            if (!u) return next(new Error('unauthorized'));
            socket.data.user = u satisfies ChatUser;
            return next();
          } catch {
            if (!guestKey) return next(new Error('unauthorized'));
          }
        }
        if (guestKey) {
          const t = await this.prisma.supportThread.findUnique({ where: { guestKey }, select: { id: true } });
          if (t) socket.data.guest = { threadId: t.id };
        }
        next(); // not logged in: may only start a visitor conversation
      } catch {
        next(new Error('unauthorized'));
      }
    });

    server.on('connection', (socket) => {
      const me = socket.data.user as ChatUser | undefined;
      const stamps: number[] = [];
      const allowed = () => { const now = Date.now(); while (stamps.length && now - stamps[0] > 60_000) stamps.shift(); stamps.push(now); return stamps.length <= 30; };
      this.trackConnect(socket, me);
      socket.on('presence:chat', (d: { open?: unknown }) => this.trackChat(socket.id, me?.id ?? `g_${socket.id}`, d?.open === true));
      socket.on('disconnect', () => this.trackDisconnect(socket.id, me));
      if (me && isStaff(me.role)) void socket.join([STAFF_ROOM, `member:${me.id}`, ...(me.role === Role.ADMIN ? [ADMIN_ROOM] : [])]);
      else if (me) void socket.join(`user:${me.id}`);
      else if (socket.data.guest) void socket.join(`guest:${socket.data.guest.threadId}`);
      void this.deliverPending(me, socket.data.guest?.threadId).catch((e) => this.log.error(`Delivery marks failed: ${(e as Error).message}`));
      const ip = clientIp(socket.handshake.headers, socket.handshake.address);

      const on = (event: string, fn: (data: any) => Promise<Partial<Parameters<Ack>[0]> | void>) =>
        socket.on(event, async (data: unknown, ack?: Ack) => {
          const done: Ack = typeof ack === 'function' ? ack : () => undefined;
          if (!allowed()) return done({ ok: false, error: 'You are sending too fast. Wait a moment.' });
          try { done({ ok: true, ...((await fn(data ?? {})) ?? {}) }); }
          catch (e) { done({ ok: false, error: e instanceof ChatError ? e.message : 'Something went wrong' }); if (!(e instanceof ChatError)) this.log.error((e as Error).stack); }
        });

      /** A visitor who is not logged in starts a conversation. Returns the secret key their browser keeps. */
      on('chat:start', async (d: { name?: string; contact?: string; body?: string }) => {
        if (me || socket.data.guest) throw new ChatError('You already have a conversation');
        const name = typeof d.name === 'string' ? d.name.trim() : '';
        if (name.length < 2 || name.length > 60) throw new ChatError('Enter your name (2 to 60 characters)');
        const contact = typeof d.contact === 'string' ? d.contact.trim().slice(0, 100) : '';
        const body = this.cleanBody(d.body);
        const now = Date.now();
        const recent = (this.guestStarts.get(ip) ?? []).filter((t) => now - t < 3_600_000);
        if (recent.length >= GUEST_STARTS_PER_HOUR) throw new ChatError('Too many new chats from your connection. Please try again later, or log in.');
        this.guestStarts.set(ip, [...recent, now]);
        const guestKey = randomBytes(24).toString('hex');
        const thread = await this.prisma.supportThread.create({ data: { guestKey, guestName: name, guestContact: contact || null } });
        socket.data.guest = { threadId: thread.id };
        await socket.join(`guest:${thread.id}`);
        await this.post(thread.id, thread.id, false, body);
        return { guestKey };
      });
      on('chat:send', async (d: { body?: string; file?: unknown }) => {
        if (me && isStaff(me.role)) throw new ChatError('Staff reply to a conversation instead');
        const file = me ? await this.cleanFile(d.file, me.id) : null;
        if (!me && d.file) throw new ChatError('Log in to send files');
        const body = this.cleanBody(d.body, !!file);
        if (me) {
          const thread = (await this.prisma.supportThread.findFirst({ where: { userId: me.id, status: 'OPEN' } })) ?? (await this.prisma.supportThread.create({ data: { userId: me.id } }));
          return void (await this.post(thread.id, me.id, false, body, false, file));
        }
        const gid = socket.data.guest?.threadId as string | undefined;
        if (!gid) throw new ChatError('Start the conversation first');
        if ((await this.prisma.supportChatMessage.count({ where: { threadId: gid } })) >= GUEST_MAX_MESSAGES) throw new ChatError('This chat is full. Please log in or contact us another way.');
        await this.prisma.supportThread.update({ where: { id: gid }, data: { status: 'OPEN' } });
        await this.post(gid, gid, false, body);
      });
      on('chat:reply', async (d: { threadId?: string; body?: string; file?: unknown }) => {
        if (!me) throw new ChatError('Not allowed');
        await this.assertStaff(me.id);
        const thread = await this.prisma.supportThread.findUnique({ where: { id: String(d.threadId) } });
        if (!thread) throw new ChatError('Conversation not found');
        if (thread.isTeam && me.role !== Role.ADMIN && !thread.memberIds.includes(me.id)) throw new ChatError('You are not in this group');
        const file = await this.cleanFile(d.file, me.id);
        const body = this.cleanBody(d.body, !!file);
        if (thread.status === 'RESOLVED') await this.prisma.supportThread.update({ where: { id: thread.id }, data: { status: 'OPEN' } });
        await this.post(thread.id, me.id, true, body, thread.isTeam, file);
      });
      on('chat:read', async (d: { threadId?: string }) => {
        if (me && isStaff(me.role)) {
          await this.assertStaff(me.id);
          const t = await this.prisma.supportThread.findUnique({ where: { id: String(d.threadId) }, select: { isTeam: true, memberIds: true } });
          if (!t || (t.isTeam && me.role !== Role.ADMIN && !t.memberIds.includes(me.id))) return;
          if (!t.isTeam) await this.prisma.supportThread.update({ where: { id: String(d.threadId) }, data: { unreadForStaff: 0 } });
          await this.mark(String(d.threadId), [me.id], true);
          await this.pushThread(String(d.threadId));
          return;
        }
        const t = me
          ? await this.prisma.supportThread.findFirst({ where: { userId: me.id }, orderBy: { lastMessageAt: 'desc' } })
          : socket.data.guest ? await this.prisma.supportThread.findUnique({ where: { id: socket.data.guest.threadId } }) : null;
        if (!t) return;
        await this.mark(t.id, [me ? me.id : t.id], true);
        if (t.unreadForUser) { await this.prisma.supportThread.update({ where: { id: t.id }, data: { unreadForUser: 0 } }); await this.pushThread(t.id); }
      });
      on('chat:react', async (d: { messageId?: string; emoji?: unknown }) => {
        const emoji = d.emoji === null ? null : typeof d.emoji === 'string' && REACTIONS.includes(d.emoji) ? d.emoji : undefined;
        if (emoji === undefined) throw new ChatError('Pick one of the reactions');
        const msg = await this.prisma.supportChatMessage.findUnique({ where: { id: String(d.messageId) }, select: { id: true, thread: { select: { id: true, userId: true, isTeam: true, memberIds: true } } } });
        if (!msg) throw new ChatError('Message not found');
        const t = msg.thread;
        const who = me ? me.id : (socket.data.guest?.threadId as string | undefined);
        const allowed = me ? (isStaff(me.role) ? !t.isTeam || me.role === Role.ADMIN || t.memberIds.includes(me.id) : t.userId === me.id) : socket.data.guest?.threadId === t.id;
        if (!who || !allowed) throw new ChatError('Not allowed');
        await this.react(msg.id, t, who, emoji);
      });
      on('chat:resolve', async (d: { threadId?: string; resolved?: boolean }) => {
        if (!me) throw new ChatError('Not allowed');
        await this.assertStaff(me.id);
        const status: SupportStatus = d.resolved === false ? 'OPEN' : 'RESOLVED';
        await this.prisma.supportThread.update({ where: { id: String(d.threadId) }, data: { status } });
        await this.pushThread(String(d.threadId));
      });
      on('chat:typing', async (d: { threadId?: string }) => {
        if (me && isStaff(me.role)) {
          const t = await this.prisma.supportThread.findUnique({ where: { id: String(d.threadId) }, select: { id: true, userId: true, isTeam: true, memberIds: true } });
          if (t?.isTeam) socket.to(roomsFor(t)).emit('chat:typing', { userId: `t_${t.id}`, name: me.name });
          else if (t) this.server.to(ownerRoom(t)).emit('chat:typing', { staff: true });
        } else if (me) this.server.to(STAFF_ROOM).emit('chat:typing', { userId: me.id });
        else if (socket.data.guest) this.server.to(STAFF_ROOM).emit('chat:typing', { userId: `g_${socket.data.guest.threadId}` });
      });
    });

    // Drop sockets whose account is gone or whose role changed since they connected
    this.timer = setInterval(async () => {
      try {
        const sockets = await this.server.fetchSockets();
        const ids = [...new Set(sockets.filter((s) => s.data.user).map((s) => (s.data.user as ChatUser).id))];
        const rows = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true } })).map((r) => [r.id, r.role]));
        for (const s of sockets) { const u = s.data.user as ChatUser | undefined; if (u && rows.get(u.id) !== u.role) s.disconnect(true); }
      } catch (e) { this.log.error(`Role re-check failed: ${(e as Error).message}`); }
    }, 60_000);
    this.timer.unref();
  }

  private trackConnect(socket: Socket, me?: ChatUser) {
    if (me) {
      const n = this.online.get(me.id) ?? 0;
      const back = this.leaving.get(me.id);
      if (back) { clearTimeout(back); this.leaving.delete(me.id); }
      this.online.set(me.id, n + 1);
      if (!n && !back) void this.prisma.user.update({ where: { id: me.id }, data: { lastSeenAt: new Date() } }).catch(() => null);
    } else this.guestsOnline.add(socket.id);
    this.presenceChanged();
  }
  private trackChat(socketId: string, who: string, open: boolean) {
    if (who.startsWith('g_')) { if (open) this.guestsInChat.add(socketId); else this.guestsInChat.delete(socketId); }
    else {
      const set = this.chatOpen.get(who) ?? new Set<string>();
      if (open) set.add(socketId); else set.delete(socketId);
      if (set.size) this.chatOpen.set(who, set); else this.chatOpen.delete(who);
    }
    this.presenceChanged();
  }
  private trackDisconnect(socketId: string, me?: ChatUser) {
    if (me) {
      const n = (this.online.get(me.id) ?? 1) - 1;
      if (n > 0) this.online.set(me.id, n);
      else {
        this.online.set(me.id, 0); // still counted online during the grace period
        const timer = setTimeout(() => {
          this.leaving.delete(me.id);
          if ((this.online.get(me.id) ?? 0) > 0) return;
          this.online.delete(me.id);
          void this.prisma.user.update({ where: { id: me.id }, data: { lastSeenAt: new Date() } }).catch(() => null);
          this.presenceChanged();
        }, 60_000);
        timer.unref();
        this.leaving.set(me.id, timer);
      }
      this.trackChat(socketId, me.id, false);
    } else { this.guestsOnline.delete(socketId); this.guestsInChat.delete(socketId); }
    this.presenceChanged();
  }
  /** Tells admin and assistant screens at most once a second that the numbers changed. */
  private presenceChanged() {
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => { this.presenceTimer = undefined; this.server.to(STAFF_ROOM).emit('presence', this.presence()); }, 1000);
    this.presenceTimer.unref();
  }
  presence() {
    return { online: [...this.online.keys()], inChat: [...this.chatOpen.keys()], guestsOnline: this.guestsOnline.size, guestsInChat: this.guestsInChat.size };
  }

  private cleanBody(raw: unknown, hasFile = false) {
    const body = typeof raw === 'string' ? raw.trim() : '';
    if (!body && hasFile) return '';
    if (!body) throw new ChatError('Write a message first');
    if (body.length > MAX_BODY) throw new ChatError(`Messages can be up to ${MAX_BODY} characters`);
    return body;
  }

  /** A file the sender uploaded themselves (purpose "chat"), of an allowed type and size. */
  private async cleanFile(raw: unknown, uploaderId: string): Promise<ChatFile | null> {
    if (raw == null) return null;
    const f = raw as Partial<ChatFile>;
    if (typeof f.key !== 'string' || !f.key.startsWith(`chat/${uploaderId}/`)) throw new ChatError('Upload the file again');
    const head = await this.storage.head(f.key);
    if (!head) throw new ChatError('Upload the file again');
    if (head.size > 20 * 1024 * 1024) { await this.storage.remove(f.key); throw new ChatError('Files can be up to 20 MB'); }
    if (!CHAT_TYPES.test(head.contentType)) { await this.storage.remove(f.key); throw new ChatError('This kind of file cannot be sent'); }
    const name = (typeof f.name === 'string' && f.name.trim() ? f.name.trim() : 'file').slice(0, 120);
    return { key: f.key, name, type: head.contentType, size: head.size };
  }

  /** Runs the automatic check and tells everyone in the chat the result. */
  private async runCheck(messageId: string, file: ChatFile) {
    const r = await this.checker.check(file);
    const msg = await this.prisma.supportChatMessage.update({ where: { id: messageId }, data: { fileCheck: r.check, fileCheckNote: r.note, fileCheckedAt: new Date(), fileCheckedBy: 'auto' } }).catch(() => null);
    if (msg) await this.announceUpdate(msg);
    if (r.check !== 'SAFE') this.server.to(ADMIN_ROOM).emit('chat:file-review', { messageId });
  }

  /** A message changed (its file was checked, approved or removed). */
  async announceUpdate(msg: Msg) {
    const t = await this.prisma.supportThread.findUnique({ where: { id: msg.threadId }, select: { id: true, userId: true, isTeam: true, memberIds: true } });
    if (t) this.server.to(roomsFor(t)).emit('chat:update', { threadId: t.id, message: (await withSenders(this.prisma, [msg]))[0] });
  }

  private async assertStaff(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id }, select: { role: true } });
    if (!u || !isStaff(u.role)) throw new ChatError('Not allowed');
  }

  private async post(threadId: string, senderId: string, fromStaff: boolean, body: string, team = false, file: ChatFile | null = null) {
    const fileData = file ? { fileKey: file.key, fileName: file.name, fileType: file.type, fileSize: file.size, fileCheck: 'PENDING' as const } : {};
    const [message, thread] = await this.prisma.$transaction([
      this.prisma.supportChatMessage.create({ data: { threadId, senderId, fromStaff, body, ...fileData } }),
      this.prisma.supportThread.update({
        where: { id: threadId },
        data: { lastMessageAt: new Date(), ...(team ? {} : fromStaff ? { unreadForUser: { increment: 1 } } : { unreadForStaff: { increment: 1 } }) },
        select: { id: true, userId: true, isTeam: true, memberIds: true },
      }),
    ]);
    this.server.to(roomsFor(thread)).emit('chat:message', { threadId, message: (await withSenders(this.prisma, [message]))[0] });
    await this.pushThread(threadId);
    if (!team && !fromStaff) void this.emailStaff(threadId, message).catch((e) => this.log.error(`Staff email failed: ${(e as Error).message}`));
    const here = (await this.server.in(roomsFor(thread)).fetchSockets()).map((s) => (s.data.user as ChatUser | undefined)?.id ?? (s.data.guest?.threadId as string | undefined));
    await this.mark(threadId, [...new Set(here)].filter((id): id is string => !!id && id !== senderId), false);
    if (file) void this.runCheck(message.id, file);
  }

  /**
   * Records that people received (and maybe read) a chat up to now, and tells everyone in it.
   * One SQL update per person so two people reading at the same moment never overwrite each other.
   */
  private async mark(threadId: string, readerIds: string[], read: boolean) {
    if (!readerIds.length) return;
    const now = new Date().toISOString();
    const patch = JSON.stringify(read ? { d: now, r: now } : { d: now });
    for (const id of readerIds) {
      await this.prisma.$executeRaw`UPDATE "SupportThread" SET "receipts" = "receipts" || jsonb_build_object(${id}::text, COALESCE("receipts"->${id}::text, '{}'::jsonb) || ${patch}::jsonb) WHERE "id" = ${threadId}`;
    }
    const t = await this.prisma.supportThread.findUnique({ where: { id: threadId }, select: { id: true, userId: true, isTeam: true, memberIds: true, receipts: true } });
    if (t) this.server.to(roomsFor(t)).emit('chat:receipts', { threadId, receipts: await readers(this.prisma, t.receipts) });
  }

  /** When someone comes online, the messages waiting for them count as delivered. */
  private async deliverPending(me?: ChatUser, guestThread?: string) {
    const who = me?.id ?? guestThread;
    if (!who) return;
    const where = !me ? { id: guestThread } : isStaff(me.role)
      ? { OR: [{ isTeam: true, ...(me.role === Role.ADMIN ? {} : { memberIds: { has: me.id } }) }, { isTeam: false, lastMessageAt: { gt: new Date(Date.now() - 14 * 86_400_000) } }] }
      : { userId: me.id };
    const rows = await this.prisma.supportThread.findMany({ where, select: { id: true, lastMessageAt: true, receipts: true }, orderBy: { lastMessageAt: 'desc' }, take: 40 });
    for (const t of rows) {
      const d = ((t.receipts ?? {}) as Record<string, Receipt>)[who]?.d;
      if (!d || new Date(d) < t.lastMessageAt) await this.mark(t.id, [who], false);
    }
  }

  /**
   * Emails every admin and assistant when someone writes in the support chat. At most one email per conversation per
   * 10 minutes (claimed in NotificationLog, so restarts and several servers never double-send): the live alert and the
   * inbox badge cover the messages in between.
   */
  private async emailStaff(threadId: string, message: Msg) {
    const bucket = Math.floor(Date.now() / (10 * 60_000));
    try { await this.prisma.notificationLog.create({ data: { kind: 'chat-new-message', key: `${threadId}:${bucket}` } }); } catch { return; }
    const t = await this.prisma.supportThread.findUnique({ where: { id: threadId }, select: { guestName: true, user: { select: { name: true } } } });
    const who = t?.user?.name ?? t?.guestName ?? 'A visitor';
    const staff = await this.prisma.user.findMany({ where: { role: { in: [Role.ADMIN, Role.ASSISTANT] }, emailNotifications: true }, select: { email: true } });
    const excerpt = (message.body || (message.fileName ? `📎 ${message.fileName}` : '')).slice(0, 300);
    const link = `${this.config.get<string>('FRONTEND_URL', 'http://localhost:3000')}/dashboard/inbox`;
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const m = {
      subject: `New support message from ${who}`,
      text: `${who} wrote in the Codiq support chat:\n\n"${excerpt}"\n\nReply here: ${link}`,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><p><b>${esc(who)}</b> wrote in the Codiq support chat:</p><blockquote style="margin:12px 0;padding:10px 14px;background:#f4f2ec;border-radius:8px">${esc(excerpt)}</blockquote><p><a href="${link}" style="background:#111;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open the inbox</a></p></div>`,
    };
    for (const u of staff) { await this.mail.sendTemplate(u.email, m); await new Promise((r) => setTimeout(r, 600)); }
  }

  /** Sets (or, with null, removes) one person's reaction to a message and tells everyone in the chat. */
  private async react(messageId: string, t: Room, who: string, emoji: string | null) {
    if (emoji) await this.prisma.$executeRaw`UPDATE "SupportChatMessage" SET "reactions" = "reactions" || jsonb_build_object(${who}::text, ${emoji}::text) WHERE "id" = ${messageId}`;
    else await this.prisma.$executeRaw`UPDATE "SupportChatMessage" SET "reactions" = "reactions" - ${who}::text WHERE "id" = ${messageId}`;
    const row = await this.prisma.supportChatMessage.findUnique({ where: { id: messageId }, select: { reactions: true } });
    this.server.to(roomsFor(t)).emit('chat:reactions', { threadId: t.id, messageId, reactions: await reactionsOut(this.prisma, row?.reactions) });
  }

  /** Tells the inbox and the chat's owner that it was emptied or deleted, so open screens update at once. */
  announceCleared(t: Room) { this.server.to(roomsFor(t)).emit('chat:cleared', { threadId: t.id }); return this.pushThread(t.id); }
  announceRemoved(t: Room) { this.server.to(roomsFor(t)).emit('chat:cleared', { threadId: t.id }); this.server.to(t.isTeam ? roomsFor(t) : STAFF_ROOM).emit('chat:removed', { threadId: t.id }); }
  /** People taken out of a group lose it from their inbox at once; everyone left gets the new member list. */
  async announceMembers(id: string, removed: string[]) {
    if (removed.length) this.server.to(removed.map((u) => `member:${u}`)).except(ADMIN_ROOM).emit('chat:removed', { threadId: id });
    await this.pushThread(id);
  }
  announceThread(id: string) { return this.pushThread(id); }

  /** Sends the thread's latest summary to the staff inbox and to the thread's owner. */
  private async pushThread(threadId: string) {
    const t = await this.prisma.supportThread.findUnique({ where: { id: threadId }, include: { user: { select: userSelect }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    if (!t) return;
    this.server.to(roomsFor(t)).emit('chat:thread', summarize(t));
  }
}

class ChatError extends Error {}

const summarize = (t: { id: string; isTeam: boolean; title: string | null; imageKey: string | null; memberIds: string[]; status: SupportStatus; lastMessageAt: Date; unreadForStaff: number; unreadForUser: number; userId: string | null; guestName: string | null; guestContact: string | null; user: Parameters<typeof shapeUser>[0] | null; messages: { body: string; fromStaff: boolean; fileName?: string | null }[] }) => ({
  id: t.id, team: t.isTeam, memberIds: t.isTeam ? t.memberIds : undefined, status: t.status, lastMessageAt: t.lastMessageAt, unreadForStaff: t.unreadForStaff, unreadForUser: t.unreadForUser,
  user: t.isTeam ? { id: `t_${t.id}`, name: t.title ?? 'Team', email: '', phone: null, role: 'team', avatar: t.imageKey ? `/api/support/inbox/team/${t.id}/image?v=${encodeURIComponent(t.imageKey.slice(-20))}` : null } : t.user ? shapeUser(t.user) : { id: `g_${t.id}`, name: t.guestName ?? 'Visitor', email: t.guestContact ?? '', phone: null, role: 'visitor', avatar: null },
  last: t.messages[0] ? { body: (t.messages[0].body || (t.messages[0].fileName ? `📎 ${t.messages[0].fileName}` : '')).slice(0, 120), fromStaff: t.messages[0].fromStaff } : null,
});

/** History for the signed-in user's own conversation (the live part goes over the socket). */
@Controller('support')
class SupportController {
  constructor(private prisma: PrismaService) {}

  @Get('chat')
  async mine(@CurrentUser() u: AuthUser) {
    const thread = await this.prisma.supportThread.findFirst({ where: { userId: u.id }, orderBy: { lastMessageAt: 'desc' } });
    if (!thread) return { thread: null, messages: [] };
    const messages = await this.prisma.supportChatMessage.findMany({ where: { threadId: thread.id }, orderBy: { createdAt: 'asc' }, take: 300 });
    return { thread: { id: thread.id, status: thread.status, unreadForUser: thread.unreadForUser }, messages: await withSenders(this.prisma, messages), receipts: await readers(this.prisma, thread.receipts) };
  }
}

/** The staff inbox. Lives outside /admin so assistants can use it too. */
@Controller('support')
class GuestChatController {
  constructor(private prisma: PrismaService) {}

  /** A visitor reloading the page: the key from their browser identifies their conversation. */
  @Public()
  @Get('guest-chat')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async history(@Headers('x-guest-key') key?: string) {
    const thread = key ? await this.prisma.supportThread.findUnique({ where: { guestKey: key } }) : null;
    if (!thread) return { thread: null, messages: [] };
    const messages = await this.prisma.supportChatMessage.findMany({ where: { threadId: thread.id }, orderBy: { createdAt: 'asc' }, take: GUEST_MAX_MESSAGES });
    return { thread: { id: thread.id, status: thread.status, unreadForUser: thread.unreadForUser }, messages: await withSenders(this.prisma, messages), receipts: await readers(this.prisma, thread.receipts) };
  }
}

@Roles(Role.ADMIN, Role.ASSISTANT)
@Controller('support/inbox')
class SupportInboxController {
  constructor(private prisma: PrismaService, private gateway: SupportGateway, private storage: StorageService) {}

  /** Admins and assistants who can be put in a team group. */
  @Roles(Role.ADMIN)
  @Get('staff')
  async staff() {
    const rows = await this.prisma.user.findMany({ where: { role: { in: [Role.ADMIN, Role.ASSISTANT] } }, orderBy: { name: 'asc' }, select: userSelect });
    return rows.map(shapeUser);
  }

  /** A group chat for chosen admins and assistants. The admin who creates it is always in it. */
  @Roles(Role.ADMIN)
  @Post('team')
  @HttpCode(200)
  async createTeam(@CurrentUser() me: AuthUser, @Body() b: { title?: unknown; memberIds?: unknown }) {
    const title = typeof b?.title === 'string' ? b.title.trim() : '';
    if (title.length < 2 || title.length > 60) throw new BadRequestException('Name the group (2 to 60 characters)');
    const memberIds = await this.validMembers([me.id, ...(Array.isArray(b?.memberIds) ? b.memberIds : [])]);
    const t = await this.prisma.supportThread.create({ data: { isTeam: true, title, memberIds } });
    await this.gateway.announceThread(t.id);
    return this.summary(t.id);
  }

  /** Renames a group and/or changes its picture (imageKey: an uploaded "avatar" file, or null to remove it). */
  @Roles(Role.ADMIN)
  @Patch('team/:id')
  async editTeam(@CurrentUser() me: AuthUser, @Param('id') id: string, @Body() b: { title?: unknown; imageKey?: unknown }) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, select: { isTeam: true, imageKey: true } });
    if (!t?.isTeam) throw new NotFoundException('Group not found');
    const data: { title?: string; imageKey?: string | null } = {};
    if (b?.title !== undefined) {
      const title = typeof b.title === 'string' ? b.title.trim() : '';
      if (title.length < 2 || title.length > 60) throw new BadRequestException('Name the group (2 to 60 characters)');
      data.title = title;
    }
    if (b?.imageKey !== undefined) {
      if (b.imageKey !== null && (typeof b.imageKey !== 'string' || !b.imageKey.startsWith(`avatar/${me.id}/`))) throw new BadRequestException('Upload the picture first');
      data.imageKey = b.imageKey as string | null;
    }
    await this.prisma.supportThread.update({ where: { id }, data });
    if (data.imageKey !== undefined && t.imageKey && t.imageKey !== data.imageKey) await this.storage.remove(t.imageKey).catch(() => null);
    await this.gateway.announceThread(id);
    return this.summary(id);
  }

  @Get('team/:id/image')
  async teamImage(@CurrentUser() me: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, select: { isTeam: true, imageKey: true, memberIds: true } });
    if (!t?.isTeam || !t.imageKey || (me.role !== Role.ADMIN && !t.memberIds.includes(me.id))) throw new NotFoundException();
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.redirect(302, await this.storage.downloadUrl(t.imageKey));
  }

  /** Replaces a group's member list. Only admins and assistants can be members. */
  @Roles(Role.ADMIN)
  @Patch('team/:id/members')
  async setMembers(@Param('id') id: string, @Body() b: { memberIds?: unknown }) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, select: { isTeam: true, memberIds: true } });
    if (!t?.isTeam) throw new NotFoundException('Group not found');
    if (!Array.isArray(b?.memberIds)) throw new BadRequestException('memberIds is required');
    const memberIds = await this.validMembers(b.memberIds);
    if (!memberIds.length) throw new BadRequestException('A group needs at least one member. Delete the group instead.');
    await this.prisma.supportThread.update({ where: { id }, data: { memberIds } });
    await this.gateway.announceMembers(id, t.memberIds.filter((u) => !memberIds.includes(u)));
    return this.summary(id);
  }

  private async validMembers(ids: unknown[]) {
    const wanted = [...new Set(ids.filter((x): x is string => typeof x === 'string'))].slice(0, 200);
    const ok = await this.prisma.user.findMany({ where: { id: { in: wanted }, role: { in: [Role.ADMIN, Role.ASSISTANT] } }, select: { id: true } });
    if (ok.length !== wanted.length) throw new BadRequestException('Only admins and assistants can be in a team group');
    return wanted;
  }

  /** Deletes every message but keeps the conversation (and the person) in the inbox. */
  @Roles(Role.ADMIN)
  @Post(':id/clear')
  @HttpCode(200)
  async clear(@Param('id') id: string) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, select: { id: true, userId: true, isTeam: true, memberIds: true } });
    if (!t) throw new NotFoundException('Conversation not found');
    const files = await this.prisma.supportChatMessage.findMany({ where: { threadId: id, fileKey: { not: null } }, select: { fileKey: true } });
    await this.prisma.$transaction([
      this.prisma.supportChatMessage.deleteMany({ where: { threadId: id } }),
      this.prisma.supportThread.update({ where: { id }, data: { unreadForStaff: 0, unreadForUser: 0 } }),
    ]);
    await Promise.all(files.map((f) => this.storage.remove(f.fileKey!)));
    await this.gateway.announceCleared(t);
    return this.summary(id);
  }

  /** Deletes the conversation and all its messages. A visitor's saved chat key stops working. */
  @Roles(Role.ADMIN)
  @Delete(':id')
  async remove(@Param('id') id: string) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, select: { id: true, userId: true, isTeam: true, memberIds: true } });
    if (!t) throw new NotFoundException('Conversation not found');
    const files = await this.prisma.supportChatMessage.findMany({ where: { threadId: id, fileKey: { not: null } }, select: { fileKey: true } });
    await Promise.all(files.map((f) => this.storage.remove(f.fileKey!)));
    const gone = await this.prisma.supportThread.delete({ where: { id }, select: { imageKey: true } });
    if (gone.imageKey) await this.storage.remove(gone.imageKey).catch(() => null);
    this.gateway.announceRemoved(t);
    return { ok: true };
  }

  private async summary(id: string) {
    return summarize(await this.prisma.supportThread.findUniqueOrThrow({ where: { id }, include: { user: { select: userSelect }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } } }));
  }

  @Get()
  async list(@CurrentUser() me: AuthUser) {
    const rows = await this.prisma.supportThread.findMany({
      where: me.role === Role.ADMIN ? {} : { OR: [{ isTeam: false }, { memberIds: { has: me.id } }] },
      orderBy: [{ status: 'asc' }, { lastMessageAt: 'desc' }], take: 300,
      include: { user: { select: userSelect }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    return rows.map(summarize);
  }

  /** Who is online now, who has a chat open, and when everyone was last seen. */
  /**
   * The overview card: totals, plus a short list (people online now, then the last few seen). Never the whole user table:
   * the counts come from memory and the lists are capped, so this stays fast with any number of users.
   */
  @Get('presence')
  async presence() {
    const p = this.gateway.presence();
    const online = new Set(p.online), inChat = new Set(p.inChat);
    const here = p.online.slice(0, 40);
    const [onlineUsers, recent] = await Promise.all([
      here.length ? this.prisma.user.findMany({ where: { id: { in: here } }, orderBy: { name: 'asc' }, select: { ...userSelect, lastSeenAt: true } }) : [],
      this.prisma.user.findMany({ where: { lastSeenAt: { not: null }, id: { notIn: p.online.slice(0, 500) } }, orderBy: { lastSeenAt: 'desc' }, take: 8, select: { ...userSelect, lastSeenAt: true } }),
    ]);
    return {
      onlineCount: online.size, inChatCount: inChat.size, guestsOnline: p.guestsOnline, guestsInChat: p.guestsInChat,
      users: [...onlineUsers, ...recent].map(({ lastSeenAt, ...u }) => ({ ...shapeUser(u), lastSeenAt, online: online.has(u.id), inChat: inChat.has(u.id) })),
    };
  }

  /** Presence of just the people on screen (a page of users, the open chat). At most 100 ids. */
  @Get('presence/lookup')
  async presenceLookup(@Query('ids') ids = '') {
    const list = [...new Set(ids.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 100);
    if (!list.length) return [];
    const p = this.gateway.presence();
    const online = new Set(p.online), inChat = new Set(p.inChat);
    const rows = await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, lastSeenAt: true } });
    return rows.map((u) => ({ id: u.id, lastSeenAt: u.lastSeenAt, online: online.has(u.id), inChat: inChat.has(u.id) }));
  }

  /** Find anyone with an account by name, email or phone, to start or continue a conversation with them. */
  @Get('users')
  async searchUsers(@CurrentUser() me: AuthUser, @Query('q') q = '') {
    const term = q.trim().slice(0, 80);
    if (term.length < 2) return [];
    const digits = term.replace(/\D/g, '');
    const users = await this.prisma.user.findMany({
      where: {
        id: { not: me.id },
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
        ],
      },
      orderBy: { name: 'asc' }, take: 20, select: userSelect,
    });
    const threads = await this.prisma.supportThread.findMany({ where: { userId: { in: users.map((u) => u.id) } }, orderBy: { lastMessageAt: 'desc' }, select: { id: true, userId: true } });
    const latest = new Map<string, string>();
    for (const t of threads) if (t.userId && !latest.has(t.userId)) latest.set(t.userId, t.id);
    return users.map((u) => ({ ...shapeUser(u), threadId: latest.get(u.id) ?? null }));
  }

  /** Opens the user's latest conversation, or starts an empty one that staff write first in. */
  @Post('start')
  @HttpCode(200)
  async start(@Body() b: { userId?: unknown }) {
    if (typeof b?.userId !== 'string') throw new BadRequestException('userId is required');
    const user = await this.prisma.user.findUnique({ where: { id: b.userId }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');
    const existing = await this.prisma.supportThread.findFirst({ where: { userId: user.id }, orderBy: { lastMessageAt: 'desc' }, select: { id: true } });
    const id = existing?.id ?? (await this.prisma.supportThread.create({ data: { userId: user.id }, select: { id: true } })).id;
    const t = await this.prisma.supportThread.findUniqueOrThrow({ where: { id }, include: { user: { select: userSelect }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    return summarize(t);
  }

  @Get(':id')
  async one(@CurrentUser() me: AuthUser, @Param('id') id: string) {
    const t = await this.prisma.supportThread.findUnique({ where: { id }, include: { user: { select: userSelect }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    if (!t || (t.isTeam && me.role !== Role.ADMIN && !t.memberIds.includes(me.id))) throw new NotFoundException('Conversation not found');
    const messages = await this.prisma.supportChatMessage.findMany({ where: { threadId: id }, orderBy: { createdAt: 'asc' }, take: 500 });
    return { thread: summarize(t), messages: await withSenders(this.prisma, messages), receipts: await readers(this.prisma, t.receipts) };
  }
}

/** Opening chat files, and the admin review of files the automatic check did not pass. */
@Controller('support/files')
class ChatFilesController {
  constructor(private prisma: PrismaService, private storage: StorageService, private gateway: SupportGateway) {}

  /** Files waiting for a decision (FLAGGED, REVIEW, PENDING) or already decided. Newest first. */
  @Roles(Role.ADMIN)
  @Get()
  async list(@Query('status') status?: string) {
    const valid = ['PENDING', 'SAFE', 'FLAGGED', 'REVIEW', 'REMOVED'];
    const where = status && valid.includes(status) ? { fileCheck: status as FileCheck } : { fileCheck: { in: ['FLAGGED', 'REVIEW'] as FileCheck[] } };
    const rows = await this.prisma.supportChatMessage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { thread: { select: { id: true, isTeam: true, title: true, guestName: true, user: { select: { name: true } } } } } });
    const withS = await withSenders(this.prisma, rows);
    return withS.map((m, i) => ({ ...m, checkedAt: rows[i].fileCheckedAt, checkedBy: rows[i].fileCheckedBy, chat: rows[i].thread.isTeam ? rows[i].thread.title ?? 'Team' : rows[i].thread.user?.name ?? rows[i].thread.guestName ?? 'Visitor' }));
  }

  @Roles(Role.ADMIN)
  @Get('counts')
  async counts() {
    const rows = await this.prisma.supportChatMessage.groupBy({ by: ['fileCheck'], where: { fileCheck: { not: null } }, _count: true });
    return Object.fromEntries(rows.map((r) => [r.fileCheck, r._count]));
  }

  /** An admin approves a file (everyone can see it) or removes it (deleted from storage). */
  @Roles(Role.ADMIN)
  @Patch(':id')
  async decide(@CurrentUser() me: AuthUser, @Param('id') id: string, @Body() b: { decision?: unknown }) {
    if (b?.decision !== 'SAFE' && b?.decision !== 'REMOVE') throw new BadRequestException('decision must be SAFE or REMOVE');
    const m = await this.prisma.supportChatMessage.findUnique({ where: { id } });
    if (!m?.fileCheck) throw new NotFoundException('File not found');
    if (b.decision === 'REMOVE' && m.fileKey) await this.storage.remove(m.fileKey);
    const updated = await this.prisma.supportChatMessage.update({
      where: { id },
      data: b.decision === 'SAFE'
        ? { fileCheck: 'SAFE', fileCheckNote: `Approved by an admin${m.fileCheckNote ? `. Check said: ${m.fileCheckNote}` : ''}`.slice(0, 400), fileCheckedAt: new Date(), fileCheckedBy: me.id }
        : { fileCheck: 'REMOVED', fileKey: null, fileCheckNote: 'Removed by an admin', fileCheckedAt: new Date(), fileCheckedBy: me.id },
    });
    await this.gateway.announceUpdate(updated);
    return { ok: true };
  }

  /** Opens a chat file. Until it passes the check, only the sender and admins/assistants can open it. */
  @Get(':id')
  async open(@CurrentUser() me: AuthUser, @Param('id') id: string, @Res() res: Response, @Headers('x-client') client?: string) {
    const m = await this.prisma.supportChatMessage.findUnique({ where: { id }, include: { thread: { select: { userId: true, isTeam: true, memberIds: true } } } });
    if (!m?.fileKey) throw new NotFoundException();
    const staff = isStaff(me.role);
    const inChat = m.thread.isTeam ? me.role === Role.ADMIN || m.thread.memberIds.includes(me.id) : staff || m.thread.userId === me.id;
    if (!inChat) throw new NotFoundException();
    if (m.fileCheck !== 'SAFE' && m.senderId !== me.id && !staff) throw new NotFoundException();
    res.setHeader('Cache-Control', 'private, max-age=300');
    const inline = /^image\//.test(m.fileType ?? '') || m.fileType === 'application/pdf';
    const url = inline ? await this.storage.inlineUrl(m.fileKey) : await this.storage.downloadUrl(m.fileKey, m.fileName ?? undefined);
    // The mobile app cannot follow a redirect with its bearer token safely: it asks for the signed link itself
    if (client === 'mobile') return res.json({ url });
    return res.redirect(302, url);
  }
}

@Module({ imports: [JwtModule.register({})], controllers: [SupportController, GuestChatController, SupportInboxController, ChatFilesController], providers: [SupportGateway, FileCheckService] })
export class SupportModule {}
