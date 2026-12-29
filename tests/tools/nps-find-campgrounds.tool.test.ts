/**
 * @fileoverview Tests for the nps_find_campgrounds tool — site-count and amenity
 * surfacing, the empty-result notice, truncation optionality, and format().
 * @module tests/tools/nps-find-campgrounds.tool.test
 */

import {
  createFetchMock,
  createMockContext,
  getEnrichment,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { npsFindCampgrounds } from '@/mcp-server/tools/definitions/nps-find-campgrounds.tool.js';
import type { NpsCampground } from '@/services/nps/campgrounds.js';

vi.mock('@/services/nps/nps-service.js', () => ({
  getNpsService: vi.fn(),
  initNpsService: vi.fn(),
}));

import { getNpsService } from '@/services/nps/nps-service.js';

/** Text of every content block, joined — the surface content[]-reading clients see. */
function contentText(result: { content: { type: string; text?: string }[] }): string {
  return result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
}

function makeCampground(overrides?: Partial<NpsCampground>): NpsCampground {
  return {
    id: 'c1',
    name: 'Watchman Campground',
    parkCode: 'zion',
    description: 'Near the south entrance.',
    latitude: 37.2,
    longitude: -112.98,
    totalSites: 176,
    reservableSites: 176,
    firstComeSites: 0,
    electricalHookupSites: null,
    siteTypes: { tentOnly: null, rvOnly: null, group: null, walkBoatTo: null, horse: null },
    rvMaxLengthFt: null,
    trailerMaxLengthFt: null,
    operatingHours: [],
    reservationInfo: 'Reserve at recreation.gov.',
    reservationUrl: 'https://recreation.gov',
    fee: '30.00',
    feeTitle: null,
    fees: [{ cost: '30.00', title: '', description: '' }],
    rvInfo: null,
    accessRoads: null,
    fireAndStovePolicy: null,
    amenityDetails: {
      potableWater: null,
      showers: null,
      dumpStation: null,
      toilets: null,
      trashCollection: null,
      foodStorageLockers: null,
      cellPhoneReception: null,
      campStore: null,
      firewoodForSale: null,
      laundry: null,
      amphitheater: null,
      iceForSale: null,
      internet: null,
      hostOnsite: null,
    },
    amenities: {
      potableWater: true,
      showers: false,
      dumpStation: true,
      rvAllowed: true,
      trailersAllowed: null,
      toilets: true,
      trashCollection: true,
    },
    accessibility: 'Accessible sites available.',
    url: 'https://www.nps.gov/zion/cg',
    ...overrides,
  };
}

describe('nps_find_campgrounds', () => {
  let ctx: ReturnType<typeof createMockContext<typeof npsFindCampgrounds.errors>>;
  const findCampgrounds = vi.fn();

  beforeEach(() => {
    ctx = createMockContext({ errors: npsFindCampgrounds.errors });
    vi.mocked(getNpsService).mockReturnValue({ findCampgrounds } as never);
    findCampgrounds.mockReset();
  });

  it('returns campgrounds with reservable/first-come counts and amenities', async () => {
    findCampgrounds.mockResolvedValueOnce({ total: 1, data: [makeCampground()] });
    const input = npsFindCampgrounds.input.parse({ parkCode: 'zion' });
    const result = await npsFindCampgrounds.handler(input, ctx);

    expect(result.campgrounds[0]!.reservableSites).toBe(176);
    expect(result.campgrounds[0]!.amenities.rvAllowed).toBe(true);
    expect(getEnrichment(ctx).totalCount).toBe(1);
  });

  it('preserves campground inventory, equipment limits, dated hours and the fee category on both surfaces', async () => {
    const hours = {
      monday: 'All Day',
      tuesday: '',
      wednesday: '',
      thursday: '',
      friday: '',
      saturday: 'Closed',
      sunday: '',
    };
    const operatingHours = [
      {
        name: 'Watchman',
        description: 'Year round',
        standardHours: hours,
        exceptions: [
          { name: 'Summer', startDate: '2026-06-01', endDate: '2026-09-01', hours },
          { name: 'Winter', startDate: '2026-11-01', endDate: '2027-03-01', hours: null },
        ],
      },
    ];
    findCampgrounds.mockResolvedValueOnce({
      total: 1,
      data: [
        {
          ...makeCampground({ fee: null }),
          fees: [{ cost: '', title: 'Walk-in [group] *site*', description: '' }],
          feeTitle: 'Walk-in [group] *site*',
          electricalHookupSites: 0,
          rvMaxLengthFt: 40,
          trailerMaxLengthFt: null,
          siteTypes: { tentOnly: 18, rvOnly: 6, group: 6, walkBoatTo: 0, horse: null },
          operatingHours,
        },
      ],
    });
    const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion' });

    expect(result.structuredContent).toMatchObject({
      campgrounds: [
        {
          fee: null,
          feeTitle: 'Walk-in [group] *site*',
          electricalHookupSites: 0,
          rvMaxLengthFt: 40,
          trailerMaxLengthFt: null,
          siteTypes: { tentOnly: 18, rvOnly: 6, group: 6, walkBoatTo: 0, horse: null },
          operatingHours,
        },
      ],
    });
    const text = contentText(result);
    expect(text).toContain('Electrical hookup sites:** 0');
    expect(text).toContain(
      'Tent-only: 18 · RV-only: 6 · Group: 6 · Walk/boat-to: 0 · Horse: unknown',
    );
    expect(text).toContain('RV max length:** 40 ft');
    expect(text).toContain('Trailer max length:** Unspecified');
    expect(text).toContain('Summer (2026-06-01 to 2026-09-01)');
    expect(text).toContain('Winter (2026-11-01 to 2027-03-01)');
    expect(text).toContain('Hours unknown');
    expect(text).toContain('Sat Closed');
    expect(text).toContain('Unspecified · Walk-in \\[group\\] \\*site\\*');
  });

  it('emits an empty-result notice rather than an error', async () => {
    findCampgrounds.mockResolvedValueOnce({ total: 0, data: [] });
    const input = npsFindCampgrounds.input.parse({ parkCode: 'aaaa' });
    const result = await npsFindCampgrounds.handler(input, ctx);

    expect(result.campgrounds).toEqual([]);
    expect(getEnrichment(ctx).notice).toMatch(/No campgrounds found/);
  });

  it('discloses truncation when the page is capped', async () => {
    findCampgrounds.mockResolvedValueOnce({
      total: 5,
      data: [makeCampground({ id: 'c1' })],
    });
    const input = npsFindCampgrounds.input.parse({ stateCode: 'UT', limit: 1 });
    await npsFindCampgrounds.handler(input, ctx);

    expect(getEnrichment(ctx).truncated).toBe(true);
    expect(getEnrichment(ctx).cap).toBe(1);
  });

  it('returns an empty page and reset guidance when start is past the last campground', async () => {
    findCampgrounds.mockResolvedValueOnce({ total: 2, data: [] });
    const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion', start: 4 });

    expect(result.structuredContent).toMatchObject({
      campgrounds: [],
      totalCount: 2,
      notice: expect.stringContaining('start=0'),
    });
    expect(contentText(result)).toContain('Re-request with start=0');
  });

  it('handles a sparse campground (null counts, every amenity unknown)', async () => {
    findCampgrounds.mockResolvedValueOnce({
      total: 1,
      data: [
        makeCampground({
          totalSites: null,
          reservableSites: null,
          firstComeSites: null,
          fee: null,
          fees: [],
          accessibility: null,
          url: null,
          amenities: {
            potableWater: null,
            showers: null,
            dumpStation: null,
            rvAllowed: null,
            trailersAllowed: null,
            toilets: null,
            trashCollection: null,
          },
        }),
      ],
    });
    const input = npsFindCampgrounds.input.parse({ parkCode: 'zion' });
    const result = await npsFindCampgrounds.handler(input, ctx);
    expect(result.campgrounds[0]!.totalSites).toBeNull();
    expect(result.campgrounds[0]!.amenities.rvAllowed).toBeNull();
  });

  it('format() renders the id, site split, and RV-allowed state (incl. No)', () => {
    const blocks = npsFindCampgrounds.format!({
      campgrounds: [
        makeCampground({ amenities: { ...makeCampground().amenities, rvAllowed: false } }),
      ],
    });
    const text = blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
    expect(text).toContain('c1');
    expect(text).toContain('176 reservable');
    expect(text).toMatch(/RV allowed: No/);
  });

  it('renders a published zero site count as 0 on content[] (characterization)', async () => {
    findCampgrounds.mockResolvedValueOnce({ total: 1, data: [makeCampground()] });
    const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion' });

    expect(
      (result.structuredContent as { campgrounds: NpsCampground[] }).campgrounds[0],
    ).toMatchObject({
      totalSites: 176,
      reservableSites: 176,
      firstComeSites: 0,
    });
    expect(contentText(result as never)).toMatch(
      /^\*\*Park:\*\* zion \| \*\*ID:\*\* c1 \| \*\*Sites:\*\* 176 \(176 reservable, 0 first-come\)$/m,
    );
  });

  it('renders null site counts as unknown on content[], never 0 (#25)', async () => {
    findCampgrounds.mockResolvedValueOnce({
      total: 2,
      data: [
        makeCampground({ id: 'c1', reservableSites: null, firstComeSites: null }),
        makeCampground({
          id: 'c2',
          totalSites: null,
          reservableSites: 12,
          firstComeSites: null,
        }),
      ],
    });
    const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion' });

    const rows = (result.structuredContent as { campgrounds: NpsCampground[] }).campgrounds;
    expect(rows[0]).toMatchObject({ totalSites: 176, reservableSites: null, firstComeSites: null });
    expect(rows[1]).toMatchObject({ totalSites: null, reservableSites: 12, firstComeSites: null });
    const text = contentText(result as never);
    expect(text).toMatch(
      /^\*\*Park:\*\* zion \| \*\*ID:\*\* c1 \| \*\*Sites:\*\* 176 \(unknown reservable, unknown first-come\)$/m,
    );
    expect(text).toMatch(
      /^\*\*Park:\*\* zion \| \*\*ID:\*\* c2 \| \*\*Sites:\*\* unknown \(12 reservable, unknown first-come\)$/m,
    );
    expect(text).not.toMatch(/\b0 reservable|\b0 first-come/);
  });

  it('format() renders an unknown amenity as Unknown, never No', () => {
    const blocks = npsFindCampgrounds.format!({
      campgrounds: [
        makeCampground({
          amenities: {
            potableWater: null,
            showers: false,
            dumpStation: true,
            rvAllowed: null,
            trailersAllowed: null,
            toilets: null,
            trashCollection: null,
          },
        }),
      ],
    });
    const text = blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
    expect(text).toContain(
      'Potable water: Unknown · Showers: No · Dump station: Yes · RV allowed: Unknown · Toilets: Unknown · Trash collection: Unknown',
    );
  });

  /* ----------------------------------------------------------------------- *
   * Amenity normalization end to end — the real NpsService behind a strict
   * fetch fake, run through the tool's public contract (schema + format()).
   * ----------------------------------------------------------------------- */

  describe('through the real service', () => {
    const http = createFetchMock();

    beforeEach(async () => {
      const { NpsService } = await vi.importActual<typeof import('@/services/nps/nps-service.js')>(
        '@/services/nps/nps-service.js',
      );
      vi.mocked(getNpsService).mockReturnValue(
        new NpsService({ apiKey: 'test-key', baseUrl: 'https://developer.nps.gov/api/v1' }),
      );
      http.install();
    });

    afterEach(() => {
      http.reset();
      http.restore();
    });

    function upstream(record: Record<string, unknown>) {
      http.route({
        match: /\/campgrounds\?/,
        respond: Response.json({ total: '1', limit: '15', start: '0', data: [record] }),
      });
    }

    it('keeps a positive service alongside split negatives and the first price independent of later prices', async () => {
      upstream({
        parkCode: 'zion',
        amenities: { potableWater: ['Yes - seasonal', 'Water', ' but not potable'] },
        fees: [{ title: 'Winter' }, { title: 'Summer', cost: '20.00' }],
      });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion' });
      expect(result.structuredContent).toMatchObject({
        campgrounds: [{ amenities: { potableWater: true }, fee: null, feeTitle: 'Winter' }],
      });
      expect(contentText(result)).toContain('Potable water: Yes');
      expect(contentText(result)).toContain('Unspecified · Winter');
    });

    it('keeps mixed and seasonal amenity wording beside each classification', async () => {
      upstream({
        parkCode: 'glac',
        amenities: {
          potableWater: ['Water', ' ', ' but not potable'],
          toilets: ['Vault Toilets - year round', 'No Toilets'],
          showers: ['Hot - Seasonal', 'None'],
          dumpStation: 'Yes - seasonal',
          trashRecyclingCollection: 'Yes - year round',
        },
      });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'glac' });
      expect(result.structuredContent).toMatchObject({
        campgrounds: [
          {
            amenities: { potableWater: false, toilets: true, showers: true },
            amenityDetails: {
              potableWater: 'Water, but not potable',
              toilets: 'Vault Toilets - year round; No Toilets',
              showers: 'Hot - Seasonal; None',
              dumpStation: 'Yes - seasonal',
              trashCollection: 'Yes - year round',
            },
          },
        ],
      });
      const text = contentText(result);
      expect(text).toContain('Potable water: No (Water, but not potable)');
      expect(text).toContain('Toilets: Yes (Vault Toilets - year round; No Toilets)');
      expect(text).toContain('Showers: Yes (Hot - Seasonal; None)');
      expect(text).toContain('Dump station: Yes - seasonal');
      expect(text).toContain('Trash collection: Yes - year round');
    });

    it.each([
      ['1', '0', '0', true, false, 'Not allowed'],
      ['0', '1', '0', false, true, 'Unspecified'],
      ['0', 'unknown', undefined, false, null, 'Unspecified'],
      ['1', '1', '22', true, true, '22 ft'],
    ] as const)(
      'separates RV %s and trailer %s flags from the %s ft limit and notes',
      async (rvAllowed, trailerAllowed, trailerMaxLength, rv, trailer, length) => {
        upstream({
          parkCode: 'redw',
          accessibility: {
            rvAllowed,
            trailerAllowed,
            trailerMaxLength,
            rvInfo: '<p>RVs &amp; trailers prohibited.</p>',
          },
        });
        const result = await runToolContract(npsFindCampgrounds, { parkCode: 'redw' });
        expect(result.structuredContent).toMatchObject({
          campgrounds: [
            {
              amenities: { rvAllowed: rv, trailersAllowed: trailer },
              trailerMaxLengthFt: trailerMaxLength === '22' ? 22 : null,
              rvInfo: 'RVs & trailers prohibited.',
            },
          ],
        });
        const text = contentText(result);
        expect(text).toContain('RVs & trailers prohibited.');
        expect(text).toContain(`Trailer max length:** ${length}`);
        expect(text).toContain(
          `Trailers allowed: ${trailer === null ? 'Unknown' : trailer ? 'Yes' : 'No'}`,
        );
      },
    );

    it('lists every fee in order with repeated prices, a missing amount, and literal titles', async () => {
      upstream({
        parkCode: 'zion',
        fees: [
          { title: 'Winter [site]', description: '<p>One &amp; two.</p><p>Three.</p>' },
          { title: 'Tent', cost: '20.00' },
          { title: 'RV', cost: '20.00' },
          { title: 'Primitive', cost: '0.00' },
        ],
      });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion' });
      expect(result.structuredContent).toMatchObject({
        campgrounds: [
          {
            fee: null,
            feeTitle: 'Winter [site]',
            fees: [
              { cost: '', title: 'Winter [site]', description: 'One & two.\nThree.' },
              { cost: '20.00', title: 'Tent' },
              { cost: '20.00', title: 'RV' },
              { cost: '0.00', title: 'Primitive' },
            ],
          },
        ],
      });
      const text = contentText(result);
      expect(text).toContain('Unspecified · Winter \\[site\\]');
      expect(text).toMatch(
        /One & two\..*?\nThree\.[\s\S]*\$20\.00 · Tent[\s\S]*\$20\.00 · RV[\s\S]*\$0\.00 · Primitive/,
      );
    });

    it('distinguishes seasonal facilities, access and fire guidance from permission', async () => {
      upstream({
        parkCode: 'glac',
        amenities: {
          foodStorageLockers: 'Yes - year round',
          campStore: 'Yes - seasonal',
          cellPhoneReception: 'No',
          laundry: 'No',
          firewoodForSale: 'Yes - seasonal',
          amphitheater: 'Yes - year round',
          iceAvailableForSale: 'No',
          internetConnectivity: 'Yes - seasonal',
          staffOrVolunteerHostOnsite: 'Yes - year round',
        },
        accessibility: {
          accessRoads: ['No Roads', ' ', 'Unpaved Roads - 4WD/High clearance required'],
          fireStovePolicy: '<p>Tables &amp; rings.</p>',
        },
      });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'glac' });
      expect(result.structuredContent).toMatchObject({
        campgrounds: [
          {
            accessRoads: ['No Roads', 'Unpaved Roads - 4WD/High clearance required'],
            fireAndStovePolicy: 'Tables & rings.',
            amenityDetails: {
              foodStorageLockers: 'Yes - year round',
              campStore: 'Yes - seasonal',
              cellPhoneReception: 'No',
              laundry: 'No',
              firewoodForSale: 'Yes - seasonal',
              amphitheater: 'Yes - year round',
              iceForSale: 'No',
              internet: 'Yes - seasonal',
              hostOnsite: 'Yes - year round',
            },
          },
        ],
      });
      const text = contentText(result);
      expect(text).toContain('No Roads; Unpaved Roads - 4WD/High clearance required');
      expect(text).toContain('Tables & rings.');
      expect(text).toContain('nps_get_alerts');
      expect(text).toContain('Food storage lockers: Yes - year round');
      expect(text).toContain('Camp store: Yes - seasonal');
      expect(text).toContain('Cell phone reception: No');
      expect(text).toContain('Laundry: No');
      expect(text).toContain('Amphitheater: Yes - year round');
      expect(text).toContain('Firewood for sale: Yes - seasonal');
      expect(text).toContain('Ice for sale: No');
      expect(text).toContain('Internet: Yes - seasonal');
      expect(text).toContain('Host onsite: Yes - year round');
    });

    it('returns unknowns for blank and absent details, including roads and fees', async () => {
      upstream({
        parkCode: 'amme',
        amenities: { campStore: ' ', toilets: [] },
        accessibility: { accessRoads: [' '], rvInfo: ' ', fireStovePolicy: '' },
      });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'amme' });
      expect(result.structuredContent).toMatchObject({
        campgrounds: [
          {
            fees: [],
            fee: null,
            feeTitle: null,
            rvInfo: null,
            accessRoads: null,
            fireAndStovePolicy: null,
            amenityDetails: { toilets: null, campStore: null, iceForSale: null },
            amenities: { trailersAllowed: null },
          },
        ],
      });
      expect(contentText(result)).toContain('Campground fees:** Unspecified');
      expect(contentText(result)).toContain('Access roads:** Unknown');
      expect(contentText(result)).toContain('Camp store: Unknown');
    });

    it('reports every empty upstream amenity as null / Unknown on both surfaces', async () => {
      upstream({
        id: 'amme-cg',
        name: 'American Memorial Park',
        parkCode: 'amme',
        amenities: {
          potableWater: [],
          toilets: [],
          showers: [],
          dumpStation: '',
          trashRecyclingCollection: '',
        },
        accessibility: { rvAllowed: '0' },
      });

      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'amme' });
      expect(result.isError).toBeFalsy();
      const cg = (result.structuredContent as { campgrounds: NpsCampground[] }).campgrounds[0]!;
      expect(cg.amenities).toEqual({
        potableWater: null,
        showers: null,
        dumpStation: null,
        rvAllowed: false,
        trailersAllowed: null,
        toilets: null,
        trashCollection: null,
      });
      const text = contentText(result as never);
      expect(text).toContain(
        'Potable water: Unknown · Showers: Unknown · Dump station: Unknown · RV allowed: No · Toilets: Unknown · Trash collection: Unknown',
      );
    });

    it('reports "Water, but not potable" and "No Toilets" as No on both surfaces', async () => {
      upstream({
        id: 'lavo-bc',
        name: "Backcountry Camping in Lassen's Wilderness",
        parkCode: 'lavo',
        amenities: {
          potableWater: ['Water', ' but not potable'],
          toilets: ['No Toilets'],
          showers: ['None'],
          dumpStation: 'No',
          trashRecyclingCollection: 'No',
        },
        accessibility: { rvAllowed: '0' },
      });

      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'lavo' });
      expect(result.isError).toBeFalsy();
      const cg = (result.structuredContent as { campgrounds: NpsCampground[] }).campgrounds[0]!;
      expect(cg.amenities.potableWater).toBe(false);
      expect(cg.amenities.toilets).toBe(false);
      const text = contentText(result as never);
      expect(text).toContain('Potable water: No');
      expect(text).toContain('Toilets: No');
    });

    it('advertises each amenity as boolean-or-null and says what null means', () => {
      type Node = { properties?: Record<string, Node>; items?: Node };
      const schema = npsFindCampgrounds.output.toJSONSchema() as Node;
      const amenities =
        schema.properties?.campgrounds?.items?.properties?.amenities?.properties ?? {};
      expect(Object.keys(amenities)).toHaveLength(7);
      for (const field of Object.values(amenities)) {
        expect(JSON.stringify(field)).toContain('"null"');
        expect(JSON.stringify(field)).toContain('null when NPS published no value');
      }
    });
  });

  /* ----------------------------------------------------------------------- *
   * #3 — invalid code inputs surface the declared recovery hint (not raw Zod).
   * Asserted through runToolContract, which fills the declared hint the same
   * way the production handler factory does.
   * ----------------------------------------------------------------------- */

  it('rejects a malformed parkCode with the declared recovery hint, before any upstream call', async () => {
    const result = await runToolContract(npsFindCampgrounds, { parkCode: 'ZI0N' });
    expect(result.structuredContent).toMatchObject({
      error: {
        data: {
          reason: 'invalid_park_code',
          recovery: { hint: expect.stringContaining('nps_find_parks') },
        },
      },
    });
    expect(findCampgrounds).not.toHaveBeenCalled();
  });

  it('rejects a non-two-letter stateCode with the declared recovery hint', async () => {
    const result = await runToolContract(npsFindCampgrounds, { stateCode: 'Utah' });
    expect(result.structuredContent).toMatchObject({
      error: {
        data: {
          reason: 'invalid_state_code',
          recovery: { hint: expect.stringContaining('two-letter') },
        },
      },
    });
    expect(findCampgrounds).not.toHaveBeenCalled();
  });

  /* ----------------------------------------------------------------------- *
   * #9 — the truncated flag reaches both client surfaces. Asserted on the
   * runToolContract result: getEnrichment() reads the raw store, which holds
   * truncated: true even when the output parse strips it.
   * ----------------------------------------------------------------------- */

  describe('truncated flag on the client surfaces', () => {
    it('sets structuredContent.truncated and a Truncated trailer line on a capped page', async () => {
      findCampgrounds.mockResolvedValueOnce({
        total: 97,
        data: [makeCampground({ id: 'c1' }), makeCampground({ id: 'c2' })],
      });
      const result = await runToolContract(npsFindCampgrounds, { stateCode: 'CA', limit: 2 });

      const sc = result.structuredContent as Record<string, unknown>;
      expect(sc.truncated).toBe(true);
      expect(sc).toMatchObject({
        totalCount: 97,
        shown: 2,
        cap: 2,
        appliedFilters: 'stateCode=CA',
        notice: expect.stringContaining('start=2'),
      });
      const text = contentText(result as never);
      expect(text).toContain('**Truncated:** true');
      expect(text).toContain('**97 total**');
      expect(text).toContain('**Shown:** 2');
      expect(text).toContain('**Limit:** 2');
      expect(text).toContain('**Filters:** `stateCode=CA`');
      expect(text).toContain('Request the next page with start=2.');
    });

    it('omits truncated from both surfaces on a complete result — absent, never false', async () => {
      findCampgrounds.mockResolvedValueOnce({ total: 1, data: [makeCampground()] });
      const result = await runToolContract(npsFindCampgrounds, { parkCode: 'zion', limit: 50 });

      const sc = result.structuredContent as Record<string, unknown>;
      expect('truncated' in sc).toBe(false);
      expect('shown' in sc).toBe(false);
      expect('cap' in sc).toBe(false);
      expect('notice' in sc).toBe(false);
      expect(sc.totalCount).toBe(1);
      const text = contentText(result as never);
      expect(text).not.toMatch(/truncated/i);
      expect(text).toContain('**1 total**');
    });
  });
});
