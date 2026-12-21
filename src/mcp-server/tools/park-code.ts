/**
 * @fileoverview Parse park codes in handlers so malformed inputs retain their declared recovery.
 * @module mcp-server/tools/park-code
 */

/** Check ASCII before folding case, since even non-ASCII characters can fold to ASCII. */
export function parseParkCode(raw: string): string | null {
  const code = raw.trim();
  return /^[A-Za-z]{4}$/.test(code) ? code.toLowerCase() : null;
}

/** An empty form field omits the filter. A blank token in a supplied list is invalid. */
export function parseParkCodeList(raw: string | undefined): string | null | undefined {
  if (!raw) return raw;
  const codes = raw.split(',').map(parseParkCode);
  return codes.includes(null) ? null : codes.join(',');
}
