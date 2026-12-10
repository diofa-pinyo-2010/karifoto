import 'server-only';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';

import {
  BookingIntentStatus,
  LedgerEntryCategory,
  PhotoShootingStatus,
  Prisma,
  StaffProfileRole,
} from '@/generated/prisma/client';
import {
  ADMIN_STATS_TAG,
  buildAdminStats,
  buildExpenseItems,
} from '@/lib/admin-stats';
import {
  AUTOMATIC_EARLY_BIRD_ENABLED,
  LEDGER_ENTRY_CATEGORY_SIDE,
  SITE_SETTINGS_TABLE_ID,
  UPCOMING_SHOOTINGS_TO_SHOW,
  UUID_RE,
} from '@/lib/constants';
import { getPortalAccess, verifySession } from '@/lib/dal';
import { dbDateToDayKey, earlyBirdDeadlineFromDayKey } from '@/lib/early-bird';
import { isGiftTransferable } from '@/lib/gift';
import { PIPELINE_STATUSES } from '@/lib/pipeline';
import { prisma } from '@/lib/prisma';
import {
  PUBLIC_TIME_SLOTS_TAG,
  splitPublicTimeSlots,
} from '@/lib/public-time-slots';
import { SHOOTING_ORDER_BY, type ShootingOrder } from '@/lib/shooting-order';
import { calculateOwnShootingFees, summarizeStaffFees } from '@/lib/staff-fees';
import { buildStaffAccount } from '@/lib/staff-ledger';
import { OPEN_STATUSES } from '@/lib/sumup/reconcile';
import { dayBounds } from '@/lib/utils';
import { loadStaffLedger } from '@/server/load-staff-ledger';
import { calculatePricing } from '@/server/pricing';

import type { MentionCandidate } from '@/lib/mentions';

const photoShootingWithClientInclude = {
  include: {
    client: { include: { owner: true } },
    timeSlot: { select: { startTime: true } },
    photographer: { select: { nickname: true } },
  },
} satisfies Prisma.PhotoShootingDefaultArgs;

type PhotoShootingWithClient = Prisma.PhotoShootingGetPayload<
  typeof photoShootingWithClientInclude
>;

export async function fetchUpcomingPhotoShootings(): Promise<
  (PhotoShootingWithClient & { sequenceNumber: number })[]
> {
  await verifySession();

  const shootings = await prisma.photoShooting.findMany({
    where: {
      AND: {
        timeSlot: { endTime: { gte: new Date() } },
        status: {
          notIn: [PhotoShootingStatus.COMPLETED, PhotoShootingStatus.CANCELLED],
        },
      },
    },
    take: UPCOMING_SHOOTINGS_TO_SHOW,
    orderBy: { timeSlot: { startTime: 'asc' } },
    ...photoShootingWithClientInclude,
  });

  return withSequenceNumbers(shootings);
}

/**
 * The day's shootings for /admin/today, every status except cancelled, in
 * start order.
 */
export async function fetchTodayPhotoShootings(): Promise<
  (PhotoShootingWithClient & { sequenceNumber: number })[]
> {
  await verifySession();

  const today = dayBounds(new Date());
  const shootings = await prisma.photoShooting.findMany({
    where: {
      timeSlot: { startTime: { gte: today.start, lt: today.end } },
      status: { not: PhotoShootingStatus.CANCELLED },
    },
    orderBy: { timeSlot: { startTime: 'asc' } },
    ...photoShootingWithClientInclude,
  });

  return withSequenceNumbers(shootings);
}

async function withSequenceNumbers(shootings: PhotoShootingWithClient[]) {
  if (shootings.length === 0) return [];

  // The list itself is the boundary: everything before its first item has
  // already happened, so the sequence continues from that count.
  const precedingCount = await prisma.photoShooting.count({
    where: {
      timeSlot: { startTime: { lt: shootings[0].timeSlot.startTime } },
      status: { not: PhotoShootingStatus.CANCELLED },
    },
  });

  return shootings.map((shooting, index) => ({
    ...shooting,
    sequenceNumber: precedingCount + index + 1,
  }));
}

