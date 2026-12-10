'use server';

import { revalidatePath } from 'next/cache';

import { env } from '@/env';
import { verifySession } from '@/lib/dal';
import { clearEmailSent } from '@/lib/idempotency';
import { prisma } from '@/lib/prisma';
import { qStashClient } from '@/lib/upstash';

// A visszaigazoló levél újraküldése: a job idempotens (Redis jelölés 96 óráig),
// ezért előbb töröljük a jelölést, különben a job csendben kihagyná a küldést.
// A levél mindig az ügyfél aktuális e-mail címére megy.
export async function resendConfirmationEmail(
  shootingId: string,
): Promise<{ error: string } | { ok: true }> {
  await verifySession();

  const shooting = await prisma.photoShooting.findUnique({
    where: { id: shootingId },
    select: { id: true },
  });
  if (shooting == null) {
    return { error: 'A fotózás nem található.' };
  }

  try {
    await clearEmailSent(shootingId);
    await qStashClient.publishJSON({
      url: `${env.NEXT_PUBLIC_SITE_URL}/api/jobs/email-confirmation`,
      body: { shootingId },
      retries: 3,
    });
  } catch (error) {
    console.error('[resend-confirmation-email] failed', { shootingId, error });
    return { error: 'Nem sikerült újraküldeni a visszaigazoló levelet.' };
  }

  revalidatePath(`/admin/photo-shootings/${shootingId}`);
  return { ok: true };
}
