/**
 * @fileoverview Campground inventory, accessibility and facility details.
 * @module services/nps/campgrounds
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { checkedParks } from './checked-parks.js';
import { normalizeOperatingHours } from './normalize-operating-hours.js';
import type { NpsClient } from './nps-client.js';
import type {
  NpsEntranceFeeRaw,
  NpsFeeEntry,
  NpsListParams,
  NpsListResult,
  NpsOperatingHours,
  NpsOperatingHoursRaw,
  NpsStandardEnvelopeRaw,
} from './types.js';
import { emptyToNull, mapFees, optionalPlainText, toBoolOrNull, toFloat, toInt } from './values.js';

export interface NpsCampgroundRaw {
  accessibility?: {
    accessRoads?: string[];
    fireStovePolicy?: string;
    rvInfo?: string;
    trailerAllowed?: string;
    adaInfo?: string;
    rvAllowed?: string;
    rvMaxLength?: string;
    trailerMaxLength?: string;
  };
  amenities?: {
    amphitheater?: string;
    campStore?: string;
    cellPhoneReception?: string;
    firewoodForSale?: string;
    foodStorageLockers?: string;
    iceAvailableForSale?: string;
    internetConnectivity?: string;
    laundry?: string;
    staffOrVolunteerHostOnsite?: string;
    potableWater?: string[];
    showers?: string[];
    toilets?: string[];
    dumpStation?: string;
    trashRecyclingCollection?: string;
  };
  campsites?: {
    electricalHookups?: string;
    group?: string;
    horse?: string;
    rvOnly?: string;
    tentOnly?: string;
    totalSites?: string;
    walkBoatTo?: string;
  };
  description?: string;
  fees?: NpsEntranceFeeRaw[];
  id?: string;
  latitude?: string;
  longitude?: string;
  name?: string;
  numberOfSitesFirstComeFirstServe?: string;
  numberOfSitesReservable?: string;
  operatingHours?: NpsOperatingHoursRaw[];
  parkCode?: string;
  reservationInfo?: string;
  reservationUrl?: string;
  url?: string;
}

export interface NpsCampground extends ReturnType<typeof campgroundAmenities> {
  accessibility: string | null;
  accessRoads: string[] | null;
  description: string;
  electricalHookupSites: number | null;
  fee: string | null;
  fees: NpsFeeEntry[];
  feeTitle: string | null;
  fireAndStovePolicy: string | null;
  firstComeSites: number | null;
  id: string;
  latitude: number | null;
  longitude: number | null;
  name: string;
  operatingHours: NpsOperatingHours[];
  parkCode: string;
  reservableSites: number | null;
  reservationInfo: string | null;
  reservationUrl: string | null;
  rvInfo: string | null;
  rvMaxLengthFt: number | null;
  siteTypes: {
    tentOnly: number | null;
    rvOnly: number | null;
    group: number | null;
    walkBoatTo: number | null;
    horse: number | null;
  };
  totalSites: number | null;
  trailerMaxLengthFt: number | null;
  url: string | null;
}

/** A published maximum length of zero represents an unspecified limit. */
function positiveLength(value: string | undefined): number | null {
  const length = toInt(value);
  return length !== null && length > 0 ? length : null;
}

/**
 * Negative sentinels NPS uses across amenity fields to mean "not available",
 * beyond the `No`-led values (`No`, `No water`, `No Toilets`) that
 * `isAmenityNegative` matches by pattern. `toilets`/`showers` are
 * TYPE-described (`"Flush Toilets - seasonal"`, `"Hot - Year Round"`) and never
 * start with "Yes", so a "starts-with-Yes" test wrongly reports them absent.
 */
const AMENITY_NEGATIVES = new Set(['none', 'not available', 'n/a']);

/** True if a non-blank element is a known "not available" value. `\b` keeps
 * `None` from matching `/^no\b/` — it is covered by the sentinel set instead. */
function isAmenityNegative(value: string): boolean {
  const v = value.trim().toLowerCase();
  return /^no\b/.test(v) || AMENITY_NEGATIVES.has(v);
}

/**
 * NPS splits "Water, but not potable" at the comma. Rejoin the fragment
 * before classifying so only its own entry is negative. Any other positive
 * entry still counts, even alongside an explicit "No".
 */
function classifyAmenity(value: string | string[] | undefined | null) {
  const parts: string[] = [];
  let present = false;
  let previousPositive = false;
  for (const raw of Array.isArray(value) ? value : [value]) {
    if (typeof raw !== 'string') continue;
    const item = raw.trim();
    if (!item) continue;
    const nonPotable = /\bnot potable\b|\bnon-?potable\b/i.test(item);
    const continuation = nonPotable && /^but\b/i.test(item);
    if (parts.length) parts.push(continuation ? ', ' : '; ');
    parts.push(item);
    if (!continuation && previousPositive) present = true;
    previousPositive = !nonPotable && !isAmenityNegative(item);
  }
  if (!parts.length) return { present: null, detail: null };
  return { present: present || previousPositive, detail: parts.join('') };
}

