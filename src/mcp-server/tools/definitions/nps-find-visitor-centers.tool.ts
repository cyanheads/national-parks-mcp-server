/**
 * @fileoverview Search NPS visitor centers for on-site services and hours.
 * @module mcp-server/tools/definitions/nps-find-visitor-centers.tool
 */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { getNpsService } from '@/services/nps/nps-service.js';
import { findVisitorCenters } from '@/services/nps/visitor-centers.js';
import { addresses, phoneNumbers, renderAddresses, renderPhones } from '../contact.js';
import { operatingHours, renderOperatingHours } from '../operating-hours.js';
import {
  missingCodes,
  missingCodesTrailer,
  noParksFound,
  parseParkCodeList,
  parseStateCodeList,
} from '../park-code.js';

const text = z.string().nullable();

export const npsFindVisitorCenters = tool('nps_find_visitor_centers', {
  title: 'national-parks-mcp-server: find visitor centers',
  description:
    'Find visitor centers by park, state or search term, or browse all centers. Returns center-specific hours and dated exceptions, amenities, directions, contacts and passport stamp locations. State searches include parks spanning several states, so check each physical address. Get park codes from nps_find_parks.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    parkCode: z
      .string()
      .optional()
      .describe(
        'Comma-separated park codes, each four ASCII letters in any case (e.g. "zion, YELL").',
      ),
    stateCode: z
      .string()
      .optional()
      .describe('Comma-separated two-letter US state or territory codes (e.g. "UT, WY").'),
    query: z.string().optional().describe('Free-text search ranked by relevance (e.g. "canyon").'),
    limit: z.number().int().min(1).max(50).default(15).describe('Maximum centers per page (1–50).'),
    start: z.number().int().min(0).default(0).describe('Zero-based offset.'),
  }),
  output: z.object({
    visitorCenters: z
      .array(
        z
          .object({
            id: text.describe('NPS visitor center identifier.'),
            name: text.describe('Visitor center name.'),
            parkCode: text.describe('Code for the associated park.'),
            description: text.describe('Description of this visitor center.'),
            latitude: z.number().nullable().describe('Latitude in decimal degrees.'),
            longitude: z.number().nullable().describe('Longitude in decimal degrees.'),
            amenities: z.array(z.string()).nullable().describe('Published services and amenities.'),
            addresses: addresses.describe('Physical addresses only. Empty if none published.'),
            phoneNumbers,
            operatingHours: operatingHours.describe(
              'Center hours and exceptions. An empty list means hours are unknown.',
            ),
            directionsInfo: text.describe('Directions to the center.'),
            directionsUrl: text.describe('NPS directions page.'),
            isPassportStampLocation: z
              .boolean()
              .nullable()
              .describe('Whether the center offers passport stamps, or null if unknown.'),
            passportStampLocationDescription: text.describe(
              'Stamp instructions or alternative locations, even when this center offers no stamp.',
            ),
            url: text.describe('NPS visitor center page.'),
          })
          .describe('A visitor center and its published facilities.'),
      )
      .describe('Matching visitor centers on this page.'),
  }),
  enrichment: {
    missingCodes,
    totalCount: z.number().describe('Total centers matching before pagination.'),
    truncated: z.boolean().optional().describe('True when more results are available.'),
    shown: z.number().optional().describe('Centers on a partial page.'),
    cap: z.number().optional().describe('Limit on a partial page.'),
    appliedFilters: z.string().describe('Filters applied to the search.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Pagination guidance, or park codes that did not resolve or could not be verified.',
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
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A park code is not four ASCII letters.',
      recovery: 'Use nps_find_parks and supply comma-separated four-letter park codes.',
    },
    {
      reason: 'invalid_state_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A state code is not a recognized US state or territory code.',
      recovery: 'Provide comma-separated two-letter US state or territory codes.',
    },
    noParksFound,
  ],
  async handler(input, ctx) {
    const parkCode = parseParkCodeList(input.parkCode);
    if (parkCode === null)
      throw ctx.fail('invalid_park_code', 'Each park code must contain four ASCII letters.');
    const stateCode = parseStateCodeList(input.stateCode);
    if (stateCode === null)
      throw ctx.fail('invalid_state_code', 'Use two-letter US state or territory codes.');
    const query = input.query?.trim() || undefined;
    const result = await findVisitorCenters(
      getNpsService().client,
      { ...input, parkCode, stateCode, query },
      ctx,
    );
    const filters = [
      parkCode && `parkCode=${parkCode}`,
      stateCode && `stateCode=${stateCode}`,
      query && `query="${query}"`,
    ].filter(Boolean);
    ctx.enrich({ appliedFilters: filters.join(', ') || 'none' });
    ctx.enrich.total(result.total);
    if (result.missingCodes) ctx.enrich({ missingCodes: result.missingCodes });
    const notices: string[] = result.parkCodeNotice ? [result.parkCodeNotice] : [];
    const next = input.start + result.data.length;
    if (!result.data.length)
      notices.push(
        result.total
          ? `No centers on this page. Request start=0 to see the ${result.total} matches.`
          : 'No visitor centers matched. Try fewer filters or check the park page via nps_get_park.',
      );
    if (result.data.length && next < result.total) {
      notices.push(`Request the next page with start=${next}.`);
      ctx.enrich.truncated({
        shown: result.data.length,
        cap: input.limit,
        guidance: notices.join(' '),
      });
    } else if (notices.length) ctx.enrich.notice(notices.join(' '));
    return { visitorCenters: result.data };
  },
  format: ({ visitorCenters }) => {
    const lines: string[] = [];
    if (!visitorCenters.length) lines.push('No visitor centers on this page.');
    for (const c of visitorCenters) {
      lines.push(
        '',
        `**${escapeMarkdownInline(c.name ?? 'Visitor center')}**`,
        `**Park:** ${escapeMarkdownInline(c.parkCode ?? 'unknown')} | **ID:** ${escapeMarkdownInline(c.id ?? 'unknown')}`,
      );
      if (c.description) lines.push(escapeMarkdownInline(c.description));
      if (c.latitude !== null || c.longitude !== null)
        lines.push(`**Coordinates:** ${c.latitude ?? 'unknown'}, ${c.longitude ?? 'unknown'}`);
      if (c.amenities?.length)
        lines.push(`**Amenities:** ${escapeMarkdownInline(c.amenities.join(', '))}`);
      renderAddresses(lines, c.addresses);
      renderPhones(lines, c.phoneNumbers);
      renderOperatingHours(lines, c.operatingHours);
      if (c.directionsInfo) lines.push(`**Directions:** ${escapeMarkdownInline(c.directionsInfo)}`);
      if (c.directionsUrl) lines.push(markdownLink('Directions page', c.directionsUrl));
      lines.push(
        `**Passport stamp:** ${c.isPassportStampLocation === null ? 'unknown' : c.isPassportStampLocation ? 'yes' : 'no'}`,
      );
      if (c.passportStampLocationDescription)
        lines.push(escapeMarkdownInline(c.passportStampLocationDescription));
      if (c.url) lines.push(markdownLink('Visitor center page', c.url));
    }
    return [{ type: 'text', text: lines.join('\n').trim() }];
  },
});
