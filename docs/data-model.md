# Unified Data Model

> Schema definition and normalization rules for multi-vendor inverter data.

## Overview

The unified data model defines a single, vendor-neutral schema that all inverter data maps into before being loaded into Google Sheets. This ensures consistent analysis regardless of which vendor the data originates from.

## Core Schema

### Primary Table: `inverter_readings`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `timestamp` | string (ISO-8601) | Yes | UTC timestamp of the reading |
| `vendor` | string | Yes | Inverter brand: `FRONIUS`, `SOLIS`, `SOLAREDGE`, `GROWATT` |
| `site_id` | string | Yes | Vendor-specific site/plant identifier |
| `inverter_id` | string | Yes | Vendor-specific inverter/device identifier |
| `power_w` | number | Yes | Current power output in watts (W) |
| `energy_kwh` | number | Yes | Energy produced in kilowatt-hours (kWh) |
| `voltage_v` | number \| null | No | AC voltage reading in volts |
| `current_a` | number \| null | No | AC current reading in amperes |
| `frequency_hz` | number \| null | No | Grid frequency in hertz |
| `temperature_c` | number \| null | No | Inverter temperature in celsius |
| `status` | string | Yes | Normalized operational status |
| `raw_status` | string \| null | No | Original vendor-specific status code |

### Example Record

```json
{
  "timestamp": "2026-01-31T10:15:00Z",
  "vendor": "SOLAREDGE",
  "site_id": "12345",
  "inverter_id": "7E1234AB-56",
  "power_w": 4200,
  "energy_kwh": 18.7,
  "voltage_v": 238.5,
  "current_a": 17.6,
  "frequency_hz": 50.01,
  "temperature_c": 42.3,
  "status": "ACTIVE",
  "raw_status": "MPPT"
}
```

## Normalization Rules

### Power Normalization

All power values are stored in **watts (W)**.

| Vendor | Source Unit | Conversion |
|--------|-----------|------------|
| Fronius | W | None |
| Solis | W or kW | If kW, multiply by 1000 |
| SolarEdge | W | None |
| Growatt | W | None |

### Energy Normalization

All energy values are stored in **kilowatt-hours (kWh)**.

| Vendor | Source Unit | Conversion |
|--------|-----------|------------|
| Fronius | Wh | Divide by 1000 |
| Solis | kWh | None |
| SolarEdge | Wh | Divide by 1000 |
| Growatt | kWh | None |

### Timestamp Normalization

All timestamps are converted to **UTC ISO-8601** format: `YYYY-MM-DDTHH:mm:ssZ`.

| Vendor | Source Format | Conversion |
|--------|-------------|------------|
| Fronius (Local) | ISO-8601, inverter local time | Parse, convert to UTC using site timezone |
| Fronius (Cloud) | ISO-8601 | Likely already UTC; verify per response |
| Solis | Unix epoch (ms) | `new Date(epoch_ms).toISOString()` |
| SolarEdge | `yyyy-MM-dd HH:mm:ss`, site local time | Parse, convert to UTC using site timezone |
| Growatt | Mixed (epoch or local string) | Detect format, convert to UTC |

**Implementation note:** SolarEdge and Fronius return timestamps in the site's local timezone. The ETL must know each site's timezone (available from site details endpoints) to convert correctly.

### Status Normalization

Vendor-specific status codes are mapped to a standard set of 5 values:

| Normalized Status | Description |
|-------------------|-------------|
| `ACTIVE` | Inverter is producing power |
| `IDLE` | Inverter is online but not producing (e.g., nighttime) |
| `ERROR` | Inverter has a fault or error condition |
| `OFFLINE` | Inverter is not communicating |
| `UNKNOWN` | Status could not be determined |

#### Vendor Status Mapping

**Fronius:**

| Fronius Status Code | Normalized |
|---------------------|-----------|
| Running | `ACTIVE` |
| Standby | `IDLE` |
| Startup | `IDLE` |
| Error | `ERROR` |
| (no response) | `OFFLINE` |

**Solis:**

| Solis Status | Normalized |
|-------------|-----------|
| Normal / Online | `ACTIVE` |
| Standby | `IDLE` |
| Alarm / Fault | `ERROR` |
| Offline | `OFFLINE` |

**SolarEdge:**

