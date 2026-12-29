/**
 * @fileoverview Activity and event contracts through the NPS HTTP boundary.
 * @module tests/tools/programs.test
 */
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { npsFindEvents } from '@/mcp-server/tools/definitions/nps-find-events.tool.js';
import { npsGetActivities } from '@/mcp-server/tools/definitions/nps-get-activities.tool.js';
import { getNpsService, initNpsService } from '@/services/nps/nps-service.js';

const a = '8DE6213A-125F-447B-876F-DC9935B62977';
const b = 'DA2CCED5-9149-4659-8806-477FCC3BAA3B';
const missing = '00000000-0000-0000-0000-000000000000';
const shared = { id: a, relatedParks: [{ parkCode: 'goga' }, { parkCode: 'pore' }] };
const urls: string[] = [];
const responses: unknown[] = [];
beforeEach(() => {
  initNpsService({ apiKey: 'test', baseUrl: 'https://example.org' });
  urls.length = responses.length = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    urls.push(String(input));
    const value = responses.shift();
    return value instanceof Response ? value : Response.json(value);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function text(result: Awaited<ReturnType<typeof runToolContract>>) {
  return result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
}

it('keeps the requested second park for single-code discovery', async () => {
  responses.push({ data: [shared] });
  const result = await runToolContract(npsGetActivities, { parkCode: 'pore' });
  expect(result.structuredContent).toMatchObject({ activities: [{ parkCode: 'pore' }] });
  expect(text(result)).toContain('**Park:** pore');
});

it.each(['caller', 'deadline'])(
  'stops individual checks when the %s aborts the batch',
  async (source) => {
    const deadline = new AbortController();
    const caller = new AbortController();
    const timeout = AbortSignal.timeout;
    const deadlines: AbortController[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      if (ms !== 45_000) return timeout(ms);
      deadlines.push(deadline);
      return deadline.signal;
    });
    const ctx = createMockContext({ signal: caller.signal });
    const reason = new DOMException('Stopped', source === 'caller' ? 'AbortError' : 'TimeoutError');
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ data: [shared] }))
      .mockImplementationOnce(async () => {
        (source === 'caller' ? caller : deadline).abort(reason);
        return Response.json({ data: [], total: '0' });
      });
    await expect(getNpsService().getThingsToDo({ id: [a, b, missing] }, ctx)).rejects.toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(deadlines).toHaveLength(1);
  },
);

it.each([
  [' PORE, GOGA ', 'goga'],
  ['pore,yell', 'pore'],
])('attributes %s in NPS order while preserving the combined page', async (parkCode, expected) => {
  responses.push({ data: [shared], total: '4' }, { data: [{ parkCode: 'yell' }], total: '1' });
  const result = await runToolContract(npsGetActivities, {
    parkCode,
    stateCode: ' ca , WY ',
    query: ' trail ',
    start: 1,
    limit: 1,
  });
  expect(result.structuredContent).toMatchObject({
    activities: [{ parkCode: expected }],
    notice: expect.stringContaining('start=2'),
  });
  expect(text(result)).toContain(`**Park:** ${expected}`);
  expect(text(result)).toContain('stateCode=CA,WY');
  expect(urls[0]).toContain('stateCode=CA,WY');
  expect(urls[0]).toContain('parkCode=pore,');
  expect(urls[0]).toContain('q=trail');
  expect(urls[0]).toContain('start=1');
});

it.each([false, true])(
  'keeps fee flags independent of descriptions and season notes (detail=%s)',
  async (detail) => {
    const data = [
      { doFeesApply: 'true' },
      { doFeesApply: 'false' },
      { doFeesApply: ' ' },
      {},
      { doFeesApply: 'true', feeDescription: 'Entrance fee' },
      { doFeesApply: 'false', feeDescription: 'Check rates' },
    ].map((item, i) => ({
      ...item,
      id: a.slice(0, -1) + i,
      seasonDescription: '<b>Closed in winter</b>',
      durationDescription: 'Allow an hour',
      timeOfDay: ['Day'],
      longDescription: '<p>Full trail</p>',
    }));
    responses.push({ data, total: '6' });
    const result = await runToolContract(
      npsGetActivities,
      detail ? { id: data.map((t) => t.id) } : { stateCode: 'ME' },
    );
    expect(result.structuredContent).toMatchObject({
      activities: [
        {
          feesApply: true,
          seasonDescription: 'Closed in winter',
          durationDescription: 'Allow an hour',
          timeOfDay: ['Day'],
        },
        { feesApply: false },
        { feesApply: null },
        { feesApply: null },
        { feesApply: true, feeDescription: 'Entrance fee' },
        { feesApply: false, feeDescription: 'Check rates' },
      ],
    });
    for (const label of [
      'Applies, amount not published',
      'None indicated for this activity',
      'Unspecified',
      'Entrance fee',
      'Check rates',
      'Closed in winter',
      'Allow an hour',
      'Day',
    ])
      expect(text(result)).toContain(label);
    expect(text(result).includes('Full trail')).toBe(detail);
    if (!detail)
      expect(result.structuredContent).not.toHaveProperty('activities.0.longDescription');
  },
);

