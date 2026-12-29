/**
 * @fileoverview nps_get_activities — curated things to do and points of interest
 * at a park (backed by /thingstodo): title, description, duration, location,
 * accessibility, fees, pet rules, and reservation details. Location lists are comma-separated;
 * ID lookup returns full descriptions without location filters.
 * @module mcp-server/tools/definitions/nps-get-activities.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import {
  missingCodes,
  missingCodesTrailer,
  noParksFound,
  parseParkCodeList,
  parseStateCodeList,
} from '@/mcp-server/tools/park-code.js';
import { getNpsService } from '@/services/nps/nps-service.js';

export const npsGetActivities = tool('nps_get_activities', {
  title: 'national-parks-mcp-server: get activities',
  description:
    'Discover curated activities by park or state, or pass activity IDs alone for full descriptions and access instructions. Results include seasonal restrictions, duration, accessibility, fees, pet rules and reservations. Some parks have only activity tags in nps_get_park.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    id: z
      .array(z.string())
      .optional()
      .describe(
        'Detail lookup only. Supply 1–10 activity UUIDs from previous results, in any case. Duplicates count once in results. Omit all discovery filters and paging.',
      ),
    parkCode: z
      .string()
      .optional()
      .describe(
        'Comma-separated park codes of four ASCII letters each in any case (e.g. "ACAD,yell"). Get codes from nps_find_parks. Discovery requires parkCode or stateCode. With both, matches any listed park in any listed state.',
      ),
    stateCode: z
      .string()
      .optional()
      .describe('Comma-separated two-letter US state or territory codes (e.g. "ME,NH").'),
    query: z
      .string()
      .optional()
      .describe(
        'Free-text search across activity titles/descriptions (e.g. "sunrise", "hike", "tour"). Multiple words can match any term. NPS ranks the best matches first.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe('Maximum activities to return for discovery (1–50, default 15).'),
    start: z.number().int().min(0).optional().describe('Zero-based discovery offset (default 0).'),
  }),
  output: z.object({
    activities: z
      .array(
        z
          .object({
            id: z.string().describe('Activity ID.'),
            title: z
              .string()
              .describe('Activity title (e.g. "Watch the Sunrise from Cadillac Mountain").'),
            parkCode: z
              .string()
              .nullable()
              .describe(
                'First related park in NPS order matching a requested park code, otherwise the first related park or null.',
              ),
            shortDescription: z.string().describe('Concise description of the activity.'),
            longDescription: z
              .string()
              .nullable()
              .optional()
              .describe('Full NPS description on ID lookup, or null.'),
            activityDescription: z
              .string()
              .nullable()
              .optional()
              .describe('Activity instructions on ID lookup, or null.'),
            locationDescription: z
              .string()
              .nullable()
              .optional()
              .describe('Location and access notes on ID lookup, or null.'),
            timeOfDayDescription: z
              .string()
              .nullable()
              .optional()
              .describe('Timing notes on ID lookup, or null.'),
            ageDescription: z
              .string()
              .nullable()
              .optional()
              .describe('Age guidance on ID lookup, or null.'),
            seasonDescription: z
              .string()
              .nullable()
              .describe('Seasonal restrictions and access notes, or null.'),
            durationDescription: z
              .string()
              .nullable()
              .describe('Time commitment details, or null.'),
            timeOfDay: z
              .array(z.string())
              .describe('Published times of day, empty when unavailable.'),
            feesApply: z
              .boolean()
              .nullable()
              .describe(
                'NPS fee flag, or null if unknown. False does not waive entrance fees. Check the description for what the fee covers.',
              ),
            location: z
              .string()
              .nullable()
              .describe('Where in the park this happens (free text), or null.'),
            latitude: z
              .number()
              .nullable()
              .describe('Activity latitude (decimal degrees) or null.'),
            longitude: z
              .number()
              .nullable()
              .describe('Activity longitude (decimal degrees) or null.'),
            duration: z
              .string()
              .nullable()
              .describe('Time commitment (e.g. "1-3 Hours"), or null.'),
            reservationRequired: z.boolean().describe('Whether a reservation is required.'),
            reservationDescription: z
              .string()
              .nullable()
              .describe('Reservation or permit details as plain text, or null.'),
            feeDescription: z
              .string()
              .nullable()
              .describe(
                'Fee info if any (free text), or null. Absence does not guarantee free — check the park page.',
              ),
            petsPermitted: z
              .boolean()
              .describe('Whether pets are permitted, subject to park rules.'),
            petsDescription: z
              .string()
              .nullable()
              .describe('Pet rules or restrictions as plain text, or null.'),
            accessibility: z
              .string()
              .nullable()
              .describe('Accessibility information (free text), or null.'),
            season: z
              .array(z.string())
              .describe(
                'Seasons when the activity is available (e.g. ["Summer", "Fall"]). May be empty.',
              ),
            url: z.string().nullable().describe("Activity's NPS.gov page, or null."),
          })
          .describe('A single curated activity or point of interest.'),
      )
      .describe('Curated activities matching the requested locations or IDs.'),
  }),
  enrichment: {
    missingIds: z
      .array(z.string())
      .optional()
      .describe('Requested IDs that did not resolve individually.'),
    missingCodes,
    totalCount: z
      .number()
      .describe('Total activities matching the filter before the limit was applied.'),
    truncated: z
      .boolean()
      .optional()
      .describe(
        'True when more activities matched than this response returned; absent on a complete result.',
      ),
    shown: z
      .number()
      .optional()
      .describe('Activities returned in this response (populated when capped by limit).'),
    cap: z.number().optional().describe('Limit applied (populated when results were truncated).'),
    appliedFilters: z.string().describe('Applied discovery filters or normalized activity IDs.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance on the result set: park codes or activity IDs that did not resolve, park codes that could not be verified, where else to look when no curated activities matched, the start value for the next page when more matched, or the way back when start ran past the end.',
      ),
  },
  enrichmentTrailer: {
    missingIds: {
      render: (value) =>
        `**Unresolved activity IDs:** ${escapeMarkdownInline((value as string[]).join(', '))}`,
    },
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
      reason: 'invalid_activity_id',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The id array is empty, exceeds ten entries or contains an invalid UUID.',
      recovery: 'Pass 1–10 activity UUIDs from nps_get_activities as an array.',
    },
    {
      reason: 'mixed_activity_filters',
      code: JsonRpcErrorCode.ValidationError,
      when: 'ID lookup includes discovery filters or paging.',
      recovery: 'Pass id alone, or omit id to discover activities by location.',
    },
    {
      reason: 'no_activities_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'None of the requested activity IDs resolved.',
      recovery: 'Search by parkCode or stateCode and retry with IDs from those results.',
    },
    {
      reason: 'missing_filter',
      code: JsonRpcErrorCode.ValidationError,
      when: 'No parkCode, stateCode or activity ID provided.',
      recovery:
        'Provide parkCode (e.g. "acad") or stateCode (e.g. "ME") for discovery, or pass id alone for details.',
    },
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: "A parkCode token isn't four ASCII letters.",
      recovery:
        'Provide comma-separated park codes of four ASCII letters in any case (e.g. "acad"). Look it up with nps_find_parks.',
    },
    {
      reason: 'invalid_state_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A stateCode token is not a recognized US state or territory code.',

      recovery: 'Provide two-letter state or territory codes, comma-separated (e.g. "ME,NH").',
    },
  ],

  async handler(input, ctx) {
    const query = input.query?.trim() || undefined;
    if (input.id) {
      if (
        input.parkCode?.trim() ||
        input.stateCode?.trim() ||
        query ||
        input.start !== undefined ||
        input.limit !== undefined
      )
        throw ctx.fail('mixed_activity_filters');
      if (input.id.length < 1 || input.id.length > 10) throw ctx.fail('invalid_activity_id');
      const ids = input.id.map((value) => value.trim());
      if (!ids.every((id) => z.guid().safeParse(id).success)) throw ctx.fail('invalid_activity_id');
      const id = [...new Set(ids.map((value) => value.toUpperCase()))];
      const result = await getNpsService().getThingsToDo({ id }, ctx);
      if (!result.data.length) throw ctx.fail('no_activities_found');
      ctx.enrich({ appliedFilters: `id=${id.join(',')}` });
      ctx.enrich.total(result.total);
      if (result.missingIds?.length) {
        ctx.enrich({ missingIds: result.missingIds });
        ctx.enrich.notice(
          `No activities resolved for ${result.missingIds.join(', ')}. Check IDs against a fresh search.`,
        );
      }
      return { activities: result.data };
    }
    const { limit = 15, start = 0 } = input;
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
    if (!parkCode && !stateCode) throw ctx.fail('missing_filter');

    const result = await getNpsService().getThingsToDo(
      {
        query,
        parkCode,
        stateCode,
        limit,
        start,
      },
      ctx,
    );

    const filters = [
      parkCode ? `parkCode=${parkCode}` : null,
      stateCode ? `stateCode=${stateCode}` : null,
      query ? `query="${query}"` : null,
    ].filter(Boolean);

    ctx.enrich({ appliedFilters: filters.join(', ') });
    ctx.enrich.total(result.total);
    ctx.log.info('Fetched activities', {
      count: result.data.length,
      total: result.total,
      start,
    });

    if (result.missingCodes) ctx.enrich({ missingCodes: result.missingCodes });
    const notices: string[] = result.parkCodeNotice ? [result.parkCodeNotice] : [];
    if (result.data.length === 0) {
      // An empty page past the end is NOT an absence of activities.
      notices.push(
        result.total > 0
          ? `No activities on this page: start=${start} is past the end of ${result.total} matching activity/activities. Re-request with start=0 to see them.`
          : `No curated activities found for ${filters.join(', ')}. Not every park has a curated things-to-do list — try nps_get_park for the park's activity tags and description.`,
      );
    }

    // Every notice source composes into ONE string: ctx.enrich.truncated()
    // writes a notice internally, so a second writer would clobber the first.
    const nextStart = start + result.data.length;
    if (nextStart < result.total) {
      notices.push(
        `Showing ${result.data.length} of ${result.total} activities. Request the next page with start=${nextStart}.`,
      );
      ctx.enrich.truncated({
        shown: result.data.length,
        cap: limit,
        guidance: notices.join(' '),
      });
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return { activities: result.data };
  },

  format: (result) => {
    if (result.activities.length === 0) {
      return [
        {
          type: 'text',
          text: "No curated activities found. Try nps_get_park for the park's activity tags.",
        },
      ];
    }
    const lines: string[] = [`## ${result.activities.length} things to do`, ''];
    for (const a of result.activities) {
      lines.push(`${/[\r\n]/.test(a.title) ? '' : '### '}${escapeMarkdownInline(a.title)}`);
      lines.push(`**ID:** ${escapeMarkdownInline(a.id)}`);
      const meta = [
        a.duration ? `**Duration:** ${escapeMarkdownInline(a.duration)}` : null,
        a.season.length > 0 ? `**Season:** ${escapeMarkdownInline(a.season.join(', '))}` : null,
      ].filter(Boolean);
      if (meta.length > 0) lines.push(meta.join(' | '));
      if (a.shortDescription) lines.push(escapeMarkdownInline(a.shortDescription));
      if (a.longDescription) lines.push(escapeMarkdownInline(a.longDescription));
      if (a.activityDescription)
        lines.push(`**Activity:** ${escapeMarkdownInline(a.activityDescription)}`);
      if (a.ageDescription) lines.push(`**Ages:** ${escapeMarkdownInline(a.ageDescription)}`);
      if (a.locationDescription)
        lines.push(`**Access:** ${escapeMarkdownInline(a.locationDescription)}`);
      if (a.seasonDescription)
        lines.push(`**Season notes:** ${escapeMarkdownInline(a.seasonDescription)}`);
      if (a.durationDescription)
        lines.push(`**Duration notes:** ${escapeMarkdownInline(a.durationDescription)}`);
      if (a.timeOfDay.length)
        lines.push(`**Time of day:** ${escapeMarkdownInline(a.timeOfDay.join(', '))}`);
      if (a.timeOfDayDescription)
        lines.push(`**Timing:** ${escapeMarkdownInline(a.timeOfDayDescription)}`);
      if (a.location) lines.push(`**Location:** ${escapeMarkdownInline(a.location)}`);
      lines.push(
        `**Reservation required:** ${a.reservationRequired ? 'Yes' : 'No'} · **Pets:** ${a.petsPermitted ? 'Permitted subject to park rules' : 'Not permitted'}`,
      );
      if (a.reservationDescription)
        lines.push(`**Reservation details:** ${escapeMarkdownInline(a.reservationDescription)}`);
      if (a.petsDescription)
        lines.push(`**Pet rules:** ${escapeMarkdownInline(a.petsDescription)}`);
      const fee =
        a.feesApply === null
          ? 'Unspecified'
          : a.feesApply
            ? a.feeDescription
              ? 'Yes'
              : 'Applies, amount not published'
            : 'None indicated for this activity (entrance fees may apply)';
      lines.push(`**Fees apply:** ${fee}`);
      if (a.feeDescription)
        lines.push(`**Fee details:** ${escapeMarkdownInline(a.feeDescription)}`);
      if (a.accessibility)
        lines.push(`**Accessibility:** ${escapeMarkdownInline(a.accessibility)}`);
      if (a.latitude != null && a.longitude != null) {
        lines.push(`**Coordinates:** ${a.latitude}, ${a.longitude}`);
      }
      if (a.parkCode) lines.push(`**Park:** ${escapeMarkdownInline(a.parkCode)}`);
      if (a.url) lines.push(markdownLink('Details', a.url));
      lines.push('');
    }
    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});
