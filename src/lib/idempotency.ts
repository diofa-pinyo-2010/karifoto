import { redis } from '@/lib/upstash';

// Stripe could resend the event within 96 hours
export const EVENT_TTL = 96 * 60 * 60; // 96 hours in seconds
const REMINDER_TTL = 48 * 60 * 60; // 48 hours in seconds
const INVOICE_CLAIM_TTL = 10 * 60; // 10 minutes
const INVOICE_ISSUED_TTL = 30 * 24 * 60 * 60; // 30 days

const eventKey = (eventId: string) => `stripe_evt:${eventId}`;
const emailConfirmKey = (shootingId: string) =>
  `email_confirmation:${shootingId}`;
const reminderKey = (shootingId: string, dayKey: string) =>
  `reminder_on_the_day:${shootingId}:${dayKey}`;
const depositInvoiceKey = (shootingId: string) => `deposit_inv:${shootingId}`;
const stornoInvoiceKey = (originalInvoiceId: string) =>
  `storno_inv:${originalInvoiceId}`;
const finalInvoiceKey = (shootingId: string) => `final_inv:${shootingId}`;
const extraInvoiceKey = (paymentIntent: string) => `extra_inv:${paymentIntent}`;
const fullAmountInvoiceKey = (shootingId: string) =>
  `full_amount_inv:${shootingId}`;
// Both times in the key: a later, different reschedule gets its own email.
const rescheduleEmailKey = (shootingId: string, oldTime: Date, newTime: Date) =>
  `reschedule_email:${shootingId}:${oldTime.toISOString()}:${newTime.toISOString()}`;
// const googleCalendarEventKey = (shootingId: string) =>
//   `google_cal_evt:${shootingId}`;

/**
 * Not a Redis key: Resend's `Idempotency-Key`, which sends one email per key
 * within 24 hours. `CommentMention.notifiedAt` is the durable "already sent"
 * marker; this key covers what a check-then-send cannot — two parallel QStash
 * deliveries, and a send whose `notifiedAt` write failed.
 */
export const commentMentionEmailKey = (commentMentionId: string) =>
  `comment-mention/${commentMentionId}`;

/**
 * Resend `Idempotency-Key` too: the selection closes once per shooting (the
 * `selectionCompletedAt: null` guard), this only covers a duplicate send.
 */
export const editorSelectionCompletedEmailKey = (shootingId: string) =>
  `editor-selection-completed/${shootingId}`;

/**
 * Resend `Idempotency-Key`: a fotózást egyszer lehet lemondani, ez csak a
 * párhuzamos / újrapróbált job dupla küldését fogja meg. 24 órán túl a job a
 * `SentEmail` sorból tudja, hogy már elment.
 */
export const cancellationEmailKey = (shootingId: string) =>
  `cancellation/${shootingId}`;

/**
 * Atomically marks an event as processed.
 * Returns true if this is the first time we're seeing this event (should process).
 * Returns false if the event was already processed (should skip).
 */
const markAsProcessed = async (key: string): Promise<boolean> => {
  try {
    const inserted = await redis.set(
      key,
      `processed_at:${new Date().toISOString()}`,
      { nx: true, ex: EVENT_TTL },
    );
    return inserted !== null; // null = already existed, string = newly inserted
  } catch (error) {
    console.error(`Error marking key as processed: ${key}`, error);
    // If Redis is down, process the event to avoid blocking payments
    return true;
  }
};

export const isEventProcessed = async (eventId: string): Promise<boolean> => {
  const inserted = await markAsProcessed(eventKey(eventId));
  return !inserted;
};

/**
 * Drops the marker after a failed run, so Stripe's next retry is processed
 * instead of being turned away by the key we wrote on the way in.
 */
export const releaseEvent = async (eventId: string): Promise<void> => {
  try {
    await redis.del(eventKey(eventId));
  } catch (error) {
    console.error(`Error releasing event: ${eventId}`, error);
  }
};

export const isPaymentIntentProcessed = async (
  paymentIntentId: string,
): Promise<boolean> => {
  const inserted = await markAsProcessed(`stripe_pi:${paymentIntentId}`);
  return !inserted;
};

/** Pure read — does NOT claim. Fail-open: a duplicate email beats a missing one. */
export const wasEmailSent = async (shootingId: string): Promise<boolean> => {
  try {
    return (await redis.exists(emailConfirmKey(shootingId))) === 1;
  } catch (error) {
    console.error(`Error checking email claim: ${shootingId}`, error);
    return false;
  }
};

/** Written only after Resend accepted. Never throws — the email already went out. */
export const markEmailSent = async (shootingId: string): Promise<void> => {
  try {
    await redis.set(
      emailConfirmKey(shootingId),
      `sent_at:${new Date().toISOString()}`,
      {
        ex: EVENT_TTL,
      },
    );
  } catch (error) {
    console.error(`Error marking email sent: ${shootingId}`, error);
  }
};

