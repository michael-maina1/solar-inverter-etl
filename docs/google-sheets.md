# Google Sheets Integration Strategy

> Sheet structure, refresh mechanism, and error handling approach.

## Overview

Google Sheets serves as the data sink for the ETL pipeline. The sheet is designed to be:

- **Always up-to-date** — automated refresh every 15 minutes
- **Easy to read** — clean headers, consistent formatting
- **Shareable** — clients and teams can access directly
- **Extensible** — can feed dashboards, reports, and alerts

## Spreadsheet Structure

### Sheet Layout

The spreadsheet contains the following tabs:

| Tab Name | Purpose | Update Frequency |
|----------|---------|-----------------|
| `Dashboard` | Summary view with current status per site | Every 15 min |
| `Readings` | All normalized inverter readings (time-series) | Every 15 min (append) |
| `Sites` | Site inventory and metadata | Daily |
| `Inverters` | Inverter inventory and metadata | Daily |
| `_errors` | Error log from ETL failures | On error |
| `_config` | Configuration reference (read-only) | Manual |

### `Dashboard` Tab

A summary view showing the latest status for each site/inverter.

| Column | Description | Example |
|--------|-------------|---------|
| Vendor | Inverter brand | SOLAREDGE |
| Site ID | Plant/site identifier | 12345 |
| Site Name | Human-readable site name | Main Office |
| Inverter ID | Device identifier | INV-09 |
| Last Update | Most recent reading timestamp | 2026-01-31 10:15 |
| Current Power (W) | Latest power reading | 4,200 |
| Today Energy (kWh) | Energy produced today | 18.7 |
| Status | Normalized status | ACTIVE |
| Voltage (V) | Latest voltage | 238.5 |
| Frequency (Hz) | Latest grid frequency | 50.01 |

**Implementation:** This tab is overwritten (not appended) on each refresh cycle. One row per inverter, always showing the latest data.

### `Readings` Tab

The primary time-series data store. New rows are **appended** on each refresh.

| Column | Type | Description |
|--------|------|-------------|
| A: Timestamp | datetime | UTC ISO-8601 |
| B: Vendor | string | FRONIUS / SOLIS / SOLAREDGE / GROWATT |
| C: Site ID | string | Vendor site identifier |
| D: Inverter ID | string | Vendor inverter identifier |
| E: Power (W) | number | Current power output |
| F: Energy (kWh) | number | Energy produced (daily) |
| G: Voltage (V) | number | AC voltage |
| H: Current (A) | number | AC current |
| I: Frequency (Hz) | number | Grid frequency |
| J: Temperature (°C) | number | Inverter temperature |
| K: Status | string | ACTIVE / IDLE / ERROR / OFFLINE / UNKNOWN |
| L: Raw Status | string | Original vendor status code |

**Row 1:** Frozen header row
**Row 2+:** Data rows, newest at bottom

### `Sites` Tab

| Column | Description |
|--------|-------------|
| Vendor | Inverter brand |
| Site ID | Vendor site identifier |
| Site Name | Human-readable name |
| Location | Address or coordinates |
| Timezone | Site timezone (for reference) |
| Peak Power (kW) | Installed capacity |
| Inverter Count | Number of inverters at site |
| Last Synced | When inventory was last updated |

### `Inverters` Tab

| Column | Description |
|--------|-------------|
| Vendor | Inverter brand |
| Site ID | Parent site |
| Inverter ID | Device identifier |
| Model | Inverter model name |
| Serial Number | Device serial |
| Rated Power (kW) | Nameplate capacity |
| Last Synced | When inventory was last updated |

### `_errors` Tab

| Column | Description |
|--------|-------------|
| Timestamp | When the error occurred (UTC) |
| Vendor | Which vendor failed |
| Endpoint | API endpoint that failed |
| Error Type | auth / rate_limit / network / validation / sheets |
| Error Message | Human-readable description |
| Raw Response | Truncated API response (max 500 chars) |

### `_config` Tab

Reference-only tab for documentation within the sheet:

| Key | Value |
|-----|-------|
| Refresh Interval | 15 minutes |
| Data Retention | 90 days (configurable) |
| Vendors | Fronius, Solis, SolarEdge, Growatt |
| Schema Version | 1.0 |
| Last Full Sync | (auto-updated) |

## Write Strategy

### Append vs. Upsert

| Tab | Strategy | Reason |
|-----|----------|--------|
| `Dashboard` | **Overwrite** (clear + write) | Always shows latest snapshot |
| `Readings` | **Append** | Time-series data, never modify history |
| `Sites` | **Overwrite** | Inventory refreshed daily |
| `Inverters` | **Overwrite** | Inventory refreshed daily |
| `_errors` | **Append** | Error history preserved |

