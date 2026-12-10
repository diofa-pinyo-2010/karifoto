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

  const stripeStep: ChangeStep = {
    name: 'Stripe customer',
    run: async () => {
      await stripe.customers.update(client.stripeCustomerId, { email });
      return async () => {
        await stripe.customers.update(client.stripeCustomerId, {
          email: oldEmail,
        });
      };
    },
  };

  // A contact e-mail címe nem írható át, ezért cseréljük: új létrehozása a
  // régi adataival, majd a régi törlése.
  const resendStep: ChangeStep = {
    name: 'Resend contact',
    run: async () => {
      const { data: oldContact, error: getOldError } =
        await resend.contacts.get({ email: oldEmail });
      if (getOldError?.name === 'not_found' || oldContact == null) {
        assertNoResendError(
          getOldError?.name === 'not_found' ? null : getOldError,
          'get (régi)',
        );
        return; // nincs contact, nincs mit cserélni
      }

      const { data: existingNew, error: getNewError } =
        await resend.contacts.get({ email });
      if (getNewError && getNewError.name !== 'not_found') {
        assertNoResendError(getNewError, 'get (új)');
      }

      let createdNew = false;
      if (existingNew != null) {
        // Leiratkozott ügyfelet sosem iratunk vissza.
        if (oldContact.unsubscribed && !existingNew.unsubscribed) {
          const { error } = await resend.contacts.update({
            email,
            unsubscribed: true,
          });
          assertNoResendError(error, 'update (új)');
        }
      } else {
        const { error } = await resend.contacts.create({
          email,
          unsubscribed: oldContact.unsubscribed,
          firstName: oldContact.first_name ?? undefined,
          lastName: oldContact.last_name ?? undefined,
          properties: toCreateContactProperties(oldContact.properties ?? {}),
        });
        assertNoResendError(error, 'create (új)');
        createdNew = true;
      }

      const { error: removeError } = await resend.contacts.remove({
        id: oldContact.id,
      });
      if (removeError) {
        // A régi még megvan: csak a most létrehozott újat kell eltüntetni.
        if (createdNew) await resend.contacts.remove({ email });
        assertNoResendError(removeError, 'remove (régi)');
      }

      return async () => {
        const { error } = await resend.contacts.create({
          email: oldEmail,
          unsubscribed: oldContact.unsubscribed,
          firstName: oldContact.first_name ?? undefined,
          lastName: oldContact.last_name ?? undefined,
          properties: toCreateContactProperties(oldContact.properties ?? {}),
        });
        assertNoResendError(error, 'create (régi visszaállítása)');
        if (createdNew) {
          const { error: removeNewError } = await resend.contacts.remove({
            email,
          });
          assertNoResendError(removeNewError, 'remove (új visszavonása)');
        }
      };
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