/**
 * Staff-triggered resend: removes the marker so the email-confirmation job
 * sends again. Throws if Redis is unreachable — if the marker stayed, the job
 * would skip silently while the UI reported success.
 */
export const clearEmailSent = async (shootingId: string): Promise<void> => {
  await redis.del(emailConfirmKey(shootingId));
};

/** Short-lived "I'm working on it". Throws if Redis is unreachable — the job must retry, never guess. */
/** Pure read — does NOT claim. Fail-open: a duplicate reminder beats a missed one. */
export const wasReminderSent = async (
  shootingId: string,
  dayKey: string,
): Promise<boolean> => {
  try {
    return (await redis.exists(reminderKey(shootingId, dayKey))) === 1;
  } catch (error) {
    console.error(`Error checking reminder claim: ${shootingId}`, error);
    return false;
  }
};

/** Written only after Resend accepted. Never throws — the email already went out. */
export const markReminderSent = async (
  shootingId: string,
  dayKey: string,
): Promise<void> => {
  try {
    await redis.set(
      reminderKey(shootingId, dayKey),
      `sent_at:${new Date().toISOString()}`,
      { ex: REMINDER_TTL },
    );
  } catch (error) {
    console.error(`Error marking reminder sent: ${shootingId}`, error);
  }
};

/** Pure read — does NOT claim. Fail-open: a duplicate email beats a missing one. */
export const wasRescheduleEmailSent = async (
  shootingId: string,
  oldTime: Date,
  newTime: Date,
): Promise<boolean> => {
  try {
    return (
      (await redis.exists(rescheduleEmailKey(shootingId, oldTime, newTime))) ===
      1
    );
  } catch (error) {
    console.error(
      `Error checking reschedule email claim: ${shootingId}`,
      error,
    );
    return false;
  }
};

/** Written only after Resend accepted. Never throws — the email already went out. */
export const markRescheduleEmailSent = async (
  shootingId: string,
  oldTime: Date,
  newTime: Date,
): Promise<void> => {
  try {
    await redis.set(
      rescheduleEmailKey(shootingId, oldTime, newTime),
      `sent_at:${new Date().toISOString()}`,
      { ex: EVENT_TTL },
    );
  } catch (error) {
    console.error(`Error marking reschedule email sent: ${shootingId}`, error);
  }
};

export const claimDepositInvoice = async (
  shootingId: string,
): Promise<boolean> => {
  const inserted = await redis.set(
    depositInvoiceKey(shootingId),
    `claimed_at:${new Date().toISOString()}`,
    { nx: true, ex: INVOICE_CLAIM_TTL },
  );
  return inserted !== null; // null = someone already claimed it
};

/**
 * szamlazz.hu issued a real document — upgrade the claim so no retry can ever
 * re-issue it. No `nx`: we are deliberately overwriting our own claim.
 * Never throws; the document exists whether or not Redis agrees.
 */
export const confirmDepositInvoice = async (
  shootingId: string,
  invoiceNumber: string,
): Promise<void> => {
  try {
    await redis.set(depositInvoiceKey(shootingId), `issued:${invoiceNumber}`, {
      ex: INVOICE_ISSUED_TTL,
    });
  } catch (error) {
    console.error(`Error confirming deposit invoice: ${shootingId}`, error);
  }
};

export const releaseDepositInvoiceClaim = async (
  shootingId: string,
): Promise<void> => {
  try {
    await redis.del(depositInvoiceKey(shootingId));
  } catch (error) {
    console.error(`Error releasing deposit invioce: ${shootingId}`, error);
  }
};

/**
 * Ugyanaz a három lépés, mint az előlegszámlánál, és ugyanazokkal a
 * hozzáállásokkal: a foglalás **dob**, ha a Redis nem érhető el (a job
 * inkább próbálkozzon újra, mint hogy tippeljen — egy valódi szamlazz.hu
 * dokumentum újrakiállítása rosszabb, mint a késés), a megerősítés és az
 * elengedés viszont lenyeli a hibát.
 */
export const claimFinalInvoice = async (
  shootingId: string,
): Promise<boolean> => {
  const inserted = await redis.set(
    finalInvoiceKey(shootingId),
    `claimed_at:${new Date().toISOString()}`,
    { nx: true, ex: INVOICE_CLAIM_TTL },
  );
  return inserted !== null; // null = someone already claimed it
};

/**
 * szamlazz.hu issued a real document — upgrade the claim so no retry can ever
 * re-issue it. No `nx`: we are deliberately overwriting our own claim.
 * Never throws; the document exists whether or not Redis agrees.
 */
export const confirmFinalInvoice = async (
  shootingId: string,
  invoiceNumber: string,
): Promise<void> => {
  try {
    await redis.set(finalInvoiceKey(shootingId), `issued:${invoiceNumber}`, {
      ex: INVOICE_ISSUED_TTL,
    });
  } catch (error) {
    console.error(`Error confirming final invoice: ${shootingId}`, error);
  }
};

