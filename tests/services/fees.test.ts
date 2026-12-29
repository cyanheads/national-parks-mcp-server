/**
 * @fileoverview Fee record attribution, sparse dates and fallback behavior.
 * @module tests/services/fees.test
 */
import { serviceUnavailable, validationError } from '@cyanheads/mcp-ts-core/errors';
import {
  createFetchMock,
  createMockContext,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { npsGetPark } from '@/mcp-server/tools/definitions/nps-get-park.tool.js';
import { feeRecords } from '@/services/nps/fees.js';
import { getNpsService, initNpsService } from '@/services/nps/nps-service.js';

const http = createFetchMock();
beforeEach(() => {
  initNpsService({ apiKey: 'test', baseUrl: 'https://developer.nps.gov/api/v1' });
  http.install();
});
afterEach(() => {
  http.reset();
  http.restore();
  vi.restoreAllMocks();
});

const base = { cost: '10', title: 'Commercial', description: 'Guided' };
const entry = { cost: '10', entranceFeeType: 'Commercial', description: 'Guided' };
const input = { parkCode: ['care'] };
function respond(parks: object[], records: object[]) {
  http.route({ match: /\/parks\?/, respond: Response.json({ data: parks }) });
  http.route({ match: /\/feespasses\?/, respond: Response.json({ data: records }) });
}

it('joins reordered raw triples before HTML cleanup and preserves pass coverage', async () => {
  respond(
    [
      {
        parkCode: 'care',
        entranceFees: [base, { ...base, description: '<b>Guided</b>' }],
        entrancePasses: [{ title: 'Annual' }],
      },
    ],
    [
      {
        parkCode: 'care',
        isFeeFreePark: true,
        isInteragencyPassAccepted: false,
        timedEntryHeading: 'Reserve',
        timedEntryDescription: ' ',
        fees: [
          {
            ...entry,
            description: '<b>Guided</b>',
            recGovPurchaseUrl: ' ',
            payGovPurchaseUrl: 'https://example.org/pay',
            npsGovPurchaseUrl: 'https://example.org/nps',
            startDate: { month: 11, day: 1 },
            endDate: { month: 4, day: 15 },
          },
          {
            ...entry,
            startDate: { month: 1, day: 1, holiday: 'New Year’s Day' },
            endDate: { month: 12, day: 31 },
            exceptions: ' ',
            npsGovPurchaseUrl: 'https://example.org/nps',
          },
        ],
        relatedMultiSitePasses: [
          {
            title: 'Regional',
            audience: 'Adults',
            cost: '55',
            description: 'Admission',
            type: 'Multi',
            relatedParks: [
              { name: 'Alpha', parkCode: 'abcd', url: 'https://example.org/a' },
              { fullName: 'Beta', states: 'UT' },
            ],
            image: [{ url: 'https://example.org/img', altText: 'Cover' }],
          },
        ],
      },
    ],
  );
  const result = await runToolContract(npsGetPark, input);
  expect(result.structuredContent).toMatchObject({
    parks: [
      {
        entranceFees: [
          {
            description: 'Guided',
            exceptions: null,
            purchaseUrl: 'https://example.org/nps',
            season: { yearRound: true, startDate: { holiday: 'New Year’s Day' } },
          },
          {
            description: 'Guided',
            purchaseUrl: 'https://example.org/pay',
            season: { yearRound: false, startDate: { month: 11 }, endDate: { month: 4 } },
          },
        ],
        entrancePasses: [{ title: 'Annual' }],
        interagencyPassAccepted: false,
        timedEntry: { heading: 'Reserve', description: null },
        multiSitePasses: [
          { title: 'Regional', relatedParks: [{ parkCode: 'abcd' }, { fullName: 'Beta' }] },
        ],
      },
    ],
  });
  const text = result.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  for (const value of [
    'year-round',
    '11-01 to 04-15',
    'Reserve',
    'Regional',
    'Adults',
    '$55',
    'Admission',
    'Alpha',
    'abcd',
    'https://example.org/a',
    'Beta',
    'UT',
    '![Cover](<https://example.org/img>)',
  ])
    expect(text).toContain(value);
});

it.each([
  { fees: [entry, entry], baseFees: [base] },
  { fees: [entry], baseFees: [base, base] },
  { fees: [{ ...entry, cost: '20' }], baseFees: [base] },
  { fees: [], baseFees: [base] },
])('leaves ambiguous or absent matches alone', async ({ fees, baseFees }) => {
  respond([{ parkCode: 'care', entranceFees: baseFees }], [{ parkCode: 'care', fees }]);
  const result = await runToolContract(npsGetPark, input);
  expect(result.structuredContent).toMatchObject({ notice: expect.stringContaining('incomplete') });
  expect(npsGetPark.output.parse(result.structuredContent).parks[0]?.entranceFees).toEqual(
    baseFees,
  );
});

it('keeps holiday pairs, one-sided seasons, unknown dates and explicit acceptance at free parks', async () => {
  const dates = [
    { startDate: { holiday: "New Year's Day" }, endDate: { holiday: 'New Year’s Day' } },
    { startDate: { month: 4, day: 7 } },
    { startDate: { holiday: ' ' } },
  ];
  respond(
    [
      { parkCode: 'care', entranceFees: dates.map((_, i) => ({ ...base, cost: String(i) })) },
      { parkCode: 'free' },
      { parkCode: 'also' },
    ],
    [
      { parkCode: 'free', isFeeFreePark: true, isInteragencyPassAccepted: false, fees: [] },
      { parkCode: 'also', isFeeFreePark: true, isInteragencyPassAccepted: true, fees: [] },
      { parkCode: 'care', fees: dates.map((d, i) => ({ ...entry, cost: String(i), ...d })) },
    ],
  );
  const result = await runToolContract(npsGetPark, { parkCode: ['care', 'free', 'also'] });
  expect(result.structuredContent).toMatchObject({
    parks: [
      {
        entranceFees: [
          { season: { yearRound: true } },
          { season: { yearRound: null, endDate: null } },
          { season: null },
        ],
        interagencyPassAccepted: null,
      },
      { interagencyPassAccepted: null },
      { interagencyPassAccepted: true },
    ],
  });
});

it.each([400, 401, 403, 404, 422])(
  'retains the base record when supplemental data is unavailable (%i)',
  async (status) => {
    http.route({
      match: /\/parks\?/,
      respond: Response.json({ data: [{ parkCode: 'care', entranceFees: [base] }] }),
    });
    http.route({ match: /\/feespasses\?/, respond: new Response('', { status }) });
    const result = await runToolContract(npsGetPark, input);
    expect(result.structuredContent).toMatchObject({
      parks: [{ entranceFees: [base] }],
      notice: expect.stringContaining('incomplete for care'),
    });
    expect(result.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: expect.stringContaining('incomplete for care') }),
      ]),
    );
  },
);

it('never degrades caller cancellation, bad input or programming errors', async () => {
  const client = getNpsService().client;
  const get = vi.spyOn(client, 'get');
  for (const error of [
    validationError('Invalid input'),
    new Error('Bug'),
    new DOMException('Cancelled', 'AbortError'),
  ]) {
    get.mockRejectedValueOnce(error);
    await expect(feeRecords(client, ['care'], createMockContext())).rejects.toBe(error);
  }
  const controller = new AbortController();
  get.mockImplementationOnce(async (_path, _params, _ctx, signal) => {
    controller.abort();
    expect(signal?.aborted).toBe(true);
    throw serviceUnavailable('Unavailable');
  });
  await expect(
    feeRecords(client, ['care'], createMockContext({ signal: controller.signal })),
  ).rejects.toBe(controller.signal.reason);
});
