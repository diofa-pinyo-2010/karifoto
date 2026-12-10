# Client Email Change Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can change a client's email on `/admin/photo-shootings/[id]`; one server action updates Stripe, Resend and the DB, or rolls every completed step back.

**Architecture:** The decisions live in pure, unit-tested functions in `src/lib/client-email-change.ts` (validation, Resend property mapping, a generic step runner with reverse-order undo). The server action `changeClientEmail` in `src/server/client-email.ts` only wires real Stripe/Resend/Prisma calls into that runner and reports failures to Discord. A small client component wraps `EditableTextField` and shows toasts.

**Tech Stack:** Next.js 16 server actions, Prisma 7, `stripe`, `resend` SDK (^6.25), zod, vitest, `@/components/ui/toast`.

**Spec:** `docs/superpowers/specs/2026-12-10-client-email-change-design.md`

## Global Constraints

- No relative imports — `@/` alias only. Prisma from `@/generated/prisma/client`, never `@prisma/client`.
- Server action file starts with `'use server'`, returns `{ error: '<Hungarian string>' }` instead of throwing, first line of the action is `await verifySession()`.
- Code in English; comments in the language of the file edited (new files: Hungarian comments, matching `src/server/`).
- New email is stored normalized with `normalizeEmail` from `@/lib/gift`.
- szamlazz.hu is out of scope — no call, no reminder.
- Only **PENDING** `BookingIntent`s of the client (matched by old email) get the new email; nothing else historical (`SentEmail`, converted intents, invoices) changes.
- A Resend contact is never re-subscribed: if the old one was `unsubscribed`, the new one is too.
- Before CI-parity checks a fresh container needs `pnpm install` (needs `.env` with `DIRECT_URL`; postinstall runs `prisma generate`).
- Done = `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck`, `pnpm test:run` all pass.

## Review Focus

1. Undo itself fails (e.g. Stripe down during rollback) — the Discord message must say which system still holds the new email; covered by the runner test `reports undo failures`.
2. The new email differs from the current one only by case/whitespace — rejected as "not changed", not sent to Stripe; covered by `rejects same email after normalization`.
3. Old Resend contact does not exist — Resend step is a no-op and the change still succeeds; the step must return no undo; covered by manual QA step in Task 3 and by the runner test `skips undo for steps that return none`.
4. Another user registers the new email between validation and the DB write — the Prisma unique error (P2002) must count as a failure and roll back Stripe + Resend; covered because the DB step is last and any throw triggers undo (runner test `undoes completed steps in reverse order`).
5. Client is also staff — rejected before any external call; covered by `rejects staff users`.

---

### Task 1: Pure decisions — validation and Resend property mapping

**Files:**

- Create: `src/lib/client-email-change.ts`
- Test: `src/lib/client-email-change.test.ts`

**Interfaces:**

- Produces:
  - `planClientEmailChange(input: { newEmail: string; currentEmail: string; emailTakenByOtherUser: boolean; isStaff: boolean }): { ok: true; email: string } | { ok: false; error: string }` — `email` is normalized.
  - `toCreateContactProperties(properties: Record<string, { type: 'string'; value: string } | { type: 'number'; value: number }>): Record<string, string | number>` — flattens what `resend.contacts.get` returns into what `contacts.create` accepts.

- [ ] **Step 1: Write the failing tests**

```ts
describe('planClientEmailChange', () => {
  const base = {
    currentEmail: 'regi@pelda.hu',
    emailTakenByOtherUser: false,
    isStaff: false,
  };
  it('accepts and normalizes a new email', () => {
    expect(
      planClientEmailChange({ ...base, newEmail: '  Uj@Pelda.HU ' }),
    ).toEqual({ ok: true, email: 'uj@pelda.hu' });
  });
  it('rejects an invalid email', () => {
    expect(planClientEmailChange({ ...base, newEmail: 'nem-email' }).ok).toBe(
      false,
    );
  });
  it('rejects same email after normalization', () => {
    expect(
      planClientEmailChange({ ...base, newEmail: 'REGI@pelda.hu' }).ok,
    ).toBe(false);
  });
  it('rejects an email used by another user', () => {
    expect(
      planClientEmailChange({
        ...base,
        newEmail: 'uj@pelda.hu',
        emailTakenByOtherUser: true,
      }).ok,
    ).toBe(false);
  });
  it('rejects staff users', () => {
    expect(
      planClientEmailChange({ ...base, newEmail: 'uj@pelda.hu', isStaff: true })
        .ok,
    ).toBe(false);
  });
});

describe('toCreateContactProperties', () => {
  it('flattens typed values', () => {
    expect(
      toCreateContactProperties({
        first_shooting_booked_at: { type: 'string', value: 'Mon Dec 01 2026' },
        n: { type: 'number', value: 2 },
      }),
    ).toEqual({ first_shooting_booked_at: 'Mon Dec 01 2026', n: 2 });
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/client-email-change.test.ts`
Expected: FAIL — module/exports not found.

