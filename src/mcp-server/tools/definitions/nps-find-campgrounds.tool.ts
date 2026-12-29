/**
 * @fileoverview nps_find_campgrounds — campgrounds at a park or state with
 * amenities (water, showers, RV access, dump station), reservable vs. first-come
 * site counts, reservation info, accessibility, and fees flattened to what a
 * camper actually filters on.
 * @module mcp-server/tools/definitions/nps-find-campgrounds.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { operatingHours, renderOperatingHours } from '@/mcp-server/tools/operating-hours.js';
import {
  missingCodes,
  missingCodesTrailer,
  noParksFound,
  parseParkCodeList,
  parseStateCodeList,
} from '@/mcp-server/tools/park-code.js';
import type { NpsCampground } from '@/services/nps/campgrounds.js';
import { getNpsService } from '@/services/nps/nps-service.js';

export const npsFindCampgrounds = tool('nps_find_campgrounds', {
  title: 'national-parks-mcp-server: find campgrounds',
  description:
    'Campgrounds at a park or across a state, with schedules and dated exceptions, site counts, hookups, seasonal amenities, RV and trailer rules, road access, accessibility, fire guidance, fees and reservations. Check nps_get_alerts for temporary restrictions and the booking page for date-specific availability. Get park codes from nps_find_parks. Some parks list lodging or backcountry permits instead of NPS-managed campgrounds.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    parkCode: z
      .string()
      .optional()
      .describe(
        'One park code or a comma-separated list (e.g. "MORA, yell"). Each code is four ASCII letters in any case. Surrounding whitespace is ignored. Get codes from nps_find_parks. Provide parkCode or stateCode.',
      ),
    stateCode: z
      .string()
      .optional()
      .describe(
        'Two-letter state code, or comma-separated list. Returns campgrounds across all NPS sites in those states.',
      ),
    query: z
      .string()
      .optional()
      .describe(
        'Free-text search across campground names/descriptions (e.g. "river", "group", "rv"). Multiple words can match any term. NPS ranks the best matches first.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(15)
      .describe('Maximum campgrounds to return (1–50).'),
    start: z.number().int().min(0).default(0).describe('Zero-based pagination offset.'),
  }),
  output: z.object({
    campgrounds: z
      .array(
        z
          .object({
            id: z.string().describe('Campground ID.'),
            name: z.string().describe('Campground name (e.g. "Watchman Campground").'),
            parkCode: z.string().describe('Park code the campground belongs to.'),
            description: z.string().describe('Short campground description.'),
            latitude: z.number().nullable().describe('Latitude (decimal degrees) or null.'),
            longitude: z.number().nullable().describe('Longitude (decimal degrees) or null.'),
            totalSites: z
              .number()
              .nullable()
              .describe('Total number of campsites, or null if unspecified.'),
            reservableSites: z
              .number()
              .nullable()
              .describe(
                'Number of reservable sites, or null. 0 means first-come-first-served only.',
              ),
            firstComeSites: z
              .number()
              .nullable()
              .describe('Number of first-come-first-served sites, or null.'),
            electricalHookupSites: z
              .number()
              .nullable()
              .describe(
                'Sites with electrical hookups in the campground inventory, or null if unspecified. Check the booking page for availability.',
              ),
            siteTypes: z
              .object({
                tentOnly: z
                  .number()
                  .nullable()
                  .describe('Tent-only sites, or null if unspecified.'),
                rvOnly: z.number().nullable().describe('RV-only sites, or null if unspecified.'),
                group: z.number().nullable().describe('Group sites, or null if unspecified.'),
                walkBoatTo: z
                  .number()
                  .nullable()
                  .describe('Walk-to or boat-to sites, or null if unspecified.'),
                horse: z.number().nullable().describe('Horse sites, or null if unspecified.'),
              })
              .describe('Published site counts by category. Categories may overlap.'),
            rvMaxLengthFt: z
              .number()
              .nullable()
              .describe(
                'Maximum RV length in feet, or null if unspecified. RV permission is reported separately.',
              ),
            trailerMaxLengthFt: z
              .number()
              .nullable()
              .describe('Maximum trailer length in feet, or null if unspecified.'),
            rvInfo: z
              .string()
              .nullable()
              .describe(
                'NPS vehicle guidance, or null. Read alongside RV and trailer flags, which may differ from the notes.',
              ),
            accessRoads: z
              .array(z.string().describe('NPS road classification.'))
              .nullable()
              .describe(
                'Road access in published order, including “No Roads”, or null if unspecified.',
              ),
            fireAndStovePolicy: z
              .string()
              .nullable()
              .describe(
                'NPS fire and stove guidance, or null. Facilities alone do not establish permission. Check nps_get_alerts for temporary restrictions.',
              ),
            operatingHours: operatingHours.describe(
              'Published campground operating schedules, including dated exceptions. May be empty.',
            ),
            reservationInfo: z
              .string()
              .nullable()
              .describe('Free-text reservation guidance (how/where to book), or null.'),
            reservationUrl: z
              .string()
              .nullable()
              .describe('Booking URL (often recreation.gov), or null.'),
            fee: z
              .string()
              .nullable()
              .describe(
                'First campground fee NPS lists as a dollar string (e.g. "30.00"), or null if unspecified. A published zero applies to this fee category.',
              ),
            feeTitle: z
              .string()
              .nullable()
              .describe('Title of the same first fee, or null if unspecified.'),
            fees: z
              .array(
                z
                  .object({
                    cost: z
                      .string()
                      .describe('Amount in US dollars, e.g. "30.00". Empty if unspecified.'),
                    title: z.string().describe('Published fee category, empty if unspecified.'),
                    description: z
                      .string()
                      .describe('Plain-text fee details, empty if unspecified.'),
                  })
                  .describe('One campground fee category.'),
              )
              .describe('All published campground fees in NPS order. May be empty.'),
            amenityDetails: z
              .object({
                potableWater: z
                  .string()
                  .nullable()
                  .describe('Potable water as listed by NPS, or null if unspecified.'),
                showers: z
                  .string()
                  .nullable()
                  .describe('Showers as listed by NPS, or null if unspecified.'),
                dumpStation: z
                  .string()
                  .nullable()
                  .describe('Dump station as listed by NPS, or null if unspecified.'),
                toilets: z
                  .string()
                  .nullable()
                  .describe('Toilets as listed by NPS, or null if unspecified.'),
                trashCollection: z
                  .string()
                  .nullable()
                  .describe('Trash collection as listed by NPS, or null if unspecified.'),
                foodStorageLockers: z
                  .string()
                  .nullable()
                  .describe('Food storage lockers as listed by NPS, or null if unspecified.'),
                cellPhoneReception: z
                  .string()
                  .nullable()
                  .describe('Cell phone reception as listed by NPS, or null if unspecified.'),
                campStore: z
                  .string()
                  .nullable()
                  .describe('Camp store as listed by NPS, or null if unspecified.'),
                firewoodForSale: z
                  .string()
                  .nullable()
                  .describe('Firewood for sale as listed by NPS, or null if unspecified.'),
                laundry: z
                  .string()
                  .nullable()
                  .describe('Laundry as listed by NPS, or null if unspecified.'),
                amphitheater: z
                  .string()
                  .nullable()
                  .describe('Amphitheater as listed by NPS, or null if unspecified.'),
                iceForSale: z
                  .string()
                  .nullable()
                  .describe('Ice for sale as listed by NPS, or null if unspecified.'),
                internet: z
                  .string()
                  .nullable()
                  .describe('Internet as listed by NPS, or null if unspecified.'),
                hostOnsite: z
                  .string()
                  .nullable()
                  .describe('Host onsite as listed by NPS, or null if unspecified.'),
              })
              .describe(
                'NPS wording, including seasonal limits and conflicting entries, in published order.',
              ),
            amenities: z
              .object({
                potableWater: z
                  .boolean()
                  .nullable()
                  .describe(
                    'Drinking water available on site, or null when NPS published no value.',
                  ),
                showers: z
                  .boolean()
                  .nullable()
                  .describe('Showers available, or null when NPS published no value.'),
                dumpStation: z
                  .boolean()
                  .nullable()
                  .describe('RV dump station available, or null when NPS published no value.'),
                rvAllowed: z
                  .boolean()
                  .nullable()
                  .describe(
                    'RVs permitted, or null when NPS published no value or an unknown flag.',
                  ),
                trailersAllowed: z
                  .boolean()
                  .nullable()
                  .describe(
                    'Trailers permitted independently of RV access, or null when NPS published no value or an unknown flag.',
                  ),
                toilets: z
                  .boolean()
                  .nullable()
                  .describe(
                    'Toilets of any type (flush, vault, portable, composting) available, or null when NPS published no value.',
                  ),
                trashCollection: z
                  .boolean()
                  .nullable()
                  .describe(
                    'Trash/recycling collection on site, or null when NPS published no value.',
                  ),
              })
              .describe(
                'True includes seasonal service. See amenityDetails for seasonal limits and types. False means unavailable and null means unknown.',
              ),
            accessibility: z
              .string()
              .nullable()
              .describe('Free-text accessibility summary, or null if NPS publishes none.'),
            url: z
              .string()
              .nullable()
              .describe(
                "Campground's NPS.gov page with the full amenity and site detail, or null.",
              ),
          })
          .describe('A single campground with amenities, site counts, and reservation info.'),
      )
      .describe('Campgrounds at the requested park(s)/state(s).'),
  }),
  enrichment: {
    missingCodes,
    totalCount: z
      .number()
      .describe('Total campgrounds matching the filter before the limit was applied.'),
    truncated: z
      .boolean()
      .optional()
      .describe(
        'True when more campgrounds matched than this response returned; absent on a complete result.',
      ),
    shown: z
      .number()
      .optional()
      .describe('Campgrounds returned in this response (populated when capped by limit).'),
    cap: z.number().optional().describe('Limit applied (populated when results were truncated).'),
    appliedFilters: z.string().describe('Echo of parkCode/stateCode/query as applied.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance on the result set: park codes that did not resolve or could not be verified, where else to look when no campgrounds matched, the start value for the next page when more matched, or the way back when start ran past the end.',
      ),
  },
  enrichmentTrailer: {
    missingCodes: missingCodesTrailer,
    notice: { render: (value) => `> ${escapeMarkdownInline(String(value))}` },
    truncated: { label: 'Truncated' },
    shown: { label: 'Shown' },
    cap: { label: 'Limit' },
    appliedFilters: { label: 'Filters' },
  },
  errors: [
    noParksFound,
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: "A parkCode token isn't four ASCII letters.",
      recovery:
        'Provide comma-separated park codes of four ASCII letters in any case (e.g. "zion"). Look them up with nps_find_parks.',
    },
    {
      reason: 'invalid_state_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A stateCode token is not a recognized US state or territory code.',
      recovery: 'Provide two-letter state codes, comma-separated.',
    },
  ],

  async handler(input, ctx) {
    const query = input.query?.trim() || undefined;
    const stateCode = parseStateCodeList(input.stateCode);
    const parkCode = parseParkCodeList(input.parkCode);
    if (parkCode === null) {
      throw ctx.fail(
        'invalid_park_code',
        `parkCode "${input.parkCode}" must contain four ASCII letters per code, comma-separated.`,
      );
    }
    if (stateCode === null) {
      throw ctx.fail(
        'invalid_state_code',
        `stateCode "${input.stateCode}" must contain valid two-letter US state or territory codes, comma-separated.`,
      );
    }

    const result = await getNpsService().findCampgrounds(
      {
        query,
        parkCode,
        stateCode,
        limit: input.limit,
        start: input.start,
      },
      ctx,
    );

    const filters = [
      parkCode ? `parkCode=${parkCode}` : null,
      stateCode ? `stateCode=${stateCode}` : null,
      query ? `query="${query}"` : null,
    ].filter(Boolean);

    ctx.enrich({ appliedFilters: filters.length > 0 ? filters.join(', ') : 'none' });
    ctx.enrich.total(result.total);
    ctx.log.info('Fetched campgrounds', {
      count: result.data.length,
      total: result.total,
      start: input.start,
    });

    if (result.missingCodes) ctx.enrich({ missingCodes: result.missingCodes });
    const notices: string[] = result.parkCodeNotice ? [result.parkCodeNotice] : [];
    if (result.data.length === 0) {
      // An empty page past the end is NOT an absence of campgrounds.
      notices.push(
        result.total > 0
          ? `No campgrounds on this page: start=${input.start} is past the end of ${result.total} matching campground(s). Re-request with start=0 to see them.`
          : `No campgrounds found for ${filters.length > 0 ? filters.join(', ') : 'this search'}. The park may have no NPS-managed campgrounds, or try a broader state query. Some parks list lodging/backcountry permits instead — see the park page via nps_get_park.`,
      );
    }

    // Every notice source composes into ONE string: ctx.enrich.truncated()
    // writes a notice internally, so a second writer would clobber the first.
    const nextStart = input.start + result.data.length;
    if (nextStart < result.total) {
      notices.push(
        `Showing ${result.data.length} of ${result.total} campgrounds. Request the next page with start=${nextStart}.`,
      );
      ctx.enrich.truncated({
        shown: result.data.length,
        cap: input.limit,
        guidance: notices.join(' '),
      });
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return { campgrounds: result.data };
  },

  format: (result) => {
    if (result.campgrounds.length === 0) {
      return [{ type: 'text', text: 'No campgrounds found. See the notice for next steps.' }];
    }
    const lines: string[] = [`## ${result.campgrounds.length} campgrounds`, ''];
    for (const c of result.campgrounds) {
      lines.push(`${/[\r\n]/.test(c.name) ? '' : '### '}${escapeMarkdownInline(c.name)}`);
      lines.push(
        `**Park:** ${escapeMarkdownInline(c.parkCode)} | **ID:** ${escapeMarkdownInline(c.id)} | **Sites:** ${siteSummary(c)}`,
      );
      if (c.description) lines.push(escapeMarkdownInline(c.description));
      lines.push(`**Amenities:** ${amenityLine(c)}`);
      const d = c.amenityDetails;
      lines.push(
        [
          `Food storage lockers: ${escapeMarkdownInline(d.foodStorageLockers ?? 'Unknown')}`,
          `Cell phone reception: ${escapeMarkdownInline(d.cellPhoneReception ?? 'Unknown')}`,
          `Camp store: ${escapeMarkdownInline(d.campStore ?? 'Unknown')}`,
          `Firewood for sale: ${escapeMarkdownInline(d.firewoodForSale ?? 'Unknown')}`,
          `Laundry: ${escapeMarkdownInline(d.laundry ?? 'Unknown')}`,
          `Amphitheater: ${escapeMarkdownInline(d.amphitheater ?? 'Unknown')}`,
          `Ice for sale: ${escapeMarkdownInline(d.iceForSale ?? 'Unknown')}`,
          `Internet: ${escapeMarkdownInline(d.internet ?? 'Unknown')}`,
          `Host onsite: ${escapeMarkdownInline(d.hostOnsite ?? 'Unknown')}`,
        ].join(' · '),
      );
      lines.push(
        `**Access roads:** ${c.accessRoads?.map((road) => escapeMarkdownInline(road)).join('; ') ?? 'Unknown'}`,
      );
      if (c.fireAndStovePolicy)
        lines.push(`**Fire and stove guidance:** ${escapeMarkdownInline(c.fireAndStovePolicy)}`);
      lines.push(
        `**Electrical hookup sites:** ${siteCount(c.electricalHookupSites)}`,
        `**Site types:** Tent-only: ${siteCount(c.siteTypes.tentOnly)} · RV-only: ${siteCount(c.siteTypes.rvOnly)} · Group: ${siteCount(c.siteTypes.group)} · Walk/boat-to: ${siteCount(c.siteTypes.walkBoatTo)} · Horse: ${siteCount(c.siteTypes.horse)}`,
        `**RV max length:** ${c.rvMaxLengthFt === null ? 'Unspecified' : `${c.rvMaxLengthFt} ft`}`,
        `**Trailer max length:** ${c.trailerMaxLengthFt !== null ? `${c.trailerMaxLengthFt} ft` : c.amenities.trailersAllowed === false ? 'Not allowed' : 'Unspecified'}`,
      );
      if (c.rvInfo) lines.push(`**Vehicle notes:** ${escapeMarkdownInline(c.rvInfo)}`);
      renderFees(lines, c);
      if (c.reservationInfo)
        lines.push(`**Reservations:** ${escapeMarkdownInline(c.reservationInfo)}`);
      if (c.reservationUrl) lines.push(markdownLink('Book', c.reservationUrl));
      if (c.accessibility)
        lines.push(`**Accessibility:** ${escapeMarkdownInline(c.accessibility)}`);
      if (c.latitude != null && c.longitude != null) {
        lines.push(`**Coordinates:** ${c.latitude}, ${c.longitude}`);
      }
      if (c.url) lines.push(markdownLink('Campground page', c.url));
      renderOperatingHours(lines, c.operatingHours);
      lines.push('');
    }
    lines.push(
      'Check nps_get_alerts for temporary fire restrictions. Facilities alone do not establish permission to light a fire.',
    );
    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});

function siteSummary(c: NpsCampground): string {
  return `${siteCount(c.totalSites)} (${siteCount(c.reservableSites)} reservable, ${siteCount(c.firstComeSites)} first-come)`;
}

/** A null count means NPS published no value. */
function siteCount(value: number | null): string {
  return value === null ? 'unknown' : String(value);
}

