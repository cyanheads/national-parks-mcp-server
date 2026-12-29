/**
 * @fileoverview Visitor center filters, paging, schedules, and contact data across both surfaces.
 * @module tests/tools/nps-find-visitor-centers.tool.test
 */
import { createFetchMock, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { npsFindVisitorCenters as tool } from '@/mcp-server/tools/definitions/nps-find-visitor-centers.tool.js';
import { initNpsService } from '@/services/nps/nps-service.js';

const http = createFetchMock();
beforeEach(() => {
  initNpsService({ apiKey: 'test', baseUrl: 'https://developer.nps.gov/api/v1' });
  http.install();
});
afterEach(() => {
  http.reset();
  http.restore();
});

function content(result: { content: { type: string; text?: string }[] }) {
  return result.content.map((c) => c.text).join('\n');
}

it('sends literal lists and sorts the combined query before paging', async () => {
  http.route({
    match:
      /\/visitorcenters\?parkCode=zion,yell&stateCode=UT,WY&q=canyon&sort=-relevanceScore&limit=1&start=2$/,
    respond: Response.json({
      total: '9',
      data: [
        {
          id: 'center-1',
          name: 'Canyon',
          parkCode: 'zion',
          latitude: '0',
          longitude: '-113',
          description: 'A &amp; B',
          amenities: ['Maps', 'Toilets'],
          addresses: [
            { type: 'Physical', line1: 'Front St', stateCode: 'VA' },
            { type: 'Mailing', line1: 'Box 1' },
          ],
          contacts: {
            phoneNumbers: [
              { phoneNumber: '555', type: 'Voice', extension: '004' },
              { phoneNumber: '556', type: 'Fax' },
            ],
          },
          operatingHours: [
            { name: 'Main', standardHours: { saturday: '8–7' } },
            { name: 'Desk', exceptions: [{ name: 'Winter', exceptionHours: { saturday: '8–5' } }] },
          ],
          isPassportStampLocation: '0',
          passportStampLocationDescription: 'Try [elsewhere]',
          directionsInfo: 'Follow signs',
          directionsUrl: 'https://example.org/route',
          url: 'https://example.org/center',
        },
      ],
    }),
  });
  http.route({
    match: /\/parks\?parkCode=yell/,
    respond: Response.json({ total: '1', data: [{ parkCode: 'yell' }] }),
  });
  const result = await runToolContract(tool, {
    parkCode: 'ZION, yell',
    stateCode: 'ut, wy',
    query: ' canyon ',
    limit: 1,
    start: 2,
  });
  expect(result.structuredContent).toMatchObject({
    visitorCenters: [
      {
        name: 'Canyon',
        description: 'A & B',
        latitude: 0,
        longitude: -113,
        addresses: [{ stateCode: 'VA' }],
        phoneNumbers: [{ extension: '004' }, { extension: null }],
        isPassportStampLocation: false,
        passportStampLocationDescription: 'Try [elsewhere]',
        operatingHours: [
          { standardHours: { saturday: '8–7' } },
          { exceptions: [{ hours: { saturday: '8–5' } }] },
        ],
      },
    ],
    totalCount: 9,
    shown: 1,
    cap: 1,
    truncated: true,
    notice: expect.stringContaining('start=3'),
    appliedFilters: 'parkCode=zion,yell, stateCode=UT,WY, query="canyon"',
  });
  expect(result.structuredContent).not.toHaveProperty('missingCodes');
  const text = content(result);
  for (const value of [
    'center-1',
    'Canyon',
    '0, -113',
    'Maps, Toilets',
    'Front St',
    'VA',
    '555 ext. 004 (Voice)',
    '556 (Fax)',
    'Main',
    'Sat 8–7',
    'Desk',
    'Winter',
    'Sat 8–5',
    'Passport stamp:** no',
    'Try \\[elsewhere\\]',
    'Follow signs',
    'https://example.org/route',
    'https://example.org/center',
    'start=3',
  ])
    expect(text).toContain(value);
  expect(text).not.toContain('Box 1');
});

it('preserves independent sparse stamp and location data and defaults to a national page', async () => {
  http.route({
    match: /\/visitorcenters\?limit=15&start=0$/,
    respond: Response.json({
      total: '2',
      data: [
        { isPassportStampLocation: '1' },
        { isPassportStampLocation: '?', addresses: [{ type: 'Mailing', line1: 'Box 2' }] },
      ],
    }),
  });
  const result = await runToolContract(tool, {});
  expect(result.structuredContent).toMatchObject({
    visitorCenters: [
      { isPassportStampLocation: true, passportStampLocationDescription: null },
      {
        isPassportStampLocation: null,
        operatingHours: [],
        latitude: null,
        longitude: null,
        addresses: [],
      },
    ],
    totalCount: 2,
  });
  expect(content(result)).toContain('Passport stamp:** yes');
  expect(content(result)).toContain('Passport stamp:** unknown');
  expect(content(result)).not.toContain('Box 2');
});

it.each([
  { total: '0', message: 'No visitor centers matched' },
  { total: '2', message: 'start=0' },
])('reports an empty page with $total matches', async ({ total, message }) => {
  http.route({
    match: /\/visitorcenters\?limit=50&start=2$/,
    respond: Response.json({ total, data: [] }),
  });
  const result = await runToolContract(tool, { limit: 50, start: 2 });
  expect(result.structuredContent).toMatchObject({
    visitorCenters: [],
    totalCount: Number(total),
    notice: expect.stringContaining(message),
  });
  expect(content(result)).toContain(message);
});

it.each([
  { input: { parkCode: 'zion,xyz' }, reason: 'invalid_park_code' },
  { input: { stateCode: 'ut,zz' }, reason: 'invalid_state_code' },
  { input: { parkCode: 'zzzz' }, reason: 'no_parks_found' },
])('reports $reason with recovery', async ({ input, reason }) => {
  if (reason === 'no_parks_found') {
    http.route({ match: /\/visitorcenters\?/, respond: Response.json({ total: '0', data: [] }) });
    http.route({ match: /\/parks\?/, respond: Response.json({ total: '0', data: [] }) });
  }
  const result = await runToolContract(tool, input);
  expect(result.structuredContent).toMatchObject({ error: { data: { reason } } });
  expect(content(result)).toMatch(/Recovery: .*letter|Recovery: .*nps_find_parks/);
});
