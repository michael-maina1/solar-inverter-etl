# ETL Architecture

> Pipeline design, layer responsibilities, and deployment options.

## Overview

The ETL pipeline extracts real-time and historical data from 4 solar inverter vendor APIs, transforms it into a unified schema, and loads it into Google Sheets for centralized monitoring.

```
┌─────────────────────────────────────────────────────┐
│                  EXTRACT LAYER                       │
│                                                      │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌────────┐ │
│  │ Fronius  │ │  Solis   │ │SolarEdge │ │Growatt │ │
│  │ Client   │ │  Client  │ │  Client  │ │ Client │ │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └───┬────┘ │
│       │             │            │            │      │
│       ▼             ▼            ▼            ▼      │
│  ┌──────────────────────────────────────────────┐   │
│  │          Auth + Retry + Rate Limit            │   │
│  └──────────────────────────────────────────────┘   │
└──────────────────────┬──────────────────────────────┘
                       │ Raw vendor responses
                       ▼
┌──────────────────────────────────────────────────────┐
│                 TRANSFORM LAYER                       │
│                                                       │
│  ┌────────────┐  ┌──────────────┐  ┌──────────────┐ │
│  │  Unit      │  │  Timestamp   │  │   Status     │ │
│  │  Normalize │  │  → UTC       │  │   Mapping    │ │
│  └────────────┘  └──────────────┘  └──────────────┘ │
│                                                       │
│  ┌──────────────────────────────────────────────────┐│
│  │         Schema Mapping + Validation               ││
│  └──────────────────────────────────────────────────┘│
└──────────────────────┬───────────────────────────────┘
                       │ Normalized records
                       ▼
┌──────────────────────────────────────────────────────┐
│                   LOAD LAYER                          │
│                                                       │
│  ┌───────────────┐  ┌────────────┐  ┌─────────────┐ │
│  │ Google Sheets │  │  Dedup /   │  │   Error     │ │
│  │ Writer        │  │  Upsert    │  │   Logger    │ │
│  └───────────────┘  └────────────┘  └─────────────┘ │
└──────────────────────────────────────────────────────┘
```

## Layer Responsibilities

### Extract Layer

Each vendor has a dedicated client module responsible for:

