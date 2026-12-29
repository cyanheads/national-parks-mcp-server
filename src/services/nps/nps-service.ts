/**
 * @fileoverview Shared NPS Data API client and entry points for the trip planning tools.
 * @module services/nps/nps-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import type { ServerConfig } from '@/config/server-config.js';
import { getThingsToDo, type NpsThingsToDoParams } from './activities.js';
import { findCampgrounds } from './campgrounds.js';
import { checkedParks, feedTotal } from './checked-parks.js';
import { findEvents, type NpsEventsParams } from './events.js';
import { NpsClient } from './nps-client.js';
import { getParks, type NpsParkDetailSection, type NpsParkRaw } from './park-detail.js';
import type {
  NpsAlert,
  NpsAlertRaw,
  NpsListParams,
  NpsListResult,
  NpsParkSummary,
  NpsStandardEnvelopeRaw,
} from './types.js';
import { emptyToNull, names, toFloat, toInt } from './values.js';

/** Alert `lastIndexedDate` is "YYYY-MM-DD 00:00:00.0"; keep the date only. */
function dateOnly(value: string | undefined | null): string | null {
  const v = emptyToNull(value);
  if (!v) return null;
  const match = v.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : v;
}

/** All Data API operations share one origin and credential. */
export class NpsService {
  readonly client: NpsClient;

  constructor(config: ServerConfig) {
    this.client = new NpsClient(config);
  }

  /** Resolve a place/state/query to park summaries. `GET /parks`. */
  async findParks(params: NpsListParams, ctx: Context): Promise<NpsListResult<NpsParkSummary>> {
    const query = {
      q: params.query,
      sort: params.query ? '-relevanceScore' : undefined,
      stateCode: params.stateCode,
      limit: params.limit,
      start: params.start,
    };
    const env = await this.client.get<NpsStandardEnvelopeRaw<NpsParkRaw>>('/parks', query, ctx);
    return {
      total: toInt(env.total) ?? env.data?.length ?? 0,
      data: (env.data ?? []).map((p) => this.normalizeParkSummary(p)),
    };
  }

  /** Current alerts for park(s)/state(s). `GET /alerts`. */
  async getAlerts(params: NpsListParams, ctx: Context): Promise<NpsListResult<NpsAlert>> {
    const query = {
      q: params.query,
      parkCode: params.parkCode,
      stateCode: params.stateCode,
      limit: params.limit,
      start: params.start,
    };
    const env = await this.client.get<NpsStandardEnvelopeRaw<NpsAlertRaw>>('/alerts', query, ctx);
    const count = feedTotal.safeParse(env?.total);
    if (!Array.isArray(env?.data) || !count.success || count.data < env.data.length) {
      throw serviceUnavailable(
        'NPS returned incomplete alert coverage. Retry before relying on conditions.',
      );
    }
    const total = count.data;
    return checkedParks(
      this.client,
      params.parkCode,
      {
        total,
        data: env.data.map((a) => this.normalizeAlert(a)),
      },
      ctx,
      undefined,
      params.query || params.stateCode || total > env.data.length ? '/alerts' : undefined,
    );
  }

  getParks(parkCodes: string[], fields: NpsParkDetailSection[] | undefined, ctx: Context) {
    return getParks(this.client, parkCodes, fields, ctx);
  }

  findCampgrounds(params: NpsListParams, ctx: Context) {
    return findCampgrounds(this.client, params, ctx);
  }

  getThingsToDo(params: NpsThingsToDoParams, ctx: Context) {
    return getThingsToDo(this.client, params, ctx);
  }

  findEvents(params: NpsEventsParams, ctx: Context) {
    return findEvents(this.client, params, ctx);
  }

  private normalizeParkSummary(p: NpsParkRaw): NpsParkSummary {
    const firstFee = p.entranceFees?.[0];
    return {
      parkCode: p.parkCode ?? '',
      fullName: p.fullName ?? p.name ?? '',
      designation: p.designation ?? '',
      states: p.states ?? '',
      description: p.description ?? '',
      latitude: toFloat(p.latitude),
      longitude: toFloat(p.longitude),
      activities: names(p.activities),
      topics: names(p.topics),
      entranceFee: emptyToNull(firstFee?.cost),
      entranceFeeTitle: emptyToNull(firstFee?.title),
      url: p.url ?? '',
    };
  }

  private normalizeAlert(a: NpsAlertRaw): NpsAlert {
    return {
      id: a.id ?? '',
      parkCode: a.parkCode ?? '',
      category: a.category ?? '',
      title: a.title ?? '',
      description: a.description ?? '',
      url: emptyToNull(a.url),
      lastIndexedDate: dateOnly(a.lastIndexedDate),
    };
  }
}

let _service: NpsService | undefined;

/** Set up the Data API once the process configuration is available. */
export function initNpsService(config: ServerConfig): void {
  _service = new NpsService(config);
}

/** Access the configured client after setup. */
export function getNpsService(): NpsService {
  if (!_service) {
    throw new Error('NpsService not initialized — call initNpsService() in setup()');
  }
  return _service;
}
