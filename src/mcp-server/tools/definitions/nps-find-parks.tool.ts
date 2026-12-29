/**
 * @fileoverview Resolve NPS destinations by relevance or straight-line distance.
 * @module mcp-server/tools/definitions/nps-find-parks.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { parseStateCodeList } from '@/mcp-server/tools/park-code.js';
import { getNpsService } from '@/services/nps/nps-service.js';
import type { NpsParkSummary } from '@/services/nps/types.js';

/** Fetch from zero whenever a filter or ordering depends on the whole matched set. */
const LOCAL_PROCESSING_FETCH_LIMIT = 1000;

export const npsFindParks = tool('nps_find_parks', {
  title: 'national-parks-mcp-server: find parks',
  description:
    'Resolve a place, state, topic, activity or coordinate pair to US National Park Service sites. Start here to find the parkCode for park details, alerts, campgrounds, activities, events, visitor centers and visitation counts. Each summary includes designation, states, coordinates, activities, the first listed fee and the NPS page. Excludes state parks, Forest Service and BLM lands.',
  annotations: { readOnlyHint: true, openWorldHint: true },
  input: z.object({
    query: z
      .string()
      .optional()
      .describe(
        'Search park names and descriptions (e.g. "yosemite", "civil war"). Any word can match. Exact codes and names lead, followed by name prefixes, other name matches and remaining results. NPS relevance orders each group. Coordinates switch to nearest first. Omit all filters to browse.',
      ),
    stateCode: z
      .string()
      .optional()
      .describe(
        'Two-letter US state/territory code, or comma-separated list (e.g. "CA", "WY,MT,ID"). Filters to parks located in those states. Combine with query to narrow.',
      ),
    activity: z
      .string()
      .optional()
      .describe(
        'Filter to parks offering an activity, matched against each park\'s activities list (e.g. "hiking", "camping", "stargazing"). Case-insensitive substring match, combined with query/stateCode and applied before start/limit, so totalCount counts every matching park, not one page. Use nps_get_park to see a park\'s full activity list.',
      ),
    topic: z
      .string()
      .optional()
      .describe(
        'Case-insensitive substring of an NPS topic name (e.g. "Dinosaur" or "Civil War"). Combined with the other filters before paging. Use nps_get_park to see all topics.',
      ),
    latitude: z
      .number()
      .optional()
      .describe('Center latitude in decimal degrees, -90 to 90. Supply longitude too.'),
    longitude: z
      .number()
      .optional()
      .describe('Center longitude in decimal degrees, -180 to 180. Supply latitude too.'),
    radiusMiles: z
      .number()
      .optional()
      .describe(
        'Maximum straight-line distance in miles from the supplied coordinates, inclusive. Defaults to 100 miles with a coordinate pair. Use zero for an exact location.',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe(
        'Maximum parks to return (1–50). The full set is ~470 sites; narrow with query/stateCode rather than paging through everything.',
      ),
    start: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'Zero-based offset for pagination within the matched set. Use with limit to page through results.',
      ),
  }),
  output: z.object({
    parks: z
      .array(
        z
          .object({
            parkCode: z
              .string()
              .describe(
                'Park code — the key for nps_get_park, nps_get_alerts, nps_find_campgrounds, nps_get_activities, nps_find_events, nps_find_visitor_centers, nps_get_visitation (e.g. "yose").',
              ),
            fullName: z.string().describe('Full official name (e.g. "Yosemite National Park").'),
            designation: z
              .string()
              .describe(
                'Site type (e.g. "National Park", "National Monument", "National Historic Site"). Empty string for sites without a designation.',
              ),
            states: z
              .string()
              .describe('Comma-separated state codes the park spans (e.g. "CA", "WY,MT,ID").'),
            description: z.string().describe('Short park description.'),
            latitude: z
              .number()
              .nullable()
              .describe(
                'Center latitude (decimal degrees), or null if the park record has no coordinates.',
              ),
            longitude: z
              .number()
              .nullable()
              .describe('Center longitude (decimal degrees), or null if absent.'),
            activities: z
              .array(z.string())
              .describe(
                'Activity names available at the park (e.g. "Hiking", "Camping"). May be empty.',
              ),
            matchedTopics: z
              .array(z.string())
              .optional()
              .describe(
                'NPS topic names matching the topic filter. Only present for topic searches.',
              ),
            distanceMiles: z
              .number()
              .optional()
              .describe(
                'Straight-line miles from the search point to the published park coordinates, rounded to one decimal. This is neither road mileage nor distance to an entrance. Only present for coordinate searches.',
              ),
            entranceFee: z
              .string()
              .nullable()
              .describe(
                'First entrance fee NPS lists as a dollar string (e.g. "35.00"), or null if unspecified. A published zero applies to this fee category. See nps_get_park for all fees and passes.',
              ),
            entranceFeeTitle: z
              .string()
              .nullable()
              .describe('Title of the same first entrance fee, or null if unspecified.'),
            url: z
              .string()
              .describe("Park's official NPS.gov page, with fuller detail than this summary."),
          })
          .describe('A matching park with its parkCode and trip-planning summary.'),
      )
      .describe(
        'Matching parks, each carrying the parkCode needed to chain into the detail tools.',
      ),
  }),
  enrichment: {
    totalCount: z
      .number()
      .describe('Total parks matching every filter, before start/limit were applied.'),
    truncated: z
      .boolean()
      .optional()
      .describe(
        'True when more parks matched than this response returned; absent on a complete result.',
      ),
    shown: z
      .number()
      .optional()
      .describe(
        'Number of parks returned in this response (populated when the result set was capped by limit).',
      ),
    cap: z
      .number()
      .optional()
      .describe('The limit applied to this response (populated when results were truncated).'),
    appliedFilters: z
      .string()
      .describe(
        'Search filters as applied, including the center and radius in miles when supplied.',
      ),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance on the result set: how to broaden a search that matched nothing, with available activity or topic names or the nearest site beyond the radius, the sites a radius search excluded for lack of coordinates, the start value for the next page when more parks matched, the way back when start ran past the end, and a best-effort disclosure when an activity, topic, radius or text search could not scan every site.',
      ),
  },
  enrichmentTrailer: {
    notice: { render: (value) => `> ${escapeMarkdownInline(String(value))}` },
    truncated: { label: 'Truncated' },
    shown: { label: 'Shown' },
    cap: { label: 'Limit' },
    appliedFilters: { label: 'Filters' },
  },
  errors: [
    {
      reason: 'invalid_location',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Missing coordinate, latitude or longitude outside its range, or a negative radius.',
      recovery:
        'Provide latitude from -90 to 90 and longitude from -180 to 180 together, with an optional nonnegative radiusMiles.',
    },
    {
      reason: 'invalid_state_code',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A stateCode token is not a recognized US state or territory code.',
      recovery:
        'Provide two-letter US state/territory codes, comma-separated (e.g. "CA" or "WY,MT,ID").',
    },
  ],

  async handler(input, ctx) {
    const query = input.query?.trim() || undefined;
    const stateCode = parseStateCodeList(input.stateCode);
    if (stateCode === null) {
      throw ctx.fail(
        'invalid_state_code',
        `stateCode "${input.stateCode}" must contain valid two-letter US state or territory codes, comma-separated.`,
      );
    }

    const { latitude, longitude, radiusMiles } = input;
    if (
      (latitude === undefined) !== (longitude === undefined) ||
      (latitude !== undefined && Math.abs(latitude) > 90) ||
      (longitude !== undefined && Math.abs(longitude) > 180) ||
      (radiusMiles !== undefined && (latitude === undefined || radiusMiles < 0))
    ) {
      throw ctx.fail(
        'invalid_location',
        'A radius search requires a valid coordinate pair and a nonnegative radius.',
      );
    }
    const center =
      latitude !== undefined && longitude !== undefined
        ? { latitude, longitude, radiusMiles: radiusMiles ?? 100 }
        : undefined;
    const activity = input.activity?.trim();
    const topic = input.topic?.trim();
    const localProcessing = Boolean(activity || topic || query || center);
    const result = await getNpsService().findParks(
      {
        query,
        stateCode,
        limit: localProcessing ? LOCAL_PROCESSING_FETCH_LIMIT : input.limit,
        start: localProcessing ? 0 : input.start,
      },
      ctx,
    );
    const notices: string[] = [];
    if (localProcessing && result.data.length < result.total) {
      notices.push(
        `Only the first ${result.data.length} of ${result.total} sites were scanned. These are best-effort results. Narrow the query or state filter.`,
      );
    }
    const ranked = query ? rankByRelevance(result.data, query) : result.data;
    const selected = selectParks(ranked, activity, topic, center, notices);
    const total = activity || topic || center ? selected.length : result.total;
    const parks = localProcessing
      ? selected.slice(input.start, input.start + input.limit)
      : selected;
    const filters = [
      query ? `query="${query}"` : null,
      stateCode ? `stateCode=${stateCode}` : null,
      activity ? `activity="${activity}"` : null,
      topic ? `topic="${topic}"` : null,
      center
        ? `latitude=${center.latitude}, longitude=${center.longitude}, radiusMiles=${center.radiusMiles}`
        : null,
    ].filter(Boolean);
    ctx.enrich({ appliedFilters: filters.length > 0 ? filters.join(', ') : 'none' });
    ctx.enrich.total(total);

    ctx.log.info('Resolved parks', {
      count: parks.length,
      total,
      start: input.start,
      hasActivityFilter: Boolean(activity),
    });

    if (parks.length === 0) {
      // An empty page past the end is NOT an absence of matches — pointing the
      // agent at "broaden the query" would send it to fix the wrong thing.
      notices.push(
        total > 0
          ? `No sites on this page: start=${input.start} is past the end of ${total} matching site(s). Re-request with start=0 to see them.`
          : `No NPS sites matched ${filters.length > 0 ? filters.join(', ') : 'your search'}. Broaden the query, verify the two-letter state code, or relax a filter. Coverage is US NPS sites only — not state parks or Forest Service / BLM land.`,
      );
    }

    // Every notice source composes into ONE string: ctx.enrich.truncated()
    // writes a notice internally, so a second writer would clobber the first.
    const nextStart = input.start + parks.length;
    if (nextStart < total) {
      notices.push(
        `Showing ${parks.length} of ${total} matching sites. Request the next page with start=${nextStart}.`,
      );
      ctx.enrich.truncated({ shown: parks.length, cap: input.limit, guidance: notices.join(' ') });
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return { parks };
  },

  format: (result) => {
    if (result.parks.length === 0) {
      return [{ type: 'text', text: 'No parks on this page. See the result notice.' }];
    }
    const lines: string[] = [`## ${result.parks.length} parks`, ''];
    for (const p of result.parks) {
      lines.push(`${/[\r\n]/.test(p.fullName) ? '' : '### '}${escapeMarkdownInline(p.fullName)}`);
      lines.push(
        `**parkCode:** ${escapeMarkdownInline(p.parkCode)} | **${escapeMarkdownInline(p.designation || 'NPS site')}** | **States:** ${escapeMarkdownInline(p.states || 'n/a')}`,
      );
      if (p.description) lines.push(escapeMarkdownInline(p.description));
      if (p.distanceMiles !== undefined)
        lines.push(
          `**Straight-line distance:** ${p.distanceMiles} miles to the published park coordinates`,
        );
      if (p.matchedTopics)
        lines.push(`**Matched topics:** ${escapeMarkdownInline(p.matchedTopics.join(', '))}`);
      lines.push(formatActivities(p));
      const fee =
        p.entranceFee === null ? 'Unspecified' : `$${escapeMarkdownInline(p.entranceFee)}`;
      const feeTitle =
        p.entranceFeeTitle === null ? '' : ` · ${escapeMarkdownInline(p.entranceFeeTitle)}`;
      lines.push(`**First entrance fee NPS lists:** ${fee}${feeTitle}`);
      if (p.latitude != null && p.longitude != null) {
        lines.push(`**Coordinates:** ${p.latitude}, ${p.longitude}`);
      }
      if (p.url) lines.push(markdownLink('NPS page', p.url));
      lines.push('');
    }
    return [{ type: 'text', text: lines.join('\n').trimEnd() }];
  },
});

