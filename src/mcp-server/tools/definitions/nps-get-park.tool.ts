/**
 * @fileoverview nps_get_park — the trip-planning hub. Full (trimmed) detail for
 * up to 10 parks by parkCode, including batched fee details: description,
 * activities/topics, fees & passes, hours, contacts, directions, weather, images.
 * @module mcp-server/tools/definitions/nps-get-park.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownImage, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { operatingHours, renderOperatingHours } from '@/mcp-server/tools/operating-hours.js';
import { parseParkCode } from '@/mcp-server/tools/park-code.js';
import { getNpsService } from '@/services/nps/nps-service.js';
import { addresses, phoneNumbers, renderAddresses, renderPhones } from '../contact.js';
import { feeFields, parkFeeFields, renderFeeDetails, renderParkFees } from '../park-fees.js';

export const npsGetPark = tool('nps_get_park', {
  title: 'national-parks-mcp-server: get park detail',
  description:
    'Full trip-planning detail for one or more parks by parkCode: description, activities and topics, entrance fees and passes, operating hours by area/season, contacts, directions, a free-text weather overview, representative images, and the NPS page for everything else. Get codes from nps_find_parks. Accepts up to ten codes per call. Use the fields parameter to return only the sections you need.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    parkCode: z
      .array(z.string())
      .min(1)
      .max(10)
      .describe(
        'One to ten park codes, each four ASCII letters in any case (e.g. "YOSE", "grca"). Surrounding whitespace is ignored. Get codes from nps_find_parks.',
      ),
    fields: z
      .array(z.enum(['activities', 'topics', 'fees', 'hours', 'contacts', 'directions', 'images']))
      .optional()
      .describe(
        'Optional detail sections to include beyond the always-present core (name, designation, states, description, coordinates, weather, url). Omit for all sections. Narrow to reduce payload when you only need, say, hours and fees.',
      ),
  }),
  output: z.object({
    parks: z
      .array(
        z
          .object({
            parkCode: z.string().describe('Lowercase park code.'),
            fullName: z.string().describe('Full official park name.'),
            designation: z
              .string()
              .describe('Site type (e.g. "National Park"). Empty string if none.'),
            states: z.string().describe('Comma-separated state codes the park spans.'),
            description: z.string().describe('Full park description.'),
            latitude: z.number().nullable().describe('Center latitude (decimal degrees) or null.'),
            longitude: z
              .number()
              .nullable()
              .describe('Center longitude (decimal degrees) or null.'),
            weatherOverview: z
              .string()
              .nullable()
              .describe(
                'NPS free-text weather/seasonal overview for the park, or null. General seasonal guidance, not a forecast.',
              ),
            addresses: addresses
              .optional()
              .describe(
                'Addresses in the directions section. A physical address may be headquarters. Follow directionsInfo for visitor access.',
              ),
            directionsInfo: z
              .string()
              .optional()
              .nullable()
              .describe(
                'Free-text driving/access directions, or null when NPS publishes none (included unless fields excludes "directions").',
              ),
            directionsUrl: z
              .string()
              .optional()
              .nullable()
              .describe(
                'NPS directions page URL, or null when NPS publishes none (included unless fields excludes "directions").',
              ),
            url: z.string().describe("Park's official NPS.gov page."),
            activities: z
              .array(z.string())
              .optional()
              .describe('Activity names (included unless fields excludes "activities").'),
            topics: z
              .array(z.string())
              .optional()
              .describe(
                'Topic names — what the park is about, e.g. "Volcanoes", "Civil War" (included unless fields excludes "topics").',
              ),
            ...parkFeeFields,
            entranceFees: z
              .array(
                z
                  .object({
                    cost: z
                      .string()
                      .describe(
                        'Fee amount as a dollar string (e.g. "35.00"). "0.00" means no charge for that category.',
                      ),
                    title: z.string().describe('Fee title (e.g. "Entrance - Private Vehicle").'),
                    description: z.string().describe('What the fee covers and for how long.'),
                    ...feeFields,
                  })
                  .describe('A single entrance fee category.'),
              )
              .optional()
              .describe(
                'Entrance fees by category (included unless fields excludes "fees"). Empty array means the park lists no entrance fee.',
              ),
            entrancePasses: z
              .array(
                z
                  .object({
                    cost: z.string().describe('Pass cost as a dollar string.'),
                    title: z.string().describe('Pass title (e.g. "Yosemite Annual Pass").'),
                    description: z.string().describe('Pass coverage and validity.'),
                  })
                  .describe('A single annual or park-specific pass.'),
              )
              .optional()
              .describe(
                'Annual/park-specific passes (included unless fields excludes "fees"). May be empty.',
              ),
            operatingHours: operatingHours
              .optional()
              .describe(
                'Park hours by area/season (included unless fields excludes "hours"). Use nps_find_visitor_centers for individual center schedules.',
              ),
            contacts: z
              .object({
                phoneNumbers,
                emailAddresses: z
                  .array(
                    z
                      .object({ emailAddress: z.string().describe('The email address.') })
                      .describe('A single email contact.'),
                  )
                  .describe('Email contacts. May be empty.'),
              })
              .optional()
              .describe('Park contact info (included unless fields excludes "contacts").'),
            images: z
              .array(
                z
                  .object({
                    url: z.string().describe('Image URL.'),
                    altText: z.string().describe('Alt text / caption.'),
                    title: z.string().describe('Image title.'),
                  })
                  .describe('A single representative park image.'),
              )
              .optional()
              .describe(
                'Representative park images (included unless fields excludes "images"). Capped at 5; imagesTruncated flags when the park has more. May be empty.',
              ),
            imagesTruncated: z
              .boolean()
              .optional()
              .describe(
                'True when the park has more than the 5 images returned here; the park url has the full set. Present only when the images section is included.',
              ),
          })
          .describe('One park with its trip-planning detail.'),
      )
      .describe('Requested parks with trip-planning detail.'),
  }),
  enrichment: {
    requestedCount: z.number().describe('Number of park codes requested.'),
    returnedCount: z.number().describe('Number of requested parks found.'),
    missingCodes: z
      .array(z.string())
      .optional()
      .describe(
        'Requested park codes that matched no NPS site — likely misspelled. Populated only when some codes did not resolve.',
      ),
    notice: z
      .string()
      .optional()
      .describe('Unresolved codes or unavailable supplemental fee details.'),
  },
  enrichmentTrailer: {
    notice: { render: (value) => `> ${escapeMarkdownInline(String(value))}` },
    requestedCount: { label: 'Requested' },
    returnedCount: { label: 'Returned' },
    // render owns the whole line (a label beside it is ignored), and the generic
    // fallback would print the array as a JSON code literal.
    missingCodes: {
      render: (v) => `**Unresolved codes:** ${escapeMarkdownInline((v as string[]).join(', '))}`,
    },
  },
  errors: [
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: "A parkCode element isn't four ASCII letters.",
      recovery:
        'Provide each park code as four ASCII letters in any case (e.g. "yose"). Look them up with nps_find_parks.',
    },
    {
      reason: 'no_parks_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'None of the requested codes matched an NPS site.',
      recovery:
        'None of the requested park codes resolved. Use nps_find_parks to look up the correct 4-letter code (e.g. "grca" for Grand Canyon).',
    },
  ],

  async handler(input, ctx) {
    // Code-format validation runs HERE, not as a schema .regex(): a schema
    // rejection reaches the client as -32602 invalid_arguments with only the
    // pattern as its hint, so the declared reason and recovery never would (#12).
    const codes: string[] = [];
    const malformed: string[] = [];
    for (const raw of input.parkCode) {
      const code = parseParkCode(raw);
      if (code === null) malformed.push(raw);
      else codes.push(code);
    }
    if (malformed.length > 0) {
      throw ctx.fail(
        'invalid_park_code',
        `parkCode ${malformed.map((c) => `"${c}"`).join(', ')} must contain four ASCII letters per code.`,
      );
    }

    const parks = await getNpsService().getParks(codes, input.fields, ctx);

    if (parks.length === 0) {
      throw ctx.fail('no_parks_found', `No parks resolved for ${codes.join(', ')}.`, {
        requestedCodes: codes,
      });
    }

    const returnedCodes = new Set(parks.map((p) => p.parkCode));
    const missing = codes.filter((c) => !returnedCodes.has(c));

    ctx.enrich({ requestedCount: codes.length, returnedCount: parks.length });
    const notices: string[] = [];
    if (missing.length > 0) {
      ctx.enrich({ missingCodes: missing });
      notices.push(`Codes not found: ${missing.join(', ')}. Verify with nps_find_parks.`);
    }
    const incomplete = parks.filter(
      (p) =>
        p.entranceFees &&
        (p.interagencyPassAccepted === undefined ||
          p.entranceFees.some((f) => f.season === undefined)),
    );
    if (incomplete.length)
      notices.push(
        `Supplemental fee details are incomplete for ${incomplete.map((p) => p.parkCode).join(', ')}. Check each park page for current fees and restrictions.`,
      );
    if (notices.length) ctx.enrich.notice(notices.join(' '));
    ctx.log.info('Fetched park detail', {
      requested: codes.length,
      returned: parks.length,
    });

    return { parks };
  },

  format: (result) => {
    const lines: string[] = [];
    for (const p of result.parks) {
      lines.push(
        `${/[\r\n]/.test(p.fullName + p.parkCode) ? '' : '# '}${escapeMarkdownInline(p.fullName)} (${escapeMarkdownInline(p.parkCode)})`,
      );
      lines.push(
        `**${escapeMarkdownInline(p.designation || 'NPS site')}** · States: ${escapeMarkdownInline(p.states || 'n/a')}`,
      );
      if (p.description) lines.push('', escapeMarkdownInline(p.description));
      if (p.activities?.length)
        lines.push('', `**Activities:** ${escapeMarkdownInline(p.activities.join(', '))}`);
      if (p.topics?.length) lines.push(`**Topics:** ${escapeMarkdownInline(p.topics.join(', '))}`);
      renderFees(lines, p);
      if (p.operatingHours) renderOperatingHours(lines, p.operatingHours);
      renderContacts(lines, p);
      if (p.addresses) renderAddresses(lines, p.addresses);
      if (p.directionsInfo)
        lines.push('', `**Directions:** ${escapeMarkdownInline(p.directionsInfo)}`);
      if (p.directionsUrl) lines.push(markdownLink('Directions page', p.directionsUrl));
      if (p.weatherOverview)
        lines.push('', `**Weather:** ${escapeMarkdownInline(p.weatherOverview)}`);
      if (p.latitude != null && p.longitude != null) {
        lines.push(`**Coordinates:** ${p.latitude}, ${p.longitude}`);
      }
      if (p.images?.length) {
        lines.push('', '**Images:**');
        for (const img of p.images) {
          lines.push(
            `- ${escapeMarkdownInline(img.title)}: ${markdownImage(img.altText, img.url)}`,
          );
        }
        if (p.imagesTruncated) {
          lines.push(
            `_This park has more images than the ${p.images.length} shown here — see the park page._`,
          );
        }
      }
      if (p.url) lines.push('', markdownLink('Full park page', p.url));
      lines.push('');
    }
    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});

/** Rendered park shape — derived from the output schema so the format() helpers
 * type against exactly what the handler returns (no exactOptionalPropertyTypes
 * drift versus the hand-written domain type). */
