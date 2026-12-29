/**
 * @fileoverview Shared NPS string conversions, preserving absent values and published zeroes.
 * @module services/nps/values
 */

import { plainText } from './plain-text.js';
import type { NpsEntranceFeeRaw, NpsFeeEntry, NpsIdName } from './types.js';

/** NPS returns lat/lng (and other numerics) as strings; empty → null. */
export function toFloat(value: string | undefined | null): number | null {
  if (value == null || value === '') return null;
  const n = Number.parseFloat(value);
  return Number.isNaN(n) ? null : n;
}

/** Integer coercion for site counts; empty/non-numeric → null. */
export function toInt(value: string | undefined | null): number | null {
  if (value == null || value === '') return null;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? null : n;
}

/** NPS boolean-flavored fields arrive as the strings "true"/"false" or "1"/"0". */
export function toBool(value: string | undefined | null): boolean {
  return value === 'true' || value === '1';
}

/** Only explicit NPS flags establish presence or absence. */
export function toBoolOrNull(value: string | undefined | null): boolean | null {
  const token = value?.trim().toLowerCase();
  if (token === 'true' || token === '1') return true;
  if (token === 'false' || token === '0') return false;
  return null;
}

/** Normalize an empty-or-missing string to null; trims whitespace. */
export function emptyToNull(value: string | undefined | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Markup alone, like a blank field, carries no published prose. */
export function optionalPlainText(value: string | undefined | null): string | null {
  return emptyToNull(plainText(value));
}

/** Extract `.name` strings from NPS `[{id, name}]` arrays. */
export function names(items: NpsIdName[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((i) => i.name).filter((n): n is string => typeof n === 'string' && n.length > 0);
}

/** Preserve fee order, including entries without an amount. */
export function mapFees(fees: NpsEntranceFeeRaw[] | undefined): NpsFeeEntry[] {
  if (!Array.isArray(fees)) return [];
  return fees.map((f) => ({
    cost: f.cost ?? '',
    title: f.title ?? '',
    description: plainText(f.description),
  }));
}
