/**
 * @fileoverview Visitation contract against NPS statistics response shapes.
 * @module tests/tools/nps-get-visitation.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createFetchMock, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { npsGetVisitation } from '@/mcp-server/tools/definitions/nps-get-visitation.tool.js';
import { initNpsService } from '@/services/nps/nps-service.js';

const base = 'https://irmaservices.nps.gov/Stats/v1';
const http = createFetchMock();
const zion = {
  UnitCode: 'ZION',
  UnitName: 'Zion NP',
  Year: 2025,
  Month: 1,
  RecreationVisitors: 149768,
  NonRecreationVisitors: 1860,
};
const args = { parkCode: ['zion'], startYear: 2025 };

function respond(rows: unknown) {
  http.route({ match: /\/visitation\?/, respond: () => Response.json(rows) });
}

function text(result: Awaited<ReturnType<typeof runToolContract>>) {
  return result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
}

beforeEach(() => {
  initNpsService({ apiKey: 'data-api-secret', baseUrl: 'https://developer.nps.gov/api/v1' });
  http.install();
});

afterEach(() => {
  http.reset();
  http.restore();
  vi.useRealTimers();
});

describe('nps_get_visitation', () => {
  it('sums Zion’s published 2025 monthly counts and keeps other years and units distinct', async () => {
    const visits = [
      149768, 162438, 425780, 538541, 589279, 585040, 529798, 476657, 475492, 504122, 310439,
      237171,
    ];
    const nonRecreation = [1860, 1680, 1860, 1800, 1860, 1800, 1860, 1860, 1800, 1860, 1800, 1860];
    respond([
      ...visits
        .map((count, i) => ({
          ...zion,
          Month: i + 1,
          RecreationVisitors: count,
          NonRecreationVisitors: nonRecreation[i],
        }))
        .reverse(),
      {
        UnitCode: 'YELL',
        UnitName: 'Yellowstone NP',
        Year: 2024,
        Month: 1,
        RecreationVisitors: 42740,
        NonRecreationVisitors: 58796,
      },
      {
        UnitCode: 'YELL',
        UnitName: 'Yellowstone NP',
        Year: 2025,
        Month: 12,
        RecreationVisitors: 34522,
        NonRecreationVisitors: 56357,
      },
    ]);
    const result = await runToolContract(npsGetVisitation, {
      parkCode: [' Zion ', 'YELL'],
      startYear: 2024,
      endYear: 2025,
    });
    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]?.request.url).toBe(
      `${base}/visitation?unitCodes=ZION,YELL&startMonth=1&startYear=2024&endMonth=12&endYear=2025&format=json`,
    );
    expect(result.structuredContent).toMatchObject({
      startYear: 2024,
      endYear: 2025,
      yearsReturned: [2024, 2025],
      reports: [
        {
          parkCodes: ['zion'],
          unitCode: 'ZION',
          unitName: 'Zion NP',
          year: 2025,
          annualRecreationVisits: 4984525,
          annualNonRecreationVisits: 21900,
        },
        {
          unitCode: 'YELL',
          year: 2024,
          months: [{ month: 1, recreationVisits: 42740, nonRecreationVisits: 58796 }],
          annualRecreationVisits: null,
          annualNonRecreationVisits: null,
        },
        {
          unitCode: 'YELL',
          year: 2025,
          months: [{ month: 12, recreationVisits: 34522, nonRecreationVisits: 56357 }],
        },
      ],
      gaps: [{ parkCodes: ['zion'], unitCode: 'ZION', missingYears: [2024] }],
      notice: expect.stringContaining('same person'),
    });
    const output = text(result);
    for (const value of [
      '2024–2025',
      '2024, 2025',
      'Zion NP (ZION, zion)',
      '1 | 149768 | 1860',
      'Annual | 4984525 | 21900',
      '12 | 34522 | 56357',
      'Annual | unknown | unknown',
      'No records for ZION (zion):** 2024',
      'same person',
    ]) {
      expect(output).toContain(value);
    }
    expect(output.indexOf('1 | 149768')).toBeLessThan(output.indexOf('12 | 237171'));
  });

  it('retains zeros and signed counts and withholds only the incomplete category', async () => {
    respond(
      Array.from({ length: 12 }, (_, i) => ({
        UnitCode: 'MORA',
        Year: 2002,
        Month: i + 1,
        NonRecreationVisitors: i === 1 ? -16 : 0,
        ...(i === 0 ? {} : { RecreationVisitors: i === 2 ? null : 10 }),
      })),
    );
    const result = await runToolContract(npsGetVisitation, { parkCode: ['mora'], endYear: 2002 });
    expect(result.structuredContent).toMatchObject({
      startYear: 2002,
      endYear: 2002,
      reports: [
        {
          unitName: null,
          annualRecreationVisits: null,
          annualNonRecreationVisits: -16,
          months: expect.arrayContaining([
            { month: 1, recreationVisits: null, nonRecreationVisits: 0 },
            { month: 3, recreationVisits: null, nonRecreationVisits: 0 },
          ]),
        },
      ],
    });
    expect(text(result)).toContain('1 | unknown | 0');
    expect(text(result)).toContain('2 | 10 | -16');
    expect(text(result)).toContain('Annual | unknown | -16');
  });

  it('expands seki once at the ten-code limit, including a missing half and interior years', async () => {
    respond(
      [2023, 2025].map((Year) => ({ ...zion, Year, UnitCode: 'SEQU', UnitName: 'Sequoia NP' })),
    );
    const parkCode = [
      ' seKi ',
      'SEQU',
      'seki',
      'kica',
      'zzzz',
      'zion',
      'yose',
      'yell',
      'acad',
      'mora',
    ];
    const result = await runToolContract(npsGetVisitation, {
      parkCode,
      startYear: 2023,
      endYear: 2025,
    });
    expect(http.calls[0]?.request.url).toContain(
      'unitCodes=SEQU,KICA,ZZZZ,ZION,YOSE,YELL,ACAD,MORA&',
    );
    expect(result.structuredContent).toMatchObject({
      yearsReturned: [2023, 2025],
      reports: [
        { unitCode: 'SEQU', parkCodes: ['seki', 'sequ'], year: 2023 },
        { unitCode: 'SEQU', year: 2025 },
      ],
      gaps: expect.arrayContaining([
        { unitCode: 'SEQU', parkCodes: ['seki', 'sequ'], missingYears: [2024] },
        { unitCode: 'KICA', parkCodes: ['seki', 'kica'], missingYears: [2023, 2024, 2025] },
        { unitCode: 'ZZZZ', parkCodes: ['zzzz'], missingYears: [2023, 2024, 2025] },
      ]),
    });
    expect(text(result)).toContain('KICA (seki, kica):** 2023, 2024, 2025');
    expect(text(result)).toContain('SEQU (seki, sequ):** 2024');
  });

  it('uses the national publication year even with a gap and an unknown park, without credentials', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T01:00:00Z'));
    for (const year of [2027, 2026, 2025]) {
      http.route({
        match: `${base}/total/${year}?format=json`,
        respond: Response.json(year === 2025 ? [{ ...zion, UnitCode: null, UnitName: null }] : []),
      });
    }
    respond([]);
    const result = await runToolContract(npsGetVisitation, { parkCode: ['zzzz'] });
    expect(http.calls).toHaveLength(4);
    for (const { request } of http.calls) {
      expect(request.headers.has('x-api-key')).toBe(false);
      expect(request.url).not.toContain('data-api-secret');
    }
    expect(http.calls[3]?.request.url).toContain(
      'unitCodes=ZZZZ&startMonth=1&startYear=2025&endMonth=12&endYear=2025',
    );
    expect(result.structuredContent).toMatchObject({
      startYear: 2025,
      endYear: 2025,
      yearsReturned: [],
      reports: [],
      gaps: [{ unitCode: 'ZZZZ', parkCodes: ['zzzz'], missingYears: [2025] }],
    });
    expect(text(result)).toContain('ZZZZ (zzzz):** 2025');
    expect(text(result)).toContain('nps_find_parks');
  });

  it.each([
    [{ parkCode: [] }, 'invalid_arguments'],
    [{ parkCode: Array(11).fill('zion') }, 'invalid_arguments'],
    [{ parkCode: ['zion', ' '] }, 'invalid_park_code'],
    [{ parkCode: ['KATM'] }, 'invalid_park_code'],
    [{ ...args, endYear: 2024 }, 'invalid_year_range'],
    [{ ...args, startYear: 1978 }, 'invalid_arguments'],
    [{ ...args, endYear: 9999 }, 'invalid_year_range'],
    [{ parkCode: ['zion'], startYear: 9999 }, 'invalid_year_range'],
    [{ ...args, endYear: 2025.5 }, 'invalid_arguments'],
  ] as const)('rejects %j before fetching', async (input, reason) => {
    const result = await runToolContract(npsGetVisitation, {
      ...input,
      parkCode: [...input.parkCode],
    });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason, recovery: { hint: expect.any(String) } } },
    });
    expect(text(result)).toContain(reason);
    expect(http.calls).toHaveLength(0);
  });

  it('accepts the current year and rejects the next, naming the published span', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    respond([]);
    const current = await runToolContract(npsGetVisitation, {
      parkCode: ['zion'],
      startYear: 1979,
      endYear: 2026,
    });
    expect(current.isError).toBeFalsy();
    const next = await runToolContract(npsGetVisitation, {
      parkCode: ['zion'],
      startYear: 2025,
      endYear: 2027,
    });
    expect(next.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_year_range' } },
    });
    expect(text(next)).toContain('1979 through 2026');
    expect(http.calls).toHaveLength(1);
  });

  it.each([
    [{ oops: true }],
    [[zion, zion]],
    [[{ ...zion, Year: 2024 }]],
    [[{ ...zion, UnitCode: 'YELL' }]],
    [[{ ...zion, Month: 13 }]],
  ])('rejects inconsistent statistics without reporting a gap', async (rows) => {
    respond(rows);
    const result = await runToolContract(npsGetVisitation, args);
    expect(result.structuredContent).toMatchObject({
      error: { code: JsonRpcErrorCode.ServiceUnavailable },
    });
    expect(text(result)).toContain('inconsistent');
    expect(http.calls).toHaveLength(1);
  });

  it('retries transient status and non-JSON responses without losing a partial year', async () => {
    vi.useFakeTimers();
    const responses = [
      new Response(null, { status: 503 }),
      new Response('<html>Unavailable</html>'),
      Response.json([zion]),
    ];
    http.route({ match: /\/visitation\?/, respond: () => responses.shift()! });
    const pending = runToolContract(npsGetVisitation, args);
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(http.calls).toHaveLength(3);
    expect(result.structuredContent).toMatchObject({
      reports: [{ year: 2025, annualRecreationVisits: null }],
    });
    expect(text(result)).toContain('1 | 149768 | 1860');
  });

  it('does not infer a publication year when national statistics fail', async () => {
    http.route({ match: /\/total\//, respond: new Response('hidden diagnostic', { status: 403 }) });
    const result = await runToolContract(npsGetVisitation, { parkCode: ['zion'] });
    expect(result.structuredContent).toMatchObject({ error: { code: JsonRpcErrorCode.Forbidden } });
    expect(JSON.stringify(result)).not.toContain('hidden diagnostic');
    expect(http.calls).toHaveLength(1);
  });

  it('stops publication discovery when the caller cancels', async () => {
    const controller = new AbortController();
    http.route({
      match: /\/total\//,
      respond: () => {
        controller.abort();
        return Response.json([]);
      },
    });
    const result = await runToolContract(
      npsGetVisitation,
      { parkCode: ['zion'] },
      { context: { signal: controller.signal } },
    );
    expect(result.structuredContent).toMatchObject({
      error: { code: JsonRpcErrorCode.RequestCancelled },
    });
    expect(text(result)).toMatch(/cancel/i);
    expect(http.calls).toHaveLength(1);
  });
});
