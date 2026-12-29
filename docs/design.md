# national-parks-mcp-server — Design

Plan a visit to a US National Park Service site using the [NPS Data API](https://www.nps.gov/subjects/developer/api-documentation.htm) and [NPS Visitor Use Statistics](https://irmaservices.nps.gov/Stats/v1/help).

---

## MCP Surface

### Tools

| Name | Description | Key Inputs | Annotations |
|:-----|:------------|:-----------|:------------|
| `nps_find_parks` | Resolve a location or interest to park codes and summaries. | `query`, `stateCode`, `activity`, `topic`, `latitude`, `longitude`, `radiusMiles`, `limit`, `start` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_get_park` | Full trip-planning detail for one or more parks by `parkCode`: description, activities, fees & passes, season hours, contacts, directions, weather overview, images, NPS URL. | `parkCode` (1–10), `fields` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_get_alerts` | Current alerts for a park or state — closures, hazards, caution, information. The time-sensitive headline tool; surfaces category + recency prominently. | `parkCode`, `stateCode`, `category`, `query`, `limit`, `start` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_find_campgrounds` | Campgrounds at a park: amenities (RV access, potable water, showers, dump station), reservable vs. first-come site counts, reservation info, accessibility, fees. | `parkCode`, `stateCode`, `query`, `limit`, `start` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_get_activities` | Discover activities by location or get full descriptions by ID. | `parkCode`, `stateCode`, `query`, `limit`, `start` or `id` alone | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_find_events` | Find scheduled programs, cancellations, timing and registration details. | `parkCode`, `stateCode`, `dateStart`, `dateEnd`, `eventType`, `query`, `pageSize`, `pageNumber`, `maxDates` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_find_visitor_centers` | Check center hours, services and stamp locations. | `parkCode`, `stateCode`, `query`, `limit`, `start` | `readOnlyHint: true`, `openWorldHint: true` |
| `nps_get_visitation` | Compare visits by reporting unit, month and year. | `parkCode` (1–10), `startYear`, `endYear` | `readOnlyHint: true`, `openWorldHint: true` |

### Resources

The `national-parks-guide` skill is served as a `skill://` resource through the framework Skills extension. Park/alert/campground records remain point-in-time tool reads; a `nps://park/{parkCode}` resource would duplicate `nps_get_park` without adding a distinct use case.

### Prompts

None. The calling agent combines park data with routing or forecasts when needed.

---

## Overview

The tools cover US NPS sites including national parks, monuments, historic sites and seashores. Travelers can compare destinations and check conditions before a trip. State parks, Forest Service and BLM land fall outside this directory. Reservation sources handle vacancies and bookings.

### The parkCode spine

`parkCode` (e.g. `yose`, `grca`, `zion`) is the join key for the whole API. The workflow is **two-step and must be explicit in every relevant description**:

1. Resolve the place, coordinates or interests with `nps_find_parks` and confirm the name, state and designation.
2. Use a `parkCode` array for park detail or visitation. Alerts, campgrounds, activity discovery, events and visitor centers accept comma-separated park and state filters. Activity detail takes activity IDs alone.

Handlers trim codes, require four ASCII letters for parks and normalize them to lowercase. They uppercase state codes and accept the 50 states, DC, AS, GU, MP, PR and VI. A blank optional filter is omitted, including a whitespace-only query or date. Empty list members fail with `invalid_park_code` or `invalid_state_code`.

For list searches by park, `checkedParks` checks unaccounted codes in one batched directory lookup. A record from the queried feed also confirms a code, because alerts and activities cover a few sites the directory omits (`opot` and `inau` in alerts, `foca` in activities). When a filter or a partial page could hide that record, one unfiltered request asks the same feed about the remaining codes only. Its records never join the results. Both lookups share an eight-second deadline. Partial results identify `missingCodes` and an inconclusive lookup adds a warning. When no code resolves and the search has no records, the service raises `no_parks_found`.

---

## Requirements

- Read-only. No writes, no auth scopes (single-source public data; stdio + HTTP-none deployment).
- Startup requires `NPS_API_KEY`. Only the Data API client sends the `X-Api-Key` header to its configured base URL (`NPS_BASE_URL`, default `https://developer.nps.gov/api/v1`).
- The statistics service uses a separate fixed origin and no credentials.
- `parkCode` resolution is the spine — `nps_find_parks` first, most tools key on the resulting code.
- `nps_get_alerts` surfaces alert **category** and **recency** prominently (closures/road conditions change daily).
- Park records are large and deeply nested — **trim to trip-planning essentials**, link `url` (the park's NPS page) for the rest.
- Capped-list tools disclose truncation via **optional** enrichment fields (`truncated`/`shown`/`cap`) + a required `totalCount` — never declare the truncation fields required (the framework only populates them when the cap is hit; required-but-absent throws -32007).
- Identity: display/title is the hyphenated machine name **`national-parks-mcp-server`** everywhere (`createApp` `title`, manifest `display_name`) — never Title Case.
- Rate limits are generous (NPS documents 1,000 req/hr per key); a light per-call retry on 5xx/429 is enough — no mirror, no DataCanvas (this is discovery/detail data, not analytical row sets).

---

## Services

| Service | Wraps | Used By |
|:--------|:------|:--------|
| `nps-service.ts` and `nps-client.ts` | NPS Data API, `X-Api-Key` header | Seven directory and trip-planning tools |
| `visitation.ts` | NPS Visitor Use Statistics, keyless | `nps_get_visitation` |

`createApp().setup` calls `initNpsService(config)`. Data API handlers use `getNpsService()` to access the service or its configured client.

| Method | Endpoint | Notes |
|:-------|:---------|:------|
| `findParks(params, ctx)` | `GET /parks` | Apply local name ranking, topic, activity and distance before slicing (§7, §14) |
| `getParks(parkCodes, fields, ctx)` | `GET /parks`, optionally `GET /feespasses` | One batch per endpoint (§3) |
| `getAlerts(params, ctx)` | `GET /alerts` | `parkCode`, `stateCode`, `q`, `limit`, `start`; category filtered locally over the full matched set (see Decisions Log §4) |
| `findCampgrounds(params, ctx)` | `GET /campgrounds` | `parkCode`, `stateCode`, `q`, `limit`, `start` |
| `getThingsToDo(params, ctx)` | `GET /thingstodo` | Location lists or activity ID lookup (§8) |
| `findEvents(params, ctx)` | `GET /events` | Date bounds, type filter and page number (§6) |
| `findVisitorCenters(client, params, ctx)` | `GET /visitorcenters` | Center-specific facilities and schedules |
| `getVisitation(codes, first, last, ctx)` | `GET /Stats/v1/visitation` | National `total/{year}` selects the default year |

**Resilience and normalization**

- Both clients wrap requests and body reads with `withRetry` and use `fetchWithTimeout`. The Data API client maps authentication failures and invalid-key envelopes to `unauthorized` naming `NPS_API_KEY`. Cancellation propagates through supplemental requests.
- `plainText` decodes entities once, removes comments and preserves literal inequalities and markup-free whitespace. Block boundaries become line breaks and list items retain a leading dash. Links keep their labels and distinct HTTP(S), mail or telephone destinations, resolving relative links against `https://www.nps.gov/`. A space separates each destination from a following word, and closing punctuation stays attached. Other schemes retain the label alone.
- The shared schedule renderer prints `Every day` only for seven identical weekday values, including an all-unknown baseline. A null exception table reads `Hours unknown`. Partial schedules keep day labels and structured output keeps all weekday fields.
- The NPS envelope returns counts as **strings** (`total`, `limit`, `start` are `"470"` etc.) — the service coerces them to numbers before returning to handlers. `/events` uses a different envelope (`pagenumber`, `pagesize`, `total`, and an `errors` array — no top-level `dates`) — normalize it to the same internal shape. Each event record lists remaining dates independently of the requested window. `normalizeEvent` subtracts the published cancellations, intersects scheduled and cancelled dates with the inclusive request bounds, and keeps the series anchor dates (see Decisions Log §16).
- **Pervasive string-type fields** — the NPS API returns many numeric and boolean fields as strings: `latitude`/`longitude` (parks, campgrounds, thingstodo), site counts (`numberOfSitesReservable`, `numberOfSitesFirstComeFirstServe`, `campsites.totalSites`), and boolean-flavored fields (`isReservationRequired`, `arePetsPermitted`, `isfree`, `isallday`, `rvAllowed` in accessibility). The service layer coerces all of these: numbers via `parseFloat`/`parseInt` (empty string → `null`); booleans via `=== 'true'` or `=== '1'`. Empty-string normalization to `null` also applies to `url` in alerts and string fields in events (`feeinfo`, `regresurl`, `infourl`).
- **Field extraction quirks**: Activities in parks (`activities`, `topics`) are arrays of `{id, name}` objects — extract `.name`. The `/thingstodo` endpoint has no top-level `parkCode` — choose the requested code when it appears in `relatedParks`, otherwise the first listed code. The `/events` endpoint uses `sitecode` (not `parkCode`) for the park identifier. Alert `lastIndexedDate` format is `"YYYY-MM-DD 00:00:00.0"` — strip to `"YYYY-MM-DD"`. Campground `totalSites` is in the nested `campsites.totalSites` object, not top-level.

---

## Config

`src/config/server-config.ts` — own Zod schema, lazy-parsed via `parseEnvConfig` (maps schema paths → env var names so errors name `NPS_API_KEY`, not `apiKey`).

| Env Var | Required | Default | Description |
|:--------|:---------|:--------|:------------|
| `NPS_API_KEY` | **Yes** | — | NPS Data API key (`X-Api-Key` header). Free instant signup at nps.gov/subjects/developer/get-started.htm. Server fails to start without it. |
| `NPS_BASE_URL` | No | `https://developer.nps.gov/api/v1` | API base URL override (testing / proxy). |

```ts
// src/config/server-config.ts
import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

const ServerConfigSchema = z.object({
  apiKey: z
    .string()
    .min(1)
    .describe(
      'NPS Data API key, sent as the X-Api-Key header. Free instant signup at https://www.nps.gov/subjects/developer/get-started.htm. Required — server fails to start without it.',
    ),
  baseUrl: z
    .string()
    .default('https://developer.nps.gov/api/v1')
    .describe('NPS Data API base URL.'),
});

export type ServerConfig = z.infer<typeof ServerConfigSchema>;

let _config: ServerConfig | undefined;
export function getServerConfig(): ServerConfig {
  _config ??= parseEnvConfig(ServerConfigSchema, {
    apiKey: 'NPS_API_KEY',
    baseUrl: 'NPS_BASE_URL',
  });
  return _config;
}
```

Keep `NPS_API_KEY` aligned across `.env.example`, `server.json`, `manifest.json` and the plugin configuration files.

---

## Tools (full detail)

> Conventions for all tools: `import { tool, z } from '@cyanheads/mcp-ts-core'` and `import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors'`. Every field `.describe()`d. JSON-Schema-serializable types only (no `z.date()` — ISO dates are `z.string()`). Handlers are pure and throw; the service layer does the fetching. Result-set context (counts, applied-filter echo, empty-result notices, truncation) goes through `ctx.enrich(...)`, **not** the `output` schema. `format()` renders every `output` field (parity is lint-enforced).

### `nps_find_parks`

**Purpose:** The entry point. Resolve a place name, state, or free-text query into NPS parks, returning `parkCode` (the spine) plus a compact trip-planning summary so the agent can pick a park and chain into the detail tools. US NPS sites only.

**Endpoint** — `GET /parks` with `q`, `stateCode`, `limit` and `start`. Any query word can match. Use NPS relevance within local name tiers (§14). With coordinates, distance takes priority. Apply all filters before paging (§7).

```ts
input: z.object({
  query: z
    .string()
    .optional()
    .describe(
      'Match any query word. Exact codes and names lead unless sorting by distance.',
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
  topic: z.string().optional().describe('Case-insensitive substring of an NPS topic name.'),
  latitude: z.number().optional().describe('Center latitude in decimal degrees.'),
  longitude: z.number().optional().describe('Center longitude in decimal degrees.'),
  radiusMiles: z.number().optional().describe('Nonnegative distance from the center, default 100 miles.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10)
    .describe('Maximum parks to return (1–50). The full set is ~470 sites; narrow with query/stateCode rather than paging through everything.'),
  start: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Zero-based offset for pagination within the matched set. Use with limit to page through results.'),
}),
```

**Output** (trimmed park summary — the detail-heavy fields live in `nps_get_park`):

```ts
output: z.object({
  parks: z
    .array(
      z.object({
        parkCode: z.string().describe('Park code for subsequent requests.'),
        fullName: z.string().describe('Full official name (e.g. "Yosemite National Park").'),
        designation: z.string().describe('Site type (e.g. "National Park", "National Monument", "National Historic Site"). Empty string for sites without a designation.'),
        states: z.string().describe('Comma-separated state codes the park spans (e.g. "CA", "WY,MT,ID").'),
        description: z.string().describe('Short park description.'),
        latitude: z.number().nullable().describe('Center latitude (decimal degrees), or null if the park record has no coordinates.'),
        longitude: z.number().nullable().describe('Center longitude (decimal degrees), or null if absent. Same string→float coercion as latitude.'),
        activities: z.array(z.string()).describe('Activity names available at the park (e.g. "Hiking", "Camping"). NPS returns activities as [{id, name}] objects — the service extracts the name strings. May be empty.'),
        matchedTopics: z.array(z.string()).optional().describe('Matching labels when filtering by topic.'),
        distanceMiles: z.number().optional().describe('Straight-line miles to the park coordinates in a radius search.'),
        entranceFee: z.string().nullable().describe('Amount of the first NPS entrance fee in dollars. See nps_get_park for all categories.'),
        entranceFeeTitle: z.string().nullable().describe('Title of that same fee entry, when supplied.'),
        url: z.string().describe('Park\'s official NPS.gov page, with fuller detail than this summary.'),
      }),
    )
    .describe('Matching parks, each carrying the parkCode needed to chain into the detail tools.'),
}),
```

**Enrichment** (counts + applied-filter echo + empty-result guidance; reaches both client surfaces):

```ts
enrichment: {
  totalCount: z.number().describe('Total parks matching every filter, before start/limit were applied.'),
  truncated: z.boolean().optional().describe('True when more parks matched than this response returned; absent on a complete result.'),
  shown: z.number().optional().describe('Number of parks returned in this response (populated when the result set was capped by limit).'),
  cap: z.number().optional().describe('The limit applied to this response (populated when results were truncated).'),
  appliedFilters: z.string().describe('Normalized search filters.'),
  notice: z.string().optional().describe('Paging, scan coverage, missing coordinates and suggestions for a search with no matches.'),
},
enrichmentTrailer: {
  truncated: { label: 'Truncated' },
  shown: { label: 'Shown' },
  cap: { label: 'Limit' },
  appliedFilters: { label: 'Filters' },
},
```
- `ctx.enrich.total(totalCount)` for the required total — the trailer renders it as `**N total**` and ignores any label, so `enrichmentTrailer` declares none; `ctx.enrich.truncated({ shown, cap })` **only when** more parks matched than `start` plus the returned count. It writes `truncated: true`, `shown`, and `cap`, all declared optional, so a full result carries none of them (declaring them required would throw -32007) and a capped page carries all three on both surfaces — an undeclared key is stripped by the output parse (Decisions Log §9).
- On a filter miss, suggest available topic or activity names among sites satisfying the other filters. A radius miss can identify the nearest known alternative. Exclude and disclose otherwise matching sites without usable coordinates. Compare and sort before rounding to tenths of a mile.

**Errors:**

| reason | code | when | recovery |
|:-------|:-----|:-----|:---------|
| `invalid_state_code` | `ValidationError` | Unrecognized state or territory | Use a listed code. |
| `invalid_location` | `ValidationError` | Missing partner coordinate, invalid bounds or radius without a center | Supply latitude within ±90 and longitude within ±180 together, with a nonnegative radius. |

Empty matches are **not** an error — return `parks: []` + the notice. (Upstream key/5xx failures bubble from the service as baseline `ServiceUnavailable`.)

**Rendering** — Preserve the full activity list, first-listed fee with its title, coordinates, NPS link and any `matchedTopics` or `distanceMiles` fields. An empty response points to the notice.

---

### `nps_get_park`

**Purpose** — Compare detailed park records. Batch up to ten codes in `GET /parks` and add one `GET /feespasses` batch for resolved parks when `fees` is included (§3).

```ts
input: z.object({
  parkCode: z
    .array(z.string())
    .min(1)
    .max(10)
    .describe(
      'One to ten park codes, each four ASCII letters in any case (e.g. "YOSE", "grca"). Surrounding whitespace is ignored. Get codes from nps_find_parks.',
    ),
  fields: z
    .array(z.enum(['activities', 'topics', 'fees', 'hours', 'contacts', 'directions', 'images']))
    .optional()
    .describe(
      'Optional detail sections to include beyond the always-present core (name, designation, states, description, coordinates, weather, url). Omit for all sections. Narrow to reduce payload when you only need, say, hours and fees.',
    ),
}),
```

**Output** (one entry per matching park, with nested NPS fields flattened for trip planning):

```ts
output: z.object({
  parks: z
    .array(
      z.object({
        parkCode: z.string().describe('Lowercase park code.'),
        fullName: z.string().describe('Full official park name.'),
        designation: z.string().describe('Site type (e.g. "National Park"). Empty string if none.'),
        states: z.string().describe('Comma-separated state codes the park spans.'),
        description: z.string().describe('Full park description.'),
        latitude: z.number().nullable().describe('Center latitude (decimal degrees) or null. NPS returns as string — service coerces (empty string → null).'),
        longitude: z.number().nullable().describe('Center longitude (decimal degrees) or null. Same coercion as latitude.'),
        weatherOverview: z.string().nullable().describe('NPS free-text weather/seasonal overview for the park, or null. General seasonal guidance, not a forecast.'),
        addresses: addresses.optional().describe('All physical and mailing addresses in the directions section.'),
        directionsInfo: z.string().optional().nullable().describe('Free-text driving/access directions, or null when NPS publishes none (included unless fields excludes "directions").'),
        directionsUrl: z.string().optional().nullable().describe('NPS directions page URL, or null when NPS publishes none (included unless fields excludes "directions").'),
        url: z.string().describe('Park\'s official NPS.gov page.'),
        activities: z.array(z.string()).optional().describe('Activity names (included unless fields excludes "activities"). NPS returns [{id, name}] objects — service extracts the name strings.'),
        topics: z.array(z.string()).optional().describe('Topic names — what the park is about, e.g. "Volcanoes", "Civil War" (included unless fields excludes "topics"). Same {id, name} → name extraction as activities.'),
        ...parkFeeFields,
        entranceFees: z
          .array(z.object({
            ...feeFields,
            cost: z.string().describe('Fee amount as a dollar string (e.g. "35.00"). "0.00" means no charge for that category.'),
            title: z.string().describe('Fee title (e.g. "Entrance - Private Vehicle").'),
            description: z.string().describe('What the fee covers and for how long.'),
          }))
          .optional()
          .describe('Entrance fees by category (included unless fields excludes "fees"). Empty array means the park lists no entrance fee.'),
        entrancePasses: z
          .array(z.object({
            cost: z.string().describe('Pass cost as a dollar string.'),
            title: z.string().describe('Pass title (e.g. "Yosemite Annual Pass").'),
            description: z.string().describe('Pass coverage and validity.'),
          }))
          .optional()
          .describe('Annual/park-specific passes (included unless fields excludes "fees"). May be empty.'),
        // The shared schema includes the area's standard weekday hours and every dated exception.
        operatingHours: operatingHours.optional().describe('Included when the hours section is selected.'),
        contacts: z
          .object({
            phoneNumbers: z.array(z.object({
              phoneNumber: z.string().describe('The number.'),
              type: z.string().describe('Type (e.g. "Voice", "Fax").'),
              extension: z.string().nullable().describe('Phone extension including any leading zeroes.'),
            })).describe('Phone contacts. May be empty.'),
            emailAddresses: z.array(z.object({
              emailAddress: z.string().describe('The email address.'),
            })).describe('Email contacts. May be empty.'),
          })
          .optional()
          .describe('Park contact info (included unless fields excludes "contacts").'),
        images: z
          .array(z.object({
            url: z.string().describe('Image URL.'),
            altText: z.string().describe('Alt text / caption.'),
            title: z.string().describe('Image title.'),
          }))
          .optional()
          .describe('Representative park images (included unless fields excludes "images"). Capped at 5 by the service; imagesTruncated flags when the park has more. May be empty.'),
        imagesTruncated: z.boolean().optional().describe('True when the park has more than the 5 images returned here; the park url has the full set. Present only when the images section is included.'),
      }),
    )
    .describe('Requested parks with trip-planning detail.'),
}),
```

**Enrichment:**

```ts
enrichment: {
  requestedCount: z.number().describe('Number of park codes requested.'),
  returnedCount: z.number().describe('Number of requested parks found.'),
  missingCodes: z.array(z.string()).optional().describe('Requested park codes that matched no NPS site — likely misspelled. Populated only when some codes did not resolve.'),
  notice: z.string().optional().describe('Unresolved codes and incomplete fee details.'),
},
enrichmentTrailer: {
  requestedCount: { label: 'Requested' },
  returnedCount: { label: 'Returned' },
  // render owns the whole line, label included; the generic fallback would print the array as JSON
  missingCodes: { render: (v) => `**Unresolved codes:** ${(v as string[]).join(', ')}` },
},
```
- Compare returned `parkCode`s with the normalized request. For a partial match, `missingCodes` and the notice identify the unresolved codes in lowercase.
- Every section `fields` excludes is **absent** from the park, `directions` included — `null` on `directionsInfo`/`directionsUrl` means only "requested, and NPS publishes none". `weatherOverview` has no `fields` toggle and is always present.
- `directions` preserves every published address type, nonblank street lines in order and postal codes as text. A physical address can be headquarters. Use `directionsInfo` for the approach.
- Match `entranceFees` by park and unique raw title, cost and description on both sides before converting markup. Preserve base order and `entrancePasses` even when supplemental data is unavailable. Report incomplete matches alongside unresolved codes.
- Each match adds `season`, `exceptions` and `purchaseUrl` (first available Recreation.gov, Pay.gov or NPS link). Preserve cross-year intervals and holiday boundaries. January 1 through December 31 and New Year’s Day through New Year’s Day count as year-round.
- Keep `cashless` as text, `timedEntry` heading and description independently, and `multiSitePasses` with coverage. A false `interagencyPassAccepted` becomes null only for a fee-free park without listed fees.

**Errors:**

| reason | code | when | recovery |
|:-------|:-----|:-----|:---------|
| `invalid_park_code` | `ValidationError` | A `parkCode` element isn't four ASCII letters (checked before any upstream call; the message names only the malformed codes) | `Provide each park code as four ASCII letters in any case (e.g. "yose"). Look them up with nps_find_parks.` |
| `no_parks_found` | `NotFound` | None of the requested codes matched an NPS site | `None of the requested park codes resolved. Use nps_find_parks to look up the correct 4-letter code (e.g. "grca" for Grand Canyon).` |

Partial resolution (some codes hit, some miss) is **not** an error — return what resolved + `missingCodes`. Only a fully-empty result throws `no_parks_found`.

**Rendering** — Show every selected field, including supplemental fee and pass details, dated hours, phone extensions, addresses, and all returned park images. If `imagesTruncated` is true, the park page links to further material (§15).

---

### `nps_get_alerts`

**Purpose:** The time-sensitive headline tool. Current alerts for a park (or a whole state) — closures, hazards, caution, information — with **category and recency surfaced prominently** so "is anything closed at Glacier right now?" is answered at a glance. Returns most-recent-first.

**Endpoint:** `GET /alerts` with `parkCode`, `stateCode`, `q`, `limit`, `start`. (`category` filtered locally over the full matched set — see Decisions Log §4.)

```ts
input: z.object({
  parkCode: z
    .string()
    .optional()
    .describe('One park code or a comma-separated list (e.g. "MORA, yell"). Each code is four ASCII letters in any case. Surrounding whitespace is ignored. Get codes from nps_find_parks. Provide parkCode or stateCode; with neither, returns recent alerts service-wide.'),
  stateCode: z
    .string()
    .optional()
    .describe('Two-letter state code, or comma-separated list (e.g. "MT", "WY,MT,ID"). Returns alerts for all NPS sites in those states — use when you want a statewide "what\'s closed" sweep rather than one park.'),
  category: z
    .enum(['Danger', 'Caution', 'Information', 'Park Closure'])
    .optional()
    .describe('Filter to one alert category. "Danger" and "Park Closure" are trip-affecting. Combined with parkCode/stateCode/query and applied before start/limit, so totalCount counts every matching alert, not one page. Omit to see all categories.'),
  query: z
    .string()
    .optional()
    .describe('Free-text search within alert titles/descriptions (e.g. "road", "wildfire", "trail").'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .describe('Maximum alerts to return (1–50), most-recent first.'),
  start: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Zero-based offset. Follow the next start value in the notice when more results remain.'),
}),
```

**Output:**

```ts
output: z.object({
  alerts: z
    .array(
      z.object({
        id: z.string().describe('Alert ID.'),
        parkCode: z.string().describe('Park code the alert belongs to — useful when querying by state across multiple parks.'),
        category: z.string().describe('Alert category: "Danger", "Park Closure", "Caution", or "Information". Danger and Park Closure are trip-affecting.'),
        title: z.string().describe('Short alert headline (e.g. "Tioga Road Closed for the Season").'),
        description: z.string().describe('Full alert text — what is affected and any guidance.'),
        url: z.string().nullable().describe('Link to more detail on NPS.gov, or null. NPS returns empty string "" when absent — service normalizes to null.'),
        lastIndexedDate: z.string().nullable().describe('When NPS last updated/indexed this alert (YYYY-MM-DD), or null. The recency signal — a stale date may mean the condition has changed.'),
      }),
    )
    .describe('Current alerts, most-recent first. Empty with totalCount 0 means no active alerts match the request; empty with a non-zero totalCount means start ran past the end of the matches.'),
}),
```

**Enrichment** (category breakdown is the high-signal extra here):

```ts
enrichment: {
  missingCodes,
  totalCount: z.number().describe('Total alerts matching the filter before the limit was applied.'),
  truncated: z.boolean().optional().describe('True when more alerts matched than this response returned; absent on a complete result.'),
  shown: z.number().optional().describe('Alerts returned in this response (populated when capped by limit).'),
  cap: z.number().optional().describe('Limit applied (populated when results were truncated).'),
  categoryBreakdown: z.string().describe('Count of returned alerts per category, most severe first (e.g. "Park Closure: 3, Caution: 1, Information: 2").'),
  appliedFilters: z.string().describe('Echo of parkCode/stateCode/category/query as applied.'),
  notice: z.string().optional().describe('Guidance on the result set: park codes that did not resolve or could not be verified, whether an empty page means no active alerts match (totalCount 0) or start ran past the end of the matches, the start value for the next page when more alerts matched, and a best-effort disclosure when the category filter could not cover every alert.'),
},
enrichmentTrailer: {
  truncated: { label: 'Truncated' },
  shown: { label: 'Shown' },
  cap: { label: 'Limit' },
  categoryBreakdown: { label: 'By category' },
  appliedFilters: { label: 'Filters' },
},
```
- No local sort. `/alerts` returns records `lastIndexedDate`-descending and its pages concatenate in that order (Decisions Log §4); that upstream order is the tool's single ordering contract. The `category` filter and the local slice keep it, and `format()` renders it as-is.
- A location-wide all-clear requires a zero upstream total, no text query, no park verification warning and no combined park/state filter. A category that excludes other records gives a filtered miss. An empty page with positive total points back to `start=0`. A response without records or a valid total fails as a retryable upstream error, because a missing count cannot establish an all-clear.
- `ctx.enrich.truncated()` writes a `notice` internally (last-wins), so the handler collects every notice fragment (best-effort-scan caveat, empty-result guidance, next-page pointer) and emits exactly one — via `truncated({ guidance })` when a page follows, else `notice()`.

**Errors:**

| reason | code | when | recovery |
|:-------|:-----|:-----|:---------|
| `invalid_park_code` | `ValidationError` | A `parkCode` token isn't four ASCII letters | `Provide comma-separated park codes of four ASCII letters in any case (e.g. "glac"). Look them up with nps_find_parks.` |
| `invalid_state_code` | `ValidationError` | Unknown state or territory | Use a recognized two-letter code. |
| `no_parks_found` | `NotFound` | No code resolved and no records matched | Look up park codes again. |

**`format()`:** `## N active alerts` (or "No alerts in this response. See the notice for what this means." — `format()` receives only the domain payload, never `totalCount`, so it defers the all-clear-vs-paging-artifact call to the notice instead of guessing). Renders `alerts` in the order `/alerts` returned them (most-recent-first) — **no re-sort**, so `content[]` and `structuredContent` clients read the same order; per alert — `### [{category}] {title}` · `**Park:** {parkCode} | **Updated:** {lastIndexedDate}` · description · `[Details]({url})` when present (url is null when empty). Category and recency lead every entry, so severity stays scannable without reordering the list.

---

### `nps_find_campgrounds`

**Purpose:** Campgrounds at a park: amenities (RV access, potable water, showers, dump station), reservable vs. first-come site counts, reservation info, accessibility, and fees. Published schedules, electrical site counts, and length limits inform site selection. The reservation source supplies date-specific availability.

**Endpoint** — `GET /campgrounds` with `parkCode`, `stateCode`, `q`, `limit` and `start`. Queries match any word and use `sort=-relevanceScore`.

```ts
input: z.object({
  parkCode: z
    .string()
    .optional()
    .describe('Optional comma-separated park codes from nps_find_parks.'),
  stateCode: z
    .string()
    .optional()
    .describe('Two-letter state code, or comma-separated list. Returns campgrounds across all NPS sites in those states.'),
  query: z
    .string()
    .optional()
    .describe('Free-text search across campground names/descriptions (e.g. "river", "group", "rv").'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(15)
    .describe('Maximum campgrounds to return (1–50).'),
  start: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Zero-based pagination offset.'),
}),
```

**Output** (amenities flattened to the booleans/counts a camper actually filters on):

```ts
output: z.object({
  campgrounds: z
    .array(
      z.object({
        id: z.string().describe('Campground ID.'),
        name: z.string().describe('Campground name (e.g. "Watchman Campground").'),
        parkCode: z.string().describe('Park code the campground belongs to.'),
        description: z.string().describe('Short campground description.'),
        latitude: z.number().nullable().describe('Latitude (decimal degrees) or null. NPS returns as string — service coerces (empty string → null).'),
        longitude: z.number().nullable().describe('Longitude (decimal degrees) or null. Same coercion as latitude.'),
        totalSites: z.number().nullable().describe('Total number of campsites, or null if unspecified. Sourced from the `campsites.totalSites` nested object (NPS returns as string — service coerces to number; empty string → null). Not a top-level field.'),
        reservableSites: z.number().nullable().describe('Published reservable inventory. Check the booking source for vacancies.'),
        firstComeSites: z.number().nullable().describe('Number of first-come-first-served sites (from top-level `numberOfSitesFirstComeFirstServe`, returned as string — service coerces), or null.'),
        reservationInfo: z.string().nullable().describe('Free-text reservation guidance (how/where to book), or null.'),
        reservationUrl: z.string().nullable().describe('Booking URL (often recreation.gov), or null.'),
        fees: z.array(z.object({ cost: z.string(), title: z.string(), description: z.string() })),
        rvInfo: z.string().nullable(),
        accessRoads: z.array(z.string()).nullable(),
        fireAndStovePolicy: z.string().nullable(),
        fee: z.string().nullable().describe('Amount of the first NPS campground fee in dollars.'),
        feeTitle: z.string().nullable().describe('Title of that same fee entry, when supplied.'),
        // Same weekly hours and dated exceptions as park detail.
        operatingHours,
        electricalHookupSites: z.number().nullable(),
        rvMaxLengthFt: z.number().nullable(),
        trailerMaxLengthFt: z.number().nullable(),
        // Counts may overlap. Each count is null when unspecified.
        siteTypes: z.object({
          tentOnly: z.number().nullable(), rvOnly: z.number().nullable(), group: z.number().nullable(),
          walkBoatTo: z.number().nullable(), horse: z.number().nullable(),
        }),
        // See amenityDetails in the tool definition for the full wording alongside these flags.
        amenities: z.object({
          potableWater: z.boolean().nullable().describe('Drinking water available on site, or null when NPS published no value.'),
          showers: z.boolean().nullable().describe('Showers available, or null when NPS published no value.'),
          dumpStation: z.boolean().nullable().describe('RV dump station available, or null when NPS published no value.'),
          rvAllowed: z.boolean().nullable().describe('RVs permitted (from accessibility.rvAllowed — "1" → true, "0" → false, empty → null).'),
          trailersAllowed: z.boolean().nullable().describe('Trailer permission, independent of RV access.'),
          toilets: z.boolean().nullable().describe('Toilets of any type (flush, vault, portable, composting) available, or null when NPS published no value.'),
          trashCollection: z.boolean().nullable().describe('Trash/recycling collection on site, or null when NPS published no value.'),
        }).describe('Key amenities: true, false, or null when NPS published no value (unknown, not absent). The campground\'s NPS page has the full amenity list.'),
        accessibility: z.string().nullable().describe('Free-text accessibility summary, or null if NPS publishes none.'),
        url: z.string().nullable().describe('Campground\'s NPS.gov page with the full amenity and site detail, or null.'),
      }),
    )
    .describe('Campgrounds at the requested park(s)/state(s).'),
}),
```

**Enrichment:** `totalCount` (required), `truncated`/`shown`/`cap` (optional, on truncation, labeled `Truncated`/`Shown`/`Limit` in the trailer), `appliedFilters`, `notice` (next-page `start` when truncated; empty-result guidance: "No campgrounds found for <filters>. The park may have no NPS-managed campgrounds, or try a broader state query. Some parks list lodging/backcountry permits instead — see the park page via nps_get_park."). Same `ctx.enrich.total` + `ctx.enrich.truncated` discipline.

**Errors:**

| reason | code | when | recovery |
|:-------|:-----|:-----|:---------|
| `invalid_park_code` | `ValidationError` | A `parkCode` token isn't four ASCII letters | `Provide comma-separated park codes of four ASCII letters in any case (e.g. "zion"). Look them up with nps_find_parks.` |
| `invalid_state_code` | `ValidationError` | Unknown state or territory | Use a recognized two-letter code. |
| `no_parks_found` | `NotFound` | No code resolved and no records matched | Look up park codes again. |

**Amenity normalization** (Decisions Log §5 — a missing upstream value is `null`, never a guess). NPS amenity fields are mixed types: `potableWater`, `showers`, and `toilets` are arrays listing the amenity's type/season (`["Yes - seasonal"]`, `["Flush Toilets - year round"]`, `["Hot - Year Round"]`) or a negative (`["None"]`, `["No water"]`, `["No Toilets"]`); `dumpStation` and `trashRecyclingCollection` are single strings (`"Yes - seasonal"`, `"No"`). Each field classifies as:

- `null` — the upstream value is empty (`""`, `[]`, or only blank elements).
- negative element — a value led by the word `No` (`No`, `No water`, `No Toilets`), or `None` / `N/A` / `Not available`.
- `not potable` — an element containing `not potable` or `non-potable` is negative. NPS splits "Water, but not potable" at its comma into `["Water", " but not potable"]`, so a fragment opening with `but` also negates the element before it; a self-contained `"Water, but not potable"` negates only itself, so `["Yes - seasonal", "Water, but not potable"]` stays `true`.
- `true` when any remaining element is a real value, so a mixed `["Vault Toilets - year round", "No Toilets"]` or `["Coin-Operated - Seasonal", "None"]` stays `true`; otherwise `false`.

`amenityDetails` preserves the wording and season of each classified service. It also carries `foodStorageLockers`, `cellPhoneReception`, `campStore`, `firewoodForSale`, `laundry`, `amphitheater`, `iceForSale`, `internet` and `hostOnsite`. A true flag may mean seasonal service. Preserve explicit negatives such as “No Roads” in `accessRoads`. `fireAndStovePolicy` can describe facilities alone. Check alerts for temporary restrictions.

Read `amenities.rvAllowed` and `amenities.trailersAllowed` independently from `accessibility.rvAllowed` and `accessibility.trailerAllowed`. Keep `rvInfo` even when the notes conflict with the flags. Zero or missing length limits remain null. Only explicit false supports “Not allowed”.

**Rendering** — Keep site counts, seasonal details, schedules, access notes, reservations, accessibility and coordinates. Show every entry in `fees` in order, including repeated prices and categories with missing amounts. `fee` and `feeTitle` summarize the first entry. An empty list leaves the price unknown. Park entrance seasons do not apply to campsite fees.

---

### `nps_get_activities`

**Purpose:** Curated things to do and points of interest at a park — title, description, duration, accessibility, location, and fee/pet/reservation flags — answering "what should I do at Acadia?" Backed by `/thingstodo` (NPS's editorially-curated activity list, distinct from the park's raw activity tags).

**Endpoint** — `GET /thingstodo` has two modes (§8). [Tool definition](../src/mcp-server/tools/definitions/nps-get-activities.tool.ts)

- Discovery requires at least one location. Match any requested park and any requested state when both lists are present. `query` can match any word and uses `sort=-relevanceScore`. The combined result uses `start` (default 0) and `limit` (1–50, default 15).
- Detail accepts `id` alone, an array of 1–10 UUIDs from discovery. Trim, uppercase and deduplicate IDs, then fetch a batch. NPS can silently omit a valid trailing ID. Recheck omitted IDs individually before reporting `missingIds`. Return only requested records in request order. Failure to confirm an ID propagates as a service failure.

**Output:**

```ts
output: z.object({
  activities: z
    .array(
      z.object({
        id: z.string().describe('Activity ID.'),
        title: z.string().describe('Activity title (e.g. "Watch the Sunrise from Cadillac Mountain").'),
        parkCode: z.string().nullable().describe('First requested park in NPS related-park order, otherwise the first related park or null.'),
        shortDescription: z.string().describe('Concise description of the activity.'),
        location: z.string().nullable().describe('Where in the park this happens (free text), or null/empty.'),
        latitude: z.number().nullable().describe('Activity latitude (decimal degrees) or null. NPS returns as string — service coerces (empty string → null).'),
        longitude: z.number().nullable().describe('Activity longitude (decimal degrees) or null. Same coercion as latitude.'),
        duration: z.string().nullable().describe('Published time commitment.'),
        durationDescription: z.string().nullable(),
        seasonDescription: z.string().nullable(),
        timeOfDay: z.array(z.string()),
        longDescription: z.string().nullable().optional(),
        activityDescription: z.string().nullable().optional(),
        locationDescription: z.string().nullable().optional(),
        timeOfDayDescription: z.string().nullable().optional(),
        ageDescription: z.string().nullable().optional(),
        reservationRequired: z.boolean().describe('Whether a reservation is required. NPS returns `isReservationRequired` as the string "true"/"false" — service coerces to boolean.'),
        feesApply: z.boolean().nullable().describe('Explicit activity fee flag, independent of fee text.'),
        feeDescription: z.string().nullable().describe('Published fee guidance, which may describe park entrance charges.'),
        petsPermitted: z.boolean().describe('Whether pets are permitted. NPS returns `arePetsPermitted` as the string "true"/"false" — service coerces to boolean.'),
        petsDescription: z.string().nullable().describe('Published pet conditions and restrictions.'),
        reservationDescription: z.string().nullable().describe('Published reservation or permit instructions.'),
        accessibility: z.string().nullable().describe('Accessibility information (`accessibilityInformation` field, free text), or null/empty.'),
        season: z.array(z.string()).describe('Seasons when the activity is available (e.g. ["Summer", "Fall"]). May be empty.'),
        url: z.string().nullable().describe('Activity\'s NPS.gov page, or null/empty — service normalizes empty string to null.'),
      }),
    )
    .describe('Curated activities matching discovery filters or IDs.'),
}),
```

**Enrichment and errors** — Discovery returns paging context and unresolved park notices. Missing location raises `missing_filter`. A malformed location or unresolved park follows the shared code rules. An empty curated list can still leave activity tags available through `nps_get_park`.

An invalid ID list raises `invalid_activity_id`, and combining IDs with discovery filters or paging raises `mixed_activity_filters`. A complete miss raises `no_activities_found`. Partial matches include `missingIds` and a notice.

**Rendering** — Show the season and timing notes, accessibility, pet and reservation guidance, and the fee flag alongside the description. A true flag without text leaves the amount unknown. A false flag does not waive entrance fees. Only ID lookups include the five optional description fields.

---

### `nps_find_events`

**Purpose:** Scheduled events at a park within a date range — ranger programs, festivals, tours, interpretive events — answering "what's happening at Yellowstone this weekend?" with title, dates/times, location, category, fee, and registration links.

**Endpoint** — `GET /events` uses a distinct envelope (§6). Combining park and state lists matches either location. Omit the state to restrict results to the selected parks.

```ts
input: z.object({
  eventType: z.string().optional().describe('Any of the comma-separated NPS calendar types.'),
  maxDates: z.number().int().positive().default(60).describe('Scheduled dates per event.'),
  parkCode: z
    .string()
    .optional()
    .describe('Optional park code or comma-separated list from nps_find_parks.'),
  stateCode: z
    .string()
    .optional()
    .describe('Two-letter state code, or comma-separated list. Returns events across NPS sites in those states.'),
  dateStart: z
    .string()
    .optional()
    .describe('Start of the date window (YYYY-MM-DD). Combine with dateEnd to bound the search (e.g. a weekend). Omit for upcoming events from today.'),
  dateEnd: z
    .string()
    .optional()
    .describe('End of the date window (YYYY-MM-DD). Use with dateStart.'),
  query: z
    .string()
    .optional()
    .describe('Free-text search across event titles/descriptions (e.g. "ranger", "astronomy", "guided").'),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(15)
    .describe('Maximum events to return per page (1–50). The events endpoint paginates by page number, not offset.'),
  pageNumber: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe('1-based page number (events uses pageNumber/pageSize, not start/limit). Increment to page through results.'),
}),
```

**Output:**

```ts
output: z.object({
  events: z
    .array(
      z.object({
        id: z.string().describe('Event ID (from the `id` field, which is a UUID-like string; also available as `eventid`).'),
        title: z.string().describe('Event title.'),
        parkCode: z.string().nullable().describe('Park code the event belongs to. Sourced from the `sitecode` field — NPS event records do NOT have a `parkCode` field; `sitecode` carries the 4-letter park code. Null if absent.'),
        description: z.string().describe('Event description as plain text.'),
        location: z.string().nullable().describe('Event location within the park (free text), or null/empty — service normalizes empty to null.'),
        dateStart: z.string().nullable().describe('Event start date (YYYY-MM-DD, from `datestart`), or null. For a recurring event this is the series anchor, which can predate the requested window — use occurrenceDates.'),
        dateEnd: z.string().nullable().describe('Event end date (YYYY-MM-DD, from `dateend`), or null. For a recurring event this is the anchor, not the last occurrence.'),
        occurrenceDates: z.array(z.string()).describe('Earliest uncancelled dates in the window. NPS may omit historical dates.'),
        occurrenceCount: z.number().describe('Listed dates after removing cancellations and applying bounds, before maxDates.'),
        nextOccurrenceDate: z.string().optional().describe('First omitted date when shortened.'),
        seriesEndDate: z.string().nullable().describe('Published recurrence end, independent of the anchor dates.'),
        cancelledDates: z.array(z.string()).describe('Published cancellation dates (YYYY-MM-DD) within any requested date bounds. With neither bound, includes all listed cancellations, including past dates.'),
        isRecurring: z.boolean().describe('True when NPS marks this as a recurring series. The series anchor remains in dateStart/dateEnd even when occurrenceDates is empty.'),
        times: z.array(z.object({
          timeStart: z.string().describe('Start time (e.g. "02:00 PM").'),
          timeEnd: z.string().describe('End time (e.g. "02:30 PM").'),
        })).describe('Slots may use Sunrise or Sunset in place of missing clock times when flagged.'),
        timeInfo: z.string().nullable(),
        types: z.array(z.string()),
        contact: z.object({ name: z.string().nullable(), phone: z.string().nullable(), email: z.string().nullable() }).nullable(),
        category: z.string().nullable().describe('Event category (e.g. "Regular Event", "Ranger Programs"), or null. Sourced from the `category` field (not `categoryid`).'),
        isFree: z.boolean().describe('Whether the event is free. NPS returns `isfree` as the string "true"/"false" — service coerces to boolean.'),
        feeInfo: z.string().nullable().describe('Fee details when not free (`feeinfo`, free text), or null/empty — service normalizes empty to null.'),
        registrationRequired: z.boolean().nullable().describe('Whether registration is required, or null if unspecified.'),
        registrationInfo: z.string().nullable().describe('Registration details, including onsite arrangements when there is no URL.'),
        registrationUrl: z.string().nullable().describe('Registration/reservation URL (`regresurl`), or null/empty — service normalizes empty to null.'),
        infoUrl: z.string().nullable().describe('More-info URL (`infourl`), or null/empty — service normalizes empty to null.'),
      }),
    )
    .describe('Events matching the park/state and date window.'),
}),
```

**Enrichment:** `totalCount` (required — from the envelope `total`), `truncated`/`shown`/`cap` (optional, set while more matching events follow this page, labeled `Truncated`/`Shown`/`Page Size` in the trailer), `appliedFilters` (incl. the date window echo), `notice` (next `pageNumber` when truncated; empty-result: "No events found for <filters, incl. the date window>. Widen the date range, drop the query filter, or check the park calendar via the park page. Many parks list few or no events."). The events envelope can carry an `errors[]` array even on 200 — if non-empty, fold a warning into the notice rather than throwing ("NPS reported: <errors>.", after "Events returned, but NPS reported errors for this request." when events came back).

**Errors:**

| reason | code | when | recovery |
|:-------|:-----|:-----|:---------|
| `invalid_date` | `ValidationError` | `dateStart`/`dateEnd` not `YYYY-MM-DD`, not a real calendar date (e.g. `2026-02-31`), or `dateEnd` < `dateStart`. Checked in that order, before any upstream call; an empty string counts as omitted | `Provide dates as real YYYY-MM-DD calendar dates with dateEnd on or after dateStart (e.g. dateStart "2026-07-04", dateEnd "2026-07-06").` |
| `invalid_park_code` | `ValidationError` | A `parkCode` token isn't four ASCII letters | `Provide comma-separated park codes of four ASCII letters in any case (e.g. "yell"). Look them up with nps_find_parks.` |
| `invalid_state_code` | `ValidationError` | Unknown state or territory | Use a recognized two-letter code. |
| `invalid_event_type` | `ValidationError` | Empty or unknown type token | Choose from the 19 NPS calendar types, including `Management/Planning`. Case and either apostrophe in `Children’s Program` are accepted. |
| `no_parks_found` | `NotFound` | No code resolved and no records matched | Look up park codes again. |

**Rendering** — Keep all published `types` separate from `category`. Preserve partial contacts and registration instructions without a booking link. Use sunrise and sunset flags only for missing endpoints. An unflagged missing time stays unknown.

Event paging and date limits are independent. When `nextOccurrenceDate` is present, use it as `dateStart` and recheck the event ID, since pages can shift. Alternatively raise `maxDates` to `occurrenceCount`. Keep cancellations independent of this limit. Either past bound triggers a warning about historical coverage. With only a past `dateEnd`, NPS can return events outside the intended period.

---

### `nps_find_visitor_centers`

[Tool definition](../src/mcp-server/tools/definitions/nps-find-visitor-centers.tool.ts) · `GET /visitorcenters`

Browse without filters or use park and state lists plus optional `query`. Request relevance ordering for text searches before applying offset paging (`start` 0, `limit` 1–50, default 15). Use shared park validation, missing-code notices, total counts and next offsets.

Each `visitorCenters` record carries identification, coordinates, description, amenities, directions, phone numbers with extensions, the center page and its own schedules and dated exceptions. Keep physical addresses only. State searches can include centers across state lines. An empty address or schedule list means unknown. Map `isPassportStampLocation` from `"1"`, `"0"` or unknown and retain `passportStampLocationDescription` even for a negative flag. A separate tool supports name searches without loading every building on each park detail call.

---

### `nps_get_visitation`

[Tool definition](../src/mcp-server/tools/definitions/nps-get-visitation.tool.ts) · `GET /Stats/v1/visitation`

Supply 1–10 park codes and optionally an inclusive year range. Monthly counts start in 1979, so the schema sets that floor. Either bound alone selects one year. A reversed range or one ending after the current year raises `invalid_year_range`. If neither bound is supplied, use the latest published national year so missing park records cannot silently shift the comparison.

Map `seki` to both `SEQU` and `KICA`. Group by `unitCode` and year, keeping the associated `parkCodes`. `yearsReturned` lists years with records for at least one unit. `gaps` lists missing years per unit, including when `reports` is empty. Missing months and null counts remain unknown. Compute `annualRecreationVisits` and `annualNonRecreationVisits` separately only with all twelve counts in that category. Visits may include the same person repeatedly.

---

## Workflow Analysis

Resolve the destination first. Choose follow-up calls according to the visitor’s question.

| Step | Tool | Produces | Feeds |
|:-----|:-----|:---------|:------|
| 1 | `nps_find_parks` | `parkCode`, coordinates | park-specific tools and external forecasts |
| 2a | `nps_get_park` | full detail, fees, hours | the human's plan |
| 2b | `nps_get_alerts` | closures/hazards | go/no-go decision |
| 2c | `nps_find_campgrounds` | where to stay | booking (recreation.gov) |
| 2d | `nps_get_activities` | what to do | itinerary |
| 2e | `nps_find_events` | scheduled events | itinerary timing |
| 2f | `nps_find_visitor_centers` | building schedules and addresses | arrival and stamp planning |
| 2g | `nps_get_visitation` | monthly visit counts | historical comparisons |
| 3 | `nps_get_activities` by `id` | full activity descriptions | access, timing and age considerations |

The published `national-parks-guide` covers identity, access, reservations and event dates. Use mapping and weather sources for driving routes and forecasts.

---

## Known Limitations

- **Park codes are opaque.** Resolve names before filtering by park. Statistics reporting gaps alone cannot distinguish an unknown code from a year without records.
- **Coverage is US NPS sites only** — not state parks, not Forest Service / BLM. Stated in descriptions and empty-result notices so agents don't treat an empty result as "no parks near here" for non-NPS land.
- **Event feed is sparse and inconsistent.** Many parks list few or no events; the `/events` envelope and field names differ from the rest of the API. Notices set the expectation.
- **Records are large and free-text-heavy.** Hours, fees, amenities, and accessibility are human-authored strings, not structured enums. The server normalizes the high-value bits (amenity booleans, fee dollar-strings, reservable counts) and links the NPS page for the rest, rather than dumping raw nested objects.
- **No coordinates on some records.** Lat/lon is nullable throughout — the server never fabricates a center point; downstream weather lookups must handle a null gracefully.
- **Local filters need the full selection.** A park query, activity, topic, radius or alert category can require a scan of up to 1,000 records. A shortfall triggers a notice. Use `stateCode` or a narrower query to reduce the selection (§7).
- **Ranking cannot disambiguate names.** Both Glacier and Glacier Bay start with “glacier”. Confirm the state and designation. Radius searches use park coordinates, which can be far from entrances (§14).
- **`nps_get_park` returns at most 5 images per park, and says when there are more.** The service caps the image list at `MAX_IMAGES_PER_PARK = 5` (park records are large); when the upstream list is longer, `imagesTruncated: true` discloses it and the park `url` is the path to the rest. Both client surfaces render every *returned* image, so the text and structured channels never disagree on what was returned (see Decisions Log §15). Raising the cap itself is a separate question, deliberately unchanged.

---

## API Reference

| Aspect | Detail |
|:-------|:-------|
| **Base URL** | `https://developer.nps.gov/api/v1` |
| **Auth** | `X-Api-Key` header. Free instant signup. Missing key → 403 `API_KEY_MISSING`; bad key → 403 `API_KEY_INVALID`. |
| **Rate limits** | 1,000 requests/hour per key (NPS documented). Light retry on 429/5xx suffices. |
| **Envelope (most endpoints)** | `{ total, limit, start, data: [...] }` — **`total`/`limit`/`start` are strings**; coerce to numbers in the service. |
| **Envelope (`/events`)** | `{ total, errors: [...], data: [...], pagenumber, pagesize }`. Each event lists its own dates, possibly without historical occurrences. |
| **Lists** | Send literal commas between codes, activity IDs and event types. The API can drop values after an encoded comma. |
| **Statistics** | `https://irmaservices.nps.gov/Stats/v1` returns arrays of monthly records. |
| **Pagination** | `start` (0-based offset) + `limit` on most endpoints; `/events` uses `pageNumber` (1-based) + `pageSize`. |
| **Scan limits** | On 2026-07-15, `/parks?limit=1000` and `/alerts?limit=1000` each returned the full selection. Compare every scan with the upstream total to detect a shortfall. |
| **Unsupported params** | Unsupported **filters are silently ignored** — `/parks?activity=…` and `/alerts?category=…` return results identical to the call without them. An unsupported filter cannot be detected from the response; it must be applied locally (Decisions Log §7). Not every param is ignored: `/alerts?sort=…` returns HTTP 400 for any value. |
| **Error shape** | `{ "error": { "code": "...", "message": "..." } }` on 403; `400` on malformed params. |
| **Sort** | Send `sort=-relevanceScore` with a query on `/parks`, `/campgrounds`, `/thingstodo` and `/visitorcenters`. Leave event order intact. `/alerts` rejects `sort` and returns records by descending `lastIndexedDate` (§4). |

---

## Implementation Order

1. Keep configuration and client credentials separate from keyless statistics.
2. Normalize API responses in `src/services/nps/` and cover sparse payloads with service tests.
3. Register the read-only definitions in `src/index.ts`. Exercise the handler with `createMockContext`, including partial results, missing codes and empty pages. Compare structured output with the Markdown rendering.

---

## Decisions Log

1. **Eight tools organized by trip-planning question.** Separate discovery, park detail, alerts, camping, activities, events, visitor centers and visitation so each operation exposes only its own inputs.

2. **Resolve park names before code-based calls.** Directory codes are opaque. When a feed cannot establish a code, check it against the directory before interpreting an empty result.

3. **Batch up to ten parks.** Large park records justify a bounded batch. Fetch supplemental fees for the resolved parks only when requested. This keeps an hours-only call to one directory request.

4. **Keep one alert order.** Surface category and recency per record and count returned categories in `categoryBreakdown`. Preserve the order of `/alerts` on both surfaces. Apply category locally and interpret empty pages in the notice, which can distinguish unresolved codes, filters and paging.

   **Revised 2026-07-15 (reverses the original "`format()` orders Danger/Park Closure first").** `format()` re-sorted by category while the handler sorted by recency, so `content[]` clients (Claude Desktop) and `structuredContent` clients (Claude Code) received the same alerts in *different orders* — and the category order contradicted the tool description, the `alerts` output description, and the `limit` description, which all promise most-recent-first. One public ordering contract wins: recency, rendered as-is by `format()`. Category stays prominent per row via the `### [{category}] {title}` heading, so severity is still scannable without reordering. `breakdown()` keeps its own `CATEGORY_ORDER` severity sort — that's the summary *string*, a distinct field, and is intentionally severity-ordered.

   **Recency comes from upstream (2026-09-23).** `/alerts` already returns records `lastIndexedDate`-descending, and its pages concatenate in that order: measured across the unfiltered set (626 alerts), seven state filters, a six-park list, and four `q` searches with zero out-of-order pairs, and `start` pages rejoining id-for-id into the single `limit=1000` order, ties included. A `sort` param is rejected with HTTP 400. The per-page handler sort this replaced was dead — it returned every page unchanged — and could never have repaired cross-page order anyway. Pulling the full matched set on every unfiltered call to sort it locally was rejected on cost (~28× the bytes of a 20-alert page service-wide, re-paid per page, and a best-effort cap past 1,000 alerts) for a defect that does not occur. The unfiltered path keeps passing `start`/`limit` straight upstream. Nothing documents the order as a contract, so it rests on this observation.

5. **Keep the source wording behind normalized values.** A boolean can indicate a seasonal facility. Render its qualifications alongside the flag and preserve unknowns. Use the NPS page for further details.

6. **`nps_find_events` is modeled as its own shape.** `/events` uses a different envelope (`pagenumber`/`pagesize`/`total`/`errors[]` — no top-level `dates`), `pageNumber`/`pageSize` pagination (not `start`/`limit`), and lowercased record fields (`datestart`, `dateend`, `isfree`, `isallday`, `regresurl`, `feeinfo`, `infourl`, `sitecode` for park). Critically: NPS events have NO `parkCode` field — the park identifier is in `sitecode`. Boolean fields (`isfree`, `isallday`) are strings "true"/"false". The tool exposes `pageNumber`/`pageSize` honestly rather than faking `start`/`limit` parity, and the service normalizes the record to camelCase output. A non-empty envelope `errors[]` on a 200 folds into the notice, not a throw.

7. **Apply local filters before slicing.** The Data API silently ignores unsupported filters such as `/parks?activity=Stargazing` and `/alerts?category=Danger`. Park activity, topic and radius filters and alert category selection run over the records matched by the other upstream filters from offset zero. `LOCAL_PROCESSING_FETCH_LIMIT` and `CATEGORY_FILTER_FETCH_LIMIT` bound the scans.

   A page-scoped activity filter once returned no matches for `{stateCode: "CA", activity: "Stargazing", limit: 1}` even though ten sites matched. Never advance the upstream offset while filtering locally. If the scan falls short of the upstream total, disclose partial coverage.

8. **Use literal comma lists for activity discovery.** Despite single-string parameter types, `/thingstodo` accepts multiple park and state codes. Shared activities use the first requested code in `relatedParks` order. Without a match, use the first related park or null. ID lookup has no location context, so its attribution can differ.

9. **Paged results require `totalCount` and optional truncation fields.** Declare `truncated`, `shown` and `cap` in enrichment so the output parse retains them. `ctx.enrich.truncated` sets all three while another page remains. Requiring them would fail validation on complete responses.

   **Extended 2026-07-15 — the "more pages exist" test is start-aware, and an empty page is not an empty result.** Truncation fires on `start + shown < total`, not `total > shown`: the latter misfires on the last page (start=50, 8 returned, total=58 is complete, not truncated) and would advertise a next page that doesn't exist. Every list tool's truncation `guidance` names the concrete next retrieval action (`start=<n>`, or `pageNumber=<n>` for `/events`), since a disclosure the agent can't act on is only half a disclosure. Correspondingly, an empty page with a **non-zero** `totalCount` is a paging artifact, not an absence — each tool's empty-result notice branches on `total > 0` and says so. Collapsing the two lets `nps_get_alerts` answer "nothing closed or hazardous" while `totalCount` reports active closures — the same false-empty reassurance the §7 revision removed, reached by over-paging instead of page-scoped filtering.

   **Leave conclusions to the notice.** `format()` receives only the domain payload. It cannot distinguish a page beyond the matches from an empty selection. An empty response must avoid implying an all-clear.

10. **No auth scopes, domain resources, prompts, DataCanvas or mirror.** These read-only tools return public records and bounded comparisons. The guide is a skill resource. Park records remain tool reads.

11. **`openWorldHint: true` on all tools.** Every tool hits a live external API whose results change (alerts daily, events seasonally) — the world is open. All are `readOnlyHint: true` (no writes). No `destructiveHint`/`idempotentHint` relevant.

12. **Identity pinned to the hyphenated machine name.** `createApp` `title` and manifest `display_name` are `national-parks-mcp-server`, never "National Parks MCP Server" — agents and humans both see the machine name (Title Case display names are a known agent prior to strike).

13. **Check field shapes against live responses.** Published schemas alone cannot establish which fields are missing, blank or encoded as strings. Retain sparse examples in tests.

14. **Rank the complete selection before paging.** NPS can match any word. Request relevance ordering so a multi-word query such as “mt rainier” can surface the intended park without a literal phrase match. Preserve NPS relevance within each tier of exact code, exact full name, name prefix, name substring and other matches. This keeps exact matches ahead of incidental mentions even at a small limit. Radius searches sort by unrounded distance first.

15. **`format()` and `structuredContent` must agree on what data exists — no silent head-caps.** Two tools diverged the surfaces. `nps_find_parks.formatActivities()` rendered `activities.slice(0, 8)` + "+ N more" in text while `structuredContent.parks[].activities` carried the full array (measured 2026-07-16: `yell` returns 53 activities, of which text showed 8) — `content[]`-only clients (Claude Desktop) silently saw fewer than `structuredContent` clients (Claude Code). Fix: render the complete list in both channels. `nps_get_park.format()` rendered only `images[0]` while `structuredContent` carried up to 5, and the service caps the upstream list at `MAX_IMAGES_PER_PARK = 5` with no disclosure (measured: `yose` 12 images upstream, `acad` 12, `yell` 11 — all silently trimmed to 5, then to 1 in text). Fix: (a) render every returned image in `content[]`, and (b) add a per-park `imagesTruncated` boolean, set by `normalizeParkDetail()` when the upstream count exceeds the cap — the park `url` is already the "see the rest" path, so a boolean is the whole honest contract (no image-pagination or selector surface warranted). Raising the 5-cap itself is a separate, deliberately-unchanged question; this decision is about parity and disclosure. Additive output field, backward-compatible — patch-level.

16. **Separate series dates, scheduled occurrences, and cancellations (#2, #31).** NPS uses the date window to select event records. Each record can still list dates outside that window and include the same date in both `dates` and `cancelleddatelist`. Convert the cancellation list to ISO dates, subtract it from `dates`, then apply the caller’s inclusive bounds to each list. Keep a cancellation-only event and its original series anchors so a visitor can tell what happened on the requested date.

17. **Check codes and dates in handlers (#3, #8, #12).** A schema pattern mismatch produces `invalid_arguments` (-32602) before the handler can give domain recovery. Trim inputs first and use the declared `invalid_park_code`, `invalid_state_code` and `invalid_date` reasons. Validate event dates for ISO shape, calendar validity and order. Keep array size constraints for park detail and visitation in their schemas. Blank optional locations on activity discovery still require another location or the call fails with `missing_filter`.

18. **Catalog prose states the caller-facing contract; mechanics stay in source and this doc (#17).** Tool descriptions, `.describe()` strings, and error `when` text all reach `tools/list`, so they say what a caller can request, what a result means, and any material caveat (exact matches lead, filters apply before paging, totals cover the matched set, `null` means NPS published nothing) — never how the server produces it (local filtering, upstream quirks, HTML stripping) or coaching aimed at the model. That rationale lives in JSDoc, code comments, and this Decisions Log, and the weather-server pointer lives once, in the server `instructions`. `tests/tools/tool-contract.test.ts` fails when an advertised string carries the mechanics phrasing this rule removed. Runtime text the caller reads — notices and `format()` lines — follows the same rule ("NPS reported: …", not "Upstream reported: …").

---

## Review pass

**Date:** 2026-06-13 · **Reviewer:** Independent cold-read against live NPS API

### Changes made

All changes were verified against live API responses (a valid key confirmed working; probed `/parks`, `/alerts`, `/campgrounds`, `/thingstodo`, `/events`).

#### Blocker cleared

1. **Removed invalid-key blocker notice** — key is now provisioned and working; replaced with a note that field shapes are verified live.
2. **Decision #13 updated** — blocker resolved, build can proceed.

#### Type bugs (would cause runtime crashes or wrong output)

3. **Coordinates arrive as strings.** Preserve a real zero and return null for missing or nonnumeric values.
4. **`totalSites` is in `campsites.totalSites` nested object, not top-level** — design referenced it as top-level. Corrected with explicit extraction path. `campsites.totalSites` is also a string and needs `parseInt` coercion.
5. **`numberOfSitesReservable`/`numberOfSitesFirstComeFirstServe` are strings** — added coercion notes.
6. **Activities and topics in parks are `{id, name}` objects**, not name strings — added note that service extracts `.name`.
7. **Activity attribution comes from `relatedParks`.** Use the first matching requested park in NPS order, otherwise the first listed park or null.
8. **`isReservationRequired` and `arePetsPermitted` are strings `"true"`/`"false"`**, not booleans — added coercion notes.
9. **`isfree` and `isallday` in `/events` are strings**, not booleans — added coercion notes.
10. **Events `parkCode` field does not exist** — the identifier is `sitecode`. Output field description updated.
11. **`duration` vs `durationDescription`**: `durationDescription` is frequently empty; `duration` carries the actual time commitment (e.g. `"1-3 Hours"`). Design used the wrong field name. Fixed.
12. **Campground `accessibility` is a dict object**, not a string — service must extract `accessibility.adaInfo` as the free-text summary. Schema description corrected.
13. **RV access, electrical hookups, and equipment size have separate sources.** `accessibility.rvAllowed` records permission. `campsites.electricalHookups` counts sites with electrical hookups, including an explicit zero. The RV and trailer limits come from `accessibility`; NPS can publish zero even where RVs are allowed, so expose a positive limit in feet or null.

#### Data shape bugs (would produce wrong or empty output)

14. **`amenities.potableWater`, `showers`, `toilets` are arrays**, not simple strings (e.g. `["Flush Toilets - year round"]`, `["No Toilets"]`) — normalization classifies every element rather than comparing one string, and an empty value is `null`. The rule is under `nps_find_campgrounds` → Amenity normalization.
15. **Alert `url` is empty string `""` when absent**, not `null` — service must normalize to `null`. Updated description.
16. **Alert `lastIndexedDate` format is `"YYYY-MM-DD 00:00:00.0"`**, not ISO 8601 — corrected description; service should strip to `"YYYY-MM-DD"`.
17. **Alert category enum was wrong** — `"Closure"` does not exist in live data; actual categories are `Danger`, `Caution`, `Information`, `Park Closure`. Removed `"Closure"` from the input enum and output description. Updated all references (decision #4, format note).
18. **Event dates belong to each record.** The remaining dates can extend beyond the requested window and omit past occurrences.
19. **Events `feeinfo`, `regresurl`, `infourl` are empty strings when absent** — service must normalize to null. Noted in output descriptions.

#### Zod schema gaps

20. **`standardHours` day fields lacked `.describe()`** — the linter enforces `.describe()` on all fields; added per-day descriptions.

#### Service layer

21. **Shared conversions** keep numeric, boolean and blank-string handling consistent across records.

### What was NOT changed

- Auth mechanism — `X-Api-Key` header confirmed correct
- Pagination design — `start`/`limit` on most endpoints, `pageNumber`/`pageSize` on events, confirmed in live responses
- NPS publishes `parkCode` as four lowercase ASCII letters.
- Required/optional decisions on truncation fields — `shown`/`cap` remain `.optional()` per the -32007 avoidance rule; `totalCount` stays required
- Rate limit estimate (1,000/hr), retry strategy, and resilience design — unchanged
- Identity (`national-parks-mcp-server`, never Title Case) — unchanged
- No domain resources/prompts/DataCanvas; the published guide uses the framework Skills extension
