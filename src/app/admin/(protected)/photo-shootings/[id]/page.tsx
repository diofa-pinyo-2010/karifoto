import { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';

import {
  ArrowLeft,
  ArrowRightIcon,
  BadgeCheckIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  UserIcon,
} from 'lucide-react';

import { AddPriceAdjustmentDialog } from '@/components/AddPriceAdjustmentDialog';
import { AdjustmentNoteTooltip } from '@/components/AdjustmentNoteTooltip';
// import { DeletePriceAdjustmentButton } from '@/components/DeletePriceAdjustmentButton';
import { ClientEmailField } from '@/components/admin/ClientEmailField';
import { CopyButton } from '@/components/admin/CopyButton';
import { DeadlineBadge } from '@/components/admin/DeadlineBadge';
import { GiftLinkRow } from '@/components/admin/GiftLinkRow';
import { ResendConfirmationEmailButton } from '@/components/admin/ResendConfirmationEmailButton';
import { BalancePayment } from '@/components/BalancePayment';
import { CancelPhotoShootingSection } from '@/components/CancelPhotoShootingSection';
import { ChangeStartTimeButton } from '@/components/ChangeStartTimeButton';
import { CommentsCard } from '@/components/CommentsCard';
import { CompletePhotoShootingButton } from '@/components/CompletePhotoShootingButton';
import { DetailRow } from '@/components/DetailRow';
import { EditableComboboxField } from '@/components/EditableComboboxField';
import { EditableTextField } from '@/components/EditableTextField';
import { ExternalLinkItem } from '@/components/ExternalLinkItem';
import { ItemsCollapsible } from '@/components/ItemsCollapsible';
import { RefreshStatusButton } from '@/components/RefreshStatusButton';
import { SendRawImages } from '@/components/SendRawImages';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ItemGroup } from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import { env } from '@/env';
import {
  EmailType,
  PhotoShootingStatus,
  StaffProfileRole,
} from '@/generated/prisma/enums';
import { getCancellationEligibility } from '@/lib/cancellation';
import {
  APP_URLS,
  booleanToYesNo,
  DECOR_SET_COMBOBOX_ITEMS,
  DECOR_SET_LABEL,
  PACKAGE_COMBOBOX_ITEMS,
  isLightPlayChargeable,
  LEDGER_ENTRY_CATEGORY_LABEL,
  LEDGER_ENTRY_CATEGORY_SIDE,
  PACKAGE_LABEL,
  PAYMENT_METHOD_LABEL,
  PHOTO_SHOOTING_STATUS_BADGE_CLASSNAME,
  PHOTO_SHOOTING_STATUS_LABEL,
  YES_NO_COMBOBOX_ITEMS,
  finalAlbumName,
} from '@/lib/constants';
import { verifySession } from '@/lib/dal';
import {
  dateFormatter,
  shortFullDateFormatter,
  timeFormatter,
  timeInputFormatter,
} from '@/lib/formatters';
import { giftRedeemPath } from '@/lib/gift';
import { fetchMentionableStaff, getPhotoShooting } from '@/lib/queries';
import { resendEmailUrl } from '@/lib/resend';
import { capitalize, cn, formatMoney, getUrlHostname } from '@/lib/utils';
import {
  fetchPhotographers,
  fetchEditors,
  recalculatePhotoShootingStatus,
  updatePhotoShootingField,
} from '@/server/admin';
import { addPhotoShootingComment } from '@/server/comments';
import { calculatePricing } from '@/server/pricing';

// Dedupes the query between generateMetadata and the page within one request
const getCachedPhotoShooting = cache(getPhotoShooting);

export async function generateMetadata({
  params,
}: PageProps<'/admin/photo-shootings/[id]'>): Promise<Metadata> {
  const { id } = await params;
  const shooting = await getCachedPhotoShooting(id);

  return {
    title: `${shooting?.client.owner.name ?? 'Fotózás'}`,
  };
}