it('rechecks only missing IDs, excludes unrelated rows and retains detail text', async () => {
  responses.push(
    { data: [shared, { id: 'other' }] },
    {
      data: [
        {
          id: b,
          longDescription: '<b>Trail</b>',
          activityDescription: 'Climb',
          locationDescription: 'Cove',
          timeOfDayDescription: 'After dawn',
          ageDescription: 'All ages',
        },
      ],
    },
    { data: [], total: '0' },
  );
  const result = await runToolContract(npsGetActivities, {
    id: [` ${a.toLowerCase()} `, a, b, missing],
    query: ' ',
    parkCode: '',
  });
  expect(urls.map((url) => new URL(url).searchParams.get('id'))).toEqual([
    [a, b, missing].join(','),
    b,
    missing,
  ]);
  expect(urls[0]).toContain([a, b, missing].join(','));
  expect(text(result)).toContain(`**Unresolved activity IDs:** ${missing}`);
  expect(result.structuredContent).toMatchObject({
    activities: [
      { id: a, longDescription: null },
      {
        id: b,
        longDescription: 'Trail',
        activityDescription: 'Climb',
        locationDescription: 'Cove',
        timeOfDayDescription: 'After dawn',
        ageDescription: 'All ages',
      },
    ],
    missingIds: [missing],
    totalCount: 2,
    notice: expect.stringContaining(missing),
  });
  for (const label of ['Trail', 'Climb', 'Cove', 'After dawn', 'All ages', missing])
    expect(text(result)).toContain(label);
});

it.each([
  {},
  { data: [{ id: a }] },
  { data: [], total: '1' },
  new Response('denied', { status: 403 }),
])('does not treat an inconclusive individual lookup as missing', async (failure) => {
  responses.push({ data: [shared] }, failure);
  const result = await runToolContract(npsGetActivities, { id: [a, b] });
  expect(urls).toHaveLength(2);
  expect(result.isError).toBe(true);
  expect(result.structuredContent).not.toHaveProperty('missingIds');
});

it('applies the per-event limit after window and cancellation filtering and combines notices', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-07-01T12:00:00Z'));
  const dates = ['2026-05-31', '2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04'];
  responses.push({
    total: '4',
    errors: ['Partial calendar'],
    data: [
      {
        dates,
        isrecurring: 'true',
        recurrencedateend: '2026-09-26',
        cancelleddatelist: ['6/2/2026'],
      },
      { dates: ['2026-06-03'], recurrencedateend: '2025-03-01' },
      {},
    ],
  });
  const result = await runToolContract(npsFindEvents, {
    dateStart: '2026-06-01',
    dateEnd: '2026-06-03',
    maxDates: 1,
    pageSize: 3,
  });
  expect(result.structuredContent).toMatchObject({
    events: [
      {
        occurrenceDates: ['2026-06-01'],
        occurrenceCount: 2,
        cancelledDates: ['2026-06-02'],
        nextOccurrenceDate: '2026-06-03',
        seriesEndDate: '2026-09-26',
      },
      { occurrenceCount: 1, seriesEndDate: null },
      { occurrenceCount: 0 },
    ],
  });
  expect(result.structuredContent).not.toHaveProperty('events.1.nextOccurrenceDate');
  for (const part of ['historical', 'Partial calendar', 'pageNumber=2', 'dateStart', 'event ID']) {
    expect(result.structuredContent).toMatchObject({ notice: expect.stringContaining(part) });
    expect(text(result)).toContain(part);
  }
  expect(text(result)).toContain('2026-09-26');
  expect(text(result)).toContain('**Listed occurrence count:** 2');
  expect(text(result)).toContain('2026-06-03');
});

