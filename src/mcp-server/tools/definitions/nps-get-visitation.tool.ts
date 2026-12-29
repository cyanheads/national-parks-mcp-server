/**
 * @fileoverview nps_get_visitation — compare monthly and annual visits across NPS units.
 * @module mcp-server/tools/definitions/nps-get-visitation.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { parseParkCode } from '@/mcp-server/tools/park-code.js';
import { FIRST_YEAR, getVisitation } from '@/services/nps/visitation.js';

const year = z.int().min(FIRST_YEAR).max(9999);
const unit = z.object({
  parkCodes: z
    .array(z.string())
    .describe('Distinct requested park codes associated with this reporting unit, in lowercase.'),
  unitCode: z.string().describe('NPS statistics reporting unit code.'),
});

/** Each visit category has its own coverage and annual total. */
export const npsGetVisitation = tool('nps_get_visitation', {
  title: 'national-parks-mcp-server: get visitation',
  description:
    'Compare monthly recreation and non-recreation visits and annual totals by NPS reporting unit. Visits can include the same person repeatedly. Use park codes from nps_find_parks. Sequoia and Kings Canyon (seki) report separately as SEQU and KICA. Supply one year or an inclusive range, or omit both years for the latest year NPS has published nationally.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    parkCode: z
      .array(z.string())
      .min(1)
      .max(10)
      .describe(
        'One to ten park codes, each four ASCII letters in any case (e.g. "zion"). Surrounding whitespace is ignored.',
      ),
    startYear: year
      .optional()
      .describe('First calendar year, inclusive (1979 or later). Alone, selects just this year.'),
    endYear: year
      .optional()
      .describe(
        'Last calendar year, inclusive, no later than the current year. Alone, selects just this year.',
      ),
  }),
  output: z.object({
    startYear: year.describe('First year requested, including the national default when applied.'),
    endYear: year.describe('Last year requested, inclusive.'),
    yearsReturned: z
      .array(year)
      .describe('Years with monthly records for at least one requested unit.'),
    reports: z
      .array(
        unit
          .extend({
            unitName: z.string().nullable().describe('Name of the reporting unit when available.'),
            year: year.describe('Calendar year.'),
            months: z
              .array(
                z
                  .object({
                    month: z.int().min(1).max(12).describe('Calendar month, January = 1.'),
                    recreationVisits: z
                      .int()
                      .nullable()
                      .describe('Reported recreation visits or null if unknown.'),
                    nonRecreationVisits: z
                      .int()
                      .nullable()
                      .describe('Reported non-recreation visits or null if unknown.'),
                  })
                  .describe('One published month.'),
              )
              .describe('Published months in order. An absent month is unknown.'),
            annualRecreationVisits: z
              .int()
              .nullable()
              .describe(
                'Sum of recreation visits, null unless all twelve monthly counts are available.',
              ),
            annualNonRecreationVisits: z
              .int()
              .nullable()
              .describe(
                'Sum of non-recreation visits, null unless all twelve monthly counts are available.',
              ),
          })
          .describe('One reporting unit and year.'),
      )
      .describe('Monthly records and annual totals, empty when nothing matched.'),
    gaps: z
      .array(
        unit
          .extend({
            missingYears: z.array(year).describe('Years with no monthly records for this unit.'),
          })
          .describe('A reporting unit missing one or more years.'),
      )
      .describe('Gaps in coverage, including codes with no matching statistics.'),
  }),
  enrichment: {
    notice: z.string().describe('How to interpret visits and missing records.'),
  },
  errors: [
    {
      reason: 'invalid_park_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A park code is not four ASCII letters.',
      recovery: 'Use four-letter park codes from nps_find_parks.',
    },
    {
      reason: 'invalid_year_range',
      code: JsonRpcErrorCode.ValidationError,
      when: 'startYear is later than endYear, or the range ends after the current year.',
      recovery:
        'Use years from 1979 through the current year, with startYear no later than endYear.',
    },
  ],
  async handler(input, ctx) {
    const codes = input.parkCode.map((raw) => {
      const code = parseParkCode(raw);
      if (!code) throw ctx.fail('invalid_park_code', `Invalid park code "${raw}".`);
      return code;
    });
    const { startYear, endYear } = input;
    const currentYear = new Date().getUTCFullYear();
    const lastYear = endYear ?? startYear;
    if (lastYear !== undefined && lastYear > currentYear) {
      throw ctx.fail(
        'invalid_year_range',
        `Year ${lastYear} is in the future. Use years from ${FIRST_YEAR} through ${currentYear}.`,
      );
    }
    if (startYear !== undefined && endYear !== undefined && startYear > endYear) {
      throw ctx.fail(
        'invalid_year_range',
        `startYear ${startYear} is later than endYear ${endYear}.`,
      );
    }
    const result = await getVisitation(codes, startYear, endYear, ctx);
    ctx.enrich.notice(
      result.reports.length
        ? 'Visits can include the same person repeatedly. Missing counts are unknown. Each annual total requires all twelve monthly counts.'
        : 'No monthly visits were reported for these codes and years. Check codes with nps_find_parks or try another year.',
    );
    return result;
  },
  format(result) {
    const lines = [
      `**Years requested:** ${result.startYear}–${result.endYear}`,
      `**Years returned:** ${result.yearsReturned.join(', ') || 'none'}`,
    ];
    for (const report of result.reports) {
      lines.push(
        '',
        `**Reporting unit:** ${escapeMarkdownInline(report.unitName ?? 'Unknown name')} (${escapeMarkdownInline(report.unitCode)}, ${report.parkCodes.map(escapeMarkdownInline).join(', ')}) — ${report.year}`,
        '',
        'Month | Recreation visits | Non-recreation visits',
        '--- | ---: | ---:',
      );
      for (const m of report.months) {
        lines.push(
          `${m.month} | ${m.recreationVisits ?? 'unknown'} | ${m.nonRecreationVisits ?? 'unknown'}`,
        );
      }
      lines.push(
        `Annual | ${report.annualRecreationVisits ?? 'unknown'} | ${report.annualNonRecreationVisits ?? 'unknown'}`,
      );
    }
    for (const gap of result.gaps) {
      lines.push(
        '',
        `**No records for ${escapeMarkdownInline(gap.unitCode)} (${gap.parkCodes.map(escapeMarkdownInline).join(', ')}):** ${gap.missingYears.join(', ')}`,
      );
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