/** Explicit Yes/No per amenity — a camper filtering on "no RV" needs the No, too.
 * An amenity NPS published no value for reads Unknown, never No. */
function amenityLine(c: NpsCampground): string {
  const a = c.amenities;
  const d = c.amenityDetails;
  const yn = (b: boolean | null) => (b === null ? 'Unknown' : b ? 'Yes' : 'No');
  function service(flag: boolean | null, detail: string | null) {
    const status = yn(flag);
    if (!detail) return status;
    const wording = escapeMarkdownInline(detail);
    return detail === status || detail.startsWith(`${status} - `)
      ? wording
      : `${status} (${wording})`;
  }
  return [
    `Potable water: ${service(a.potableWater, d.potableWater)}`,
    `Showers: ${service(a.showers, d.showers)}`,
    `Dump station: ${service(a.dumpStation, d.dumpStation)}`,
    `RV allowed: ${yn(a.rvAllowed)}`,
    `Toilets: ${service(a.toilets, d.toilets)}`,
    `Trash collection: ${service(a.trashCollection, d.trashCollection)}`,
    `Trailers allowed: ${yn(a.trailersAllowed)}`,
  ].join(' · ');
}

function renderFees(lines: string[], c: NpsCampground) {
  function category(cost: string | null, title: string | null) {
    const price = cost?.trim() ? `$${escapeMarkdownInline(cost)}` : 'Unspecified';
    return title?.trim() ? `${price} · ${escapeMarkdownInline(title)}` : price;
  }
  const first = c.fees[0];
  if (!first) {
    lines.push(`**Campground fees:** ${category(c.fee, c.feeTitle)}`);
    return;
  }
  lines.push('**Campground fees:**');
  if ((first.cost.trim() || null) !== c.fee || (first.title.trim() || null) !== c.feeTitle) {
    lines.push(`First listed fee: ${category(c.fee, c.feeTitle)}`);
  }
  for (const fee of c.fees) {
    lines.push(
      `- ${category(fee.cost, fee.title)}${fee.description ? ` — ${escapeMarkdownInline(fee.description)}` : ''}`,
    );
  }
  lines.push('');
}
