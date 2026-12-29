/**
 * @fileoverview Visitor center search and center-specific schedules.
 * @module services/nps/visitor-centers
 */
import type { Context } from '@cyanheads/mcp-ts-core';
import { checkedParks } from './checked-parks.js';
import { type AddressRaw, address, type PhoneRaw, phone } from './contact.js';
import { normalizeOperatingHours } from './normalize-operating-hours.js';
import type { NpsClient } from './nps-client.js';
import type { NpsListParams, NpsOperatingHoursRaw, NpsStandardEnvelopeRaw } from './types.js';
import { emptyToNull, optionalPlainText, toFloat, toInt } from './values.js';

interface CenterRaw {
  addresses?: AddressRaw[];
  amenities?: string[];
  contacts?: { phoneNumbers?: PhoneRaw[] };
  description?: string;
  directionsInfo?: string;
  directionsUrl?: string;
  id?: string;
  isPassportStampLocation?: string;
  latitude?: string;
  longitude?: string;
  name?: string;
  operatingHours?: NpsOperatingHoursRaw[];
  parkCode?: string;
  passportStampLocationDescription?: string;
  url?: string;
}

/** Sort searches upstream so the most relevant results appear on the first page. */
export async function findVisitorCenters(client: NpsClient, params: NpsListParams, ctx: Context) {
  const { parkCode, stateCode, query, limit, start } = params;
  const result = await client.get<NpsStandardEnvelopeRaw<CenterRaw>>(
    '/visitorcenters',
    { parkCode, stateCode, q: query, sort: query ? '-relevanceScore' : undefined, limit, start },
    ctx,
  );
  const data = (result.data ?? []).map((c) => ({
    id: emptyToNull(c.id),
    name: emptyToNull(c.name),
    parkCode: emptyToNull(c.parkCode),
    description: optionalPlainText(c.description),
    latitude: toFloat(c.latitude),
    longitude: toFloat(c.longitude),
    amenities: c.amenities ?? null,
    addresses: c.addresses?.filter((a) => a.type === 'Physical').map(address) ?? [],
    operatingHours: c.operatingHours?.map(normalizeOperatingHours) ?? [],
    phoneNumbers: c.contacts?.phoneNumbers?.map(phone) ?? [],
    directionsInfo: optionalPlainText(c.directionsInfo),
    directionsUrl: emptyToNull(c.directionsUrl),
    isPassportStampLocation:
      c.isPassportStampLocation === '1' ? true : c.isPassportStampLocation === '0' ? false : null,
    passportStampLocationDescription: optionalPlainText(c.passportStampLocationDescription),
    url: emptyToNull(c.url),
  }));
  return checkedParks(client, parkCode, { total: toInt(result.total) ?? data.length, data }, ctx);
}
