# Client email change from the photo-shooting page

## Intent

Staff sometimes need to correct or replace a client's email address. Today the
address lives in several systems and nothing in the app changes it, so it has to
be fixed by hand in the DB, Stripe and Resend — and forgetting Stripe silently
splits the client into two `User`s on their next payment (the webhook upserts by
the email Stripe returns). One action should change it everywhere, or nowhere.

## Goals / non-goals

- Goal: the "E-mail cím" row on `/admin/photo-shootings/[id]` becomes editable
  (same edit/save/cancel UI as the other fields on the page).
- Goal: saving runs one server action that updates the DB, the Stripe customer
  and the Resend contact. Success → success toast. Any failure → error toast +
  Discord notification, and the systems are put back to the old address.
- Non-goal: szamlazz.hu partner list. The Számla Agent API has no partner
  create/update action (checked: every Agent action used by the public npm
  clients is invoice/receipt/taxpayer related). Our invoices send the buyer's
  email inline on every call, so new invoices already go to the new address.
  Decided: skip it, no reminder in the toast or Discord.
- Non-goal: rewriting history — `SentEmail.to`, converted/cancelled
  `BookingIntent.email` and already issued invoices keep the old address.
- Anti-goal: a half-applied change that the UI reports as success, or a change
  that leaves the client with two accounts.

## Approaches considered

1. **Compensating rollback (chosen).** External calls first, DB last in one
   transaction; on any failure undo the steps already done. Matches "only if all
   succeed".
2. **DB first, external systems catch up via QStash jobs with retries.** Simpler
   and self-healing, but not all-or-nothing: the success toast would show while
   Stripe may still hold the old address. Not chosen.

## Design

### Validation (before touching anything)

A pure function, unit-tested (`src/lib/…` next to its `.test.ts`), decides
whether the change may proceed, from: the normalized new email, the current
email, whether another `User` already has the new email (case-insensitive, like
`src/server/gift.ts`), and whether the client's `User` has a `staffProfile`.
Rejections (Hungarian `{ error }` strings):

- not a valid email (zod `z.email()`),
- same as the current one after normalization,
- already used by another user,
- the client is also staff (changing it would change their admin login).

The new address is stored normalized (`normalizeEmail` from `@/lib/gift`).

### Steps, in order

1. **Stripe** — `stripe.customers.update(clientProfile.stripeCustomerId, { email })`.
   Undo: the same call with the old email.
2. **Resend** — the email of a contact cannot be changed (not in the update
   body, and the SDK only uses `email` as the lookup key), so it is replaced:
   - `contacts.get({ email: old })`. Not found → nothing to do for Resend
     (the client was never added, e.g. no booking through the webhook).
   - Found → `contacts.create({ email: new, unsubscribed, properties })`
     copying the old contact's `unsubscribed` and properties
     (`first_shooting_booked_at`). If a contact with the new email already
     exists, update it instead, setting `unsubscribed: true` if the old one was
     unsubscribed (never re-subscribe someone).
   - `contacts.remove({ id: oldContact.id })`.
   - Undo: recreate the old contact with its saved fields, remove the new one
     if this step created it.
3. **DB**, one `prisma.$transaction`: `User.email`, plus `BookingIntent.email`
   of that client's **PENDING** intents (matched by the old email). A unique
   violation here (race with a concurrent signup) counts as a failure → undo 2
   and 1.

### Failure handling

On the first failing step: run the undo of the completed steps in reverse,
return `{ error }` (error toast), and send a Discord `error` notification naming
the client, old and new email, the failing step and its message, and — for each
system — whether it ended on the old address, or still holds the new one
because its undo failed too (that case needs a human).

### UI

A small client component wraps `EditableTextField` (`type="email"`), calls the
server action, and fires `toast.add` (`@/components/ui/toast`) with success or
error. The action starts with `verifySession()` (any staff who can open the
page), and `revalidatePath`s the shooting page on success.

## Left to the builder

File/component names, exact Hungarian copy of the toasts and errors, the
Discord message wording, and which Resend contact fields beyond `unsubscribed`
and `properties` are worth copying.