// A fotós munkája a nyers képek feltöltésével és a válogatós e-mail
// kiküldésével ér véget; az utómunkásé akkor kezdődik, amikor az ügyfél
// visszaküldte a válogatását.
export async function fetchOwnPhotoShootings() {
  const { staffProfile } = await verifySession();

  const [asPhotographer, asEditor] = await Promise.all([
    prisma.photoShooting.findMany({
      where: {
        photographerId: staffProfile.id,
        status: { not: PhotoShootingStatus.CANCELLED },
        OR: [{ rawImagesUrl: null }, { selectionRequestedAt: null }],
      },
      orderBy: { timeSlot: { startTime: 'asc' } },
      ...photoShootingWithClientInclude,
    }),
    prisma.photoShooting.findMany({
      where: {
        editorId: staffProfile.id,
        selectionCompletedAt: { not: null },
        status: {
          notIn: [PhotoShootingStatus.COMPLETED, PhotoShootingStatus.CANCELLED],
        },
      },
      orderBy: { timeSlot: { startTime: 'asc' } },
      ...photoShootingWithClientInclude,
    }),
  ]);

  return { asPhotographer, asEditor };
}

export async function fetchOwnStaffFees() {
  const { staffProfile } = await verifySession();

  const shootings = await prisma.photoShooting.findMany({
    where: {
      status: { not: PhotoShootingStatus.CANCELLED },
      OR: [{ photographerId: staffProfile.id }, { editorId: staffProfile.id }],
    },
    include: {
      pricing: true,
      ledgerEntries: {
        where: {
          staffProfileId: staffProfile.id,
          category: {
            in: [
              LedgerEntryCategory.EXPENSE_PHOTOGRAPHER_FEE,
              LedgerEntryCategory.EXPENSE_EDITOR_FEE,
            ],
          },
        },
        select: { category: true, amountInCents: true, staffProfileId: true },
      },
    },
  });

  return summarizeStaffFees(staffProfile.id, shootings);
}

export async function fetchOwnPhotoShootingsWithFees() {
  const { staffProfile } = await verifySession();

  const shootings = await prisma.photoShooting.findMany({
    where: {
      OR: [{ photographerId: staffProfile.id }, { editorId: staffProfile.id }],
    },
    orderBy: { timeSlot: { startTime: 'asc' } },
    include: {
      client: { include: { owner: { select: { name: true } } } },
      timeSlot: { select: { startTime: true } },
      pricing: true,
      photographer: { select: { nickname: true } },
      editor: { select: { nickname: true } },
    },
  });

  return {
    staffProfileId: staffProfile.id,
    rows: shootings.map((shooting) => ({
      shooting,
      fees: calculateOwnShootingFees(staffProfile.id, shooting),
    })),
  };
}

export async function fetchPipelinePhotoShootings() {
  await verifySession();

  return prisma.photoShooting.findMany({
    where: { status: { in: PIPELINE_STATUSES } },
    orderBy: [
      { isExpressPostProduction: 'desc' },
      { timeSlot: { startTime: 'asc' } },
    ],
    include: {
      ...photoShootingWithClientInclude.include,
      photographer: { select: { nickname: true } },
      editor: { select: { nickname: true } },
    },
  });
}

export async function countPhotoShootingTotals() {
  await verifySession();

  const [booked, completed] = await Promise.all([
    prisma.photoShooting.count({
      where: { status: { not: PhotoShootingStatus.CANCELLED } },
    }),
    prisma.photoShooting.count({
      where: { status: PhotoShootingStatus.COMPLETED },
    }),
  ]);
  return { booked, completed };
}

export async function fetchAllPhotoShootings({
  search,
  order,
  status,
}: {
  search: string;
  order: ShootingOrder;
  status: PhotoShootingStatus | null;
}): Promise<PhotoShootingWithClient[]> {
  await verifySession();

  return prisma.photoShooting.findMany({
    where: {
      ...(search && {
        client: {
          owner: {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
            ],
          },
        },
      }),
      ...(status && { status }),
    },
    orderBy: SHOOTING_ORDER_BY[order],
    ...photoShootingWithClientInclude,
  });
}

// A lemondott fotózás sávja a fotózáshoz kötve marad, de az idősáv-listákban
// nem jelenik meg: lemondáskor egy új, rejtett sáv veszi át a helyét
// (`cancelPhotoShooting`).
const WITHOUT_CANCELLED_SHOOTING = {
  OR: [{ photoShooting: null }, { photoShooting: { cancelledAt: null } }],
} satisfies Prisma.TimeSlotWhereInput;

