/**
 * @fileoverview Contract-boundary tests for all eight tools, driven through
 * runToolContract — the same parseToolArguments + error-result builder the
 * production handler factory uses. Covers the argument-rejection envelope, the
 * declared-contract errors, the upstream-failure envelope (no url, no API key),
 * the enrichment trailer as rendered, and the advertised catalog prose.
 * @module tests/tools/tool-contract.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createFetchMock, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { npsFindCampgrounds } from '@/mcp-server/tools/definitions/nps-find-campgrounds.tool.js';
import { npsFindEvents } from '@/mcp-server/tools/definitions/nps-find-events.tool.js';
import { npsFindParks } from '@/mcp-server/tools/definitions/nps-find-parks.tool.js';
import { npsFindVisitorCenters } from '@/mcp-server/tools/definitions/nps-find-visitor-centers.tool.js';
import { npsGetActivities } from '@/mcp-server/tools/definitions/nps-get-activities.tool.js';
import { npsGetAlerts } from '@/mcp-server/tools/definitions/nps-get-alerts.tool.js';
import { npsGetPark } from '@/mcp-server/tools/definitions/nps-get-park.tool.js';
import { npsGetVisitation } from '@/mcp-server/tools/definitions/nps-get-visitation.tool.js';
import { initNpsService } from '@/services/nps/nps-service.js';

const TOOLS = [
  npsFindParks,
  npsGetPark,
  npsGetAlerts,
  npsFindCampgrounds,
  npsGetActivities,
  npsFindEvents,
  npsFindVisitorCenters,
  npsGetVisitation,
] as const;
type Tool = (typeof TOOLS)[number];

const BASE_URL = 'https://developer.nps.gov/api/v1';

type ToolResult = Awaited<ReturnType<typeof runToolContract>>;
type ErrorEnvelope = {
  code: number;
  message: string;
  data?: Record<string, unknown> & { reason?: string; recovery?: { hint?: string } };
};

/** Run a definition with arguments its input type may not admit — the point of these cases. */
function run(tool: Tool, args: Record<string, unknown>): Promise<ToolResult> {
  return runToolContract(tool as never, args as never);
}

function errorOf(result: ToolResult): ErrorEnvelope {
  return (result.structuredContent as { error: ErrorEnvelope }).error;
}

function firstText(result: ToolResult): string {
  const block = result.content[0];
  return block?.type === 'text' ? block.text : '';
}

function allText(result: ToolResult): string {
  return result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
}

beforeEach(() => {
  // No test here should reach the network; an unmocked call fails loudly.
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unmocked fetch'));
});

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------------- *
 * Arguments that fail the input schema — -32602 invalid_arguments
 * ------------------------------------------------------------------------- */

