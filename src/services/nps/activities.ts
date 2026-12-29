/**
 * @fileoverview Curated activities and attribution to NPS sites.
 * @module services/nps/activities
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { checkedParks } from './checked-parks.js';
import type { NpsClient } from './nps-client.js';
import { plainText } from './plain-text.js';
import type { NpsListParams, NpsListResult, NpsStandardEnvelopeRaw } from './types.js';
import { emptyToNull, optionalPlainText, toBool, toBoolOrNull, toFloat, toInt } from './values.js';

/** Location discovery and ID lookup are mutually exclusive. */
export type NpsThingsToDoParams = NpsListParams | { id: string[] };

export interface NpsThingToDoRaw {
  accessibilityInformation?: string;
  activityDescription?: string;
  ageDescription?: string;
  arePetsPermitted?: string;
  doFeesApply?: string;
  duration?: string;
  durationDescription?: string;
  feeDescription?: string;
  id?: string;
  isReservationRequired?: string;
  latitude?: string;
  location?: string;
  locationDescription?: string;
  longDescription?: string;
  longitude?: string;
  petsDescription?: string;
  relatedParks?: { parkCode?: string }[];
  reservationDescription?: string;
  season?: string[];
  seasonDescription?: string;
  shortDescription?: string;
  timeOfDay?: string[];
  timeOfDayDescription?: string;
  title?: string;
  url?: string;
}

export interface NpsThingToDo {
  accessibility: string | null;
  activityDescription?: string | null;
  ageDescription?: string | null;
  duration: string | null;
  durationDescription: string | null;
  feeDescription: string | null;
  feesApply: boolean | null;
  id: string;
  latitude: number | null;
  location: string | null;
  locationDescription?: string | null;
  longDescription?: string | null;
  longitude: number | null;
  parkCode: string | null;
  petsDescription: string | null;
  petsPermitted: boolean;
  reservationDescription: string | null;
  reservationRequired: boolean;
  season: string[];
  seasonDescription: string | null;
  shortDescription: string;
  timeOfDay: string[];
  timeOfDayDescription?: string | null;
  title: string;
  url: string | null;
}

/** Curated things to do. `GET /thingstodo`. */
export async function getThingsToDo(
  client: NpsClient,
  params: NpsThingsToDoParams,
  ctx: Context,
): Promise<NpsListResult<NpsThingToDo> & { missingIds?: string[] }> {
  if ('id' in params) return getById(client, params.id, ctx);
  const requested = new Set(params.parkCode?.split(','));
  const query = {
    q: params.query,
    sort: params.query ? '-relevanceScore' : undefined,
    parkCode: params.parkCode,
    stateCode: params.stateCode,
    limit: params.limit,
    start: params.start,
  };
  const env = await client.get<NpsStandardEnvelopeRaw<NpsThingToDoRaw>>('/thingstodo', query, ctx);
  return checkedParks(
    client,
    params.parkCode,
    {
      total: toInt(env.total) ?? env.data?.length ?? 0,
      data: (env.data ?? []).map((t) => normalizeThingToDo(t, requested)),
    },
    ctx,
    (env.data ?? []).flatMap((item) => item.relatedParks?.map((park) => park.parkCode) ?? []),
    params.query || params.stateCode || Number(env.total) > (env.data?.length ?? 0)
      ? '/thingstodo'
      : undefined,
  );
}

/** NPS can omit a valid trailing ID depending on batch order. Only a
 * successful individual lookup can establish that the ID didn't resolve. */
async function getById(client: NpsClient, ids: string[], ctx: Context) {
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(45_000)]);
  const found = new Map<string, NpsThingToDo>();
  async function lookup(batch: string[]) {
    signal.throwIfAborted();
    const env = await client.get<NpsStandardEnvelopeRaw<NpsThingToDoRaw>>(
      '/thingstodo',
      { id: batch.join(','), limit: batch.length },
      ctx,
      signal,
    );
    signal.throwIfAborted();
    if (!Array.isArray(env?.data))
      throw serviceUnavailable(
        'NPS returned an incomplete activity response. Retry the ID lookup.',
      );
    for (const t of env.data) {
      const id = t.id?.toUpperCase();
      if (!id || !batch.includes(id)) continue;
      found.set(id, {
        ...normalizeThingToDo(t),
        longDescription: optionalPlainText(t.longDescription),
        activityDescription: optionalPlainText(t.activityDescription),
        locationDescription: optionalPlainText(t.locationDescription),
        timeOfDayDescription: optionalPlainText(t.timeOfDayDescription),
        ageDescription: optionalPlainText(t.ageDescription),
      });
    }
    if (
      batch.length === 1 &&
      batch.every((id) => !found.has(id)) &&
      (env.data.length || String(env.total) !== '0')
    ) {
      throw serviceUnavailable('NPS could not confirm an activity ID. Retry the lookup.');
    }
  }
  await lookup(ids);
  if (ids.length > 1) {
    for (const id of ids) if (!found.has(id)) await lookup([id]);
  }
  const data = ids.flatMap((id) => found.get(id) ?? []);
  return { total: data.length, data, missingIds: ids.filter((id) => !found.has(id)) };
}

function normalizeThingToDo(t: NpsThingToDoRaw, requested?: ReadonlySet<string>): NpsThingToDo {
  const relatedPark = t.relatedParks?.find(
    (park) => park.parkCode && requested?.has(park.parkCode.toLowerCase()),
  );
  return {
    id: t.id ?? '',
    title: t.title ?? '',
    parkCode: emptyToNull((relatedPark ?? t.relatedParks?.[0])?.parkCode),
    shortDescription: plainText(t.shortDescription).trim(),
    location: emptyToNull(t.location),
    latitude: toFloat(t.latitude),
    longitude: toFloat(t.longitude),
    duration: emptyToNull(t.duration),
    durationDescription: optionalPlainText(t.durationDescription),
    seasonDescription: optionalPlainText(t.seasonDescription),
    timeOfDay: Array.isArray(t.timeOfDay) ? t.timeOfDay.filter((s) => typeof s === 'string') : [],
    reservationRequired: toBool(t.isReservationRequired),
    reservationDescription: optionalPlainText(t.reservationDescription),
    feeDescription: optionalPlainText(t.feeDescription),
    feesApply: toBoolOrNull(t.doFeesApply),
    petsPermitted: toBool(t.arePetsPermitted),
    petsDescription: optionalPlainText(t.petsDescription),
    accessibility: optionalPlainText(t.accessibilityInformation),
    season: Array.isArray(t.season) ? t.season.filter((s) => typeof s === 'string') : [],
    url: emptyToNull(t.url),
  };
}