### Deduplication

Before appending to `Readings`:

1. Read the last 200 rows from the sheet
2. Build a set of `vendor|inverter_id|timestamp` keys
3. Filter out any new records that match existing keys
4. Append only truly new records

This prevents duplicates if the ETL runs overlap or retry.

### Batch Writing

- Group all new records into a single `spreadsheets.values.append` call
- Use `ValueInputOption: USER_ENTERED` so Sheets recognizes numbers and dates
- Maximum batch size: 500 rows per write (to stay within Sheets API limits)

## Google Sheets API Details

### Authentication (External Service)

Use a **Google Cloud Service Account**:

1. Create a project in Google Cloud Console
2. Enable the Google Sheets API
3. Create a service account and download the JSON key
4. Share the target spreadsheet with the service account email

### Key API Methods

| Method | Use |
|--------|-----|
| `spreadsheets.values.get` | Read existing data (for dedup) |
| `spreadsheets.values.append` | Add new rows to Readings / _errors |
| `spreadsheets.values.update` | Overwrite Dashboard / Sites / Inverters |
| `spreadsheets.values.clear` | Clear a range before overwriting |
| `spreadsheets.batchUpdate` | Formatting (freeze rows, column widths) |

### Google Sheets API Quotas

| Limit | Value |
|-------|-------|
| Read requests | 300 per minute per project |
| Write requests | 300 per minute per project |
| Cells per spreadsheet | 10,000,000 |

With 4 vendors and ~20 inverters at 15-minute intervals, daily write volume is approximately:
- 20 inverters × 96 intervals/day = **1,920 rows/day**
- At this rate, the Readings sheet holds ~90 days before reaching ~170K rows (well within limits)

### Authentication (Apps Script)

No additional authentication needed — Apps Script has native access to the spreadsheet it's bound to via `SpreadsheetApp`.

## Formatting

### Header Row

- **Frozen** (row 1 stays visible when scrolling)
- **Bold** text
- **Background color:** light gray (#F3F3F3)

### Data Formatting

| Column | Format |
|--------|--------|
| Timestamp | `yyyy-mm-dd hh:mm:ss` |
| Power (W) | Number with comma separator: `#,##0` |
| Energy (kWh) | Number with 2 decimals: `#,##0.00` |
| Voltage (V) | Number with 1 decimal: `#,##0.0` |
| Current (A) | Number with 2 decimals: `#,##0.00` |
| Status | Plain text, conditional coloring |

### Conditional Formatting (Status Column)

| Status | Background Color |
|--------|-----------------|
| ACTIVE | Green (#D4EDDA) |
| IDLE | Yellow (#FFF3CD) |
| ERROR | Red (#F8D7DA) |
| OFFLINE | Gray (#E2E3E5) |
| UNKNOWN | Light blue (#D1ECF1) |

## Data Retention

To prevent the spreadsheet from growing indefinitely:

### Strategy: Rolling Window

- Keep the last **90 days** of readings in the `Readings` tab
- Run a weekly cleanup job:
  1. Read all rows
  2. Filter out rows older than 90 days
  3. Optionally export archived data to a separate "archive" spreadsheet
  4. Write filtered rows back

### Alternative: Monthly Sheets

- Create a new `Readings_YYYY_MM` tab each month
- Dashboard always reads from the current month's tab
- Old months can be archived or deleted independently

## Refresh Mechanism

### Apps Script Triggers

```javascript
// Set up a time-based trigger (every 15 minutes)
function createTrigger() {
  ScriptApp.newTrigger('runETL')
    .timeBased()
    .everyMinutes(15)
    .create();
}
```

### External Service Scheduling

**Google Cloud Scheduler → Cloud Function:**
```
Schedule: */15 * * * *
Target: HTTPS Cloud Function URL
Method: POST
```

**Cron (self-hosted):**
```
*/15 * * * * /usr/bin/node /path/to/etl/index.js >> /var/log/solar-etl.log 2>&1
```

## Error Recovery

| Scenario | Recovery |
|----------|----------|
| Single vendor fails | Log error, continue with other vendors |
| All vendors fail | Log errors, alert, retry on next cycle |
| Sheets API quota exceeded | Backoff, retry in 60 seconds |
| Spreadsheet deleted | Alert immediately, halt pipeline |
| Stale data (>2 cycles missed) | Alert, investigate vendor connectivity |
| Duplicate rows detected | Skip during dedup check |
