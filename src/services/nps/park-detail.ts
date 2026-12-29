/**
 * @fileoverview Selected sections of the NPS park record.
 * @module services/nps/park-detail
 */
import type { Context } from '@cyanheads/mcp-ts-core';
import { type AddressRaw, address, type PhoneRaw, phone } from './contact.js';
import { feeExtras, feeRecords, parkFees } from './fees.js';
import { normalizeOperatingHours } from './normalize-operating-hours.js';
import type { NpsClient } from './nps-client.js';
import type {
  NpsEntranceFeeRaw,
  NpsFeeEntry,
  NpsIdName,
  NpsOperatingHours,
  NpsOperatingHoursRaw,
  NpsStandardEnvelopeRaw,
} from './types.js';
import { emptyToNull, mapFees, names, optionalPlainText, toFloat } from './values.js';

export interface NpsImageRaw {
  altText?: string;
  caption?: string;
  title?: string;
  url?: string;
}

export interface NpsParkRaw {
  activities?: NpsIdName[];
  addresses?: AddressRaw[];
  contacts?: {
    phoneNumbers?: PhoneRaw[];
    emailAddresses?: { emailAddress?: string }[];
  };
  description?: string;
  designation?: string;
  directionsInfo?: string;
  directionsUrl?: string;
  entranceFees?: NpsEntranceFeeRaw[];
  entrancePasses?: NpsEntranceFeeRaw[];
  fullName?: string;
  images?: NpsImageRaw[];
  latitude?: string;
  longitude?: string;
  name?: string;
  operatingHours?: NpsOperatingHoursRaw[];
  parkCode?: string;
  states?: string;
  topics?: NpsIdName[];
  url?: string;
  weatherInfo?: string;
}

export interface NpsParkImage {
  altText: string;
  title: string;
  url: string;
}

export interface NpsParkContacts {
  emailAddresses: { emailAddress: string }[];
  phoneNumbers: ReturnType<typeof phone>[];
}

/** Full park detail. Optional sections are omitted when `fields` excludes them. */
export interface NpsParkDetail extends Partial<ReturnType<typeof parkFees>> {
  activities?: string[];
  addresses?: ReturnType<typeof address>[];
  contacts?: NpsParkContacts;
  description: string;
  designation: string;
  /** Present only when the `directions` section is included; null when NPS has none. */
  directionsInfo?: string | null;
  directionsUrl?: string | null;
  entranceFees?: (NpsFeeEntry & Partial<NonNullable<ReturnType<typeof feeExtras>>>)[];
  entrancePasses?: NpsFeeEntry[];
  fullName: string;
  images?: NpsParkImage[];
  /** True when the upstream image list was longer than the returned cap
   * (`MAX_IMAGES_PER_PARK`). Present only when the `images` section is included;
   * the park's `url` is the path to the full set. */
  imagesTruncated?: boolean;
  latitude: number | null;
  longitude: number | null;
  operatingHours?: NpsOperatingHours[];
  parkCode: string;
  states: string;
  topics?: string[];
  url: string;
  weatherOverview: string | null;
}

export type NpsParkDetailSection =
  'activities' | 'topics' | 'fees' | 'hours' | 'contacts' | 'directions' | 'images';

/** Park records are large — cap images per park in the detail tool. */
const MAX_IMAGES_PER_PARK = 5;

/** Fetch up to ten parks, supplementing selected fees in one batch. */
export async function getParks(
  client: NpsClient,
  parkCodes: string[],
  fields: NpsParkDetailSection[] | undefined,
  ctx: Context,
): Promise<NpsParkDetail[]> {
  const query = {
    parkCode: parkCodes.join(','),
    limit: parkCodes.length,
  };
  const env = await client.get<NpsStandardEnvelopeRaw<NpsParkRaw>>('/parks', query, ctx);
  const parks = env.data ?? [];
  const codes = parks.flatMap((p) => (p.parkCode ? [p.parkCode] : []));
  const records =
    codes.length && (!fields || fields.includes('fees'))
      ? await feeRecords(client, codes, ctx)
      : [];
  return parks.map((p) => {
    const detail = normalizeParkDetail(p, fields);
    const matches = records.filter((row) => row.parkCode === p.parkCode);
    const row = matches[0];
    if (row && matches.length === 1 && detail.entranceFees) {
      Object.assign(detail, parkFees(row, detail.entranceFees.length > 0));
      const raw = p.entranceFees ?? [];
      detail.entranceFees = detail.entranceFees.map((fee, i) => {
        const base = raw[i];
        return base ? { ...fee, ...feeExtras(base, raw, row) } : fee;
      });
    }
    return detail;
  });
}

function normalizeParkDetail(
  p: NpsParkRaw,
  fields: NpsParkDetailSection[] | undefined,
): NpsParkDetail {
  const include = (section: NpsParkDetailSection): boolean => !fields || fields.includes(section);

  const detail: NpsParkDetail = {
    parkCode: p.parkCode ?? '',
    fullName: p.fullName ?? p.name ?? '',
    designation: p.designation ?? '',
    states: p.states ?? '',
    description: p.description ?? '',
    latitude: toFloat(p.latitude),
    longitude: toFloat(p.longitude),
    weatherOverview: optionalPlainText(p.weatherInfo),
    url: p.url ?? '',
  };

  if (include('directions')) {
    detail.addresses = (p.addresses ?? []).map(address);
    detail.directionsInfo = optionalPlainText(p.directionsInfo);
    detail.directionsUrl = emptyToNull(p.directionsUrl);
  }
  if (include('activities')) detail.activities = names(p.activities);
  if (include('topics')) detail.topics = names(p.topics);
  if (include('fees')) {
    detail.entranceFees = mapFees(p.entranceFees);
    detail.entrancePasses = mapFees(p.entrancePasses);
  }
  if (include('hours')) {
    detail.operatingHours = (p.operatingHours ?? []).map(normalizeOperatingHours);
  }
  if (include('contacts')) {
    detail.contacts = {
      phoneNumbers: (p.contacts?.phoneNumbers ?? []).map(phone),
      emailAddresses: (p.contacts?.emailAddresses ?? []).map((e) => ({
        emailAddress: e.emailAddress ?? '',
      })),
    };
  }
  if (include('images')) {
    const allImages = p.images ?? [];
    detail.images = allImages.slice(0, MAX_IMAGES_PER_PARK).map((img) => ({
      url: img.url ?? '',
      altText: img.altText ?? img.caption ?? '',
      title: img.title ?? '',
    }));
    // Disclose when the upstream list outran the cap. The park's `url` is the
    // "see the rest" path, so a boolean is the whole honest contract — no
    // image-pagination surface needed.
    detail.imagesTruncated = allImages.length > MAX_IMAGES_PER_PARK;
  }

  return detail;
}
