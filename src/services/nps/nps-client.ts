/**
 * @fileoverview Authenticated requests to the NPS Data API, including literal comma lists.
 * @module services/nps/nps-client
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import {
  JsonRpcErrorCode,
  McpError,
  serviceUnavailable,
  unauthorized,
} from '@cyanheads/mcp-ts-core/errors';
import { fetchWithTimeout, withRetry } from '@cyanheads/mcp-ts-core/utils';

import type { ServerConfig } from '@/config/server-config.js';

const REQUEST_TIMEOUT_MS = 12_000;
/** NPS is fast and rarely rate-limits; a short backoff suffices. */
const RETRY_BASE_DELAY_MS = 500;

/** Bound to one Data API origin, never used for the keyless statistics service. */
export class NpsClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(config: ServerConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  /**
   * GET an endpoint with the X-Api-Key header, retrying transient failures.
   * The retry boundary wraps the full fetch+parse pipeline. Non-OK responses
   * are surfaced as clear errors — the NPS error envelope (bad/missing key) is
   * detected and reported against `NPS_API_KEY` rather than as a generic 403.
   */
  get<T>(
    path: string,
    params: Record<string, string | number | undefined>,
    ctx: Context,
    signal: AbortSignal = ctx.signal,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}?${this.encodeQuery(this.buildQuery(params))}`;
    return withRetry(
      async () => {
        let response: Response;
        try {
          response = await fetchWithTimeout(url, REQUEST_TIMEOUT_MS, ctx, {
            signal,
            headers: { 'X-Api-Key': this.apiKey, Accept: 'application/json' },
          });
        } catch (err) {
          // fetchWithTimeout throws a classified McpError on non-OK responses.
          // A 401/403 here almost always means the API key is wrong/missing —
          // re-frame it against NPS_API_KEY so the failure is actionable.
          throw this.reframeAuthError(err);
        }
        const text = await response.text();
        return this.parseBody<T>(text);
      },
      {
        operation: `NpsService.get ${path}`,
        context: ctx,
        baseDelayMs: RETRY_BASE_DELAY_MS,
        signal,
      },
    );
  }

  private parseBody<T>(text: string): T {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw serviceUnavailable(
        'NPS API returned a non-JSON response — likely a transient upstream error.',
      );
    }
    // Some NPS errors come back as 200/4xx with an { error: { code } } envelope.
    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
      const code = (parsed as { error?: { code?: string } }).error?.code;
      if (code === 'API_KEY_INVALID' || code === 'API_KEY_MISSING') {
        throw unauthorized(
          'NPS API key is missing or invalid. Set NPS_API_KEY to a valid key (free signup at https://www.nps.gov/subjects/developer/get-started.htm).',
          { code },
        );
      }
      if (code) {
        throw serviceUnavailable(`NPS API returned an error: ${code}.`, { code });
      }
    }
    return parsed as T;
  }

  private reframeAuthError(err: unknown): unknown {
    const code = (err as { code?: unknown })?.code;
    if (code === JsonRpcErrorCode.Unauthorized || code === JsonRpcErrorCode.Forbidden) {
      return unauthorized(
        'NPS API rejected the request (401/403) — NPS_API_KEY is likely missing or invalid. Get a free key at https://www.nps.gov/subjects/developer/get-started.htm.',
        undefined,
        { cause: err },
      );
    }
    return err;
  }

  /** Build a query string, skipping empty/undefined params. */
  private buildQuery(params: Record<string, string | number | undefined>): URLSearchParams {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === '') continue;
      search.set(key, String(value));
    }
    return search;
  }

  /**
   * Serialize the query string with literal commas. `URLSearchParams.toString()`
   * percent-encodes commas to `%2C`, but NPS array params (`parkCode`,
   * `stateCode`) require a literal `,` separator — given `%2C` the API treats
   * the whole encoded blob as one malformed token and silently drops every
   * value after the first (e.g. `parkCode=yose%2Czion` → only `yose`). Restore
   * `,` after encoding so multi-value batches resolve; all other reserved
   * characters stay encoded.
   */
  private encodeQuery(query: URLSearchParams): string {
    return query.toString().replace(/%2C/gi, ',');
  }
}

/** Auxiliary calls share a deadline across retries. A failed check must not erase valid primary records. */
export async function supplement(
  client: NpsClient,
  endpoint: '/parks' | '/feespasses' | '/alerts' | '/thingstodo',
  codes: string[],
  ctx: Context,
  timeout = AbortSignal.timeout(8_000),
): Promise<unknown> {
  try {
    const data = await client.get(
      endpoint,
      { parkCode: codes.join(','), limit: codes.length },
      ctx,
      AbortSignal.any([ctx.signal, timeout]),
    );
    ctx.signal.throwIfAborted();
    return data;
  } catch (error) {
    ctx.signal.throwIfAborted();
    if (
      timeout.aborted ||
      (error instanceof McpError &&
        (error.data?.errorSource === 'FetchHttpError' ||
          [
            JsonRpcErrorCode.Unauthorized,
            JsonRpcErrorCode.ServiceUnavailable,
            JsonRpcErrorCode.RateLimited,
            JsonRpcErrorCode.Timeout,
            JsonRpcErrorCode.NotFound,
          ].some((code) => code === error.code)))
    )
      return undefined;
    throw error;
  }
}