describe('argument rejection', () => {
  const cases: {
    name: string;
    tool: Tool;
    args: Record<string, unknown>;
    field: string;
    /** The hint is not already in the message, so the text carries a `Recovery:` line. */
    recoveryLine: boolean;
  }[] = [
    {
      name: 'nps_find_parks limit below range',
      tool: npsFindParks,
      args: { query: 'yosemite', limit: 0 },
      field: 'limit',
      recoveryLine: false,
    },
    {
      name: 'nps_find_parks limit sent as a boolean',
      tool: npsFindParks,
      args: { query: 'yosemite', limit: true },
      field: 'limit',
      recoveryLine: true,
    },
    {
      name: 'nps_get_park missing parkCode',
      tool: npsGetPark,
      args: {},
      field: 'parkCode',
      recoveryLine: true,
    },
    {
      name: 'nps_get_park unrecognized key',
      tool: npsGetPark,
      args: { parkCode: ['yose'], bogusKey: 1 },
      field: 'bogusKey',
      recoveryLine: true,
    },
    {
      name: 'nps_get_alerts category outside the enum',
      tool: npsGetAlerts,
      args: { parkCode: 'yose', category: 'Closure' },
      field: 'category',
      recoveryLine: false,
    },
    {
      name: 'nps_find_campgrounds limit above range',
      tool: npsFindCampgrounds,
      args: { parkCode: 'zion', limit: 100 },
      field: 'limit',
      recoveryLine: false,
    },
    {
      name: 'nps_get_activities negative start',
      tool: npsGetActivities,
      args: { parkCode: 'acad', start: -1 },
      field: 'start',
      recoveryLine: false,
    },
    {
      name: 'nps_find_visitor_centers negative start',
      tool: npsFindVisitorCenters,
      args: { start: -1 },
      field: 'start',
      recoveryLine: false,
    },
    {
      name: 'nps_get_visitation absent codes',
      tool: npsGetVisitation,
      args: {},
      field: 'parkCode',
      recoveryLine: true,
    },
    {
      name: 'nps_find_events pageNumber below range',
      tool: npsFindEvents,
      args: { parkCode: 'yell', pageNumber: 0 },
      field: 'pageNumber',
      recoveryLine: false,
    },
  ];

  it('covers every tool', () => {
    expect(new Set(cases.map((c) => c.tool.name))).toEqual(new Set(TOOLS.map((t) => t.name)));
  });

  it.each(cases)(
    '$name → InvalidParams / invalid_arguments',
    async ({ tool, args, field, recoveryLine }) => {
      const result = await run(tool, args);

      expect(result.isError).toBe(true);
      const error = errorOf(result);
      expect(error.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(error.message).toContain(tool.name);
      expect(error.message).toContain(field);
      expect(error.data?.reason).toBe('invalid_arguments');

      const hint = error.data?.recovery?.hint ?? '';
      expect(hint.length).toBeGreaterThan(0);

      const text = firstText(result);
      expect(text).toContain('reason invalid_arguments');
      expect(text).not.toContain('not retryable');

      // The framework mirrors the hint only when the message does not already say it.
      expect(error.message.includes(hint)).toBe(!recoveryLine);
      if (recoveryLine) expect(text).toContain(`Recovery: ${hint}`);
    },
  );
});

/* ------------------------------------------------------------------------- *
 * Declared-contract errors — thrown by the handler through ctx.fail
 * ------------------------------------------------------------------------- */

describe('declared-contract errors', () => {
  const cases: { name: string; tool: Tool; args: Record<string, unknown>; reason: string }[] = [
    {
      name: 'nps_get_visitation malformed code',
      tool: npsGetVisitation,
      args: { parkCode: ['KATM'] },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_get_visitation reversed years',
      tool: npsGetVisitation,
      args: { parkCode: ['zion'], startYear: 2025, endYear: 2024 },
      reason: 'invalid_year_range',
    },
    {
      name: 'nps_find_visitor_centers invalid state',
      tool: npsFindVisitorCenters,
      args: { stateCode: 'UH' },
      reason: 'invalid_state_code',
    },
    {
      name: 'nps_find_visitor_centers invalid park',
      tool: npsFindVisitorCenters,
      args: { parkCode: 'zz' },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_get_activities malformed ID',
      tool: npsGetActivities,
      args: { id: ['bad'] },
      reason: 'invalid_activity_id',
    },
    {
      name: 'nps_get_activities ID with paging',
      tool: npsGetActivities,
      args: { id: ['8DE6213A-125F-447B-876F-DC9935B62977'], start: 0 },
      reason: 'mixed_activity_filters',
    },
    {
      name: 'nps_find_events unrecognized type',
      tool: npsFindEvents,
      args: { eventType: 'Walk,bad' },
      reason: 'invalid_event_type',
    },
    {
      name: 'nps_find_parks incomplete coordinates',
      tool: npsFindParks,
      args: { latitude: 0 },
      reason: 'invalid_location',
    },
    {
      name: 'nps_find_parks stateCode "Cal"',
      tool: npsFindParks,
      args: { stateCode: 'Cal' },
      reason: 'invalid_state_code',
    },
    {
      name: 'nps_get_park non-ASCII code',
      tool: npsGetPark,
      args: { parkCode: ['KATM'] },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_get_alerts malformed parkCode token',
      tool: npsGetAlerts,
      args: { parkCode: 'glac,Yosemite' },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_get_alerts full state name',
      tool: npsGetAlerts,
      args: { stateCode: 'Montana' },
      reason: 'invalid_state_code',
    },
    {
      name: 'nps_find_campgrounds blank list member',
      tool: npsFindCampgrounds,
      args: { parkCode: 'zion,  ' },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_find_campgrounds one-letter stateCode',
      tool: npsFindCampgrounds,
      args: { stateCode: 'U' },
      reason: 'invalid_state_code',
    },
    {
      name: 'nps_get_activities no location filter',
      tool: npsGetActivities,
      args: { query: 'sunrise' },
      reason: 'missing_filter',
    },
    {
      name: 'nps_get_activities malformed park list',
      tool: npsGetActivities,
      args: { parkCode: 'acad,yo' },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_get_activities malformed state list',
      tool: npsGetActivities,
      args: { stateCode: 'ME,UH' },
      reason: 'invalid_state_code',
    },
    {
      name: 'nps_find_events non-ISO date',
      tool: npsFindEvents,
      args: { parkCode: 'yell', dateStart: '07/04/2026' },
      reason: 'invalid_date',
    },
    {
      name: 'nps_find_events empty parkCode token',
      tool: npsFindEvents,
      args: { parkCode: 'yell,,mora' },
      reason: 'invalid_park_code',
    },
    {
      name: 'nps_find_events three-letter stateCode',
      tool: npsFindEvents,
      args: { stateCode: 'Wyo' },
      reason: 'invalid_state_code',
    },
  ];

  it('covers every handler-validated reason each tool declares', () => {
    const declared = TOOLS.flatMap((t) =>
      (t.errors ?? [])
        // These reasons require a completed lookup.
        .filter((e) => !['no_parks_found', 'no_activities_found'].includes(e.reason))
        .map((e) => `${t.name}:${e.reason}`),
    );
    expect(new Set(cases.map((c) => `${c.tool.name}:${c.reason}`))).toEqual(new Set(declared));
  });

  it.each(cases)('$name → $reason with its declared recovery', async ({ tool, args, reason }) => {
    const result = await run(tool, args);

    expect(result.isError).toBe(true);
    const error = errorOf(result);
    expect(error.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(error.data?.reason).toBe(reason);

    const declared = tool.errors?.find((e) => e.reason === reason)?.recovery;
    expect(declared).toBeTruthy();
    expect(error.data?.recovery?.hint).toBe(declared);

    const text = firstText(result);
    expect(error.message).not.toContain(declared);
    expect(text).toContain(`Recovery: ${declared}`);
    expect(text).toContain(`(reason ${reason})`);
  });
});

/* ------------------------------------------------------------------------- *
 * Upstream failure — the real NpsService behind a strict fetch fake
 * ------------------------------------------------------------------------- */

describe('upstream failure', () => {
  const SENTINEL = 'SENTINEL-KEY-0123456789';
  const http = createFetchMock([
    {
      match: (req) => req.url.startsWith(`${BASE_URL}/`),
      respond: () =>
        new Response('<html>Not Found</html>', { status: 404, statusText: 'Not Found' }),
    },
  ]);

  beforeEach(() => {
    initNpsService({ apiKey: SENTINEL, baseUrl: BASE_URL });
    http.install();
  });

  afterEach(() => {
    http.restore();
  });

  it('exposes neither a url, the upstream body, nor the API key on a 404', async () => {
    const result = await run(npsFindParks, { query: 'yosemite', limit: 1 });

    // The fake saw the key where the service sends it — the header, never the URL.
    expect(http.calls).toHaveLength(1);
    const request = http.calls[0]!.request;
    expect(request.headers.get('x-api-key')).toBe(SENTINEL);
    expect(request.url).not.toContain(SENTINEL);

    expect(result.isError).toBe(true);
    const data = errorOf(result).data ?? {};
    expect(data.status).toBe(404);
    expect(Object.keys(data).length).toBeGreaterThan(0);
    expect(data).not.toHaveProperty('url');
    // The captured error body stays server-side: neither envelope carries it.
    expect(data).not.toHaveProperty('body');
    expect(data).not.toHaveProperty('responseBody');
    expect(JSON.stringify(result)).not.toContain('<html>');
    expect(JSON.stringify(result)).not.toContain(SENTINEL);
  });
});

/* ------------------------------------------------------------------------- *
 * Enrichment trailer as rendered in content[]
 * ------------------------------------------------------------------------- */

describe('enrichment trailer', () => {
  const http = createFetchMock();

  beforeEach(() => {
    initNpsService({ apiKey: 'test-key', baseUrl: BASE_URL });
    http.install();
  });

  afterEach(() => {
    http.reset();
    http.restore();
  });

  it.each([npsGetAlerts, npsFindCampgrounds, npsFindEvents, npsGetActivities])(
    '$name leaves an empty park filter out of state searches',
    async (tool) => {
      http.route({ match: /api\/v1\//, respond: Response.json({ total: '0', data: [] }) });
      const result = await run(tool, { parkCode: '', stateCode: 'WA' });
      expect(http.calls[0]!.request.url).not.toContain('parkCode');
      expect(result.structuredContent).toMatchObject({
        appliedFilters: tool === npsFindEvents ? 'stateCode=WA, dates=upcoming' : 'stateCode=WA',
      });
      expect(allText(result)).toContain('stateCode=WA');
    },
  );

  it.each([npsGetAlerts, npsFindCampgrounds, npsFindEvents])(
    '$name sends and echoes canonical codes even on an empty page',
    async (tool) => {
      http.route({ match: /api\/v1\//, respond: Response.json({ total: '1', data: [] }) });
      const page = tool === npsFindEvents ? { pageNumber: 2, pageSize: 1 } : { start: 1, limit: 1 };
      const result = await run(tool, { parkCode: ' MORA , YeLl ', ...page });
      expect(http.calls[0]!.request.url).toContain('parkCode=mora,yell');
      expect(result.structuredContent).toMatchObject({
        appliedFilters: expect.stringContaining('parkCode=mora,yell'),
        totalCount: 1,
      });
      expect(allText(result)).toContain('parkCode=mora,yell');
    },
  );

  const byLocation = [
    npsGetAlerts,
    npsFindCampgrounds,
    npsGetActivities,
    npsFindEvents,
    npsFindVisitorCenters,
  ] as const;
  it.each(byLocation)(
    '$name distinguishes an unknown code from a site with no rows',
    async (tool) => {
      http.route({
        match: /\/parks\?/,
        respond: (req) =>
          Response.json(
            new URL(req.url).searchParams.get('parkCode') === 'seki'
              ? { total: '1', data: [{ parkCode: 'seki' }] }
              : { total: '0', data: [] },
          ),
      });
      http.route({
        match: /\/(alerts|events|campgrounds|thingstodo|visitorcenters)\?/,
        respond: () => Response.json({ total: '0', data: [] }),
      });
      const known = await run(tool, { parkCode: 'seki' });
      expect(known.structuredContent).toMatchObject({ totalCount: 0 });
      expect(known.structuredContent).not.toHaveProperty('missingCodes');
      const unknown = await run(tool, { parkCode: 'sequ' });
      expect(errorOf(unknown).data?.reason).toBe('no_parks_found');
      expect(allText(unknown)).toContain('nps_find_parks');
      expect(allText(unknown)).not.toContain('nothing closed');
    },
  );

  it.each([
    { total: '0' },
    {},
    { data: [] },
    { total: '0?', data: [] },
    { total: '0', data: [{ parkCode: 'yose' }] },
  ])('refuses an incomplete alert response (%j)', async (body) => {
    http.route({ match: /\/alerts\?/, respond: Response.json(body) });
    const result = await run(npsGetAlerts, {});
    expect(result.isError).toBe(true);
    expect(allText(result)).not.toContain('nothing closed');
  });

  it.each([
    { tool: npsGetAlerts, code: 'opot', evidence: { parkCode: 'opot' } },
    {
      tool: npsGetActivities,
      code: 'foca',
      evidence: { relatedParks: [{ parkCode: 'timu' }, { parkCode: 'foca' }] },
    },
  ])(
    '$tool.name can confirm a code outside the directory without leaking an unrelated row',
    async ({ tool, code, evidence }) => {
      http.route({ match: /\/parks\?/, respond: Response.json({ total: '0', data: [] }) });
      http.route({
        match: /\/(alerts|thingstodo)\?/,
        respond: (req) => {
          const params = new URL(req.url).searchParams;
          if (params.has('q')) return Response.json({ total: '0', data: [] });
          if (params.has('start'))
            return Response.json({
              total: '2',
              data: [{ parkCode: 'acad', relatedParks: [{ parkCode: 'acad' }] }],
            });
          return Response.json({ total: '4', data: [{ ...evidence, title: 'Off-page result' }] });
        },
      });
      for (const args of [
        { parkCode: code, query: 'unmatched' },
        { parkCode: `acad,${code}`, limit: 1 },
      ]) {
        const result = await run(tool, args);
        expect(result.structuredContent).toMatchObject({ totalCount: 'query' in args ? 0 : 2 });
        expect(result.structuredContent).not.toHaveProperty('missingCodes');
        expect(allText(result)).not.toMatch(/Off-page result|nothing closed|Could not verify/);
      }
    },
  );

  it('keeps partial-page alerts when evidence for a directory miss is unavailable', async () => {
    http.route({ match: /\/parks\?/, respond: Response.json({ total: '0', data: [] }) });
    http.route({
      match: /\/alerts\?/,
      respond: (req) =>
        req.url.includes('start=0')
          ? Response.json({ total: '2', data: [{ parkCode: 'acad' }] })
          : new Response('', { status: 404 }),
    });
    const result = await run(npsGetAlerts, { parkCode: 'acad,opot', limit: 1 });
    expect(result.structuredContent).toMatchObject({
      totalCount: 2,
      alerts: [{ parkCode: 'acad' }],
      notice: expect.stringContaining('Could not verify'),
    });
    expect(result.structuredContent).not.toHaveProperty('missingCodes');
    expect(allText(result)).toContain('start=1');
  });

  it.each(byLocation)(
    '$name checks only absent codes and keeps next-page guidance',
    async (tool) => {
      const row = {
        parkCode: 'opot',
        sitecode: 'OPOT',
        relatedParks: [{ parkCode: 'opot' }],
        id: 'a',
      };
      http.route({
        match: /\/parks\?/,
        respond: Response.json({ total: '1', data: [{ parkCode: 'zion' }] }),
      });
      http.route({
        match: /\/(alerts|events|campgrounds|thingstodo|visitorcenters)\?/,
        respond: (req) =>
          Response.json(
            new URL(req.url).searchParams.get('parkCode') === 'yosm'
              ? { total: '0', data: [] }
              : { total: '3', data: [row] },
          ),
      });
      const result = await run(tool, {
        parkCode: ' OpOt , YOSM ,zion,yosm',
        ...(tool === npsFindEvents ? { pageSize: 1 } : { limit: 1 }),
      });
      expect(result.structuredContent).toMatchObject({
        totalCount: 3,
        missingCodes: ['yosm'],
        truncated: true,
      });
      expect(allText(result)).toContain('**Unresolved codes:** yosm');
      expect(allText(result)).toContain(tool === npsFindEvents ? 'pageNumber=2' : 'start=1');
      const probesFeed = tool === npsGetAlerts || tool === npsGetActivities;
      expect(http.calls).toHaveLength(probesFeed ? 3 : 2);
      if (probesFeed) expect(http.calls[2]!.request.url).toContain('parkCode=yosm&limit=1');
      expect(http.calls[1]!.request.url).toContain('parkCode=yosm,zion');
    },
  );

  it.each([npsFindParks, ...byLocation])(
    '$name canonicalizes optional filters without discarding malformed tokens',
    async (tool) => {
      http.route({ match: /api\/v1\//, respond: () => Response.json({ total: '0', data: [] }) });
      for (const stateCode of ['UH', 'CA, ,AZ', 'KS', ' CA,xx']) {
        expect(errorOf(await run(tool, { stateCode })).data?.reason).toBe('invalid_state_code');
      }
      expect(http.calls).toHaveLength(0);
      const result = await run(tool, {
        stateCode: ' ut, AZ ',
        query: '   ',
        ...(tool === npsFindParks ? {} : { parkCode: '  ' }),
      });
      expect(result.structuredContent).toMatchObject({
        appliedFilters: expect.stringContaining('stateCode=UT,AZ'),
      });
      expect(http.calls[0]!.request.url).toContain('stateCode=UT,AZ');
      expect(http.calls[0]!.request.url).not.toMatch(/[?&](q|parkCode)=/);
    },
  );

  it('distinguishes conflicting geography, unknown codes and an unavailable directory from all-clear', async () => {
    http.route({ match: /\/alerts\?/, respond: () => Response.json({ total: '0', data: [] }) });
    http.route({
      match: /\/parks\?/,
      respond: (req) =>
        new URL(req.url).searchParams.get('parkCode') === 'abcd'
          ? new Response('offline', { status: 404 })
          : Response.json({ total: '1', data: [{ parkCode: 'yell' }] }),
    });
    for (const [args, reason] of [
      [{ parkCode: 'yell', stateCode: 'UT' }, 'No active alerts match parkCode=yell, stateCode=UT'],
      [{ parkCode: 'yell,yosm' }, 'Unresolved codes: yosm.'],
      [{ parkCode: 'abcd' }, 'Could not verify park codes abcd.'],
    ] as const) {
      const result = await run(npsGetAlerts, args);
      expect(allText(result)).not.toContain('nothing closed or hazardous');
      expect(allText(result)).toContain(reason);
    }
  });

  it('omits blank event bounds while validating real dates after trimming', async () => {
    http.route({ match: /\/events\?/, respond: Response.json({ total: '0', data: [] }) });
    const result = await run(npsFindEvents, {
      dateStart: ' 2028-02-29 ',
      dateEnd: '   ',
      query: ' !!! ',
    });
    expect(result.structuredContent).toMatchObject({
      appliedFilters: expect.stringContaining('2028-02-29'),
    });
    const q = new URL(http.calls[0]!.request.url).searchParams;
    expect(q.get('dateStart')).toBe('2028-02-29');
    expect(q.has('dateEnd')).toBe(false);
    expect(q.get('q')).toBe('!!!');
    expect(errorOf(await run(npsFindEvents, { dateEnd: ' 2027-02-29 ' })).data?.reason).toBe(
      'invalid_date',
    );
  });

  it.each([npsFindParks, npsFindCampgrounds, npsGetActivities, npsFindVisitorCenters])(
    '$name requests NPS relevance only for searches',
    async (tool) => {
      http.route({ match: /api\/v1\//, respond: () => Response.json({ total: '0', data: [] }) });
      for (const query of [' Many Glacier ', ' ']) await run(tool, { stateCode: 'MT', query });
      const queries = http.calls.map(({ request }) => new URL(request.url).searchParams);
      expect(queries.map((q) => q.get('sort'))).toEqual(['-relevanceScore', null]);
      expect(queries.map((q) => q.get('q'))).toEqual(['Many Glacier', null]);
    },
  );

  it('does not treat a state match on events as proof that a requested park exists', async () => {
    http.route({
      match: /\/events\?/,
      respond: Response.json({ total: '1', data: [{ sitecode: 'acad', title: 'Walk' }] }),
    });
    http.route({ match: /\/parks\?/, respond: Response.json({ total: '0', data: [] }) });
    const result = await run(npsFindEvents, { parkCode: 'yosm', stateCode: 'ME' });
    expect(result.structuredContent).toMatchObject({
      missingCodes: ['yosm'],
      events: [{ parkCode: 'acad' }],
    });
    expect(allText(result)).toContain('**Unresolved codes:** yosm');
  });

  it.each([
    { total: '', data: [] },
    { total: '1', data: [] },
    { total: '1', data: [{ parkCode: 42 }] },
    { total: '1', data: [{ parkCode: 'yell' }] },
  ])('keeps an incomplete or malformed park lookup inconclusive (%j)', async (directory) => {
    http.route({ match: /\/alerts\?/, respond: Response.json({ total: '0', data: [] }) });
    http.route({ match: /\/parks\?/, respond: Response.json(directory) });
    const result = await run(npsGetAlerts, { parkCode: 'yose' });
    expect(result.structuredContent).toMatchObject({
      alerts: [],
      notice: expect.stringContaining('Could not verify'),
    });
    expect(allText(result)).not.toContain('nothing closed');
  });

  it('attributes a shared activity to the canonical requested park', async () => {
    const relatedParks = [{ parkCode: 'yell' }, { parkCode: 'mora' }];
    http.route({
      match: /\/thingstodo\?/,
      respond: Response.json({ total: '1', data: [{ id: 'a', title: 'Walk', relatedParks }] }),
    });
    const result = await run(npsGetActivities, { parkCode: ' MoRa ' });
    expect(http.calls[0]!.request.url).toContain('parkCode=mora');
    expect(result.structuredContent).toMatchObject({
      appliedFilters: 'parkCode=mora',
      activities: [{ parkCode: 'mora' }],
    });
    expect(allText(result)).toContain('**Park:** mora');
    expect(allText(result)).toContain('parkCode=mora');
  });

  it('keeps request order and reports only unresolved codes in lowercase', async () => {
    http.route({
      match: /\/feespasses\?/,
      respond: Response.json({
        data: [{ parkCode: 'mora', fees: [], relatedMultiSitePasses: [] }],
      }),
    });
    const park = { parkCode: 'mora', fullName: 'Mount Rainier National Park' };
    http.route({ match: /\/parks\?/, respond: Response.json({ total: '1', data: [park] }) });
    const result = await run(npsGetPark, { parkCode: [' MoRa ', 'ZZZZ'] });
    expect(http.calls[0]!.request.url).toContain('parkCode=mora,zzzz');
    expect(result.structuredContent).toMatchObject({
      parks: [park],
      requestedCount: 2,
      returnedCount: 1,
      missingCodes: ['zzzz'],
      notice: expect.stringContaining('Codes not found: zzzz.'),
    });
    expect(allText(result)).toContain('Mount Rainier National Park (mora)');
    expect(allText(result)).toContain('**Unresolved codes:** zzzz');
    expect(allText(result)).toContain('Codes not found: zzzz.');
  });

  it('preserves duplicates at the ten-code cap and rejects eleven before fetching', async () => {
    http.route({ match: /\/parks\?/, respond: Response.json({ total: '0', data: [] }) });
    const parkCode = Array(10).fill(' ZzZz ');
    const result = await run(npsGetPark, { parkCode });
    expect(errorOf(result).data).toMatchObject({
      reason: 'no_parks_found',
      requestedCodes: Array(10).fill('zzzz'),
    });
    expect(allText(result)).toContain('no_parks_found');
    expect(allText(result)).toContain('zzzz, zzzz');
    expect(allText(result)).toContain('nps_find_parks');
    const over = await run(npsGetPark, { parkCode: [...parkCode, 'mora'] });
    expect(errorOf(over).data?.reason).toBe('invalid_arguments');
    expect(http.calls).toHaveLength(1);
  });

  it.each(['', ' ', 'abcd,efgh', 'KATM', 'M0RA', 'M ORA'])(
    'identifies only the malformed array token "%s" before fetching',
    async (code) => {
      const result = await run(npsGetPark, { parkCode: [' MoRa ', code] });
      expect(errorOf(result).data?.reason).toBe('invalid_park_code');
      expect(errorOf(result).message).toContain(`"${code}"`);
      expect(errorOf(result).message).not.toContain('MoRa');
      expect(allText(result)).not.toContain('MoRa');
      expect(allText(result)).toContain('nps_find_parks');
      expect(http.calls).toHaveLength(0);
    },
  );

  it('renders totalCount as "N total" beside the labeled truncation fields', async () => {
    const alert = (id: string) => ({
      id,
      parkCode: 'yose',
      category: 'Caution',
      title: `Alert ${id}`,
      description: 'Trail work.',
      url: '',
      lastIndexedDate: '2026-09-01 00:00:00.0',
    });
    http.route({
      match: /\/alerts\?/,
      respond: Response.json({
        total: '53',
        limit: '2',
        start: '0',
        data: [alert('a1'), alert('a2')],
      }),
    });

    const result = await run(npsGetAlerts, { stateCode: 'CA', limit: 2 });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ totalCount: 53, truncated: true, shown: 2 });
    const text = allText(result);
    expect(text).toContain('**53 total**');
    expect(text).toContain('**Truncated:** true');
    expect(text).toContain('**Shown:** 2');
    expect(text).toContain('**Limit:** 2');
    expect(text).not.toContain('Total Alerts');
  });
});

/* ------------------------------------------------------------------------- *
 * Advertised catalog prose — caller-facing contract, not implementation
 * ------------------------------------------------------------------------- */

describe('catalog prose', () => {
  /** Implementation, upstream-mechanics, and agent-coaching phrasing kept out of tools/list. */
  const MECHANICS =
    /locally|the API|re-ranked|alphabetical|mixed array|adaInfo|HTML stripped|single request|upstream|the agent|trimmed|nws-weather|open-meteo|good news|Trust this|Explains why|sparser|Treat Danger|verify against|gauge severity/i;

  function collectDescriptions(node: unknown, path: string, out: [string, string][]): void {
    if (Array.isArray(node)) {
      node.forEach((n, i) => {
        collectDescriptions(n, `${path}[${i}]`, out);
      });
      return;
    }
    if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'description' && typeof value === 'string') out.push([path, value]);
        else collectDescriptions(value, `${path}.${key}`, out);
      }
    }
  }

  /** Every string a tool contributes to tools/list: its description, both schemas' field describes, enrichment describes, and error `when` text. */
  function advertisedStrings(tool: Tool): [string, string][] {
    const out: [string, string][] = [['description', tool.description ?? '']];
    collectDescriptions(tool.input.toJSONSchema(), 'input', out);
    collectDescriptions(tool.output.toJSONSchema(), 'output', out);
    for (const [key, schema] of Object.entries(tool.enrichment ?? {})) {
      out.push([`enrichment.${key}`, (schema as { description?: string }).description ?? '']);
    }
    for (const e of tool.errors ?? []) out.push([`errors.${e.reason}.when`, e.when]);
    return out;
  }

  it.each(TOOLS.map((t) => [t.name, t] as const))(
    '%s describes the contract, not the implementation',
    (_name, tool) => {
      const offending = advertisedStrings(tool)
        .filter(([, text]) => MECHANICS.test(text))
        .map(([path, text]) => `${path}: ${text.match(MECHANICS)![0]}`);
      expect(offending).toEqual([]);
    },
  );
});
