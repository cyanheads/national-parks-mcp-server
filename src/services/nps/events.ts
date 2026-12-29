/**
 * @fileoverview Dated programs, recurring series and published cancellations.
 * @module services/nps/events
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { checkedParks } from './checked-parks.js';
import type { NpsClient } from './nps-client.js';
import { plainText } from './plain-text.js';
import type { NpsListResult } from './types.js';
import { emptyToNull, optionalPlainText, toBool, toBoolOrNull, toInt } from './values.js';

/** Number of scheduled dates shown per event unless the caller specifies a limit. */
export const DEFAULT_MAX_DATES = 60;

/** Params for `/events` — page-based pagination + date window. */
export interface NpsEventsParams {
  dateEnd?: string | undefined;
  dateStart?: string | undefined;
  eventType?: string | undefined;
  maxDates?: number;
  pageNumber: number;
  pageSize: number;
  parkCode?: string | undefined;
  query?: string | undefined;
  stateCode?: string | undefined;
}

export interface NpsEventRaw {
  cancelleddatelist?: (string | null)[];
  category?: string;
  contactemailaddress?: string;
  contactname?: string;
  contacttelephonenumber?: string;
  dateend?: string;
  /** Every occurrence date (YYYY-MM-DD) NPS still lists — from today through
   * `recurrencedateend`, independent of the requested window. */
  dates?: string[];
  datestart?: string;
  description?: string;
  eventid?: string;
  feeinfo?: string;
  id?: string;
  infourl?: string;
  isfree?: string;
  /** "true"/"false" — whether this event is a recurring series. */
  isrecurring?: string;
  isregresrequired?: string;
  location?: string;
  recurrencedateend?: string;
  regresinfo?: string;
  regresurl?: string;
  sitecode?: string;
  timeinfo?: string;
  times?: {
    timestart?: string;
    timeend?: string;
    sunrisestart?: string;
    sunsetend?: string;
  }[];
  title?: string;
  types?: string[];
}

/** The `/events` envelope differs from the rest of the API. */
export interface NpsEventsEnvelopeRaw {
  data?: NpsEventRaw[];
  errors?: unknown[];
  pagenumber?: string;
  pagesize?: string;
  total?: string;
}

export interface NpsEventTime {
  timeEnd: string;
  timeStart: string;
}

export interface NpsEvent {
  cancelledDates: string[];
  category: string | null;
  contact: { name: string | null; phone: string | null; email: string | null } | null;
  dateEnd: string | null;
  dateStart: string | null;
  description: string;
  feeInfo: string | null;
  id: string;
  infoUrl: string | null;
  isFree: boolean;
  /** NPS marks the series as recurring even if the requested window has no scheduled dates. */
  isRecurring: boolean;
  location: string | null;
  nextOccurrenceDate?: string;
  occurrenceCount: number;
  /** Earliest listed dates in the requested window after removing cancellations. */
  occurrenceDates: string[];
  parkCode: string | null;
  registrationInfo: string | null;
  registrationRequired: boolean | null;
  registrationUrl: string | null;
  seriesEndDate: string | null;
  timeInfo: string | null;
  times: NpsEventTime[];
  title: string;
  types: string[];
}

/** Events result carries the envelope's `errors[]` so the handler can warn. */
export interface NpsEventsResult extends NpsListResult<NpsEvent> {
  errors: string[];
}

/** Convert a published cancellation to ISO and reject impossible calendar dates. */
function cancellationDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let iso = value.trim();
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(iso);
  if (parts) {
    const [, month = '', day = '', year] = parts;
    iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/** Scheduled events within a date window. `GET /events` (distinct envelope). */
export async function findEvents(
  client: NpsClient,
  params: NpsEventsParams,
  ctx: Context,
): Promise<NpsEventsResult> {
  const query = {
    q: params.query,
    parkCode: params.parkCode,
    stateCode: params.stateCode,
    dateStart: params.dateStart,
    dateEnd: params.dateEnd,
    eventType: params.eventType,
    pageSize: params.pageSize,
    pageNumber: params.pageNumber,
  };
  const env = await client.get<NpsEventsEnvelopeRaw>('/events', query, ctx);
  const errors = Array.isArray(env.errors)
    ? env.errors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).filter(Boolean)
    : [];
  return checkedParks(
    client,
    params.parkCode,
    {
      total: toInt(env.total) ?? env.data?.length ?? 0,
      data: (env.data ?? []).map((e) => normalizeEvent(e, params)),
      errors,
    },
    ctx,
    undefined,
    params.stateCode ? 'eventUnion' : undefined,
  );
}

/**
 * Normalize a raw `/events` record. `occurrenceDates` intersects the record's
 * `dates[]` with the requested `[dateStart, dateEnd]` window: NPS returns
 * `dates[]` as the remaining occurrences from today through `recurrencedateend`,
 * NOT scoped to the query window (measured — byte-identical across windows), so
 * exposing it raw would relabel out-of-window dates as matches. YYYY-MM-DD
 * strings compare chronologically. Subtract published cancellations before
 * reporting occurrences. The record's own anchor dates stay intact.
 */
function normalizeEvent(
  e: NpsEventRaw,
  { dateStart, dateEnd, maxDates = DEFAULT_MAX_DATES }: NpsEventsParams,
): NpsEvent {
  const withinWindow = (date: string) =>
    (!dateStart || date >= dateStart) && (!dateEnd || date <= dateEnd);
  const cancellations = new Set<string>();
  for (const value of e.cancelleddatelist ?? []) {
    const date = cancellationDate(value);
    if (date !== null && withinWindow(date)) cancellations.add(date);
  }
  const dates = (e.dates ?? []).filter((d) => withinWindow(d) && !cancellations.has(d)).sort();
  const nextOccurrenceDate = dates[maxDates];
  const isRecurring = toBool(e.isrecurring);
  const name = optionalPlainText(e.contactname);
  const phone = optionalPlainText(e.contacttelephonenumber);
  const email = optionalPlainText(e.contactemailaddress);
  return {
    id: e.id ?? e.eventid ?? '',
    title: e.title ?? '',
    parkCode: emptyToNull(e.sitecode),
    description: plainText(e.description).trim(),
    location: emptyToNull(e.location),
    dateStart: emptyToNull(e.datestart),
    dateEnd: emptyToNull(e.dateend),
    occurrenceDates: dates.slice(0, maxDates),
    occurrenceCount: dates.length,
    ...(nextOccurrenceDate ? { nextOccurrenceDate } : {}),
    cancelledDates: [...cancellations],
    isRecurring,
    seriesEndDate: isRecurring ? emptyToNull(e.recurrencedateend) : null,
    timeInfo: optionalPlainText(e.timeinfo),
    types: Array.isArray(e.types) ? e.types.filter((type) => typeof type === 'string') : [],
    contact: name || phone || email ? { name, phone, email } : null,
    times: (e.times ?? [])
      .map((t) => ({
        timeStart: emptyToNull(t.timestart) ?? (toBool(t.sunrisestart) ? 'Sunrise' : ''),
        timeEnd: emptyToNull(t.timeend) ?? (toBool(t.sunsetend) ? 'Sunset' : ''),
      }))
      .filter((t) => t.timeStart || t.timeEnd),
    category: emptyToNull(e.category),
    isFree: toBool(e.isfree),
    feeInfo: emptyToNull(e.feeinfo),
    registrationRequired: toBoolOrNull(e.isregresrequired),
    registrationInfo: optionalPlainText(e.regresinfo),
    registrationUrl: emptyToNull(e.regresurl),
    infoUrl: emptyToNull(e.infourl),
  };
}
