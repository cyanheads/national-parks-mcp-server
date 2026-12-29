/**
 * @fileoverview Monthly visit counts from the keyless NPS Visitor Use Statistics service.
 * @module services/nps/visitation
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { requestCancelled, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { fetchWithTimeout, withRetry } from '@cyanheads/mcp-ts-core/utils';

const STATS = 'https://irmaservices.nps.gov/Stats/v1';
/** NPS publishes no monthly counts for earlier years. */
export const FIRST_YEAR = 1979;
const period = z.object({ Year: z.int(), Month: z.int().min(1).max(12) });
const monthly = period.extend({
  UnitCode: z.string().min(1),
  UnitName: z.string().nullish(),
  // Historical figures can be negative, e.g. Mount Rainier in February 2002.
  RecreationVisitors: z.int().nullish(),
  NonRecreationVisitors: z.int().nullish(),
});
type Row = z.infer<typeof monthly>;

function stats(path: string, ctx: Context, signal: AbortSignal) {
  return withRetry(
    async () => {
      const response = await fetchWithTimeout(`${STATS}/${path}`, 12_000, ctx, { signal });
      const text = await response.text();
      if (ctx.signal.aborted) throw requestCancelled('Visitation lookup cancelled.');
      signal.throwIfAborted();
      try {
        return JSON.parse(text) as unknown;
      } catch (cause) {
        throw serviceUnavailable(
          'NPS statistics returned a non-JSON response. Try again later.',
          undefined,
          { cause },
        );
      }
    },
    { operation: 'NPS visitor use statistics', context: ctx, signal, baseDelayMs: 500 },
  );
}

function invalidResponse() {
  return serviceUnavailable('NPS returned inconsistent visitation records. Try again later.', {
    retryable: false,
  });
}

/** Publication is national. A park with a reporting gap must not shift the requested year. */
async function latestYear(ctx: Context, signal: AbortSignal) {
  for (let year = new Date().getUTCFullYear(); year >= FIRST_YEAR; year--) {
    const result = z.array(period).safeParse(await stats(`total/${year}?format=json`, ctx, signal));
    if (!result.success || result.data.some((r) => r.Year !== year)) throw invalidResponse();
    if (result.data.length) return year;
  }
  throw serviceUnavailable(
    'NPS has no published national totals. Specify a year to look up a park directly.',
    { retryable: false },
  );
}

function annual(rows: Row[], key: 'RecreationVisitors' | 'NonRecreationVisitors') {
  if (rows.length !== 12) return null;
  let sum = 0;
  for (const row of rows) {
    const count = row[key];
    if (count == null) return null;
    sum += count;
  }
  return sum;
}

function report(parkCodes: string[], unitCode: string, year: number, rows: Row[]) {
  rows.sort((a, b) => a.Month - b.Month);
  if (rows.some((row, i) => row.Month === rows[i - 1]?.Month)) throw invalidResponse();
  return {
    parkCodes,
    unitCode,
    year,
    unitName: rows.find((row) => row.UnitName)?.UnitName ?? null,
    months: rows.map((row) => ({
      month: row.Month,
      recreationVisits: row.RecreationVisitors ?? null,
      nonRecreationVisits: row.NonRecreationVisitors ?? null,
    })),
    annualRecreationVisits: annual(rows, 'RecreationVisitors'),
    annualNonRecreationVisits: annual(rows, 'NonRecreationVisitors'),
  };
}

/** Batch normalized park codes, retaining every mapping when a unit is requested more than once. */
export async function getVisitation(
  codes: string[],
  first: number | undefined,
  last: number | undefined,
  ctx: Context,
) {
  const units = new Map<string, string[]>();
  for (const code of new Set(codes)) {
    for (const unit of code === 'seki' ? ['SEQU', 'KICA'] : [code.toUpperCase()]) {
      const parks = units.get(unit);
      if (parks) parks.push(code);
      else units.set(unit, [code]);
    }
  }
  // Empty unitCodes selects the entire system.
  if (!units.size) throw new Error('Visitation requires at least one park code.');
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(45_000)]);
  const startYear = first ?? last ?? (await latestYear(ctx, signal));
  const endYear = last ?? startYear;
  const path = `visitation?unitCodes=${[...units.keys()].join(',')}&startMonth=1&startYear=${startYear}&endMonth=12&endYear=${endYear}&format=json`;
  const parsed = z.array(monthly).safeParse(await stats(path, ctx, signal));
  if (!parsed.success) throw invalidResponse();
  const records = Map.groupBy(parsed.data, (row) => `${row.UnitCode}:${row.Year}`);
  const years = new Set<number>();
  for (const row of parsed.data) {
    if (!units.has(row.UnitCode) || row.Year < startYear || row.Year > endYear)
      throw invalidResponse();
    years.add(row.Year);
  }

  const reports = [];
  const gaps = [];
  for (const [unitCode, parkCodes] of units) {
    const missingYears = [];
    for (let year = startYear; year <= endYear; year++) {
      const rows = records.get(`${unitCode}:${year}`);
      if (rows) reports.push(report(parkCodes, unitCode, year, rows));
      else missingYears.push(year);
    }
    if (missingYears.length) gaps.push({ parkCodes, unitCode, missingYears });
  }
  return { startYear, endYear, yearsReturned: [...years].sort((a, b) => a - b), reports, gaps };
}
