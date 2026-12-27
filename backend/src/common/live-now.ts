import { Prisma, Role } from '@prisma/client';

const MIN = 60_000;
const OPENS_BEFORE_MS = 15 * MIN;
/** A class nobody remembered to end stops showing as live this long after its planned end */
const FORGOTTEN_AFTER_MS = 12 * 60 * MIN;
/** Seen this recently = still inside (the classroom reports every 30 seconds) */
const INSIDE_MS = 10 * MIN;

/** Select this as `attendance` next to a session: when a host or co-host was last in the class, or no row if none ever came. */
export const hostInClass = () => ({
  where: { removedAt: null, OR: [{ cohost: true }, { user: { role: { in: [Role.ADMIN, Role.INSTRUCTOR] } } }] },
  select: { lastSeenAt: true },
  orderBy: { lastSeenAt: 'desc' },
  take: 1,
}) satisfies Prisma.Session$attendanceArgs;

/**
 * Open from 15 minutes before the start until the host ends the class, however long it runs and even if the host steps out.
 * Without an End: a class no host came to closes at its planned end, and one the host forgot to end closes 12 hours after it.
 */
export function isLiveNow(s: { type?: string; startsAt: Date | null; durationMin: number; endedAt: Date | null; attendance: { lastSeenAt: Date }[] }, at = new Date()) {
  if ((s.type && s.type !== 'LIVE') || s.endedAt || !s.startsAt) return false;
  const now = at.getTime(), opens = s.startsAt.getTime() - OPENS_BEFORE_MS, end = s.startsAt.getTime() + s.durationMin * MIN;
  if (now < opens) return false;
  if (now <= end) return true;
  const host = s.attendance[0]?.lastSeenAt.getTime();
  if (!host || host < opens) return false; // no host, or only from before the class was moved to a new date
  return now <= end + FORGOTTEN_AFTER_MS || now - host <= INSIDE_MS;
}
