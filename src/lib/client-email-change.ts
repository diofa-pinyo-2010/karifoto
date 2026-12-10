import * as z from 'zod';

import { normalizeEmail } from '@/lib/gift';

// Az ügyfél e-mail címének cseréje: itt csak a döntések vannak (tiszta
// függvények, unit tesztelve), a Stripe/Resend/DB hívásokat a
// `src/server/client-email.ts` köti be.

export function planClientEmailChange(input: {
  newEmail: string;
  currentEmail: string;
  emailTakenByOtherUser: boolean;
  isStaff: boolean;
}): { ok: true; email: string } | { ok: false; error: string } {
  const email = normalizeEmail(input.newEmail);

  if (!z.email().safeParse(email).success) {
    return { ok: false, error: 'Adj meg egy érvényes e-mail címet.' };
  }
  if (email === normalizeEmail(input.currentEmail)) {
    return { ok: false, error: 'Az új e-mail cím megegyezik a jelenlegivel.' };
  }
  // A staff bejelentkezése is ezt a címet használja, ezt nem itt írjuk át.
  if (input.isStaff) {
    return {
      ok: false,
      error: 'Ez az ügyfél munkatárs is, az e-mail címe itt nem módosítható.',
    };
  }
  if (input.emailTakenByOtherUser) {
    return {
      ok: false,
      error: 'Ez az e-mail cím már egy másik felhasználóhoz tartozik.',
    };
  }

  return { ok: true, email };
}

type ContactPropertyValue =
  | { type: 'string'; value: string }
  | { type: 'number'; value: number };

// A `contacts.get` típusos értékeket ad vissza, a `contacts.create` nyers
// értékeket vár.
export function toCreateContactProperties(
  properties: Record<string, ContactPropertyValue>,
): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(properties).map(([key, { value }]) => [key, value]),
  );
}

export type ChangeStep = {
  name: string;
  // A lépés a saját visszavonását adja vissza, vagy semmit, ha nem változtatott.
  run: () => Promise<(() => Promise<void>) | void>;
};

export type StepRunResult =
  | { ok: true }
  | {
      ok: false;
      failedStep: string;
      error: unknown;
      undone: string[];
      undoFailed: { step: string; error: unknown }[];
    };

// Sorban futtatja a lépéseket. Az első hibánál a már lefutottakat fordított
// sorrendben visszavonja; egy elhasaló visszavonás nem állítja meg a többit,
// csak bekerül az `undoFailed`-be (azt ember javítja). Sosem dob.
export async function runStepsWithRollback(
  steps: ChangeStep[],
): Promise<StepRunResult> {
  const completed: { step: string; undo: () => Promise<void> }[] = [];

  for (const step of steps) {
    try {
      const undo = await step.run();
      if (undo) completed.push({ step: step.name, undo });
    } catch (error) {
      const undone: string[] = [];
      const undoFailed: { step: string; error: unknown }[] = [];

      for (const { step: name, undo } of completed.toReversed()) {
        try {
          await undo();
          undone.push(name);
        } catch (undoError) {
          undoFailed.push({ step: name, error: undoError });
        }
      }

      return { ok: false, failedStep: step.name, error, undone, undoFailed };
    }
  }

  return { ok: true };
}