const timeSlotsPublicSelect = {
  select: {
    id: true,
    startTime: true,
    revealed: true,
    photoShooting: { select: { id: true } },
    allowedPackages: true,
  },
} satisfies Prisma.TimeSlotDefaultArgs;

export type TimeSlotPublic = Prisma.TimeSlotGetPayload<
  typeof timeSlotsPublicSelect
>;

export async function getTimeSlot(id: string) {
  if (!UUID_RE.test(id)) return null;

  return prisma.timeSlot.findUnique({
    where: { id },
    ...timeSlotsPublicSelect,
  });
}

// Szándékosan hosszú: a Neon 5 perc tétlenség után alszik el, egy ≤5 perces
// TTL folyamatos forgalom mellett ébren tartaná. A frissességet az
// `invalidatePublicTimeSlots()` hívások adják minden íráskor; a TTL csak a
// kimaradt utakat (seed, kézi DB-módosítás) korlátozza.
const PUBLIC_TIME_SLOTS_REVALIDATE_SECONDS = 60 * 60;
// Növeld, ha a `timeSlotsPublicSelect` alakja változik! A Vercel Data Cache
// túléli a deployt, és a kulcs csak a callback forrásából + ebből áll.
const PUBLIC_TIME_SLOTS_CACHE_VERSION = 'v3';

/**
 * A főoldal mindkét foglalási szekciójának idősávjai egyetlen, cache-elt
 * lekérdezésben, hogy a látogatók (és a crawlerek) ne ébresszék fel az
 * adatbázist. Az alsó határ a feltöltés pillanatához kötött; a pontos,
 * kérésenkénti szűrést a `splitPublicTimeSlots()` végzi a cache-en kívül.
 *
 * Az early bird határnap is itt, a cache-en belül olvasódik ki, hogy a főoldal
 * ne kérdezze le külön a beállításokat; mentéskor a `setEarlyBirdDeadline()`
 * üríti ezt a cache-t.
 */
const getPublicTimeSlotsCached = unstable_cache(
  async () => {
    const now = new Date();
    const settings = await prisma.siteSettings.findUnique({
      where: { id: SITE_SETTINGS_TABLE_ID },
      select: { earlyBirdDeadline: true },
    });
    const deadlineDayKey = dbDateToDayKey(settings?.earlyBirdDeadline ?? null);
    const deadline = earlyBirdDeadlineFromDayKey(deadlineDayKey);

    const slots = await prisma.timeSlot.findMany({
      where: {
        startTime: { gte: deadline && deadline < now ? deadline : now },
        ...WITHOUT_CANCELLED_SHOOTING,
      },
      ...timeSlotsPublicSelect,
      orderBy: { startTime: 'asc' },
    });

    return { slots, deadlineDayKey };
  },
  [PUBLIC_TIME_SLOTS_TAG, PUBLIC_TIME_SLOTS_CACHE_VERSION],
  {
    tags: [PUBLIC_TIME_SLOTS_TAG],
    revalidate: PUBLIC_TIME_SLOTS_REVALIDATE_SECONDS,
  },
);

// Egy renderen belül a két szekció ugyanazt a felosztást kapja.
const getPublicTimeSlots = cache(async () => {
  const { slots, deadlineDayKey } = await getPublicTimeSlotsCached();
  return splitPublicTimeSlots(
    slots,
    new Date(),
    earlyBirdDeadlineFromDayKey(deadlineDayKey),
  );
});

export async function fetchTimeSlotsPublic(): Promise<TimeSlotPublic[]> {
  return (await getPublicTimeSlots()).normal;
}

export async function fetchEarlyBirdTimeSlotsPublic(): Promise<
  TimeSlotPublic[]
> {
  return (await getPublicTimeSlots()).earlyBird;
}

export async function fetchTimeSlotsAdmin() {
  await verifySession();

  return prisma.timeSlot.findMany({
    where: WITHOUT_CANCELLED_SHOOTING,
    select: {
      id: true,
      startTime: true,
      revealed: true,
      allowedPackages: true,
      photoShooting: {
        select: {
          id: true,
          package: true,
          isLightPlaySelected: true,
          client: { select: { owner: { select: { name: true } } } },
        },
      },
    },
    orderBy: { startTime: 'asc' },
  });
}