- [ ] **Step 3: Implement both functions in `src/lib/client-email-change.ts`**

Validate with `z.email()` after `normalizeEmail`; compare against `normalizeEmail(currentEmail)`. Check order: invalid → same → staff → taken. Hungarian errors:

- invalid: `'Adj meg egy érvényes e-mail címet.'`
- same: `'Az új e-mail cím megegyezik a jelenlegivel.'`
- staff: `'Ez az ügyfél munkatárs is, az e-mail címe itt nem módosítható.'`
- taken: `'Ez az e-mail cím már egy másik felhasználóhoz tartozik.'`

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/client-email-change.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/client-email-change.ts src/lib/client-email-change.test.ts
git commit -m "feat: client email change validation"
```

### Task 2: Step runner with reverse-order undo

**Files:**

- Modify: `src/lib/client-email-change.ts`
- Test: `src/lib/client-email-change.test.ts`

**Interfaces:**

- Produces:

  ```ts
  type ChangeStep = {
    name: string;
    run: () => Promise<(() => Promise<void>) | void>;
  };
  type StepRunResult =
    | { ok: true }
    | {
        ok: false;
        failedStep: string;
        error: unknown;
        undone: string[];
        undoFailed: { step: string; error: unknown }[];
      };
  function runStepsWithRollback(steps: ChangeStep[]): Promise<StepRunResult>;
  ```

  `run` returns its own undo (or nothing when it changed nothing). On the first throw, undos of completed steps run in **reverse** order; an undo that throws is recorded in `undoFailed` and the remaining undos still run. Never throws.

- [ ] **Step 1: Write the failing tests** (fake steps pushing into a `log: string[]`)
  - `runs all steps and returns ok` — 3 steps, log `['a','b','c']`, result `{ ok: true }`, no undo called.
  - `undoes completed steps in reverse order` — steps a, b succeed, c throws `new Error('x')`; log ends `['a','b','undo b','undo a']`; result `ok: false`, `failedStep: 'c'`, `undone: ['b','a']`, `undoFailed: []`.
  - `skips undo for steps that return none` — a returns nothing, b throws; result `undone: []`.
  - `reports undo failures` — a, b succeed, c throws, b's undo throws; a's undo still runs; `undone: ['a']`, `undoFailed[0].step === 'b'`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm test:run src/lib/client-email-change.test.ts -t runStepsWithRollback`
Expected: FAIL — `runStepsWithRollback` not exported.

- [ ] **Step 3: Implement `runStepsWithRollback` in `src/lib/client-email-change.ts`**

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm test:run src/lib/client-email-change.test.ts`
Expected: PASS (all Task 1 + Task 2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/lib/client-email-change.ts src/lib/client-email-change.test.ts
git commit -m "feat: step runner with rollback for client email change"
```

### Task 3: Server action `changeClientEmail`

**Files:**

- Create: `src/server/client-email.ts`

**Interfaces:**

- Consumes: `planClientEmailChange`, `toCreateContactProperties`, `runStepsWithRollback` (Tasks 1–2); `stripe` from `@/lib/stripe`; `resend` from `@/lib/resend`; `prisma` from `@/lib/prisma`; `sendDiscordNotification` from `@/lib/discord`; `verifySession` from `@/lib/dal`; `BookingIntentStatus` from `@/generated/prisma/enums`.
- Produces: `changeClientEmail(photoShootingId: string, clientProfileId: string, newEmail: string | null): Promise<{ error: string } | { ok: true }>` — signature fits `.bind(null, shooting.id, client.id)` + `EditableTextField`'s `onSave(value)`.

- [ ] **Step 1: Load and validate**

`verifySession()`; load the `ClientProfile` by id with `owner` (`id`, `email`, `name`, `staffProfile: { select: { id: true } }`) and `stripeCustomerId`; missing → `{ error: 'Az ügyfél nem található.' }`; `null` newEmail → the invalid-email error. Look up another user with `findFirst({ where: { email: { equals: candidate, mode: 'insensitive' }, NOT: { id: owner.id } } })` where `candidate = normalizeEmail(newEmail)`. Pass to `planClientEmailChange`; on `ok: false` return its error (no Discord — validation is not a failure).