export const releaseFinalInvoiceClaim = async (
  shootingId: string,
): Promise<void> => {
  try {
    await redis.del(finalInvoiceKey(shootingId));
  } catch (error) {
    console.error(`Error releasing final invoice: ${shootingId}`, error);
  }
};

/**
 * A sztornószámla ugyanazt a három lépést járja, mint az előlegszámla, és
 * ugyanazokkal a hozzáállásokkal: a foglalás **dob**, ha a Redis nem érhető el
 * (egy valódi szamlazz.hu dokumentum újrakiállítása rosszabb, mint a késés), a
 * megerősítés és az elengedés lenyeli a hibát. A kulcs az eredeti számla
 * azonosítója, így egy számlát legfeljebb egyszer sztornózunk.
 */
export const claimStornoInvoice = async (
  originalInvoiceId: string,
): Promise<boolean> => {
  const inserted = await redis.set(
    stornoInvoiceKey(originalInvoiceId),
    `claimed_at:${new Date().toISOString()}`,
    { nx: true, ex: INVOICE_CLAIM_TTL },
  );
  return inserted !== null; // null = someone already claimed it
};

export const confirmStornoInvoice = async (
  originalInvoiceId: string,
  invoiceNumber: string,
): Promise<void> => {
  try {
    await redis.set(
      stornoInvoiceKey(originalInvoiceId),
      `issued:${invoiceNumber}`,
      { ex: INVOICE_ISSUED_TTL },
    );
  } catch (error) {
    console.error(
      `Error confirming storno invoice: ${originalInvoiceId}`,
      error,
    );
  }
};

export const releaseStornoInvoiceClaim = async (
  originalInvoiceId: string,
): Promise<void> => {
  try {
    await redis.del(stornoInvoiceKey(originalInvoiceId));
  } catch (error) {
    console.error(
      `Error releasing storno invoice: ${originalInvoiceId}`,
      error,
    );
  }
};

/**
 * Az extra díj számlája: ugyanaz a három lépés és ugyanazok a hozzáállások,
 * mint fent (a foglalás **dob**, a megerősítés és az elengedés lenyeli a
 * hibát). A kulcs a payment intent, nem a fotózás: egy fotózáson több extra
 * fizetés is lehet, és a második ne akadjon fenn az első jelölőjén.
 */
export const claimExtraInvoice = async (
  paymentIntent: string,
): Promise<boolean> => {
  const inserted = await redis.set(
    extraInvoiceKey(paymentIntent),
    `claimed_at:${new Date().toISOString()}`,
    { nx: true, ex: INVOICE_CLAIM_TTL },
  );
  return inserted !== null; // null = someone already claimed it
};

export const confirmExtraInvoice = async (
  paymentIntent: string,
  invoiceNumber: string,
): Promise<void> => {
  try {
    await redis.set(extraInvoiceKey(paymentIntent), `issued:${invoiceNumber}`, {
      ex: INVOICE_ISSUED_TTL,
    });
  } catch (error) {
    console.error(`Error confirming extra invoice: ${paymentIntent}`, error);
  }
};

export const releaseExtraInvoiceClaim = async (
  paymentIntent: string,
): Promise<void> => {
  try {
    await redis.del(extraInvoiceKey(paymentIntent));
  } catch (error) {
    console.error(`Error releasing extra invoice: ${paymentIntent}`, error);
  }
};

/**
 * Az ajándékvásárlás teljes összegű számlája: ugyanaz a három lépés és
 * ugyanazok a hozzáállások, mint az előlegszámlánál (a foglalás **dob**, a
 * megerősítés és az elengedés lenyeli a hibát). Külön kulcs, hogy ne ütközzön
 * az előleg- és végszámla jelölőivel.
 */
export const claimFullAmountInvoice = async (
  shootingId: string,
): Promise<boolean> => {
  const inserted = await redis.set(
    fullAmountInvoiceKey(shootingId),
    `claimed_at:${new Date().toISOString()}`,
    { nx: true, ex: INVOICE_CLAIM_TTL },
  );
  return inserted !== null; // null = someone already claimed it
};

export const confirmFullAmountInvoice = async (
  shootingId: string,
  invoiceNumber: string,
): Promise<void> => {
  try {
    await redis.set(
      fullAmountInvoiceKey(shootingId),
      `issued:${invoiceNumber}`,
      { ex: INVOICE_ISSUED_TTL },
    );
  } catch (error) {
    console.error(`Error confirming full amount invoice: ${shootingId}`, error);
  }
};

export const releaseFullAmountInvoiceClaim = async (
  shootingId: string,
): Promise<void> => {
  try {
    await redis.del(fullAmountInvoiceKey(shootingId));
  } catch (error) {
    console.error(`Error releasing full amount invoice: ${shootingId}`, error);
  }
};
