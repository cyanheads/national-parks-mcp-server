<div align="center">
  <h1>@cyanheads/national-parks-mcp-server</h1>
  <p><b>Plan US National Park Service trips. Find parks and visitor centers, check fees, alerts and campgrounds, explore activities and events, and compare monthly visits. STDIO or Streamable HTTP.</b>
  <div>8 Tools • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.3.3-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/national-parks-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/national-parks-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/national-parks-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0%2B-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/national-parks-mcp-server/releases/latest/download/national-parks-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22national-parks-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fnational-parks-mcp-server%22%5D%2C%22env%22%3A%7B%22NPS_API_KEY%22%3A%22your-api-key%22%7D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://national-parks.caseyjhand.com/mcp](https://national-parks.caseyjhand.com/mcp)

</div>

---

## Overview

Find nearby National Park Service sites, choose a time to visit and check what’s open. Coverage includes US national parks, monuments, historic sites and seashores. State parks, Forest Service and BLM land are outside the NPS directory.

### Tools

| Tool | Description |
|:---|:---|
| `nps_find_parks` | Resolve a place, state or coordinate pair to parks and their `parkCode` values. |
| `nps_get_park` | Compare park hours, entrance fees, passes, directions and contacts. |
| `nps_get_alerts` | Check current closures, hazards and advisories. |
| `nps_find_campgrounds` | Compare campsites, seasonal amenities, equipment limits and fees. |
| `nps_get_activities` | Browse curated things to do and retrieve full descriptions by ID. |
| `nps_find_events` | Find scheduled programs, cancellations and registration details. |
| `nps_find_visitor_centers` | Check a center’s hours, services, directions and passport stamps. |
| `nps_get_visitation` | Compare monthly visits and annual totals by reporting unit. |

## Capability reference

Start with `nps_find_parks` for the four-letter `parkCode`. Park detail and visitation take arrays. Search filters take comma-separated codes, such as `"yell, grte"` or `"WY, MT"` for `stateCode`. Codes ignore case and surrounding spaces. Blank optional codes, queries and event dates are omitted. Empty list entries and unknown state codes are invalid.

Check `missingCodes` and notices before relying on results for a park. Park detail and searches by park code can return `no_parks_found` when no code resolves. Visitation reports gaps separately.

Offset searches take `start` (zero-based) and `limit` (1–50). Free-text searches for parks, campgrounds and activities can match any query word and use NPS relevance.

### `nps_find_parks` <sub>tool</sub>

- Combine `query` and `stateCode` with case-insensitive `activity` and `topic` substrings. Exact codes and names lead text searches, with NPS relevance within each tier. The default `limit` is 10.
- Supply `latitude` and `longitude` together for nearest-first results within `radiusMiles` (default 100). `distanceMiles` measures straight-line distance to published park coordinates. Sites without usable coordinates are excluded.
- Results include designation, states, description, coordinates, activities, `matchedTopics` for topic searches, the NPS page and the first entrance fee with its title.

---

### `nps_get_park` <sub>tool</sub>

- Supply 1–10 codes in `parkCode`. Omit `fields` for all sections (`activities`, `topics`, `fees`, `hours`, `contacts`, `directions`, `images`) or pass `[]` for name, designation, states, description, coordinates, weather overview, park code and NPS page.
- `fees` includes entrance categories and passes, plus seasons, exceptions, purchase links, interagency and multi-site pass coverage, payment policies and timed entry where available. Check notices for incomplete fee details.
- Hours include dated exceptions by area. Contacts include phone extensions, directions include physical and mailing addresses, and images are limited to five per park (`imagesTruncated` flags more).

---

### `nps_get_alerts` <sub>tool</sub>

- Filter by `parkCode`, `stateCode`, `query` and `category` (`Danger`, `Caution`, `Information`, `Park Closure`). The default `limit` is 20.
- Alerts appear most recent first with `lastIndexedDate` and a `categoryBreakdown` for this page. Read the notice before interpreting an empty page. A filtered miss or unresolved location cannot establish an all-clear.

---

### `nps_find_campgrounds` <sub>tool</sub>