- [ ] **Step 2: Build the three steps and run them**

- `stripe`: `stripe.customers.update(stripeCustomerId, { email })`; undo: same with the old email.
- `resend`: `contacts.get({ email: old })`; `error?.name === 'not_found'` → return nothing; other error → throw. Then `contacts.get({ email: new })`: if it exists, `contacts.update({ email: new, unsubscribed: true })` only when the old was unsubscribed (otherwise leave it); else `contacts.create({ email: new, unsubscribed: old.unsubscribed, firstName/lastName from old when non-null, properties: toCreateContactProperties(old.properties) })`. Then `contacts.remove({ id: old.id })`. Every SDK `{ error }` is turned into a throw. Undo: recreate the old contact with the saved fields, and `remove({ email: new })` only if this step created it.
- `database`: one `prisma.$transaction`: `user.update({ where: { id: owner.id }, data: { email } })` and `bookingIntent.updateMany({ where: { email: { equals: oldEmail, mode: 'insensitive' }, status: BookingIntentStatus.PENDING }, data: { email } })`. No undo (last step; a throw rolls back the transaction itself).

Run with `runStepsWithRollback([stripeStep, resendStep, dbStep])`.

- [ ] **Step 3: Report**

On `ok: true`: `revalidatePath(`/admin/photo-shootings/${photoShootingId}`)`, return `{ ok: true }`.
On failure: `console.error` with the result, then `sendDiscordNotification({ type: 'error', content })` where content lists: client name, old → new email, `failedStep` + error message, rolled back steps (`undone`), and for each `undoFailed` a line `**KÉZI JAVÍTÁS KELL:** <step> az új címen maradt — <message>`. Return `{ error: 'Nem sikerült módosítani az e-mail címet, minden visszaállítva. Részletek a Discordon.' }` (or, when `undoFailed` is non-empty, `'… a visszaállítás is hibára futott, nézd meg a Discordot!'`).

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/server/client-email.ts
git commit -m "feat: changeClientEmail server action"
```

### Task 4: UI on the photo-shooting page

**Files:**

- Create: `src/components/admin/ClientEmailField.tsx`
- Modify: `src/app/admin/(protected)/photo-shootings/[id]/page.tsx:301`

**Interfaces:**

- Consumes: `changeClientEmail` (Task 3).
- Produces: `ClientEmailField({ photoShootingId, clientProfileId, email }: { photoShootingId: string; clientProfileId: string; email: string })`.

- [ ] **Step 1: Create `ClientEmailField`** (`'use client'`)

Renders `EditableTextField type="email" value={email}`; its `onSave` calls `changeClientEmail(photoShootingId, clientProfileId, value)`; on `'error' in result` → `toast.add({ title: result.error, type: 'error' })` and return the result (keeps the inline error and edit mode); on success → `toast.add({ title: 'E-mail cím módosítva.', type: 'success' })`. Check `toast.add`'s accepted `type` values in `src/components/ui/toast.tsx` and use the success variant it offers.

- [ ] **Step 2: Wire it into the page**

Replace `<DetailRow label="E-mail cím" value={client.owner.email} />` with a `DetailRow` whose `value` is `<ClientEmailField photoShootingId={shooting.id} clientProfileId={client.id} email={client.owner.email} />`. Not gated by `readOnlyDetails` (correcting contact data stays possible on completed/cancelled shootings).

- [ ] **Step 3: Full checks**

Run: `pnpm lint && pnpm fmt && pnpm typecheck && pnpm test:run`
Expected: all pass.

- [ ] **Step 4: Manual QA (Stripe test mode, Resend, local DB)** — record results in the PR:
  - happy path: DB, Stripe customer and Resend contact all show the new email; old contact gone; `unsubscribed` and `first_shooting_booked_at` carried over; success toast.
  - client without Resend contact: succeeds, no contact created.
  - taken email / same email / staff client: error toast, nothing changed anywhere.
  - forced failure (e.g. temporarily throw in the DB step): Stripe and Resend back on the old email, error toast, Discord message lists the rollback.

- [ ] **Step 5: Commit**

```bash
git add src/components/admin/ClientEmailField.tsx "src/app/admin/(protected)/photo-shootings/[id]/page.tsx"
git commit -m "feat: editable client email on photo-shooting page"
```