const photoShootingDetailSelect = {
  select: {
    id: true,
    status: true,
    cancelledAt: true,
    cancellationReason: true,
    completedAt: true,
    package: true,
    decorSet: true,
    isLightPlaySelected: true,
    numberOfGuests: true,
    numberOfPets: true,
    clientNote: true,
    giftCode: true,
    purchasedById: true,
    rawImagesUrl: true,
    finalImagesUrl: true,
    selectionRequestedAt: true,
    selectionCompletedAt: true,
    totalEditedImages: true,
    totalRetouchedImages: true,
    beautyRetouchNotes: true,
    isExpressPostProduction: true,
    client: {
      select: {
        id: true,
        owner: { select: { name: true, email: true, phoneNumber: true } },
      },
    },
    timeSlot: { select: { startTime: true } },
    photographer: {
      select: {
        id: true,
        nickname: true,
        owner: { select: { name: true, phoneNumber: true } },
      },
    },
    editor: {
      select: {
        id: true,
        nickname: true,
        owner: { select: { name: true, phoneNumber: true } },
      },
    },
    ledgerEntries: {
      select: {
        id: true,
        category: true,
        method: true,
        amountInCents: true,
        paymentIntent: true,
        invoice: { select: { type: true, publicUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    },
    pricing: true,
    adjustments: {
      select: {
        id: true,
        type: true,
        amountInCents: true,
        publicLabel: true,
        internalNote: true,
        createdBy: { select: { nickname: true } },
      },
    },
    sentEmails: {
      select: {
        id: true,
        subject: true,
        resendId: true,
        sentAt: true,
        to: true,
        type: true,
      },
      orderBy: { sentAt: 'desc' },
    },
    comments: {
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { nickname: true } },
      },
      orderBy: { createdAt: 'desc' },
    },
    // A nyitott kártyás fizetés: frissítés után a dialog ezt folytatja.
    sumupCheckoutAttempts: {
      where: { status: { in: OPEN_STATUSES } },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
      take: 1,
    },
  },
} satisfies Prisma.PhotoShootingDefaultArgs;

type PhotoShootingDetail = Prisma.PhotoShootingGetPayload<
  typeof photoShootingDetailSelect
>;

export async function getPhotoShooting(
  id: string,
): Promise<PhotoShootingDetail | null> {
  await verifySession();

  if (!UUID_RE.test(id)) return null;

  return prisma.photoShooting.findUnique({
    where: { id },
    ...photoShootingDetailSelect,
  });
}

// Everyone, including the viewer: their own name must resolve when others mention them
export async function fetchMentionableStaff(): Promise<MentionCandidate[]> {
  await verifySession();

  const staff = await prisma.staffProfile.findMany({
    select: { id: true, nickname: true, owner: { select: { name: true } } },
    orderBy: { owner: { name: 'asc' } },
  });

  return staff.map(({ id, nickname, owner }) => ({
    id,
    nickname,
    name: owner.name,
  }));
}

const photoShootingForClientPortalSelect = {
  select: {
    id: true,
    clientId: true,
    giftCode: true,
    client: { select: { owner: { select: { name: true } } } },
    status: true,
    cancelledAt: true,
    package: true,
    decorSet: true,
    isLightPlaySelected: true,
    numberOfGuests: true,
    numberOfPets: true,
    clientNote: true,
    timeSlot: { select: { startTime: true } },
    rawImagesUrl: true,
    finalImagesUrl: true,
    selectionCompletedAt: true,
    declaredEditedImages: true,
    declaredRetouchedImages: true,
    isExpressPostProduction: true,
    photographer: { select: { nickname: true } },
    // Beváltott ajándéknál az ügyfél csak a saját számláit látja
    // (`invoicesVisibleToClient`), ehhez kell a vásárló és a könyvelési sor.
    purchasedById: true,
    // Az Invoice-nak nincs createdAt-je, a számlaszám viszont növekvő.
    invoices: {
      select: {
        id: true,
        invoiceNumber: true,
        publicUrl: true,
        amountInCents: true,
        status: true,
        ledgerEntry: { select: { category: true } },
      },
      orderBy: { invoiceNumber: 'asc' },
    },
  },
} satisfies Prisma.PhotoShootingDefaultArgs;

export type PhotoShootingForClientPortal = Prisma.PhotoShootingGetPayload<
  typeof photoShootingForClientPortalSelect
>;

/*
 * Szándékosan NEM `verifySession()`, mint a fájl többi lekérdezése: az
 * staff-only és `/admin/login`-ra irányít, tehát minden ügyfelet kidobna a
 * saját portáljáról. A kaput a `getPortalAccess()` adja.
 *
 * A "nincs ilyen" és a "nem a tiéd" egyaránt `null`: a hívó mindkettőre 404-et
 * mutat, így a válasz nem árulja el, hogy létezik-e a másik fotózás.
 *
 * A sorrend miatt előbb olvasunk, aztán engedélyezünk: a jogosultság a fotózás
 * `clientId`-jához mérendő, amit csak a lekérdezés után ismerünk.
 */
export async function fetchPhotoShootingForClientPortal(
  photoShootingId: string,
) {
  if (!UUID_RE.test(photoShootingId)) return null;

  const photoShooting = await prisma.photoShooting.findUnique({
    where: { id: photoShootingId },
    ...photoShootingForClientPortalSelect,
  });

  if (photoShooting == null) return null;

  const access = await getPortalAccess(photoShooting.clientId);

  if (access == null) return null;

  return {
    ...photoShooting,
    totalToBePaidInCents: await fetchTotalToBePaidInCents(photoShootingId),
  };
}

/*
 * Külön lekérdezés, hogy az árazás belső adatai (pillanatkép, a vásárló
 * könyvelési sorai) ne kerüljenek bele a `PhotoShootingForClientPortal`
 * típusba — a portálnak csak a végösszeg kell. Szándékosan az összes bevételt
 * számolja, ajándéknál a vásárlóét is: ez a valódi hátralék.
 *
 * `null`, ha nincs árazási pillanatkép, amiből számolni lehetne.
 */
async function fetchTotalToBePaidInCents(photoShootingId: string) {
  const shooting = await prisma.photoShooting.findUnique({
    where: { id: photoShootingId },
    select: {
      package: true,
      isLightPlaySelected: true,
      numberOfGuests: true,
      numberOfPets: true,
      totalEditedImages: true,
      totalRetouchedImages: true,
      isExpressPostProduction: true,
      pricing: true,
      adjustments: {
        select: {
          id: true,
          type: true,
          amountInCents: true,
          publicLabel: true,
        },
      },
      ledgerEntries: { select: { category: true, amountInCents: true } },
    },
  });

  if (shooting?.pricing == null) return null;

  return calculatePricing({
    pricing: shooting.pricing,
    shooting,
    adjustments: shooting.adjustments,
    ledgerEntries: shooting.ledgerEntries,
  }).totalToBePaid;
}

/**
 * cache memoizes per request. If the booking-intent code and a page both call
 *  getSiteSettings() in one request, only one DB query runs. It's the same
 * pattern as in dal.ts.
 */
export const getSiteSettings = cache(async () => {
  const row = await prisma.siteSettings.findUnique({
    where: { id: SITE_SETTINGS_TABLE_ID },
  });

  return {
    automaticEarlyBirdEnabled:
      row?.automaticEarlyBirdEnabled ?? AUTOMATIC_EARLY_BIRD_ENABLED,
    sumupReaderId: row?.sumupReaderId ?? null,
    dailyChangeInCents: row?.dailyChangeInCents ?? 0,
    // yyyy-MM-dd, vagy null, ha nincs early bird időszak.
    earlyBirdDeadline: dbDateToDayKey(row?.earlyBirdDeadline ?? null),
  };
});

/** Money that came in today (Budapest day), for the cards on /admin/today. */
export async function fetchTodayLedgerEntries() {
  await verifySession();

  const today = dayBounds(new Date());
  return prisma.ledgerEntry.findMany({
    where: { createdAt: { gte: today.start, lt: today.end } },
    select: { category: true, method: true, amountInCents: true },
  });
}

const bookingIntentWithTimeSlot = {
  include: {
    timeSlot: {
      select: {
        startTime: true,
        revealed: true,
        photoShooting: { select: { id: true } },
      },
    },
    // Set once converted, and its time slot is the current one. The intent's
    // own `timeSlot` is null once the freed slot is deleted — fall back to
    // `requestedStartTime` for the originally booked time, never to `timeSlot`.
    photoShooting: {
      select: { timeSlot: { select: { startTime: true } } },
    },
    adjustments: {
      include: { createdBy: { select: { nickname: true } } },
      orderBy: { createdAt: 'asc' },
    },
  },
} satisfies Prisma.BookingIntentDefaultArgs;

export type BookingIntentWithTimeSlot = Prisma.BookingIntentGetPayload<
  typeof bookingIntentWithTimeSlot
>;

export async function getBookingIntent(id: string) {
  if (!UUID_RE.test(id)) return null;
  return prisma.bookingIntent.findUnique({
    where: { id },
    ...bookingIntentWithTimeSlot,
  });
}

const bookingIntentpublicSelect = {
  select: {
    id: true,
    name: true,
    email: true,
    status: true,
    package: true,
    isLightPlaySelected: true,
    isGift: true,
    numberOfGuests: true,
    numberOfPets: true,
    requestedStartTime: true,
    clientNote: true,
    timeSlot: {
      select: {
        startTime: true,
        photoShooting: {
          select: { id: true },
        },
      },
    },
    photoShooting: { select: { timeSlot: { select: { startTime: true } } } },
    adjustments: {
      select: { id: true, amountInCents: true, publicLabel: true, type: true },
    },
  },
} satisfies Prisma.BookingIntentDefaultArgs;

export type BookingIntentPublic = Prisma.BookingIntentGetPayload<
  typeof bookingIntentpublicSelect
>;

export async function getBookingIntentPublic(id: string) {
  return prisma.bookingIntent.findUnique({
    where: { id },
    ...bookingIntentpublicSelect,
  });
}

/**
 * A sikeres foglalás `booking_completed` eventjéhez: a foglalásból a webhook
 * által létrehozott fotózás, a `calculatePricing()` bemeneteivel. `null`, amíg
 * a webhook nem futott le (vagy ha a fizetés árva maradt).
 */
export async function getCreatedShooting(bookingIntentId: string) {
  return prisma.photoShooting.findUnique({
    where: { bookingIntentId },
    include: { pricing: true, adjustments: true, ledgerEntries: true },
  });
}

const giftShootingInclude = {
  include: {
    timeSlot: { select: { startTime: true } },
    client: { select: { owner: { select: { email: true, name: true } } } },
    pricing: true,
    adjustments: true,
    ledgerEntries: true,
  },
} satisfies Prisma.PhotoShootingDefaultArgs;

/**
 * Nyilvános, munkamenet nélkül: az `/ajandek/[giftCode]` oldal és a
 * `redeemGift` action közös lekérdezése, hogy a kettő ugyanazt tartsa
 * beválthatónak. `code` már normalizált (`normalizeGiftCode`).
 *
 * Az ismeretlen és a nem (már nem) beváltható ajándék egyaránt `null`: a hívó
 * mindkettőre ugyanazt az üzenetet mutatja, így nem derül ki, létezik-e a kód.
 */
export async function getGiftShootingByCode(code: string) {
  const shooting = await prisma.photoShooting.findUnique({
    where: { giftCode: code },
    ...giftShootingInclude,
  });

  if (shooting?.pricing == null) return null;

  const { totalToBePaid } = calculatePricing({
    pricing: shooting.pricing,
    shooting,
    adjustments: shooting.adjustments,
    ledgerEntries: shooting.ledgerEntries,
  });

  const transferable = isGiftTransferable({
    status: shooting.status,
    totalToBePaidInCents: totalToBePaid,
    ledgerEntries: shooting.ledgerEntries,
  });

  return transferable ? shooting : null;
}

const converted = await prisma.bookingIntent.findMany({
  where: { status: BookingIntentStatus.CONVERTED },
  select: { email: true },
  distinct: ['email'],
});

const adminLeadSelect = {
  select: {
    id: true,
    createdAt: true,
    name: true,
    optOutFromMarketingEmails: true,
    timeSlot: {
      select: {
        startTime: true,
        revealed: true,
        photoShooting: { select: { id: true } },
      },
    },
  },
} satisfies Prisma.BookingIntentDefaultArgs;

type AdminLead = Prisma.BookingIntentGetPayload<typeof adminLeadSelect>;

export async function getAdminLeads(): Promise<
  { success: true; leads: AdminLead[] } | { error: string }
> {
  const { staffProfile } = await verifySession();
  if (staffProfile.role !== StaffProfileRole.SUPERADMIN) {
    return { error: 'Nincs jogosultságod ehhez a művelethez.' };
  }

  const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
  const leads = await prisma.bookingIntent.findMany({
    where: {
      status: BookingIntentStatus.PENDING,
      createdAt: { lt: new Date(Date.now() - THREE_HOURS_MS) },
      email: {
        notIn: converted.map((intent) => intent.email),
        mode: 'insensitive',
      },
    },
    distinct: ['email'],
    ...adminLeadSelect,
    orderBy: { createdAt: 'desc' },
  });

  return { success: true, leads };
}

const ADMIN_STATS_REVALIDATE_SECONDS = 60 * 60;
// Növeld, ha a `buildAdminStats()` visszatérési alakja változik! A Vercel Data
// Cache túléli a deployt, és a kulcs csak a callback forrásából + ebből áll,
// ezért enélkül az új kód a régi alakú cache-elt adatot kapná vissza.
const ADMIN_STATS_CACHE_VERSION = 'v5';

const INCOME_CATEGORIES = Object.values(LedgerEntryCategory).filter(
  (category) => LEDGER_ENTRY_CATEGORY_SIDE[category] === 'INCOME',
);

/**
 * Az összes fotózás és könyvelési tétel alapján számolt statisztika, egy óráig
 * cache-elve. Az oldal "Refresh" gombja a `refreshAdminStats()` actionnel
 * azonnal érvényteleníti. Nincs benne jogosultság-ellenőrzés, mert
 * `unstable_cache`-en belül nem olvasható cookie — a hívó oldal
 * (`requireNavAccess`) felel érte. A `syncedAt` string, mert a cache
 * JSON-ként tárolja az eredményt.
 */
export const getAdminStats = unstable_cache(
  async () => {
    const [shootings, incomeGroups, expenseEntries] = await Promise.all([
      prisma.photoShooting.findMany({
        include: { pricing: true, adjustments: true },
      }),
      prisma.ledgerEntry.groupBy({
        by: ['category'],
        where: { category: { in: INCOME_CATEGORIES } },
        _sum: { amountInCents: true },
      }),
      // A kiadásokat soronként töltjük be, és a kártya összegét is ezekből
      // számoljuk, hogy a tételes lista végösszege mindig egyezzen vele.
      prisma.ledgerEntry.findMany({
        where: { category: { notIn: INCOME_CATEGORIES } },
        select: {
          id: true,
          category: true,
          amountInCents: true,
          method: true,
          description: true,
          createdAt: true,
          staffPayout: {
            select: {
              id: true,
              method: true,
              note: true,
              createdAt: true,
              staffProfile: { select: { nickname: true } },
            },
          },
        },
      }),
    ]);

    const stats = buildAdminStats({
      shootings,
      ledgerSums: [
        ...incomeGroups.map((group) => ({
          category: group.category,
          amountInCents: group._sum.amountInCents ?? 0,
        })),
        ...expenseEntries,
      ],
    });

    return {
      ...stats,
      expenseItems: buildExpenseItems(expenseEntries),
      syncedAt: new Date().toISOString(),
    };
  },
  [ADMIN_STATS_TAG, ADMIN_STATS_CACHE_VERSION],
  { tags: [ADMIN_STATS_TAG], revalidate: ADMIN_STATS_REVALIDATE_SECONDS },
);

/**
 * A kifizetések oldal fülei: aki fotós vagy szerkesztő, vagy akinek valaha
 * volt kifizetése vagy review tapje, a mostani esedékes egyenlegével.
 */
export async function fetchStaffPayoutTabs() {
  await verifySession();

  const staff = await prisma.staffProfile.findMany({
    where: {
      OR: [
        { isPhotographer: true },
        { isEditor: true },
        { staffPayouts: { some: {} } },
        { reviewTaps: { some: {} } },
      ],
    },
    orderBy: { nickname: 'asc' },
    select: { id: true, nickname: true },
  });

  return Promise.all(
    staff.map(async ({ id, nickname }) => {
      const { items, payouts } = await loadStaffLedger(prisma, id);
      return {
        id,
        nickname,
        dueInCents: buildStaffAccount(items, payouts).dueInCents,
      };
    }),
  );
}
