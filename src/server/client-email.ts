'use server';

import { revalidatePath } from 'next/cache';

import { BookingIntentStatus } from '@/generated/prisma/enums';
import {
  planClientEmailChange,
  runStepsWithRollback,
  toCreateContactProperties,
  type ChangeStep,
} from '@/lib/client-email-change';
import { verifySession } from '@/lib/dal';
import { sendDiscordNotification } from '@/lib/discord';
import { normalizeEmail } from '@/lib/gift';
import { prisma } from '@/lib/prisma';
import { resend } from '@/lib/resend';
import { stripe } from '@/lib/stripe';

// A Resend SDK nem dob, hanem `{ error }`-t ad vissza: ebből csinálunk hibát,
// hogy a lépésfuttató visszagörgessen.
function assertNoResendError(
  error: { name: string; message: string } | null,
  action: string,
) {
  if (error) throw new Error(`Resend ${action}: ${error.message}`);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function changeClientEmail(
  photoShootingId: string,
  clientProfileId: string,
  newEmail: string | null,
): Promise<{ error: string } | { ok: true }> {
  await verifySession();

  const client = await prisma.clientProfile.findUnique({
    where: { id: clientProfileId },
    select: {
      stripeCustomerId: true,
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          staffProfile: { select: { id: true } },
        },
      },
    },
  });
  if (client == null) {
    return { error: 'Az ügyfél nem található.' };
  }

  const oldEmail = client.owner.email;
  const otherUser = await prisma.user.findFirst({
    where: {
      email: { equals: normalizeEmail(newEmail ?? ''), mode: 'insensitive' },
      NOT: { id: client.owner.id },
    },
    select: { id: true },
  });

  const plan = planClientEmailChange({
    newEmail: newEmail ?? '',
    currentEmail: oldEmail,
    emailTakenByOtherUser: otherUser != null,
    isStaff: client.owner.staffProfile != null,
  });
  if (!plan.ok) {
    return { error: plan.error };
  }
  const email = plan.email;

  // A visszavonást a hívás előtt regisztráljuk: ha a frissítés átment, de a
  // válasz elveszett, a régi cím visszaírása akkor is helyes (idempotens).
  const stripeStep: ChangeStep = {
    name: 'Stripe customer',
    run: async (registerUndo) => {
      registerUndo(async () => {
        await stripe.customers.update(client.stripeCustomerId, {
          email: oldEmail,
        });
      });
      await stripe.customers.update(client.stripeCustomerId, { email });
    },
  };

  // A contact e-mail címe nem írható át, ezért cseréljük: új létrehozása a
  // régi adataival, majd a régi törlése. Minden részleges változtatás előtt
  // regisztráljuk a visszavonását, hogy egy félúton elhasaló lépés se hagyjon
  // jelentetlen maradékot.
  const resendStep: ChangeStep = {
    name: 'Resend contact',
    run: async (registerUndo) => {
      const { data: oldContact, error: getOldError } =
        await resend.contacts.get({ email: oldEmail });
      if (getOldError?.name === 'not_found') {
        return; // nincs contact, nincs mit cserélni
      }
      assertNoResendError(getOldError, 'get (régi)');
      if (oldContact == null) {
        throw new Error('Resend get (régi): üres válasz');
      }

      const { data: existingNew, error: getNewError } =
        await resend.contacts.get({ email });
      if (getNewError?.name !== 'not_found') {
        assertNoResendError(getNewError, 'get (új)');
      }

      const oldContactFields = {
        unsubscribed: oldContact.unsubscribed,
        firstName: oldContact.first_name ?? undefined,
        lastName: oldContact.last_name ?? undefined,
        properties: toCreateContactProperties(oldContact.properties ?? {}),
      };

      if (existingNew != null) {
        // Leiratkozott ügyfelet sosem iratunk vissza. Ezt visszavonáskor sem
        // állítjuk vissza: a leiratkozott állapot a biztonságos irány.
        if (oldContact.unsubscribed && !existingNew.unsubscribed) {
          const { error } = await resend.contacts.update({
            email,
            unsubscribed: true,
          });
          assertNoResendError(error, 'update (új)');
        }
      } else {
        // A létrehozás előtt regisztráljuk: ha a kérés átment, de hibát
        // kaptunk, a törlés `not_found`-ja nem hiba.
        registerUndo(async () => {
          const { error } = await resend.contacts.remove({ email });
          if (error?.name !== 'not_found') {
            assertNoResendError(error, 'remove (új visszavonása)');
          }
        });
        const { error } = await resend.contacts.create({
          email,
          ...oldContactFields,
        });
        assertNoResendError(error, 'create (új)');
      }

      // A törlés előtt regisztráljuk: ha a régi contact végül megmaradt, nem
      // hozzuk létre újra.
      registerUndo(async () => {
        const { error: getError } = await resend.contacts.get({
          email: oldEmail,
        });
        if (getError == null) return; // még megvan
        if (getError.name !== 'not_found') {
          assertNoResendError(getError, 'get (régi visszaállítása)');
        }
        const { error } = await resend.contacts.create({
          email: oldEmail,
          ...oldContactFields,
        });
        assertNoResendError(error, 'create (régi visszaállítása)');
      });
      const { error: removeError } = await resend.contacts.remove({
        id: oldContact.id,
      });
      assertNoResendError(removeError, 'remove (régi)');
    },
  };

  // Utolsó lépés: ha elhasal, a tranzakció magát görgeti vissza.
  const databaseStep: ChangeStep = {
    name: 'Adatbázis',
    run: async () => {
      await prisma.$transaction([
        prisma.user.update({
          where: { id: client.owner.id },
          data: { email },
        }),
        prisma.bookingIntent.updateMany({
          where: {
            email: { equals: oldEmail, mode: 'insensitive' },
            status: BookingIntentStatus.PENDING,
          },
          data: { email },
        }),
      ]);
    },
  };

  const result = await runStepsWithRollback([
    stripeStep,
    resendStep,
    databaseStep,
  ]);

  if (result.ok) {
    revalidatePath(`/admin/photo-shootings/${photoShootingId}`);
    return { ok: true };
  }

  console.error('[client-email] email change failed', {
    clientProfileId,
    oldEmail,
    newEmail: email,
    ...result,
  });

  await sendDiscordNotification({
    type: 'error',
    content: [
      '**Nem sikerült módosítani az ügyfél e-mail címét**\n',
      `Ügyfél: ${client.owner.name}`,
      `Régi → új: ${oldEmail} → ${email}`,
      `Hibás lépés: ${result.failedStep} — ${errorMessage(result.error)}`,
      `Visszaállítva: ${result.undone.length > 0 ? result.undone.join(', ') : '–'}`,
      ...result.undoFailed.map(
        ({ step, error }) =>
          `**KÉZI JAVÍTÁS KELL:** ${step} az új címen maradt — ${errorMessage(error)}`,
      ),
    ].join('\n'),
  });

  return {
    error:
      result.undoFailed.length > 0
        ? 'Nem sikerült módosítani az e-mail címet, és a visszaállítás is hibára futott, nézd meg a Discordot!'
        : 'Nem sikerült módosítani az e-mail címet, minden visszaállítva. Részletek a Discordon.',
  };
}
