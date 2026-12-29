/**
 * @fileoverview Supplemental fee details and their Markdown rendering.
 * @module mcp-server/tools/park-fees
 */
import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline, markdownImage, markdownLink } from '@cyanheads/mcp-ts-core/utils';

const text = z.string().nullable();
const date = z
  .object({
    month: z.number().nullable().describe('Month number, January = 1.'),
    day: z.number().nullable().describe('Day of the month.'),
    holiday: text.describe('Named holiday as published by NPS.'),
  })
  .nullable();

export const feeFields = {
  season: z
    .object({
      startDate: date.describe('First day of the fee season.'),
      endDate: date.describe('Last day, possibly in the next year.'),
      yearRound: z
        .boolean()
        .nullable()
        .describe('True for a full calendar year or New Year’s Day to New Year’s Day.'),
    })
    .nullable()
    .optional()
    .describe(
      'Recurring fee season or null when unspecified. Omitted if the fee could not be matched.',
    ),
  exceptions: text.optional().describe('Exceptions to the fee or collection schedule.'),
  purchaseUrl: text.optional().describe('Online purchase link when available.'),
};

export const parkFeeFields = {
  interagencyPassAccepted: z
    .boolean()
    .nullable()
    .optional()
    .describe('Interagency pass acceptance. Null if unknown or inapplicable at a fee-free park.'),
  cashless: text
    .optional()
    .describe('Cashless payment policy as published, which can vary by location.'),
  timedEntry: z
    .object({
      heading: text.describe('Reservation requirement or heading.'),
      description: text.describe('Timed entry instructions.'),
    })
    .nullable()
    .optional()
    .describe('Timed entry guidance or null when unpublished.'),
  multiSitePasses: z
    .array(
      z
        .object({
          title: text.describe('Name of the pass.'),
          type: text.describe('Pass category.'),
          cost: text.describe('Price in US dollars.'),
          audience: text.describe('Who the pass covers.'),
          description: text.describe('Coverage and validity.'),
          images: z
            .array(
              z
                .object({
                  url: text.describe('Pass image URL.'),
                  title: text.describe('Image title.'),
                  altText: text.describe('Image alternative text.'),
                  caption: text.describe('Image caption.'),
                  credit: text.describe('Image credit.'),
                })
                .describe('Pass image.'),
            )
            .nullable()
            .describe('Pass images.'),
          relatedParks: z
            .array(
              z
                .object({
                  parkCode: text.describe('Park code.'),
                  name: text.describe('Park name.'),
                  fullName: text.describe('Full official park name.'),
                  states: text.describe('States covered by the park.'),
                  designation: text.describe('Site type.'),
                  url: text.describe('Park page.'),
                })
                .describe('A park covered by this pass.'),
            )
            .nullable()
            .describe('Covered parks.'),
        })
        .describe('A multi-site pass.'),
    )
    .nullable()
    .optional()
    .describe('Passes covering multiple parks, when fees are included.'),
};

function boundary(d: z.infer<typeof date>) {
  if (!d) return 'unknown';
  const parts = [];
  if (d.month !== null || d.day !== null)
    parts.push(
      `${String(d.month ?? '??').padStart(2, '0')}-${String(d.day ?? '??').padStart(2, '0')}`,
    );
  if (d.holiday) parts.push(escapeMarkdownInline(d.holiday));
  return parts.join(' ');
}

export function renderFeeDetails(lines: string[], f: z.infer<z.ZodObject<typeof feeFields>>) {
  if (f.season)
    lines.push(
      `  Season: ${boundary(f.season.startDate)} to ${boundary(f.season.endDate)}${f.season.yearRound ? ' (year-round)' : ''}`,
    );
  if (f.exceptions) lines.push(`  Exceptions: ${escapeMarkdownInline(f.exceptions)}`);
  if (f.purchaseUrl) lines.push(`  ${markdownLink('Purchase', f.purchaseUrl)}`);
}

export function renderParkFees(lines: string[], p: z.infer<z.ZodObject<typeof parkFeeFields>>) {
  if (p.interagencyPassAccepted !== undefined)
    lines.push(
      `**Interagency pass accepted:** ${p.interagencyPassAccepted === null ? 'unknown or inapplicable' : p.interagencyPassAccepted ? 'yes' : 'no'}`,
    );
  if (p.cashless) lines.push(`**Cashless:** ${escapeMarkdownInline(p.cashless)}`);
  if (p.timedEntry)
    lines.push(
      `**Timed entry:** ${escapeMarkdownInline([p.timedEntry.heading, p.timedEntry.description].filter(Boolean).join(' — '))}`,
    );
  for (const pass of p.multiSitePasses ?? []) {
    lines.push(
      '',
      `**Multi-site pass:** ${escapeMarkdownInline([pass.title, pass.type, pass.cost ? `$${pass.cost}` : null, pass.description, pass.audience].filter(Boolean).join(' — '))}`,
    );
    for (const park of pass.relatedParks ?? []) {
      const label = [park.fullName, park.name, park.parkCode, park.designation, park.states]
        .filter(Boolean)
        .join(' · ');
      lines.push(
        `- ${park.url ? markdownLink(label || 'Park page', park.url) : escapeMarkdownInline(label)}`,
      );
    }
    for (const image of pass.images ?? []) {
      if (image.url) lines.push(markdownImage(image.altText ?? '', image.url));
      lines.push(
        escapeMarkdownInline(
          [image.title, image.caption, image.credit, image.url ? null : image.altText]
            .filter(Boolean)
            .join(' · '),
        ),
      );
    }
  }
}