export default async function PhotoShootingDetailPage({
  params,
}: PageProps<'/admin/photo-shootings/[id]'>) {
  const { id } = await params;
  const [shooting, photographers, editors, staff, session] = await Promise.all([
    getCachedPhotoShooting(id),
    fetchPhotographers(),
    fetchEditors(),
    fetchMentionableStaff(),
    verifySession(),
  ]);
  const photographerItems = photographers.map((p) => ({
    value: p.id,
    label: p.owner.name,
  }));
  const editorItems = editors.map((e) => ({
    value: e.id,
    label: e.owner.name,
  }));

  const backButtons = (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="outline"
        size="lg"
        className="w-fit"
        nativeButton={false}
        render={<Link href={APP_URLS.today} />}
      >
        <ArrowLeft />
        Mai nap
      </Button>
      <Button
        variant="outline"
        size="lg"
        className="w-fit"
        nativeButton={false}
        render={<Link href={APP_URLS.pipeline} />}
      >
        <ArrowLeft />
        Pipeline
      </Button>
    </div>
  );

  if (shooting == null || shooting.pricing == null) {
    return (
      <div className="mx-auto flex w-full flex-col gap-6 lg:w-3xl">
        {backButtons}
        <h1 className="text-lg font-semibold text-muted-foreground lg:text-2xl">
          Fotózás részletei
        </h1>
        <p className="text-muted-foreground">Ez a fotózás nem található.</p>
        <p className="text-muted-foreground">
          shooting == null || shooting.pricing == null
        </p>
      </div>
    );
  }

  const {
    client,
    timeSlot,
    photographer,
    editor,
    ledgerEntries,
    rawImagesUrl,
    finalImagesUrl,
    pricing,
    adjustments,
    isLightPlaySelected,
    decorSet,
    sentEmails,
    comments,
    status,
    totalEditedImages,
    totalRetouchedImages,
  } = shooting;
  const rawImagesGalleryName = `${timeInputFormatter.format(timeSlot.startTime).replace(':', '')} ${client.owner.name}`;
  const picdropHeading = finalAlbumName(client.owner.name);

  const priceBreakdown = calculatePricing({
    pricing,
    shooting,
    adjustments,
    ledgerEntries,
  });

  /**
   * After balance is collected we don't want to be able
   * to edit the photo shooting details.
   */
  // A végszámla a csomag árát már tartalmazza, ezért utána a csomag nem cserélhető
  // (a szerver is ellenőrzi, lásd `updatePhotoShooting`).
  const hasFinalInvoice = ledgerEntries.some(
    (entry) => entry.invoice?.type === 'FINAL',
  );

  const isCompleted = status === PhotoShootingStatus.COMPLETED;
  const isCancelled = status === PhotoShootingStatus.CANCELLED;
  const isReadOnly = isCompleted || isCancelled;

  const refundEntry = ledgerEntries.find(
    (entry) => entry.category === 'REFUND_CLIENT_PAYMENT',
  );
  const cancellationEligibility = getCancellationEligibility(
    {
      cancelledAt: shooting.cancelledAt,
      completedAt: shooting.completedAt,
      startTime: timeSlot.startTime,
      ledgerEntries,
    },
    new Date(),
  );

  const readOnlyDetails =
    (shooting.selectionRequestedAt != null &&
      shooting.selectionCompletedAt == null) ||
    isReadOnly;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-10">
      {backButtons}

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <div className="flex flex-col gap-1 lg:col-start-1 lg:row-start-1">
          <div className="mb-2 flex items-center gap-2">
            <Badge
              variant="secondary"
              className={cn(
                PHOTO_SHOOTING_STATUS_BADGE_CLASSNAME[shooting.status],
                'rounded-lg p-3 lg:p-4',
              )}
            >
              {PHOTO_SHOOTING_STATUS_LABEL[shooting.status].long}
            </Badge>
            {!isCancelled && (
              <RefreshStatusButton
                action={recalculatePhotoShootingStatus.bind(null, shooting.id)}
              />
            )}
          </div>
          <h1 className="flex items-center gap-3 text-3xl font-semibold lg:text-4xl">
            {client.owner.name}
            {shooting.purchasedById != null && (
              <span aria-hidden="true"> 🎁</span>
            )}
          </h1>
          <div className="item-center flex flex-col gap-2 lg:flex-row">
            <h2 className="text-lg font-medium text-muted-foreground lg:text-2xl">
              {capitalize(dateFormatter.format(timeSlot.startTime))} •{' '}
              {timeFormatter.format(timeSlot.startTime)}
            </h2>
            {!isReadOnly && (
              <ChangeStartTimeButton
                currentStartTime={timeSlot.startTime}
                shootingId={shooting.id}
              />
            )}
          </div>
        </div>

        <CommentsCard
          comments={comments}
          staff={staff}
          currentStaffProfileId={session.staffProfile.id}
          action={addPhotoShootingComment.bind(null, shooting.id)}
          className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        />

        <div className="flex min-w-0 flex-col gap-10 lg:col-start-1 lg:row-start-2">
          <div className="flex flex-col gap-3">
            {/* <h3 className="text-lg font-medium">Ügyfél</h3> */}
            <Button
              variant="secondary"
              className="self-start uppercase"
              size="lg"
              render={
                <Link
                  href={APP_URLS.clientPortalShootingDetails(
                    client.id,
                    shooting.id,
                  )}
                />
              }
              nativeButton={false}
            >
              <UserIcon />
              Ügyfélportál
              <ArrowRightIcon />
            </Button>
            <div className="rounded-lg border bg-card px-4">
              <DetailRow
                label="Telefon"
                value={
                  <a
                    href={`tel:${client.owner.phoneNumber}`}
                    className="text-blue-600 underline underline-offset-4 dark:text-blue-300"
                  >
                    {client.owner.phoneNumber}
                  </a>
                }
              />
              <DetailRow
                label="E-mail cím"
                value={
                  <ClientEmailField
                    photoShootingId={shooting.id}
                    clientProfileId={client.id}
                    email={client.owner.email}
                  />
                }
              />
              {shooting.giftCode != null && (
                <GiftLinkRow
                  url={`${env.NEXT_PUBLIC_SITE_URL}${giftRedeemPath(shooting.giftCode)}`}
                />
              )}
              <DetailRow
                label="Megjegyzés"
                value={shooting.clientNote ?? '–'}
              />
            </div>
          </div>

          <Separator />
          <div className="flex flex-col gap-3">
            <h3 className="text-lg font-medium">A csapat</h3>
            <div className="rounded-lg border bg-card px-4">
              <DetailRow
                label="Fotós"
                value={
                  <EditableComboboxField
                    value={
                      photographer
                        ? {
                            value: photographer.id,
                            label: photographer.owner.name,
                          }
                        : null
                    }
                    displayValue={
                      photographer && (
                        <p>
                          {photographer.nickname} ({' '}
                          <a
                            href={`tel:${photographer.owner.phoneNumber}`}
                            className="text-blue-600 underline underline-offset-4 dark:text-blue-300"
                          >
                            {photographer.owner.phoneNumber}
                          </a>{' '}
                          )
                        </p>
                      )
                    }
                    items={photographerItems}
                    placeholder="Válassz fotóst!"
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'photographerId',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
              <DetailRow
                label="Szerkesztő"
                value={
                  <EditableComboboxField
                    value={
                      editor
                        ? { value: editor.id, label: editor.owner.name }
                        : null
                    }
                    displayValue={
                      editor && (
                        <p>
                          {editor.nickname} ({' '}
                          <a
                            href={`tel:${editor.owner.phoneNumber}`}
                            className="text-blue-600 underline underline-offset-4 dark:text-blue-300"
                          >
                            {editor.owner.phoneNumber}
                          </a>{' '}
                          )
                        </p>
                      )
                    }
                    items={editorItems}
                    placeholder="Válassz editort!"
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'editorId',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
            </div>
          </div>
          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-lg font-medium">A fotózás részletei</h3>
            <div className="rounded-lg border bg-card px-4">
              <DetailRow
                label="Csomag"
                value={
                  <EditableComboboxField
                    value={{
                      value: shooting.package,
                      label: PACKAGE_LABEL[shooting.package],
                    }}
                    items={PACKAGE_COMBOBOX_ITEMS}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'package',
                    )}
                    disabled={readOnlyDetails || hasFinalInvoice}
                    isClearable={false}
                  />
                }
              />
              <DetailRow
                label="Díszlet"
                value={
                  <EditableComboboxField
                    value={
                      decorSet
                        ? { value: decorSet, label: DECOR_SET_LABEL[decorSet] }
                        : null
                    }
                    items={DECOR_SET_COMBOBOX_ITEMS}
                    placeholder="Válassz díszletet!"
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'decorSet',
                    )}
                    emptyLabel="–"
                    disabled={shooting.package !== 'MINI' || readOnlyDetails}
                  />
                }
              />
              <DetailRow
                label="Fényjáték extraként választva"
                value={
                  <EditableComboboxField
                    value={{
                      label: booleanToYesNo(isLightPlaySelected),
                      value: booleanToYesNo(isLightPlaySelected),
                    }}
                    items={YES_NO_COMBOBOX_ITEMS}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'isLightPlaySelected',
                    )}
                    disabled={
                      !isLightPlayChargeable(shooting.package) ||
                      readOnlyDetails
                    }
                  />
                }
              />
              <DetailRow
                label="Vendégek száma"
                value={
                  <EditableTextField
                    type="number"
                    inputMode="numeric"
                    value={String(shooting.numberOfGuests)}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'numberOfGuests',
                    )}
                    disabled={readOnlyDetails}
                  />
                }
              />
              <DetailRow
                label="Kisállatok száma"
                value={
                  <EditableTextField
                    type="number"
                    inputMode="numeric"
                    value={String(shooting.numberOfPets)}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'numberOfPets',
                    )}
                    disabled={readOnlyDetails}
                  />
                }
              />
            </div>
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-lg font-medium">
              A fotózás napja & fizettetés
            </h3>
            <div className="rounded-lg border bg-card px-4">
              {/*
            Every row comes from calculatePricing, so what is listed here always
            sums to what it charges. Deriving these rows separately is what let
            the light-play row show a fee the total did not include, and left
            extra edited/retouched images off the list entirely.
          */}
              {priceBreakdown.lines.map((line) => {
                const adjustment = line.adjustmentId
                  ? adjustments.find((adj) => adj.id === line.adjustmentId)
                  : undefined;

                return (
                  <DetailRow
                    key={line.adjustmentId ?? line.label}
                    label={
                      adjustment ? (
                        <span className="flex items-center gap-1">
                          {line.label}
                          <AdjustmentNoteTooltip
                            note={adjustment.internalNote}
                            nickname={
                              adjustment.createdBy?.nickname ?? 'Rendszer'
                            }
                          />
                        </span>
                      ) : (
                        line.label
                      )
                    }
                    value={
                      adjustment ? (
                        <span className="flex items-center justify-end gap-3">
                          {formatMoney(line.amountInCents)}
                          {/* <DeletePriceAdjustmentButton
                        priceAdjustmentId={adjustment.id}
                        target={{ photoShootingId: shooting.id }}
                        disabled={readOnlyDetails}
                      /> */}
                        </span>
                      ) : (
                        formatMoney(line.amountInCents)
                      )
                    }
                  />
                );
              })}
            </div>
            <div className="rounded-lg border bg-accent px-4 text-accent-foreground">
              <DetailRow
                label="ÖSSZESEN"
                value={formatMoney(priceBreakdown.totalToBeInvoiced)}
              />
            </div>
            <AddPriceAdjustmentDialog
              title="Fizetés eltérés hozzáadása"
              triggerLabel="Fizetés eltérés"
              defaultType="DEDUCTION"
              target={{ photoShootingId: shooting.id }}
              disabled={readOnlyDetails}
            />
            <div className="mt-4 rounded-lg border bg-card px-4">
              {ledgerEntries.map((ledgerEntry) => {
                return (
                  <DetailRow
                    key={ledgerEntry.id}
                    label={`${LEDGER_ENTRY_CATEGORY_LABEL[ledgerEntry.category]} (${PAYMENT_METHOD_LABEL[ledgerEntry.method]})`}
                    value={formatMoney(
                      LEDGER_ENTRY_CATEGORY_SIDE[ledgerEntry.category] ===
                        'INCOME'
                        ? ledgerEntry.amountInCents * -1
                        : ledgerEntry.amountInCents,
                    )}
                  />
                );
              })}
            </div>
            {!isCancelled && (
              <BalancePayment
                remainingAmount={priceBreakdown.totalToBePaid}
                currentShootingStatus={shooting.status}
                shootingId={shooting.id}
                openAttemptId={shooting.sumupCheckoutAttempts[0]?.id ?? null}
              />
            )}
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <h3 className="text-lg font-medium">Utómunka</h3>
            <div className="rounded-lg border bg-card px-4">
              <DetailRow
                label="Nyers képek galéria név"
                value={
                  <span className="flex items-center gap-1">
                    {rawImagesGalleryName}
                    <CopyButton value={rawImagesGalleryName} />
                  </span>
                }
              />
              <DetailRow
                label="Nyers képek URL"
                fullWidth
                value={
                  <EditableTextField
                    value={rawImagesUrl}
                    placeholder="https://www.picdrop.com..."
                    inputMode="url"
                    displayValue={
                      rawImagesUrl && (
                        <a
                          href={rawImagesUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-blue-600 underline underline-offset-4 dark:text-blue-300"
                        >
                          {getUrlHostname(rawImagesUrl)}
                          <ExternalLinkIcon className="size-4" />
                        </a>
                      )
                    }
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'rawImagesUrl',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
              {!isCancelled && (
                <SendRawImages
                  id={shooting.id}
                  selectionRequestedAt={shooting.selectionRequestedAt}
                  rawImagesUrl={shooting.rawImagesUrl}
                  status={shooting.status}
                />
              )}
            </div>
            <div className="rounded-lg border bg-card px-4">
              {shooting.selectionCompletedAt && (
                <DetailRow
                  label="Válogatás"
                  value={
                    <p className="flex items-center gap-2">
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <BadgeCheckIcon className="size-5 text-lime-600 dark:text-lime-400" />{' '}
                        Elküldve:
                      </span>{' '}
                      {shortFullDateFormatter.format(
                        shooting.selectionCompletedAt,
                      )}
                    </p>
                  }
                />
              )}
              <DetailRow
                label="Szerkesztett képek"
                value={
                  <EditableTextField
                    type="number"
                    inputMode="numeric"
                    value={String(totalEditedImages)}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'totalEditedImages',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
              <DetailRow
                label="Beauty retus"
                value={
                  <EditableTextField
                    type="number"
                    inputMode="numeric"
                    value={String(totalRetouchedImages)}
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'totalRetouchedImages',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
              <DetailRow
                label="Retus kérések"
                value={
                  <span className="whitespace-pre-line">
                    {shooting.beautyRetouchNotes ?? '–'}
                  </span>
                }
              />
              <DetailRow
                label="PicDrop Alternative Heading"
                value={
                  <span className="flex items-center gap-1">
                    {picdropHeading}
                    <CopyButton value={picdropHeading} />
                  </span>
                }
              />
              <DetailRow
                label={
                  <span className="flex flex-col gap-2">
                    <DeadlineBadge {...shooting} />
                    Végleges képek URL
                  </span>
                }
                fullWidth
                value={
                  <EditableTextField
                    value={finalImagesUrl}
                    placeholder="https://www.picdrop.com..."
                    inputMode="url"
                    displayValue={
                      finalImagesUrl && (
                        <a
                          href={finalImagesUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-blue-600 underline underline-offset-4 dark:text-blue-300"
                        >
                          {getUrlHostname(finalImagesUrl)}
                          <ExternalLinkIcon className="size-4" />
                        </a>
                      )
                    }
                    onSave={updatePhotoShootingField.bind(
                      null,
                      shooting.id,
                      'finalImagesUrl',
                    )}
                    disabled={isReadOnly}
                  />
                }
              />
            </div>
            {shooting.status === 'READY_TO_COMPLETE' && (
              <Alert className="bg-lime-50 text-lime-900 dark:bg-lime-950 dark:text-lime-50">
                <CheckCircle2Icon />
                <AlertTitle>Minden kész!</AlertTitle>
                <AlertDescription className="text-lime-900/70 dark:text-lime-50/70">
                  A projekt zárható.
                </AlertDescription>
                <AlertAction>
                  <CompletePhotoShootingButton shootingId={shooting.id} />
                </AlertAction>
              </Alert>
            )}
          </div>

          <Separator />

          <ItemsCollapsible
            title="Pénzmozgások"
            content={
              <>
                {ledgerEntries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nincsenek pénzügyi tételek.
                  </p>
                ) : (
                  <ItemGroup>
                    {ledgerEntries.map((entry) => (
                      <ExternalLinkItem
                        key={entry.id}
                        title={`${formatMoney(entry.amountInCents)} · ${LEDGER_ENTRY_CATEGORY_LABEL[entry.category]}`}
                        description={PAYMENT_METHOD_LABEL[entry.method]}
                        href={entry.invoice?.publicUrl}
                        linkLabel="Számla"
                      />
                    ))}
                  </ItemGroup>
                )}
              </>
            }
          />
          <ItemsCollapsible
            title="Elküldött email-ek"
            content={
              <>
                {sentEmails.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nincsenek még elküldött email-ek.
                  </p>
                ) : (
                  <ItemGroup>
                    {sentEmails.map((email) => (
                      <ExternalLinkItem
                        key={email.id}
                        title={shortFullDateFormatter.format(email.sentAt)}
                        description={email.subject}
                        href={resendEmailUrl(email.resendId)}
                        linkLabel="Email"
                        actions={
                          email.type ===
                          EmailType.CLIENT_BOOKING_CONFIRMATION ? (
                            <ResendConfirmationEmailButton
                              shootingId={shooting.id}
                            />
                          ) : null
                        }
                      />
                    ))}
                  </ItemGroup>
                )}
              </>
            }
          />
          {session.staffProfile.role === StaffProfileRole.SUPERADMIN && (
            <ItemsCollapsible
              title="Fotózás lemondása"
              content={
                <CancelPhotoShootingSection
                  shootingId={shooting.id}
                  eligibility={cancellationEligibility}
                  cancelled={
                    shooting.cancelledAt
                      ? {
                          at: shooting.cancelledAt,
                          reason: shooting.cancellationReason,
                          refund: refundEntry
                            ? {
                                amountInCents: Math.abs(
                                  refundEntry.amountInCents,
                                ),
                                stornoUrl:
                                  refundEntry.invoice?.publicUrl ?? null,
                              }
                            : null,
                        }
                      : null
                  }
                />
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