type Center = { latitude: number; longitude: number; radiusMiles: number };
type ParkMatch = Omit<NpsParkSummary, 'topics'> & {
  distanceMiles?: number;
  matchedTopics?: string[];
};

/** Haversine distance with the IUGG mean Earth radius in miles. */
function milesFrom(center: Center, latitude: number, longitude: number): number {
  const radians = Math.PI / 180;
  const a =
    Math.sin(((latitude - center.latitude) * radians) / 2) ** 2 +
    Math.cos(center.latitude * radians) *
      Math.cos(latitude * radians) *
      Math.sin(((longitude - center.longitude) * radians) / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Suggestions relax only the filter they describe. Distance comparisons precede rounding. */
function selectParks(
  rows: NpsParkSummary[],
  activity: string | undefined,
  topic: string | undefined,
  center: Center | undefined,
  notices: string[],
): ParkMatch[] {
  const activities = new Set<string>();
  const topics = new Set<string>();
  const matches: ParkMatch[] = [];
  const nearby: (ParkMatch & { distanceMiles: number })[] = [];
  const activityNeedle = activity?.toLowerCase();
  const topicNeedle = topic?.toLowerCase();
  let nearest: { code: string; name: string; miles: number } | undefined;
  let unlocated = 0;
  for (const { topics: labels, ...park } of rows) {
    const activityFits =
      !activityNeedle || park.activities.some((a) => a.toLowerCase().includes(activityNeedle));
    const matchedTopics = topicNeedle
      ? labels.filter((t) => t.toLowerCase().includes(topicNeedle))
      : undefined;
    const topicFits = !matchedTopics || matchedTopics.length > 0;
    const match: ParkMatch = matchedTopics ? { ...park, matchedTopics } : park;
    if (center) {
      if (
        park.latitude == null ||
        park.longitude == null ||
        Math.abs(park.latitude) > 90 ||
        Math.abs(park.longitude) > 180
      ) {
        if (activityFits && topicFits) unlocated++;
        continue;
      }
      const miles = milesFrom(center, park.latitude, park.longitude);
      if (miles > center.radiusMiles) {
        if (activityFits && topicFits && (!nearest || nearest.miles > miles))
          nearest = { code: park.parkCode, name: park.fullName, miles };
        continue;
      }
      if (activityFits && topicFits) nearby.push({ ...match, distanceMiles: miles });
    }
    if (activity && topicFits) for (const a of park.activities) activities.add(a);
    if (topic && activityFits) for (const t of labels) topics.add(t);
    if (!center && activityFits && topicFits) matches.push(match);
  }
  if (unlocated)
    notices.push(
      `Distance unknown for ${unlocated} otherwise matching site(s) without usable coordinates. They are excluded from the radius search.`,
    );
  if (!matches.length && !nearby.length) {
    if (nearest)
      notices.push(
        `Nearest known site matching the other filters: ${nearest.name} (${nearest.code}), ${nearest.miles.toFixed(1)} miles away.`,
      );
    if (activities.size)
      notices.push(`Available activities: ${[...activities].sort().join(', ')}.`);
    if (topics.size) notices.push(`Available topics: ${[...topics].sort().join(', ')}.`);
  }
  if (center) {
    nearby.sort((a, b) => a.distanceMiles - b.distanceMiles);
    for (const park of nearby) park.distanceMiles = Number(park.distanceMiles.toFixed(1));
    return nearby;
  }
  return matches;
}

function formatActivities(p: Pick<NpsParkSummary, 'activities'>): string {
  if (p.activities.length === 0) return '**Activities:** none listed';
  // Render the full list — structuredContent carries every activity, so the text
  // channel must too, or content[]-only clients silently see fewer of them.
  return `**Activities:** ${escapeMarkdownInline(p.activities.join(', '))}`;
}

/** Lowercase + strip diacritics + collapse whitespace, so a query compares
 * against parkCode/fullName without an accent or spacing mismatch. */
function normalizeForRank(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Relevance tier for a park against a normalized query — lower sorts first.
 * A stable, transparent classification (no fabricated scores): an exact code or
 * name match beats a name prefix, which beats the term elsewhere in the name,
 * which beats a description-only match (the sites NPS returns because the term
 * appears only in their description).
 */
function relevanceTier(park: NpsParkSummary, normQuery: string): number {
  const code = normalizeForRank(park.parkCode);
  const name = normalizeForRank(park.fullName);
  if (code === normQuery) return 0; // exact parkCode ("zion" → zion)
  if (name === normQuery) return 1; // exact full name
  if (name.startsWith(normQuery)) return 2; // name prefix ("yosemite" → Yosemite National Park)
  if (name.includes(normQuery)) return 3; // term elsewhere in the name ("canyon" → Bryce Canyon)
  return 4; // description-only / other
}

/**
 * Re-rank the matched set so exact code/name matches lead, preserving NPS's
 * upstream order within each tier (stable sort keyed on the original index).
 * Two parks that both start with the query (e.g. Glacier vs Glacier Bay) keep
 * NPS's order — this surfaces name matches above description-only ones, it does
 * not invent a finer relevance signal than the tiers express.
 */
function rankByRelevance(parks: NpsParkSummary[], query: string): NpsParkSummary[] {
  const normQuery = normalizeForRank(query);
  if (normQuery === '') return parks;
  return parks
    .map((park, index) => ({ park, index, tier: relevanceTier(park, normQuery) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.park);
}
