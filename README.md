# Solar Inverter Multi-Vendor ETL Pipeline

Centralized data integration for solar inverter REST APIs into Google Sheets.

## Overview

This project implements an ETL (Extract, Transform, Load) pipeline that pulls performance data from multiple solar inverter vendors, normalizes it into a unified schema, and loads it into a Google Spreadsheet with automated refresh.

### Supported Vendors

| Vendor     | API Type   | Auth Model              |
|------------|-----------|-------------------------|
| Fronius    | REST      | Token / API key         |
| Solis      | REST      | API key + secret        |
| SolarEdge  | REST      | API key (query param)   |
| Growatt    | REST      | Token-based login       |

## Architecture

```
Solar Inverter REST APIs
(Fronius | Solis | SolarEdge | Growatt)
            |
            v
   +-----------------+
   | Extraction Layer |
   | - Auth handling  |
   | - Rate limiting  |
   | - Retry logic    |
   +-----------------+
            |
            v
   +---------------------+
   | Transformation Layer |
   | - Unit normalization |
   | - Timestamp -> UTC   |
   | - Schema mapping     |
   +---------------------+
            |
            v
   +--------------+
   | Load Layer   |
   | - Google Sheets API  |
   | - Append / upsert    |
   | - Error logging      |
   +--------------+
            |
            v
   +--------------------+
   | Automation          |
   | - Scheduled refresh |
   | - Monitoring & logs |
   +--------------------+
```

## Unified Data Model

All vendor data is normalized into a single schema:

| Field          | Type             | Description                          |
|----------------|------------------|--------------------------------------|
| `timestamp`    | string (ISO-8601)| UTC timestamp of the reading         |
| `vendor`       | string           | Inverter brand name                  |
| `site_id`      | string           | Vendor-specific site identifier      |
| `inverter_id`  | string           | Vendor-specific inverter identifier  |
| `power_w`      | number           | Current power output in watts        |
| `energy_kwh`   | number           | Energy produced in kilowatt-hours    |
| `voltage_v`    | number \| null   | Voltage reading (if available)       |
| `current_a`    | number \| null   | Current reading (if available)       |
| `status`       | string           | Normalized operational status        |

### Normalization Rules

- **Power** is always stored in **watts (W)**
- **Energy** is always stored in **kilowatt-hours (kWh)**
- **Timestamps** are always converted to **UTC ISO-8601**
- **Missing fields** default to `null`
- **Vendor-specific status codes** are mapped to a standard set: `ACTIVE`, `IDLE`, `ERROR`, `OFFLINE`, `UNKNOWN`

## Repository Structure

```
solar-inverter-etl/
├── README.md
├── docs/
│   ├── api-discovery.md        # Vendor API research & endpoint mapping
│   ├── data-model.md           # Unified schema & normalization logic
│   ├── architecture.md         # ETL design & deployment options
│   └── google-sheets.md        # Sheets structure & integration strategy
├── scripts/
│   ├── extract/
│   │   └── sample_api_client.js    # Mock API clients per vendor
│   ├── transform/
│   │   └── normalize.js            # Unit & schema normalization
│   └── load/
│       └── sheets_writer.js        # Google Sheets write logic
└── diagrams/
    └── etl_flow.png                # Visual pipeline diagram
```

## Implementation Paths

This project supports two deployment strategies:

### Option A: Google Apps Script

- All logic runs inside Google Apps Script
- Time-based triggers for scheduled refresh
- No external infrastructure required
- Best for: small-scale deployments, fewer than ~10 inverters

**Trade-offs:** Subject to Apps Script execution limits (6 min/run, limited HTTP calls).

### Option B: External Service (Node.js / Python)

- Standalone service running on a server or cloud function
- Uses Google Sheets API for writes
- Cron or cloud scheduler for refresh cycles
- Best for: larger deployments, multiple sites, higher reliability needs

**Trade-offs:** Requires hosting, but offers better error handling, logging, and scalability.

## Scope

### In Scope

- Public API documentation research for all four vendors
- Unified data model design with normalization rules
- ETL architecture documentation
- Sample code with mocked API responses (non-production)
- Google Sheets integration strategy

### Out of Scope

- Real API keys or production credentials
- Customer-specific configurations
- Deployed production systems
- Scraping behind authenticated portals

## Documentation

Detailed documentation is available in the `docs/` directory:

- **[API Discovery](docs/api-discovery.md)** — Auth methods, endpoints, rate limits, and quirks per vendor
- **[Data Model](docs/data-model.md)** — Unified schema definition and normalization logic
- **[Architecture](docs/architecture.md)** — ETL pipeline design and deployment options
- **[Google Sheets Strategy](docs/google-sheets.md)** — Sheet layout, refresh strategy, and error handling

## Status

| Phase                        | Status      |
|------------------------------|-------------|
| API Discovery & Documentation| **Complete**|
| Unified Data Model           | **Complete**|
| ETL Architecture Design      | **Complete**|
| Google Sheets Strategy       | **Complete**|
| Sample Code                  | **Complete**|