type ParkDetailItem = z.infer<typeof npsGetPark.output>['parks'][number];

function renderFees(lines: string[], p: ParkDetailItem): void {
  if (p.entranceFees && p.entranceFees.length > 0) {
    lines.push('', '**Entrance fees:**');
    for (const f of p.entranceFees) {
      lines.push(
        `- ${escapeMarkdownInline(f.title)}: $${escapeMarkdownInline(f.cost)} — ${escapeMarkdownInline(f.description)}`,
      );
      renderFeeDetails(lines, f);
    }
  }
  renderParkFees(lines, p);
  if (p.entrancePasses && p.entrancePasses.length > 0) {
    lines.push('', '**Passes:**');
    for (const f of p.entrancePasses)
      lines.push(
        `- ${escapeMarkdownInline(f.title)}: $${escapeMarkdownInline(f.cost)} — ${escapeMarkdownInline(f.description)}`,
      );
  }
}

function renderContacts(lines: string[], p: ParkDetailItem): void {
  if (!p.contacts) return;
  renderPhones(lines, p.contacts.phoneNumbers);
  const emails = p.contacts.emailAddresses.map((e) => escapeMarkdownInline(e.emailAddress));
  if (emails.length > 0) lines.push(`**Email:** ${emails.join(', ')}`);
}
