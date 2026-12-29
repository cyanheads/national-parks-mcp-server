/**
 * @fileoverview Match fee seasons and purchase details to the park directory.
 * @module services/nps/fees
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { type NpsClient, supplement } from './nps-client.js';
import type { NpsEntranceFeeRaw } from './types.js';
import { emptyToNull, optionalPlainText } from './values.js';

const text = z.string().nullish();
const date = z
  .object({ month: z.number().nullish(), day: z.number().nullish(), holiday: text })
  .nullish();
const fee = z.object({
  entranceFeeType: text,
  cost: text,
  description: text,
  startDate: date,
  endDate: date,
  exceptions: text,
  recGovPurchaseUrl: text,
  payGovPurchaseUrl: text,
  npsGovPurchaseUrl: text,
});
const record = z.object({
  parkCode: z.string(),
  isFeeFreePark: z.boolean().nullish(),
  isInteragencyPassAccepted: z.boolean().nullish(),
  cashless: text,
  timedEntryHeading: text,
  timedEntryDescription: text,
  fees: z.array(fee).nullish(),
  relatedMultiSitePasses: z
    .array(
      z.object({
        title: text,
        cost: text,
        type: text,
        description: text,
        audience: text,
        image: z
          .array(z.object({ url: text, title: text, altText: text, caption: text, credit: text }))
          .nullish(),
        relatedParks: z
          .array(
            z.object({
              parkCode: text,
              name: text,
              fullName: text,
              states: text,
              designation: text,
              url: text,
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});
type FeeRecord = z.infer<typeof record>;

/** One supplemental request for the resolved parks, with a single deadline across retries. */
export async function feeRecords(client: NpsClient, codes: string[], ctx: Context) {
  const response = await supplement(client, '/feespasses', codes, ctx);
  const parsed = z.object({ data: z.array(z.unknown()) }).safeParse(response);
  if (!parsed.success) return [];
  return parsed.data.data.flatMap((item) => {
    const row = record.safeParse(item);
    return row.success ? [row.data] : [];
  });
}

function boundary(value: z.infer<typeof date>) {
  const month = value?.month ?? null,
    day = value?.day ?? null,
    holiday = emptyToNull(value?.holiday);
  return month === null && day === null && !holiday ? null : { month, day, holiday };
}

function season(f: z.infer<typeof fee>) {
  const startDate = boundary(f.startDate),
    endDate = boundary(f.endDate);
  if (!startDate && !endDate) return null;
  const newYear = (holiday: string | null) =>
    holiday === "New Year's Day" || holiday === 'New Year’s Day';
  const yearRound =
    startDate && endDate
      ? (startDate.month === 1 &&
          startDate.day === 1 &&
          endDate.month === 12 &&
          endDate.day === 31) ||
        (newYear(startDate.holiday) && newYear(endDate.holiday))
      : null;
  return { startDate, endDate, yearRound };
}

/** Only unique raw triples on both sides can identify a fee before markup removal. */
export function feeExtras(base: NpsEntranceFeeRaw, all: NpsEntranceFeeRaw[], row: FeeRecord) {
  const { title, cost, description } = base;
  if (!title || cost == null || description == null) return;
  const same = (entry: {
    cost?: string | null | undefined;
    description?: string | null | undefined;
  }) => entry.cost === cost && entry.description === description;
  if (all.filter((f) => f.title === title && same(f)).length !== 1) return;
  const matches = row.fees?.filter((f) => f.entranceFeeType === title && same(f));
  const f = matches?.[0];
  if (!f || matches?.length !== 1) return;
  return {
    season: season(f),
    exceptions: optionalPlainText(f.exceptions),
    purchaseUrl:
      emptyToNull(f.recGovPurchaseUrl) ??
      emptyToNull(f.payGovPurchaseUrl) ??
      emptyToNull(f.npsGovPurchaseUrl),
  };
}

/** A negative acceptance flag is inapplicable at a fee-free site without listed fees. */
export function parkFees(row: FeeRecord, hasFees: boolean) {
  const heading = optionalPlainText(row.timedEntryHeading);
  const description = optionalPlainText(row.timedEntryDescription);
  const timedEntry = { heading: heading === 'N/A' ? null : heading, description };
  return {
    interagencyPassAccepted:
      row.isFeeFreePark && !hasFees && !row.fees?.length && row.isInteragencyPassAccepted === false
        ? null
        : (row.isInteragencyPassAccepted ?? null),
    cashless: emptyToNull(row.cashless),
    timedEntry: timedEntry.heading || description ? timedEntry : null,
    multiSitePasses:
      row.relatedMultiSitePasses?.map((p) => ({
        title: emptyToNull(p.title),
        type: emptyToNull(p.type),
        cost: emptyToNull(p.cost),
        description: optionalPlainText(p.description),
        audience: optionalPlainText(p.audience),
        images:
          p.image?.map((i) => ({
            url: emptyToNull(i.url),
            title: emptyToNull(i.title),
            altText: emptyToNull(i.altText),
            caption: emptyToNull(i.caption),
            credit: emptyToNull(i.credit),
          })) ?? null,
        relatedParks:
          p.relatedParks?.map((r) => ({
            parkCode: emptyToNull(r.parkCode),
            name: emptyToNull(r.name),
            fullName: emptyToNull(r.fullName),
            states: emptyToNull(r.states),
            designation: emptyToNull(r.designation),
            url: emptyToNull(r.url),
          })) ?? null,
      })) ?? null,
  };
}