it('keeps state-only matches and verifies the park independently for combined event locations', async () => {
  responses.push(
    { data: [{ sitecode: 'acad', contactemailaddress: 'park@example.org' }], total: '1' },
    { data: [], total: '0' },
  );
  const result = await runToolContract(npsFindEvents, { parkCode: 'zzzz', stateCode: 'ME' });
  expect(result.structuredContent).toMatchObject({
    missingCodes: ['zzzz'],
    events: [{ parkCode: 'acad', contact: { email: 'park@example.org', name: null, phone: null } }],
    notice: expect.stringContaining('either'),
  });
  expect(text(result)).toContain('either');
  expect(text(result)).toContain('park@example.org');
});

it('reports no activities only after checking each ID', async () => {
  responses.push(...Array(3).fill({ total: '0', data: [] }));
  const result = await runToolContract(npsGetActivities, { id: [a, b] });
  expect(urls).toHaveLength(3);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'no_activities_found' } },
  });
  expect(text(result)).toMatch(/Recovery: .*parkCode/);
});

it('defaults to sixty dates without changing pagination and accepts the full series', async () => {
  const dates = Array.from({ length: 90 }, (_, i) =>
    new Date(Date.UTC(2027, 0, i + 1)).toISOString().slice(0, 10),
  );
  responses.push({ data: [{ dates }] }, { data: [{ dates }] });
  const first = await runToolContract(npsFindEvents, {});
  expect(first.structuredContent).toMatchObject({
    events: [{ occurrenceCount: 90, nextOccurrenceDate: '2027-03-02' }],
  });
  expect(first.structuredContent).not.toHaveProperty('truncated');
  expect(text(first)).not.toContain('2027-03-31');
  const full = await runToolContract(npsFindEvents, { maxDates: 90 });
  expect(full.structuredContent).toMatchObject({
    events: [{ occurrenceCount: 90, occurrenceDates: dates }],
  });
  expect(full.structuredContent).not.toHaveProperty('notice');
  expect(text(full)).toContain('2027-03-31');
});

it('filters by canonical event types and keeps contacts and solar slots without a booking URL', async () => {
  responses.push({
    total: '2',
    data: [
      {
        sitecode: 'hale',
        types: ['Walk', 'New category'],
        timeinfo: '<p>Come early</p>',
        contactname: 'Kai',
        contacttelephonenumber: '123',
        contactemailaddress: 'kai@example.org',
        isregresrequired: 'true',
        regresinfo: 'Call ahead',
        times: [
          { sunrisestart: 'true', timeend: '09:00 AM' },
          { sunrisestart: 'true', sunsetend: 'true' },
          { timestart: '10:00 AM', sunrisestart: 'true' },
        ],
      },
    ],
  });
  const result = await runToolContract(npsFindEvents, {
    eventType: " walk, CHILDREN'S PROGRAM ,Management/Planning ",
    parkCode: 'hale',
    pageSize: 1,
    pageNumber: 2,
    dateStart: '2027-01-01',
  });
  expect(urls[0]).toContain('eventType=Walk,Children%E2%80%99s+Program,Management%2FPlanning');
  expect(urls[0]).toContain('dateStart=2027-01-01');
  expect(urls[0]).toContain('pageNumber=2');
  expect(result.structuredContent).toMatchObject({
    events: [
      {
        types: ['Walk', 'New category'],
        timeInfo: 'Come early',
        contact: { name: 'Kai', phone: '123', email: 'kai@example.org' },
        times: [
          { timeStart: 'Sunrise', timeEnd: '09:00 AM' },
          { timeStart: 'Sunrise', timeEnd: 'Sunset' },
          { timeStart: '10:00 AM', timeEnd: '' },
        ],
      },
    ],
  });
  for (const part of [
    'Walk,Children’s Program,Management/Planning',
    'New category',
    'Sunrise–09:00 AM',
    'Sunrise–Sunset',
    'Come early',
    'Kai',
    '123',
    'kai@example.org',
    'Call ahead',
  ])
    expect(text(result)).toContain(part);
});
