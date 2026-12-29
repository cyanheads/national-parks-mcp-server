/**
 * @fileoverview Parse park codes in handlers so malformed inputs retain their declared recovery.
 * @module mcp-server/tools/park-code
 */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';

const STATES = new Set(
  'AK AL AR AS AZ CA CO CT DC DE FL GA GU HI IA ID IL IN KS KY LA MA MD ME MI MN MO MP MS MT NC ND NE NH NJ NM NV NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY'.split(
    ' ',
  ),
);

/** Check ASCII before folding case, since even non-ASCII characters can fold to ASCII. */
export function parseParkCode(raw: string): string | null {
  const code = raw.trim();
  return /^[A-Za-z]{4}$/.test(code) ? code.toLowerCase() : null;
}

/** An empty form field omits the filter. A blank token in a supplied list is invalid. */
export function parseParkCodeList(raw: string | undefined): string | null | undefined {
  if (!raw?.trim()) return undefined;
  const codes = raw.split(',').map(parseParkCode);
  return codes.includes(null) ? null : codes.join(',');
}

/** NPS silently ignores an unknown state in a list. Validate each token before folding. */
export function parseStateCodeList(raw: string | undefined): string | null | undefined {
  if (!raw?.trim()) return undefined;
  const codes = raw.split(',').map((token) => token.trim());
  if (!codes.every((code) => /^[A-Za-z]{2}$/.test(code) && STATES.has(code.toUpperCase())))
    return null;
  return codes.join(',').toUpperCase();
}

/** Requested codes that neither the queried feed nor the park directory lists. */
export const missingCodes = z
  .array(z.string())
  .optional()
  .describe('Unresolved park codes. The results cannot establish conditions at these sites.');

/** Keep the unresolved code list visible alongside pagination. */
export const missingCodesTrailer = {
  render: (value: unknown) =>
    `**Unresolved codes:** ${escapeMarkdownInline((value as string[]).join(', '))}`,
};

/** The list endpoint and the directory both failed to identify a requested park. */
export const noParksFound = {
  reason: 'no_parks_found',
  code: JsonRpcErrorCode.NotFound,
  when: 'No requested park code resolved.',
  recovery: 'Use nps_find_parks to look up each park code and retry.',
  thrownBy: 'service',
} as const;