| Responsibility | Details |
|---------------|---------|
| Authentication | Handle vendor-specific auth (API key, HMAC, token, none) |
| API Calls | Fetch data from the correct endpoints |
| Rate Limiting | Respect vendor limits (especially SolarEdge's 300/day) |
| Retry Logic | Exponential backoff on 429, 500, 503, network errors |
| Error Handling | Catch and log failures without crashing the pipeline |
| Pagination | Handle paginated responses (Solis, Growatt) |

#### Vendor Client Interface

Each client implements the same interface for consistency:

```javascript
// Every vendor client exposes these methods:
{
  getSites()           // → [{ site_id, name, timezone }]
  getInverters(siteId) // → [{ inverter_id, model, serial }]
  getReadings(siteId, inverterId, startTime, endTime)
                       // → [{ raw vendor data }]
}
```

#### Rate Limit Strategy

| Vendor | Strategy |
|--------|----------|
| Fronius (Local) | Minimum 5s between polls |
| Fronius (Cloud) | Follow documented limits |
| Solis | Conservative: max 1 request/second |
| SolarEdge | **Budget 300 calls/day/site**: use overview + bulk endpoints, cache aggressively |
| Growatt | Conservative: max 1 request/5 seconds |

**SolarEdge Budget Example (per site/day):**

| Use | Calls | Frequency |
|-----|-------|-----------|
| Site overview (current power + daily energy) | 96 | Every 15 min |
| Equipment data (detailed telemetry) | 96 | Every 15 min |
| Site inventory (device list) | 1 | Once/day |
| **Total** | **193** | Under 300 limit |

### Transform Layer

The transform layer converts raw vendor responses into the unified schema:

| Step | Input | Output |
|------|-------|--------|
| 1. Parse | Raw JSON response | Extracted field values |
| 2. Unit normalization | Wh, kW, mixed | W (power), kWh (energy) |
| 3. Timestamp normalization | Local time, epoch, mixed | UTC ISO-8601 |
| 4. Status mapping | Vendor-specific codes | ACTIVE / IDLE / ERROR / OFFLINE / UNKNOWN |
| 5. Schema mapping | Vendor field names | Unified field names |
| 6. Validation | Mapped record | Validated record or error |

#### Transform Pipeline (pseudocode)

```javascript
function transform(vendorName, rawData) {
  const parser = getParser(vendorName);
  const fields = parser.extractFields(rawData);

  return {
    timestamp: normalizeTimestamp(fields.timestamp, fields.timezone),
    vendor: vendorName.toUpperCase(),
    site_id: String(fields.siteId),
    inverter_id: String(fields.inverterId),
    power_w: normalizePower(fields.power, fields.powerUnit),
    energy_kwh: normalizeEnergy(fields.energy, fields.energyUnit),
    voltage_v: fields.voltage ?? null,
    current_a: fields.current ?? null,
    frequency_hz: fields.frequency ?? null,
    temperature_c: fields.temperature ?? null,
    status: mapStatus(vendorName, fields.rawStatus),
    raw_status: fields.rawStatus ?? null,
  };
}
```

### Load Layer

The load layer writes validated records to Google Sheets:

| Responsibility | Details |
|---------------|---------|
| Sheet selection | Route data to correct sheet/tab |
| Append | Add new rows for new readings |
| Deduplication | Skip rows with matching vendor + inverter_id + timestamp |
| Batch writes | Group rows and write in batches (reduce API calls) |
| Error logging | Write failed records to a dedicated error sheet |

#### Write Strategy

- **Append-only** for time-series data (no updates to historical rows)
- **Batch writes** using `spreadsheets.values.append` with `ValueInputOption: USER_ENTERED`
- **Dedup check**: before appending, check the last N rows for duplicate timestamps
- **Row limit management**: archive or rotate sheets if row count approaches Google Sheets limit (10M cells per spreadsheet)

## Deployment Options

### Option A: Google Apps Script

All logic runs inside Google Apps Script (GAS), attached to the Google Spreadsheet.

```
Google Spreadsheet
  └── Apps Script Project
       ├── extract/
       │   ├── fronius.gs
       │   ├── solis.gs
       │   ├── solaredge.gs
       │   └── growatt.gs
       ├── transform/
       │   └── normalize.gs
       ├── load/
       │   └── sheets.gs
       └── main.gs (orchestrator + triggers)
```

**Execution flow:**
1. Time-based trigger fires (e.g., every 15 minutes)
2. `main.gs` calls each vendor client sequentially
3. Raw data is transformed
4. Normalized rows are appended to the spreadsheet

| Advantage | Disadvantage |
|-----------|-------------|
| No external infrastructure | 6-minute execution limit per run |
| No hosting costs | Limited HTTP request count per execution |
| Direct Sheets access (no API auth) | No persistent state between runs |
| Simple deployment | Error handling is basic |
| Client can manage triggers | Debugging is limited |

**Best for:** Small deployments (< 10 inverters), clients who want simplicity.

### Option B: External Service (Node.js / Python)

A standalone service runs on a server or cloud function, pushing data to Google Sheets via the Sheets API.

```
Cloud / Server
  ├── src/
  │   ├── extract/
  │   │   ├── fronius.js
  │   │   ├── solis.js
  │   │   ├── solaredge.js
  │   │   └── growatt.js
  │   ├── transform/
  │   │   └── normalize.js
  │   ├── load/
  │   │   └── sheetsWriter.js
  │   ├── config.js
  │   └── index.js
  ├── package.json
  └── .env (credentials)
```

**Execution flow:**
1. Cron job or cloud scheduler triggers the service
2. Service fetches data from all vendor APIs in parallel
3. Transform layer normalizes all responses
4. Load layer batches writes to Google Sheets API
5. Errors logged to file/cloud logging + error sheet

| Advantage | Disadvantage |
|-----------|-------------|
| No execution time limits | Requires hosting (server or cloud function) |
| Parallel API calls | Requires Google Sheets API credentials (service account) |
| Proper error handling & logging | More complex deployment |
| Persistent state / caching | Ongoing infrastructure cost |
| Scalable to many sites | Client needs technical ability to manage |

**Best for:** Larger deployments (10+ inverters), higher reliability requirements.

### Recommended: Option B with Cloud Functions

For this project, **Option B using serverless cloud functions** (e.g., Google Cloud Functions, AWS Lambda) provides the best balance:

- No server management
- Pay-per-execution pricing (near zero for periodic ETL)
- Built-in scheduling via Cloud Scheduler
- Native Google Sheets API integration via service accounts
- Proper logging via cloud logging

## Scheduling

### Refresh Frequency

| Data Type | Recommended Interval | Rationale |
|-----------|---------------------|-----------|
| Current power | Every 15 minutes | Near-real-time monitoring |
| Daily energy | Every 15 minutes | Updated alongside power |
| Equipment status | Every 15 minutes | Detect faults promptly |
| Site inventory | Once per day | Rarely changes |

### Schedule Design

```
┌─────────────────────────────────────────┐
│          Scheduler (cron / trigger)       │
│                                          │
│  */15 * * * *  →  main ETL job           │
│  0 0 * * *     →  daily inventory sync   │
│  0 1 * * 0     →  weekly sheet cleanup   │
└─────────────────────────────────────────┘
```

## Error Handling Strategy

### Error Categories

| Category | Examples | Response |
|----------|----------|----------|
| Auth failure | Invalid key, expired token | Log, alert, skip vendor |
| Rate limit | HTTP 429 | Backoff, retry after delay |
| Network error | Timeout, DNS failure | Retry with exponential backoff (max 3 attempts) |
| Invalid data | Missing fields, out-of-range values | Log to error sheet, skip record |
| Sheets API error | Quota exceeded, permission denied | Retry, alert if persistent |

### Retry Policy

```
Attempt 1: immediate
Attempt 2: wait 5 seconds
Attempt 3: wait 15 seconds
After 3 failures: log error, move to next vendor/inverter
```

### Error Logging

All errors are written to a dedicated `_errors` tab in the Google Sheet:

| Column | Description |
|--------|-------------|
| `timestamp` | When the error occurred (UTC) |
| `vendor` | Which vendor API failed |
| `endpoint` | Which endpoint was called |
| `error_type` | Category (auth, rate_limit, network, validation, sheets) |
| `error_message` | Human-readable description |
| `raw_response` | Truncated response body (if available) |

## Security Considerations

| Concern | Mitigation |
|---------|-----------|
| API keys in code | Store in environment variables or secret manager |
| Keys in Sheets | Never write credentials to the spreadsheet |
| Keys in git | Use `.env` files, add to `.gitignore` |
| Google Sheets API | Use service account with minimal scope |
| Vendor API exposure | Each vendor client only has its own credentials |

## Monitoring

For production deployments, add:

1. **Health check endpoint** — verify the ETL ran successfully in the last interval
2. **Stale data alert** — if `lastUpdateTime` for any vendor exceeds 2x the refresh interval
3. **Error rate alert** — if error count exceeds threshold in a rolling window
4. **Email/Slack notification** — on critical failures (auth expired, all retries exhausted)
