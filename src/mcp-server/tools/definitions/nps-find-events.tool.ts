/**
 * @fileoverview nps_find_events — scheduled events at a park within a date range
 * (ranger programs, festivals, tours): title, dates/times, location, category,
 * fee, cancellations, and registration details. Backed by /events, which uses a distinct envelope and
 * page-based pagination. A non-empty envelope errors[] folds into the notice.
 * @module mcp-server/tools/definitions/nps-find-events.tool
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
import { DEFAULT_MAX_DATES } from '@/services/nps/events.js';
import { getNpsService } from '@/services/nps/nps-service.js';

// NPS calendar vocabulary includes types with no currently scheduled events.
const eventTypes = [
  'Guided Tour',
  'Boat Cruise',
  'Campfire/Evening Program',
  'Cultural/Craft Demonstration',
  'Hike',
  'Walk',
  'Bus Tour',
  'Children’s Program',
  'Talk',
  'Ride',
  'Living History',
  'Performance',
  'Festival',
  'Exhibition/Show',
  'Volunteer Event',
  'Management/Planning',
  'Partner Program',
  'Virtual/Digital',
  'Other',
];
const byName = new Map(eventTypes.map((type) => [type.toLowerCase(), type]));

export const npsFindEvents = tool('nps_find_events', {
  title: 'national-parks-mcp-server: find events',
  description:
    'Scheduled events at a park within a date range — ranger programs, festivals, tours, interpretive events — with dates and times, cancellations, location, category, fees, and registration details. Get park codes from nps_find_parks. Paginates by page number, not offset. Many parks list few or no events; an empty result is not an error.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    eventType: z
      .string()
      .optional()
      .describe(
        `Match any of these comma-separated NPS types, ignoring case and accepting either apostrophe: ${eventTypes.join(', ')}.`,
      ),
    maxDates: z
      .number()
      .int()
      .positive()
      .default(DEFAULT_MAX_DATES)
      .describe(
        `Maximum scheduled dates per event (positive integer, default ${DEFAULT_MAX_DATES}). Independent of pageSize.`,
      ),
    parkCode: z
      .string()
      .optional()
      .describe(
        'One park code or a comma-separated list (e.g. "MORA, yell"). Each code is four ASCII letters in any case. Surrounding whitespace is ignored. Get codes from nps_find_parks.',
      ),
    stateCode: z
      .string()
      .optional()
      .describe(
        'Two-letter state code, or comma-separated list (e.g. "WY", "WY,MT,ID"). With parkCode, NPS matches either a listed state or a listed park. Omit stateCode to restrict results to specific parks.',
      ),
    dateStart: z
      .string()
      .optional()
      .describe(
        'Start of the date window (YYYY-MM-DD). Combine with dateEnd to bound the search (e.g. a weekend). Omit for upcoming events from today.',
      ),
    dateEnd: z
      .string()
      .optional()
      .describe('End of the date window (YYYY-MM-DD). Use with dateStart.'),
    query: z
      .string()
      .optional()
      .describe(
        'Free-text search across event titles/descriptions (e.g. "ranger", "astronomy", "guided").',
      ),
    pageSize: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(15)
      .describe(
        'Maximum events to return per page (1–50). Paginates by page number, not offset — use with pageNumber to walk through results.',
      ),
    pageNumber: z
      .number()
      .int()
      .min(1)
      .default(1)
      .describe('1-based page number. Increment to page through results beyond the first page.'),
  }),
  output: z.object({
    events: z
      .array(
        z
          .object({
            id: z.string().describe('Event ID.'),
            title: z.string().describe('Event title.'),
            parkCode: z
              .string()
              .nullable()
              .describe('Park code the event belongs to, or null if absent.'),
            description: z.string().describe('Event description as plain text.'),
            location: z
              .string()
              .nullable()
              .describe('Event location within the park (free text), or null.'),
            dateStart: z
              .string()
              .nullable()
              .describe(
                'Start date on the event record (YYYY-MM-DD), or null. For a recurring event this is the original series start. Use occurrenceDates for scheduled dates in the requested window.',
              ),
            dateEnd: z
              .string()
              .nullable()
              .describe(
                'End date on the event record (YYYY-MM-DD), or null. For a recurring event this is the anchor end date. Use occurrenceDates for scheduled dates in the requested window.',
              ),
            occurrenceDates: z
              .array(z.string())
              .describe(
                'Earliest listed dates (YYYY-MM-DD) within the inclusive window, excluding cancellations, up to maxDates. NPS may omit historical dates. An empty list cannot establish whether a past event ran.',
              ),
            occurrenceCount: z
              .number()
              .describe('Total listed dates in the window after cancellations, before maxDates.'),
            nextOccurrenceDate: z
              .string()
              .optional()
              .describe(
                'First omitted date (YYYY-MM-DD) when maxDates shortened the list. Resume with this dateStart and recheck the event ID.',
              ),
            seriesEndDate: z
              .string()
              .nullable()
              .describe(
                'Series end (YYYY-MM-DD) if published for a recurring event, otherwise null. Does not confirm an occurrence.',
              ),
            cancelledDates: z
              .array(z.string())
              .describe(
                'Published cancellation dates (YYYY-MM-DD) within any requested date bounds. With neither bound, includes all listed cancellations, including past dates.',
              ),
            isRecurring: z
              .boolean()
              .describe(
                'True when NPS marks this as a recurring series. The series anchor remains in dateStart/dateEnd even when occurrenceDates is empty.',
              ),
            times: z
              .array(
                z
                  .object({
                    timeStart: z.string().describe('Start time, Sunrise, or empty if unknown.'),
                    timeEnd: z.string().describe('End time, Sunset, or empty if unknown.'),
                  })
                  .describe('A single scheduled time slot.'),
              )
              .describe(
                'Scheduled time slots for the event. May be empty (all-day or unspecified).',
              ),
            timeInfo: z.string().nullable().describe('Timing instructions, or null.'),
            types: z
              .array(z.string())
              .describe('All event types published by NPS, independent of category.'),
            contact: z
              .object({
                name: z.string().nullable().describe('Contact name or null.'),
                phone: z.string().nullable().describe('Contact phone or null.'),
                email: z.string().nullable().describe('Contact email address or null.'),
              })
              .nullable()
              .describe('Event contact, or null when no details are available.'),
            category: z
              .string()
              .nullable()
              .describe('Event category (e.g. "Regular Event", "Ranger Programs"), or null.'),
            isFree: z.boolean().describe('Whether the event is free.'),
            feeInfo: z
              .string()
              .nullable()
              .describe('Fee details when not free (free text), or null.'),
            registrationRequired: z
              .boolean()
              .nullable()
              .describe(
                'Whether registration or a reservation is required, or null if unspecified.',
              ),
            registrationInfo: z
              .string()
              .nullable()
              .describe('Registration or reservation instructions as plain text, or null.'),
            registrationUrl: z
              .string()
              .nullable()
              .describe('Registration/reservation URL, or null.'),
            infoUrl: z.string().nullable().describe('More-info URL, or null.'),
          })
          .describe(
            'A single event with scheduled dates, cancellations, and registration details.',
          ),
      )
      .describe('Events matching the park/state and date window.'),
  }),
  enrichment: {
    missingCodes,
    totalCount: z.number().describe('Total events matching the filter before the page limit.'),
    truncated: z
      .boolean()
      .optional()
      .describe(
        'True when more matching events follow this page; absent on the last page of the result.',
      ),
    shown: z
      .number()
      .optional()
      .describe('Events returned on this page (populated when the page was capped by pageSize).'),
    cap: z
      .number()
      .optional()
      .describe('Page size applied (populated when results were truncated).'),
    appliedFilters: z.string().describe('Applied locations, date window, event types and query.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance on the result set: park codes that did not resolve or could not be verified, a reminder that combined park and state filters match either location, a warning that a past window may be missing dates, how to resume a schedule shortened by maxDates, how to widen a search that matched nothing, the pageNumber for the next page when more events matched, the way back when pageNumber ran past the end, and a warning when NPS reports errors for the request.',
      ),
  },
  enrichmentTrailer: {
    missingCodes: missingCodesTrailer,
    notice: { render: (value) => `> ${escapeMarkdownInline(String(value))}` },
    truncated: { label: 'Truncated' },
    shown: { label: 'Shown' },
    cap: { label: 'Page Size' },
    appliedFilters: { label: 'Filters' },
  },
  errors: [
    noParksFound,
    {
      reason: 'invalid_event_type',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An eventType list member is empty or unknown.',
      recovery: `Provide one or more comma-separated NPS event types: ${eventTypes.join(', ')}.`,
    },
    {
      reason: 'invalid_date',
      code: JsonRpcErrorCode.ValidationError,
      when: 'dateStart/dateEnd not YYYY-MM-DD, not a real calendar date (e.g. 2026-02-31), or dateEnd < dateStart.',
      recovery:
        'Provide dates as real YYYY-MM-DD calendar dates with dateEnd on or after dateStart (e.g. dateStart "2026-07-04", dateEnd "2026-07-06").',
    },
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: "A parkCode token isn't four ASCII letters.",
      recovery:
        'Provide comma-separated park codes of four ASCII letters in any case (e.g. "yell"). Look them up with nps_find_parks.',
    },
    {
      reason: 'invalid_state_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A stateCode token is not a recognized US state or territory code.',
      recovery: 'Provide two-letter state codes (e.g. "WY"), comma-separated.',
    },
  ],

  async handler(input, ctx) {
    const types = input.eventType?.trim()
      ? input.eventType
          .split(',')
          .map((token) => byName.get(token.trim().toLowerCase().replaceAll("'", '’')))
      : undefined;
    if (types?.includes(undefined)) throw ctx.fail('invalid_event_type');
    const eventType = types?.join(',');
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
    const dateStart = input.dateStart?.trim() || undefined;
    const dateEnd = input.dateEnd?.trim() || undefined;
    // Shape first, then the calendar: "2026-02-31" is YYYY-MM-DD but not a real
    // date, and would otherwise reach NPS as a 400 (#8). An empty string from a
    // form client reads as omitted.
    for (const [field, value] of [
      ['dateStart', dateStart],
      ['dateEnd', dateEnd],
    ] as const) {
      if (!value) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw ctx.fail('invalid_date', `${field} "${value}" is not in YYYY-MM-DD format.`);
      }
      if (!isRealCalendarDate(value)) {
        throw ctx.fail('invalid_date', `${field} "${value}" is not a real calendar date.`);
      }
    }
    // Cross-field date validation.
    if (dateStart && dateEnd && dateEnd < dateStart) {
      throw ctx.fail('invalid_date', `dateEnd ${dateEnd} is before dateStart ${dateStart}.`);
    }

    const result = await getNpsService().findEvents(
      {
        query,
        parkCode,
        stateCode,
        dateStart,
        dateEnd,
        eventType,
        maxDates: input.maxDates,
        pageSize: input.pageSize,
        pageNumber: input.pageNumber,
      },
      ctx,
    );

    const window = dateStart
      ? `dates=${dateStart} to ${dateEnd || 'open'}`
      : dateEnd
        ? `dateEnd=${dateEnd}`
        : 'dates=upcoming';
    const filters = [
      parkCode ? `parkCode=${parkCode}` : null,
      stateCode ? `stateCode=${stateCode}` : null,
      window,
      eventType ? `eventType=${eventType}` : null,
      query ? `query="${query}"` : null,
    ].filter(Boolean);

    ctx.enrich({ appliedFilters: filters.join(', ') });
    ctx.enrich.total(result.total);
    ctx.log.info('Fetched events', {
      count: result.data.length,
      total: result.total,
      pageNumber: input.pageNumber,
      upstreamErrors: result.errors.length,
    });

    // The events envelope can report errors[] even on a 200 — warn, don't throw.
    const warning = result.errors.length > 0 ? ` NPS reported: ${result.errors.join('; ')}.` : '';
    if (result.missingCodes) ctx.enrich({ missingCodes: result.missingCodes });
    const notices: string[] = result.parkCodeNotice ? [result.parkCodeNotice] : [];
    if (parkCode && stateCode)
      notices.push(
        'NPS matches either a listed park or a listed state. Omit stateCode to restrict events to the requested parks.',
      );
    const today = new Date().toISOString().slice(0, 10);
    if ((dateStart && dateStart < today) || (dateEnd && dateEnd < today)) {
      notices.push(
        'NPS may omit historical dates. An empty schedule cannot establish whether an event ran.',
      );
      if (!dateStart)
        notices.push(
          'With a past dateEnd alone, matches can fall outside the requested period. Supply both bounds, dateStart and dateEnd.',
        );
    }
    if (result.data.some((event) => event.nextOccurrenceDate)) {
      notices.push(
        `Only the first ${input.maxDates} dates are shown for longer schedules. Set dateStart to the event’s nextOccurrenceDate and recheck the event ID because pages may shift, or raise maxDates to occurrenceCount.`,
      );
    }
    if (result.data.length === 0) {
      // An empty page past the end is NOT an absence of events.
      notices.push(
        result.total > 0
          ? `No events on this page: pageNumber=${input.pageNumber} is past the end of ${result.total} matching event(s). Re-request with pageNumber=1 to see them.${warning}`
          : `No events found for ${filters.join(', ')}. Widen the date range, drop the query filter, or check the park calendar via the park page. Many parks list few or no events.${warning}`,
      );
    } else if (warning) {
      notices.push(`Events returned, but NPS reported errors for this request.${warning}`);
    }

    // Every notice source composes into ONE string: ctx.enrich.truncated()
    // writes a notice internally, so a second writer would clobber the first.
    // /events pages by 1-based pageNumber, not a start offset.
    const seenThroughPage = (input.pageNumber - 1) * input.pageSize + result.data.length;
    if (seenThroughPage < result.total) {
      notices.push(
        `Showing ${result.data.length} of ${result.total} events. Request the next page with pageNumber=${input.pageNumber + 1}.`,
      );
      ctx.enrich.truncated({
        shown: result.data.length,
        cap: input.pageSize,
        guidance: notices.join(' '),
      });
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return { events: result.data };
  },

  format: (result) => {
    if (result.events.length === 0) {
      return [
        { type: 'text', text: 'No events found. See the notice for how to widen the search.' },
      ];
    }
    const lines: string[] = [`## ${result.events.length} events`, ''];
    for (const e of result.events) {
      lines.push(`${/[\r\n]/.test(e.title) ? '' : '### '}${escapeMarkdownInline(e.title)}`);
      const recordDates =
        e.dateStart && e.dateEnd && e.dateStart !== e.dateEnd
          ? `${e.dateStart}–${e.dateEnd}`
          : (e.dateStart ?? e.dateEnd ?? 'Unspecified');
      lines.push(
        `**ID:** ${escapeMarkdownInline(e.id)} | **${e.isRecurring ? 'Series anchor' : 'Record dates'}:** ${escapeMarkdownInline(recordDates)}`,
      );
      if (e.isRecurring) lines.push('**Recurring event**');
      if (e.seriesEndDate)
        lines.push(
          `**Series end (not a confirmed occurrence):** ${escapeMarkdownInline(e.seriesEndDate)}`,
        );
      lines.push(`**Listed occurrence count:** ${e.occurrenceCount}`);
      if (e.nextOccurrenceDate)
        lines.push(
          `**First omitted date (nextOccurrenceDate):** ${escapeMarkdownInline(e.nextOccurrenceDate)}`,
        );
      lines.push(
        `**Scheduled dates:** ${e.occurrenceDates.length > 0 ? escapeMarkdownInline(e.occurrenceDates.join(', ')) : 'None listed'}`,
      );
      if (e.times.length > 0) {
        const slots = e.times
          .map((t) => `${t.timeStart || 'Unknown'}–${t.timeEnd || 'Unknown'}`)
          .join(', ');
        lines.push(`**Listed times:** ${escapeMarkdownInline(slots)}`);
      }
      if (e.cancelledDates.length > 0)
        lines.push(`**Cancelled dates:** ${escapeMarkdownInline(e.cancelledDates.join(', '))}`);
      if (e.location) lines.push(`**Where:** ${escapeMarkdownInline(e.location)}`);
      if (e.category) lines.push(`**Category:** ${escapeMarkdownInline(e.category)}`);
      if (e.types.length) lines.push(`**Types:** ${escapeMarkdownInline(e.types.join(', '))}`);
      if (e.timeInfo) lines.push(`**Timing:** ${escapeMarkdownInline(e.timeInfo)}`);
      if (e.contact?.name) lines.push(`**Contact:** ${escapeMarkdownInline(e.contact.name)}`);
      if (e.contact?.phone) lines.push(`**Phone:** ${escapeMarkdownInline(e.contact.phone)}`);
      if (e.contact?.email) lines.push(`**Email:** ${escapeMarkdownInline(e.contact.email)}`);
      if (e.parkCode) lines.push(`**Park:** ${escapeMarkdownInline(e.parkCode)}`);
      if (e.description) lines.push(escapeMarkdownInline(e.description));
      const feeLabel = e.isFree ? 'Free' : 'Not free';
      lines.push(`**Fee:** ${feeLabel}${e.feeInfo ? ` — ${escapeMarkdownInline(e.feeInfo)}` : ''}`);
      const registrationLabel =
        e.registrationRequired === null ? 'Unspecified' : e.registrationRequired ? 'Yes' : 'No';
      lines.push(`**Registration required:** ${registrationLabel}`);
      if (e.registrationInfo)
        lines.push(`**Registration details:** ${escapeMarkdownInline(e.registrationInfo)}`);
      if (e.registrationUrl) lines.push(markdownLink('Register', e.registrationUrl));
      if (e.infoUrl) lines.push(markdownLink('Info', e.infoUrl));
      lines.push('');
    }
    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});

/**
 * True when a YYYY-MM-DD string is a real calendar date. JS `Date` silently rolls
 * impossible components forward (Feb 31 → Mar 3), so build the date in UTC and
 * confirm every component survives the round-trip — the standard, synchronous,
 * dependency-free validity check. The caller has already checked the YYYY-MM-DD
 * shape.
 */
function isRealCalendarDate(value: string): boolean {
  const parts = value.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}
