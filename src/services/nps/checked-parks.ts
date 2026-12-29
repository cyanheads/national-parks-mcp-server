/**
 * @fileoverview Distinguish unresolved park codes from an empty or filtered list.
 * @module services/nps/checked-parks
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { notFound } from '@cyanheads/mcp-ts-core/errors';
import { type NpsClient, supplement } from './nps-client.js';
import type { NpsListResult } from './types.js';

/** Only an explicit count can establish that a feed is empty. */
export const feedTotal = z
  .union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
  .pipe(z.int().nonnegative());
const code = z.object({ parkCode: z.string().min(1) });
const directorySchema = z.object({
  total: feedTotal,
  data: z.array(code),
});
const activitySchema = z.object({
  total: feedTotal,
  data: z.array(z.object({ relatedParks: z.array(code).min(1) })),
});

/**
 * Some feeds cover sites outside the park directory. Only check codes the feed
 * did not confirm, before applying any local filters. Keep the original rows
 * when the supplemental call is inconclusive, without implying an all-clear.
 */
export async function checkedParks<T extends NpsListResult<{ parkCode: string | null }>>(
  client: NpsClient,
  parkCode: string | undefined,
  result: T,
  ctx: Context,
  represented: Iterable<string | null | undefined> = result.data.map((row) => row.parkCode),
  verification?: 'eventUnion' | '/alerts' | '/thingstodo',
): Promise<T & Pick<NpsListResult<unknown>, 'missingCodes' | 'parkCodeNotice'>> {
  if (!parkCode) return result;
  const requested = new Set(parkCode.split(','));
  // Events match either filter, so a state match alone says nothing about the park.
  if (verification !== 'eventUnion' && requested.size === 1 && result.total > 0) return result;
  const absent = new Set(requested);
  for (const code of represented) if (code) absent.delete(code.toLowerCase());
  if (!absent.size) return result;
  const inconclusive = () => ({
    ...result,
    parkCodeNotice: `Could not verify park codes ${[...absent].join(',')}. Check them with nps_find_parks before relying on these results.`,
  });
  const timeout = AbortSignal.timeout(8_000);
  const parsed = directorySchema.safeParse(
    await supplement(client, '/parks', [...absent], ctx, timeout),
  );
  if (!parsed.success || parsed.data.total !== parsed.data.data.length) return inconclusive();
  for (const park of parsed.data.data) {
    if (!absent.delete(park.parkCode.toLowerCase())) return inconclusive();
  }
  if (!absent.size) return result;
  /** Alerts and activities include sites outside the directory. A filtered
   * or partial page can hide their only evidence. Check just the unresolved
   * codes without filters, never mixing those records into the result. */
  if (verification && verification !== 'eventUnion') {
    const feed = await supplement(client, verification, [...absent], ctx, timeout);
    const evidence = (verification === '/alerts' ? directorySchema : activitySchema).safeParse(
      feed,
    );
    if (!evidence.success) return inconclusive();
    const { data, total: count } = evidence.data;
    if (count < data.length) return inconclusive();
    for (const row of data) {
      for (const park of 'relatedParks' in row ? row.relatedParks : [row]) {
        absent.delete(park.parkCode.toLowerCase());
      }
    }
    if (!absent.size) return result;
    if (count !== data.length) return inconclusive();
  }
  const missingCodes = [...absent];
  if (missingCodes.length === requested.size && result.total === 0 && !result.data.length) {
    throw notFound(`No parks resolved for ${missingCodes.join(', ')}.`, {
      reason: 'no_parks_found',
      requestedCodes: missingCodes,
    });
  }
  return {
    ...result,
    missingCodes,
    parkCodeNotice: `Unresolved codes: ${missingCodes.join(', ')}. Check them with nps_find_parks. Results do not establish conditions for these codes.`,
  };
}
