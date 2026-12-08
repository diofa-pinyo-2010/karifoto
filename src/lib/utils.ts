import { clsx, type ClassValue } from 'clsx';
import { addDays, format, isWeekend, parseISO } from 'date-fns';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { twMerge } from 'tailwind-merge';

import {
  isLightPlayChargeable,
  PHOTO_DELIVERY_DEADLINE_DAYS_AFTER_CLIENT_MADE_SELECTION,
  PHOTO_DELIVERY_DEADLINE_DAYS_AFTER_CLIENT_MADE_SELECTION_EXPRESS,
  SETTLES_BALANCE,
  STUDIO_ADDRESS,
  STUDIO_TZ,
} from '@/lib/constants';

import type { LedgerEntry } from '@/generated/prisma/client';
import type { Package } from '@/generated/prisma/enums';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const hufToCents = (huf: number) => Math.round(huf) * 100;
export const centsToHuf = (cents: number) => Math.round(cents / 100);

export const formatMoney = (cents: number) => {
  return `${new Intl.NumberFormat('hu-HU', { useGrouping: 'always' }).format(centsToHuf(cents))} Ft`;
};

export const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** Two-letter avatar label: "Kovács Anna" → "KA", single word "Bence" → "BE". */
export const getInitials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2
      ? [Array.from(words[0])[0], Array.from(words[1])[0]]
      : Array.from(words[0] ?? '').slice(0, 2);

  return letters.join('').toLocaleUpperCase('hu-HU') || '?';
};

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: STUDIO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// e.g. 2026-12-13, for grouping/comparing by Budapest-local calendar day
export const getBudapestDayKey = (date: Date) => dayKeyFormatter.format(date);

// The instant a Budapest wall clock shows `time` (HH:mm) on `dayKey`
// (yyyy-MM-dd) — independent of the browser's timezone.
export const fromBudapestDayAndTime = (dayKey: string, time: string) =>
  fromZonedTime(`${dayKey}T${time}:00`, STUDIO_TZ);

export const groupByDay = <T>(
  items: T[],
  getDate: (item: T) => Date,
): Map<string, T[]> => {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const dayKey = getBudapestDayKey(getDate(item));
    const daySlots = groups.get(dayKey);
    if (daySlots) {
      daySlots.push(item);
    } else {
      groups.set(dayKey, [item]);
    }
  }

  return groups;
};

export type GroupedSlots<T> = Map<string, T[]>;

function formatGoogleCalendarDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

export function generateAddToGoogleCalendarLink({
  title,
  description,
  startTime,
  endTime,
}: {
  title: string;
  description?: string;
  startTime: Date;
  endTime: Date;
}) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${formatGoogleCalendarDate(startTime)}/${formatGoogleCalendarDate(endTime)}`,
    ...(description && { details: description }),
    location: STUDIO_ADDRESS,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// How long a shooting blocks the studio calendar (staff event and the client's
// "add to calendar" link). Not the advertised `durationMinutes`: PARTY needs
// extra room, and a paid light play adds 10 min to MINI/CLASSIC.
const CALENDAR_DURATION_MINUTES: Record<Package, number> = {
  MINI: 30,
  CLASSIC: 40,
  FAMILY: 50,
  PARTY: 120,
};
const LIGHT_PLAY_EXTRA_MINUTES = 10;

export function getShootingEndTime(
  startTime: Date,
  pkg: Package,
  isLightPlaySelected: boolean,
) {
  const minutes =
    CALENDAR_DURATION_MINUTES[pkg] +
    (isLightPlayChargeable(pkg) && isLightPlaySelected
      ? LIGHT_PLAY_EXTRA_MINUTES
      : 0);

  return new Date(startTime.getTime() + minutes * 60_000);
}

// The "add to my calendar" link sent to clients in booking/reschedule emails.
export function generateClientShootingCalendarLink(
  startTime: Date,
  endTime: Date,
) {
  return generateAddToGoogleCalendarLink({
    title: 'Karifoto • Karácsonyi fotózás 🎄',
    description:
      'Ez a naptáresemény csak a te kényelmedet szolgálja, a Karifoto csapata nem tudja módosítani. Ha megváltozna az időpontod, új linket fogunk küldeni, ezt pedig neked kell törölnöd.',
    startTime,
    endTime,
  });
}

/**
 * Use it with `lt` because `end` is the firs moment of the next day.
 * @example
 * ```ts
 * const times = await prisma.shooting.findMany({
 *   where: {
 *     timeSlot: { startTime: { gte: start, lt: end } }
 *   }
 * })
 * ```
 */
export function dayBounds(datetime: Date) {
  // 1. Which calendar day is this moment in the studio's timezone?
  const day = formatInTimeZone(datetime, STUDIO_TZ, 'yyyy-MM-dd');
  const nextDay = format(addDays(parseISO(day), 1), 'yyyy-MM-dd');

  // 2. Midnight at the start of that day, and midnight at the start of the next
  return {
    start: fromZonedTime(`${day}T00:00:00`, STUDIO_TZ),
    end: fromZonedTime(`${nextDay}T00:00:00`, STUDIO_TZ),
  };
}

export function isBalanceCollected(ledgerEntries: LedgerEntry[]) {
  return ledgerEntries.some((entry) => SETTLES_BALANCE[entry.category]);
}

export function isWeekday(date: Date) {
  return !isWeekend(toZonedTime(date, STUDIO_TZ));
}

export function isWeekdayKey(dayKey: string) {
  return !isWeekend(parseISO(dayKey));
}

export function getDeliveryDeadline(
  selectionCompletedAt: Date,
  isExpressPostProduction: boolean,
) {
  return addDays(
    selectionCompletedAt,
    isExpressPostProduction
      ? PHOTO_DELIVERY_DEADLINE_DAYS_AFTER_CLIENT_MADE_SELECTION_EXPRESS
      : PHOTO_DELIVERY_DEADLINE_DAYS_AFTER_CLIENT_MADE_SELECTION,
  );
}

/** `https://www.picdrop.com/a/b` → `www.picdrop.com`; a non-URL comes back unchanged. */
export function getUrlHostname(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return value;
  }
}

/** Üres sorral elválasztott bekezdésekre bontja a szöveget (pl. öltözködési tippek). */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
}