function campgroundAmenities({ amenities: a, accessibility }: NpsCampgroundRaw) {
  const potableWater = classifyAmenity(a?.potableWater);
  const showers = classifyAmenity(a?.showers);
  const toilets = classifyAmenity(a?.toilets);
  const dumpStation = classifyAmenity(a?.dumpStation);
  const trash = classifyAmenity(a?.trashRecyclingCollection);
  return {
    amenities: {
      potableWater: potableWater.present,
      showers: showers.present,
      toilets: toilets.present,
      dumpStation: dumpStation.present,
      trashCollection: trash.present,
      rvAllowed: toBoolOrNull(accessibility?.rvAllowed),
      trailersAllowed: toBoolOrNull(accessibility?.trailerAllowed),
    },
    amenityDetails: {
      potableWater: potableWater.detail,
      showers: showers.detail,
      toilets: toilets.detail,
      dumpStation: dumpStation.detail,
      trashCollection: trash.detail,
      foodStorageLockers: emptyToNull(a?.foodStorageLockers),
      cellPhoneReception: emptyToNull(a?.cellPhoneReception),
      campStore: emptyToNull(a?.campStore),
      firewoodForSale: emptyToNull(a?.firewoodForSale),
      laundry: emptyToNull(a?.laundry),
      amphitheater: emptyToNull(a?.amphitheater),
      iceForSale: emptyToNull(a?.iceAvailableForSale),
      internet: emptyToNull(a?.internetConnectivity),
      hostOnsite: emptyToNull(a?.staffOrVolunteerHostOnsite),
    },
  };
}

/** Campgrounds for park(s)/state(s). `GET /campgrounds`. */
export async function findCampgrounds(
  client: NpsClient,
  params: NpsListParams,
  ctx: Context,
): Promise<NpsListResult<NpsCampground>> {
  const query = {
    q: params.query,
    sort: params.query ? '-relevanceScore' : undefined,
    parkCode: params.parkCode,
    stateCode: params.stateCode,
    limit: params.limit,
    start: params.start,
  };
  const env = await client.get<NpsStandardEnvelopeRaw<NpsCampgroundRaw>>(
    '/campgrounds',
    query,
    ctx,
  );
  return checkedParks(
    client,
    params.parkCode,
    {
      total: toInt(env.total) ?? env.data?.length ?? 0,
      data: (env.data ?? []).map(normalizeCampground),
    },
    ctx,
  );
}

function normalizeCampground(c: NpsCampgroundRaw): NpsCampground {
  const fees = mapFees(c.fees);
  const firstFee = fees[0];
  const roads = c.accessibility?.accessRoads?.map(emptyToNull).filter((v) => v !== null);
  return {
    id: c.id ?? '',
    name: c.name ?? '',
    parkCode: c.parkCode ?? '',
    description: c.description ?? '',
    latitude: toFloat(c.latitude),
    longitude: toFloat(c.longitude),
    totalSites: toInt(c.campsites?.totalSites),
    reservableSites: toInt(c.numberOfSitesReservable),
    firstComeSites: toInt(c.numberOfSitesFirstComeFirstServe),
    reservationInfo: emptyToNull(c.reservationInfo),
    reservationUrl: emptyToNull(c.reservationUrl),
    fees,
    fee: emptyToNull(firstFee?.cost),
    feeTitle: emptyToNull(firstFee?.title),
    operatingHours: (c.operatingHours ?? []).map(normalizeOperatingHours),
    electricalHookupSites: toInt(c.campsites?.electricalHookups),
    rvMaxLengthFt: positiveLength(c.accessibility?.rvMaxLength),
    trailerMaxLengthFt: positiveLength(c.accessibility?.trailerMaxLength),
    siteTypes: {
      tentOnly: toInt(c.campsites?.tentOnly),
      rvOnly: toInt(c.campsites?.rvOnly),
      group: toInt(c.campsites?.group),
      walkBoatTo: toInt(c.campsites?.walkBoatTo),
      horse: toInt(c.campsites?.horse),
    },
    ...campgroundAmenities(c),
    rvInfo: optionalPlainText(c.accessibility?.rvInfo),
    fireAndStovePolicy: optionalPlainText(c.accessibility?.fireStovePolicy),
    accessRoads: roads?.length ? roads : null,
    accessibility: emptyToNull(c.accessibility?.adaInfo),
    url: emptyToNull(c.url),
  };
}