- Search by `parkCode`, `stateCode` or `query` (default `limit` 15). Check hours, dated exceptions, `amenityDetails`, access roads and fire guidance for seasonal restrictions.
- Compare reservable and first-come counts, site types, electrical hookups, RV and trailer permissions, length limits and `rvInfo`. Check vacancies at the reservation source.
- `fees` lists every published category in order. `fee` and `feeTitle` describe only the first entry.

---

### `nps_get_activities` <sub>tool</sub>

- Discovery requires `parkCode` or `stateCode` and accepts `query` (default `limit` 15). Supplying both location filters requires a match in each list.
- For full descriptions and access notes, pass only `id`, an array of 1–10 activity UUIDs from discovery. Check `missingIds` for partial results or `no_activities_found` if none resolve.
- Both modes include location, season, duration, time of day, accessibility, pet and permit guidance. Read `feesApply` separately from the fee text and park entrance charges.

---

### `nps_find_events` <sub>tool</sub>

- Combining `parkCode` and `stateCode` matches either location. Narrow by `query`, comma-separated `eventType` (e.g. `"Walk,Hike"` matches either type) or an inclusive `dateStart` / `dateEnd` window (`YYYY-MM-DD`).
- Page events with `pageNumber` (from 1) and `pageSize` (1–50, default 15). NPS can omit historical dates.
- `maxDates` (positive integer, default 60) limits `occurrenceDates` per event after cancellations. Check `occurrenceCount`, resume with `nextOccurrenceDate` as `dateStart` and confirm the same event ID.
- Check `cancelledDates`, time slots, timing notes, location, types, category, fees, registration instructions and contacts even without a booking link. Notices include NPS warnings.

---

### `nps_find_visitor_centers` <sub>tool</sub>

- Browse all centers or filter by `parkCode`, `stateCode` and `query` (default `limit` 15). Text searches rank by relevance.
- Check center-specific hours and exceptions, amenities, directions, coordinates, phone extensions and passport stamp notes. Verify the physical address because parks can span state lines.

---

### `nps_get_visitation` <sub>tool</sub>

- Supply 1–10 codes in `parkCode`. Use `startYear` and `endYear` for an inclusive range, either alone for one year, or neither for the latest year published nationally.
- `reports` separates monthly recreation and non-recreation visits by unit (`seki` covers SEQU and KICA). Visits can include the same person repeatedly.
- Check `yearsReturned` and `gaps` for coverage. Each annual total requires all twelve monthly counts for that category.

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

NPS-specific:

- Seven tools use the NPS Data API. Visitation uses the separate, keyless [NPS Visitor Use Statistics service](https://irmaservices.nps.gov/Stats/v1/help).
- Park detail batches the directory lookup and requests supplemental fees only when the fees section is selected.
- Light retry on transient upstream failures (5xx / network); a missing or invalid key fails loud and names `NPS_API_KEY`
- Coordinates returned by `nps_find_parks` / `nps_get_park` feed weather servers (`nws-weather`, `open-meteo`) for a forecast

Agent-friendly output:

- Visit-planning guidance — the published [`national-parks-guide`](./skills/national-parks-guide/SKILL.md) skill checks park identity, access, reservation evidence, and event dates. It ships with plugins, npm, Docker, and MCPB, and MCP clients discover it through the Skills extension (`skill://national-parks-guide/SKILL.md`).
- Search results include `totalCount`, applied filters, paging guidance and truncation details (`truncated`, `shown`, `cap`) on both the structured and text surfaces.
- Notices distinguish empty searches from pages beyond the end. Many parks list few or no campgrounds, curated activities or events.
- Missing coordinates stay unknown. Links and paragraph breaks survive conversion of NPS instructions to plain text.

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http national-parks-mcp-server https://national-parks.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add national-parks-mcp-server -e NPS_API_KEY=your-key -- npx -y @cyanheads/national-parks-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "national-parks-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/national-parks-mcp-server"],
      "env": {
        "NPS_API_KEY": "your-api-key"
      }
    }
  }
}
```

Get a free [NPS Data API key](https://www.nps.gov/subjects/developer/get-started.htm). For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

All configuration is validated at startup via Zod schemas. Key environment variables:

| Variable | Description | Default |
|:---|:---|:---|
| `NPS_API_KEY` | **Required.** NPS Data API key, sent as the `X-Api-Key` header. The server fails to start without it. | — |
| `NPS_BASE_URL` | NPS Data API base URL override (testing / proxy). | `https://developer.nps.gov/api/v1` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | Port for the HTTP server. | `3010` |
| `MCP_HTTP_ENDPOINT_PATH` | Path where the MCP server is mounted. | `/mcp` |
| `MCP_SESSION_MODE` | Session handling: `auto`, `stateful`, or `stateless`. The schema default `auto` resolves to stateful; this server sets `stateless` explicitly. MCP 2026-07-28 is sessionless in either mode. | `stateless` |
| `MCP_AUTH_MODE` | Auth mode: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (RFC 5424). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<project-root>/logs` |
| `LOG_TOOL_FAILURE_PAYLOADS` | Log each failed tool call's arguments and result, redacted by key name and capped at `LOG_TOOL_FAILURE_PAYLOAD_MAX_BYTES` (default `16384`). A secret inside a free-form value is not redacted. | `false` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry) (spans, metrics, completion logs). | `false` |
| `MCP_USAGE_REPORTING` | Opt in to [usage reports](#usage-reports) with `true`. Respects `DO_NOT_TRACK`. | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports are **off by default**. Set `MCP_USAGE_REPORTING=true` to opt in. The flag also accepts `1`, `yes`, `on`, `y`, and `enabled` (case-insensitive). If you set `DO_NOT_TRACK`, any value except `0`, `false`, `no`, or `off` disables reporting.

Once a day and at shutdown, the server sends tool-call counts, failure types, latency buckets, server and runtime versions, OS, and CPU architecture to `https://telemetry.cyanheads.com/v1/reports`. A keyed hash of a random ID identifies the installation. Reports never include argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Building from source requires [Bun v1.5.0](https://bun.sh/) or higher. Run the built server with Node.js v24+ or Bun and an NPS Data API key.

- **Clone and install:**

  ```sh
  git clone https://github.com/cyanheads/national-parks-mcp-server.git
  cd national-parks-mcp-server && bun install
  cp .env.example .env   # set NPS_API_KEY
  ```

- **Build and run:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:stdio
  # or
  bun run start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck   # Lint, format, typecheck, security
  bun run test       # Vitest test suite
  bun run lint:mcp   # Validate MCP definitions against spec
  ```

### Docker

```sh
docker run --rm -e NPS_API_KEY=your-key -p 3010:3010 ghcr.io/cyanheads/national-parks-mcp-server:latest
```

The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/national-parks-mcp-server`. To run over stdio, use `docker run -i --rm -e MCP_TRANSPORT_TYPE=stdio -e NPS_API_KEY=your-key ghcr.io/cyanheads/national-parks-mcp-server:latest`. Build locally with `docker build -t national-parks-mcp-server .`; OpenTelemetry peers are installed by default — add `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` registers the eight tools and initializes the NPS service. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`). |
| `src/services/nps` | Data API client, keyless statistics requests, retries and record normalization. |
| `skills/` | Published visit-planning guidance for agents using the tools, also served over MCP. |
| `framework-skills/` | Development guidance synced from the framework. |
| `tests/` | Unit and integration tests mirroring `src/`. |

## Development guide

See [`AGENTS.md`](./AGENTS.md) / [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Register new tools in the `createApp()` arrays
- Wrap the external API: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Data & attribution

Data comes from the [NPS Data API](https://developer.nps.gov/) and [NPS Visitor Use Statistics](https://irmaservices.nps.gov/Stats/v1/help), operated by the U.S. National Park Service. Content produced by NPS employees in their official capacity is a U.S. Government work in the public domain (17 U.S.C. §§ 101 and 105). No claim to original U.S. Government works.

Not all content returned by the API is government-authored. Some images and materials carry third-party copyright or other restrictions — check individual item rights before reuse.

The NPS Arrowhead symbol is a restricted mark protected under 18 U.S.C. § 701. It must not be reproduced or reused without written permission from the NPS Director.

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