| SolarEdge `inverterMode` | Normalized |
|--------------------------|-----------|
| `MPPT`, `PRODUCTION` | `ACTIVE` |
| `NIGHT`, `WAKE_UP`, `STARTING` | `IDLE` |
| `FAULT`, `SHUTDOWN`, `FORCED_SHUTDOWN` | `ERROR` |
| `OFF` | `OFFLINE` |

**Growatt:**

| Growatt Status | Normalized |
|---------------|-----------|
| Online / Normal | `ACTIVE` |
| Standby / Waiting | `IDLE` |
| Fault / Error | `ERROR` |
| Offline / Disconnected | `OFFLINE` |

### Handling Missing Data

| Scenario | Rule |
|----------|------|
| Optional field not available from vendor | Set to `null` |
| Power value is 0 during daytime | Keep as `0`, set status to `IDLE` |
| Vendor API returns no data | Skip row; log to error sheet |
| Vendor API returns stale data | Include row but flag `timestamp` is old |
| Duplicate readings (same inverter + timestamp) | Keep latest, discard duplicates |

## Vendor-to-Schema Field Mapping

### Fronius (Local API — CommonInverterData)

| Unified Field | Fronius Field | Notes |
|---------------|--------------|-------|
| `power_w` | `PAC.Value` | Direct mapping |
| `energy_kwh` | `DAY_ENERGY.Value` | Divide by 1000 (Wh→kWh) |
| `voltage_v` | `UAC.Value` | AC voltage |
| `current_a` | `IAC.Value` | AC current |
| `frequency_hz` | `FAC.Value` | Grid frequency |
| `temperature_c` | — | Not in CommonInverterData |
| `status` | Device status code | Map per table above |

### Solis (SolisCloud — inverterDetail)

| Unified Field | Solis Field | Notes |
|---------------|------------|-------|
| `power_w` | `pac` or `power` | Check unit (W or kW) |
| `energy_kwh` | `eToday` | Daily energy |
| `voltage_v` | `uAc1` | Phase 1 AC voltage |
| `current_a` | `iAc1` | Phase 1 AC current |
| `frequency_hz` | `fac` | Grid frequency |
| `temperature_c` | `temperature` | Inverter temperature |
| `status` | `state` | Map per table above |

### SolarEdge (Monitoring API — equipment data)

| Unified Field | SolarEdge Field | Notes |
|---------------|----------------|-------|
| `power_w` | `totalActivePower` | Direct mapping |
| `energy_kwh` | `totalEnergy` | Divide by 1000 (Wh→kWh) |
| `voltage_v` | `L1Data.acVoltage` | Phase 1 AC voltage |
| `current_a` | `L1Data.acCurrent` | Phase 1 AC current |
| `frequency_hz` | `L1Data.acFrequency` | Grid frequency |
| `temperature_c` | `temperature` | Inverter temperature (°C) |
| `status` | `inverterMode` | Map per table above |

### Growatt (OpenAPI — inverter_detail)

| Unified Field | Growatt Field | Notes |
|---------------|-------------|-------|
| `power_w` | `pac` or `ppv` | Current power output |
| `energy_kwh` | `eToday` | Daily energy |
| `voltage_v` | `vac1` or `vacr` | Phase 1 AC voltage |
| `current_a` | `iac1` or `iacr` | Phase 1 AC current |
| `frequency_hz` | `fac` | Grid frequency |
| `temperature_c` | `temperature` | Inverter temperature |
| `status` | `status` | Map per table above |

## Data Validation Rules

Before writing to Google Sheets, each record must pass validation:

| Rule | Check | Action on Failure |
|------|-------|-------------------|
| Timestamp valid | Parseable ISO-8601, not in the future | Reject row, log error |
| Vendor known | One of the 4 supported vendors | Reject row, log error |
| Power non-negative | `power_w >= 0` | Set to 0, log warning |
| Energy non-negative | `energy_kwh >= 0` | Set to 0, log warning |
| Voltage in range | `0 <= voltage_v <= 1000` (if not null) | Set to null, log warning |
| Current in range | `0 <= current_a <= 500` (if not null) | Set to null, log warning |
| Status valid | One of: ACTIVE, IDLE, ERROR, OFFLINE, UNKNOWN | Default to UNKNOWN |
| No duplicates | Unique on `vendor + inverter_id + timestamp` | Keep latest reading |

## Schema Evolution

If new vendors or fields need to be added:

1. Add optional columns to the right of existing ones
2. Never rename or remove existing columns
3. Add the vendor mapping in the transform layer
4. Update validation rules as needed
