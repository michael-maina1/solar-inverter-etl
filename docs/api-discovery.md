# API Discovery — Solar Inverter Vendors

> Comprehensive research of REST API capabilities, authentication methods, endpoints, rate limits, and data fields for each supported inverter vendor.

## Vendors

- [Fronius](#fronius)
- [Solis (SolisCloud)](#solis-soliscloud)
- [SolarEdge](#solaredge)
- [Growatt](#growatt)
- [Cross-Vendor Comparison](#cross-vendor-comparison)

---

## Fronius

Fronius provides **two distinct APIs**: a local API that runs on the inverter itself (Solar API V1) and a cloud-based API (Solar.web Query API). Both are read-only REST interfaces.

### API Options

| API | Type | Scope | Auth |
|-----|------|-------|------|
| Solar API V1 (Local) | REST/JSON | LAN only | None (open on local network) |
| Solar.web Query API (Cloud) | REST | Internet | API key / OAuth |

For the ETL pipeline, the **Solar.web Query API** is the better fit since it doesn't require LAN access to each inverter. However, the **local Solar API V1** is documented here as a fallback for sites with direct network access.

### Solar API V1 (Local)

#### Base URL

```
http://<inverter-ip>/solar_api/v1/
```

The API version can be discovered via `http://<inverter-ip>/solar_api/GetAPIVersion.cgi`.

#### Authentication

**None required.** The local API is openly accessible on the local network. For Gen24 devices (firmware >= 1.14.1), "Solar API" must be activated in the inverter's web interface.

#### Key Endpoints

| Endpoint | Description |
|----------|-------------|
| `GetInverterRealtimeData.cgi` | Current inverter readings (power, energy, voltage, current) |
| `GetPowerFlowRealtimeData.fcgi` | Real-time power flow between grid, load, PV, and storage |
| `GetMeterRealtimeData.cgi` | Smart meter readings (power, voltage, current per phase) |
| `GetStorageRealtimeData.cgi` | Battery/storage system data |
| `GetArchiveData.cgi` | Historical data over a time range |
| `GetLoggerInfo.cgi` | Data logger information |

#### GetInverterRealtimeData — Parameters

| Parameter | Values | Description |
|-----------|--------|-------------|
| `Scope` | `System`, `Device` | System-wide or per-device data |
| `DeviceId` | integer | Required when `Scope=Device` |
| `DataCollection` | `CommonInverterData`, `3PInverterData`, `MinMaxInverterData`, `CumulationInverterData` | Which data set to return |

#### Data Collections

- **CommonInverterData** — AC power (W), AC current (A), AC voltage (V), AC frequency (Hz), DC current (A), DC voltage (V), day energy (Wh), year energy (Wh), total energy (Wh), device status
- **3PInverterData** — Per-phase AC current, voltage, and power (3-phase inverters only)
- **MinMaxInverterData** — Daily min/max for power, voltage, current
- **CumulationInverterData** — Aggregated energy totals (day, year, lifetime) and current power

#### GetPowerFlowRealtimeData — Response Fields

| Field | Unit | Description |
|-------|------|-------------|
| `P_Grid` | W | Power to/from grid (negative = exporting) |
| `P_Load` | W | Power consumed by loads |
| `P_PV` | W | Power produced by PV |
| `P_Akku` | W | Power to/from battery |
| `E_Day` | Wh | Energy produced today |
| `E_Year` | Wh | Energy produced this year |
| `E_Total` | Wh | Lifetime energy produced |

> **Note:** Use the `.fcgi` endpoint (not `.cgi`) for `GetPowerFlowRealtimeData` — it reads from memory and is significantly faster.

#### Rate Limits

No documented rate limits. However, excessive polling of the local API may impact inverter performance. Recommended polling interval: **5–10 seconds minimum**.

#### Timestamp Format

Timestamps in responses use **ISO-8601 format** with the inverter's local timezone.

### Solar.web Query API (Cloud)

#### Base URL

```
https://api.solarweb.com/swqapi/
```

(Exact base URL is documented in the [interface documentation PDF](https://www.fronius.com/~/downloads/Solar%20Energy/User%20Information/SE_UI_API_InterfaceDocumentation_EN.pdf).)

#### Authentication

Requires registration on the Fronius Solar.web platform. Authentication method is documented in the interface documentation. SDKs for multiple programming languages can be auto-generated.

#### Available Data

- PV system information and device inventory (inverters, storage, meters)
- Aggregated energy data
- Historical performance data
- Power flow information
- System notifications and error messages
- Weather data at PV system locations

#### Official Documentation

- [Solar.web Query API Overview](https://www.fronius.com/en/solarweb-query-api)
- [Interface Documentation PDF](https://www.fronius.com/~/downloads/Solar%20Energy/User%20Information/SE_UI_API_InterfaceDocumentation_EN.pdf)
- [Solar API V1 PDF](https://www.fronius.com/~/downloads/Solar%20Energy/Operating%20Instructions/42,0410,2012.pdf)

---

## Solis (SolisCloud)

SolisCloud provides a cloud-based REST API for monitoring Solis inverters. The API is well-structured with 30+ endpoints covering plants, inverters, collectors, alarms, and energy data.

### Base URL

```
https://www.soliscloud.com:13333
```

### Authentication

SolisCloud uses **HMAC-SHA1 signature-based authentication** (not standard OAuth despite referencing OAuth 2.0 in their docs).

#### Credential Types

| Access Type | Credentials | Use Case |
|-------------|-------------|----------|
| Single Account | KeyID + KeySecret | Your own monitoring platform |
| Multi-Account (OAuth 2.0) | AppKey + AppSecret | Third-party platforms / VPP |

#### How to Obtain Credentials

1. Register on [soliscloud.com](https://www.soliscloud.com)
2. For single account: Activate API in account settings (requires email verification)
3. For NA customers: Email `usservice@solisinverters.com` requesting API access
4. Only **Director (Installer)** and **Owner** accounts can get API access

#### Request Signing

Every request must include the following headers:

| Header | Description |
|--------|-------------|
| `Content-Type` | `application/json` |
| `Content-MD5` | MD5 hash of the request body |
| `Date` | Current UTC timestamp (RFC 2822 format) |
| `Authorization` | `API <KeyID>:<Signature>` |

The **Signature** is computed as:
```
HMAC-SHA1(KeySecret, "POST\n{Content-MD5}\napplication/json\n{Date}\n{CanonicalizedResource}")
```

> **Important:** If local time deviates more than **15 minutes** from SolisCloud server time, the server returns HTTP 408.

#### HTTP Method

**All endpoints use POST** (not GET).

### Key Endpoints

#### Plant/Station Endpoints

| Endpoint | Description |
|----------|-------------|
| `/v1/api/userStationList` | List all plants for the user |
| `/v1/api/stationDetail` | Plant details (capacity, location, status) |
| `/v1/api/stationDetailList` | Batch plant details |
| `/v1/api/stationDay` | Plant daily energy graph |
| `/v1/api/stationMonth` | Plant monthly energy graph |
| `/v1/api/stationYear` | Plant yearly energy graph |
| `/v1/api/stationAll` | Plant lifetime energy data |
| `/v1/api/stationDayEnergyList` | Plant daily energy list |

#### Inverter Endpoints

| Endpoint | Description |
|----------|-------------|
| `/v1/api/inverterList` | List all inverters |
| `/v1/api/inverterDetail` | Single inverter details (power, energy, status) |
| `/v1/api/inverterDetailList` | Batch inverter details |
| `/v1/api/inverterDay` | Inverter daily energy graph |
| `/v1/api/inverterMonth` | Inverter monthly energy graph |
| `/v1/api/inverterYear` | Inverter yearly energy graph |
| `/v1/api/inverterAll` | Inverter lifetime energy data |
| `/v1/api/inverter/shelfTime` | Inverter shelf/warranty time |

#### Data Logger Endpoints

| Endpoint | Description |
|----------|-------------|
| `/v1/api/collectorList` | List all data loggers |
| `/v1/api/collectorDetail` | Data logger details |

#### Alarm Endpoints

| Endpoint | Description |
|----------|-------------|
| `/v1/api/alarmList` | Alarm list with filtering |

### Response Format

```json
{
  "success": true,
  "code": "0",
  "msg": "success",
  "data": {
    // Business data here
  }
}
```

When `code` is `"0"`, the call was successful.

### Rate Limits

**Not explicitly documented.** No published requests-per-minute/hour limits found in official documentation. May be communicated upon API activation.

### Data Fields (Inverter Detail)

Based on community implementations, available inverter fields include:
- Power (current output in W/kW)
- Energy (daily, monthly, yearly, lifetime in kWh)
- Voltage and current (AC/DC)
- Temperature
- Status codes
- Grid frequency

### Timestamp Format

Timestamps use **Unix epoch (milliseconds)** in most responses.

### Known Quirks

1. All requests are **POST** even for read operations
2. Time synchronization requirement (15-minute tolerance)
3. Content-MD5 header is required even for simple requests
4. Pagination uses `pageNo` and `pageSize` parameters

### Official Documentation

- [SolisCloud Platform API Document](https://doc.soliscloud.com/en/20.API%20documentation/01.SolisCloud%20Platform%20API%20Document.html)
- [SolisCloud Monitoring API PDF](https://oss.soliscloud.com/templet/%5BExternal%5D%20SolisCloud%20Monitoring%20API.pdf)
- [SolisCloud Platform API V2.0 PDF](https://oss.soliscloud.com/templet/SolisCloud%20Platform%20API%20Document%20V2.0.pdf)
- [Python Library (soliscloud_api)](https://github.com/hultenvp/soliscloud_api)
- [Postman Collection](https://www.postman.com/vinodsuthar1218/api/collection/rctk0kj/soliscloud)

---

## SolarEdge

SolarEdge provides a well-documented, mature REST API for accessing monitoring data from their cloud platform. It is the most thoroughly documented API among the four vendors.

### Base URL

```
https://monitoringapi.solaredge.com
```

### Authentication

SolarEdge uses **API key authentication** passed as a query parameter.

#### Key Types

| Key Type | Scope | How to Get |
|----------|-------|------------|
| Site API Key | Single site | Generate in SolarEdge monitoring portal (site admin) |
| Account API Key | All sites in account | Generated by account admin |

API key is passed as a query parameter: `?api_key=YOUR_KEY`

#### Security Recommendations

- Never store API keys in public repositories
- Use Site API keys for third-party access
- Rotate keys every 6 months

### Rate Limits

| Limit | Value |
|-------|-------|
| Daily requests per site ID | **300** |
| Daily requests per account key | **300** (for non-site-specific endpoints) |
| Concurrent requests per IP | **3** |
| Max sites per bulk request | **100** |
| Exceeding limit response | HTTP 429 (Too Many Requests) |

These are strict limits — the ETL must be designed to stay well within them.

### Key Endpoints

#### Site Management

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/sites/list` | GET | List all sites for the API key |
| `/site/{siteId}/details` | GET | Site details (name, location, status, peak power) |
| `/site/{siteId}/dataPeriod` | GET | Start and end dates of available energy data |
| `/site/{siteId}/inventory` | GET | Equipment list (inverters, batteries, meters, sensors) |

#### Energy Data

| Endpoint | Method | Parameters | Description |
|----------|--------|------------|-------------|
| `/site/{siteId}/energy` | GET | `timeUnit`, `startDate`, `endDate` | Energy measurements (Wh) |
| `/site/{siteId}/energyDetails` | GET | `timeUnit`, `startTime`, `endTime`, `meters` | Detailed energy by meter type |
| `/site/{siteId}/timeFrameEnergy` | GET | `startDate`, `endDate` | Total energy for a time period |

**timeUnit options:** `QUARTER_OF_AN_HOUR`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`

**Time range limits:**
- `DAY`: max 1 year range
- `QUARTER_OF_AN_HOUR` / `HOUR`: max 1 month range

#### Power Data

| Endpoint | Method | Parameters | Description |
|----------|--------|------------|-------------|
| `/site/{siteId}/power` | GET | `startTime`, `endTime` | Power at 15-minute intervals (W) |
| `/site/{siteId}/powerDetails` | GET | `startTime`, `endTime`, `meters` | Detailed power by meter type |
| `/site/{siteId}/currentPowerFlow` | GET | — | Real-time power flow (PV, grid, load, storage) |

#### Site Overview

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/site/{siteId}/overview` | GET | Current power, daily/monthly/yearly/lifetime energy |

**Overview response fields:**
- `currentPower.power` (W)
- `lastDayData.energy` (Wh)
- `lastMonthData.energy` (Wh)
- `lastYearData.energy` (Wh)
- `lifeTimeData.energy` (Wh)
- `lastUpdateTime`

#### Equipment Data

| Endpoint | Method | Parameters | Description |
|----------|--------|------------|-------------|
| `/equipment/{siteId}/list` | GET | — | List of equipment with serial numbers |
| `/equipment/{siteId}/{serialNumber}/data` | GET | `startTime`, `endTime` | Inverter telemetry data |
| `/equipment/{siteId}/{serialNumber}/changeLog` | GET | — | Component replacement history |

#### Inverter Telemetry Fields

| Field | Unit | Description |
|-------|------|-------------|
| `totalActivePower` | W | Total active power output |
| `totalEnergy` | Wh | Total energy produced |
| `temperature` | °C | Inverter temperature |
| `dcVoltage` | V | DC input voltage |
| `acCurrent` (per phase) | A | AC current per phase |
| `acVoltage` (per phase) | V | AC voltage per phase |
| `acFrequency` (per phase) | Hz | AC frequency |
| `activePower` (per phase) | W | Active power per phase |
| `apparentPower` (per phase) | VA | Apparent power per phase |
| `reactivePower` (per phase) | VAR | Reactive power per phase |
| `cosPhi` (per phase) | — | Power factor |
| `inverterMode` | string | OFF, NIGHT, WAKE_UP, PRODUCTION, FORCED_SHUTDOWN, SHUTDOWN, FAULT, MPPT, etc. |
| `operationMode` | int | 0=On-grid, 1=Off-grid PV/Battery, 2=Off-grid Generator |

#### Storage Data

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/site/{siteId}/storageData` | GET | Battery telemetry |

**Battery telemetry fields:**
- `power` (W) — positive = charging, negative = discharging
- `batteryState` — 0=Invalid, 1=Standby, 2=Thermal Mgmt, 3=Enabled, 4=Fault
- `stateOfCharge` (%)
- `internalTemp` (°C)
- `lifeTimeEnergyCharged` / `lifeTimeEnergyDischarged` (Wh)

#### Environmental Benefits

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/site/{siteId}/envBenefits` | GET | CO2/SO2/NOx savings, trees planted equivalent |

### Timestamp Format

```
yyyy-MM-dd HH:mm:ss
```

Timestamps are in the **site's local timezone**.

### Units Summary

| Measurement | Unit |
|-------------|------|
| Energy | Wh (Watt-hours) |
| Power | W (Watts) |
| Voltage | V (Volts) |
| Current | A (Amperes) |
| Frequency | Hz (Hertz) |
| Temperature | °C (Celsius) |

### Known Quirks

1. **Strict rate limits** — only 300 requests/day per site. The ETL must batch efficiently
2. **Max 3 concurrent requests** from the same IP
3. Energy is returned in **Wh** (not kWh) — division by 1000 needed for normalization
4. Time ranges are limited per `timeUnit` granularity
5. Bulk APIs accept comma-separated site IDs but each site counts against its own quota

### Official Documentation

- [SolarEdge Monitoring API PDF](https://knowledge-center.solaredge.com/sites/kc/files/se_monitoring_api.pdf)
- [Microsoft Connector Reference](https://learn.microsoft.com/en-us/connectors/solaredgeip/)
- [Python Client (pysolaredge)](https://github.com/Yenthe666/pysolaredge)
- [SolarEdge Interface Docs](https://solaredge-interface.readthedocs.io/en/latest/)

---

## Growatt

Growatt provides a cloud-based OpenAPI for monitoring inverters. The API uses token-based authentication and is accessed via regional server endpoints. Documentation quality is lower than the other vendors, and community libraries fill significant gaps.

### Base URLs (Regional)

| Region | URL |
|--------|-----|
| International (Europe) | `https://openapi.growatt.com/` |
| China | `https://openapi-cn.growatt.com/` |
| North America | `https://openapi-us.growatt.com/` |
| Australia/NZ | `http://openapi-au.growatt.com/` |

### Authentication

#### Method 1: API Token (Recommended)

- Obtain a token by contacting Growatt New Energy Co. or generating one via the ShinePhone app
- Token validity is **permanent** (until user cancels authorization)
- Token is passed with each request for authentication

#### Method 2: Username/Password (Legacy)

- Uses the same API as the ShinePhone app
- **Not recommended** — accounts can be locked due to rate limiting
- Login endpoint returns a session cookie

```
POST /login
Body: { "account": "user", "password": "pass" }
```

### Key Endpoints

#### Plant Management

| Endpoint / Method | Description |
|-------------------|-------------|
| `plant_list(user_id)` | List all plants registered to the account |
| `plant_info(plant_id)` | Plant information (capacity, location, status) |
| `plant_detail(plant_id, timespan, date)` | Plant details (timespan: 1=day, 2=month) |
| `plant_energy_data(plant_id)` | Energy data for a plant |

#### Device Management

| Endpoint / Method | Description |
|-------------------|-------------|
| `device_list(plant_id)` | List all devices in a plant |
| `getAllPlantData(options)` | Aggregated plant data |

**Device list response fields:**
- `device_id`
- `datalogger_sn`
- `device_sn`
- `manufacturer`
- `model`
- `type` — 1=Inverter, 2=Energy Storage, 3=Other

**Pagination:** `page` (default: 1), `perpage` (default: 20, max: 100)

#### Inverter Data

| Endpoint / Method | Description |
|-------------------|-------------|
| `inverter_data(inverter_id, date)` | Basic inverter data for a specific date |
| `inverter_detail(inverter_id)` | Detailed real-time inverter data |

#### Data Logger

| Endpoint / Method | Description |
|-------------------|-------------|
| `getDataLoggers()` | List all data loggers |
| `getDataLoggerRegister(sn, addr)` | Read a register value |

### Available Data Fields

Based on community implementations and the OpenAPI spec:

| Field | Unit | Description |
|-------|------|-------------|
| Power generation | W | Current power output |
| Power consumption | W | Current consumption |
| Energy (day) | kWh | Energy produced today |
| Energy (month) | kWh | Energy produced this month |
| Energy (year) | kWh | Energy produced this year |
| Energy (total) | kWh | Lifetime energy produced |
| Voltage (AC/DC) | V | Grid and panel voltages |
| Current (AC/DC) | A | Grid and panel currents |
| Frequency | Hz | Grid frequency |
| Temperature | °C | Inverter temperature |
| Device status | string | Online/offline/fault status |
| Fault logs | — | Historical fault records |

### Rate Limits

**Not officially documented.** However:
- Username/password auth has known rate limiting that can lock accounts
- Token-based auth appears to have no documented limits
- Community reports suggest conservative polling (once per 5+ minutes) is safe

### Response Format

```json
{
  "error_code": 0,
  "error_msg": "",
  "data": {
    // Business data
  }
}
```

Error code `0` indicates success. Common error: `10011` = `error_permission_denied` (API access not activated).

### Known Quirks

1. **API access must be explicitly requested** — even with a valid Growatt account, API access requires separate activation
2. **Inconsistent timestamps** — some endpoints use Unix epoch, others use local time strings
3. **Pagination** — device lists require manual pagination (max 100 per page)
4. **Regional servers** — must use the correct regional endpoint for your account
5. **Permission errors** — `error_code: 10011` is common; contact Growatt support to resolve
6. **Limited official documentation** — community libraries (Python, Node.js, .NET) are often more informative than official docs

### Official Documentation

- [Growatt OpenAPI Protocol Standards PDF](https://growatt.pl/wp-content/uploads/2020/01/Growatt-Server-Open-API-protocol-standards.pdf)
- [Growatt Server API Guide PDF](https://growatt.pl/wp-content/uploads/2020/01/Growatt-Server-API-Guide.pdf)
- [Python Library (growattServer)](https://pypi.org/project/growattServer/)
- [Node.js Library (growatt)](https://github.com/PLCHome/growatt)
- [.NET Library (GrowattApi)](https://github.com/ealse/GrowattApi)

---

## Cross-Vendor Comparison

### Authentication Comparison

| Vendor | Method | Complexity | Notes |
|--------|--------|------------|-------|
| Fronius (Local) | None | Very Low | LAN access only |
| Fronius (Cloud) | API Key / OAuth | Medium | Requires Solar.web registration |
| Solis | HMAC-SHA1 Signature | **High** | Content-MD5 + timestamp + signature |
| SolarEdge | API Key (query param) | **Low** | Simple `?api_key=` parameter |
| Growatt | Token | Low-Medium | Token obtained via app or support |

### Rate Limits Comparison

| Vendor | Daily Limit | Concurrent | Notes |
|--------|-------------|------------|-------|
| Fronius (Local) | Unlimited* | N/A | *Don't poll faster than 5s |
| Fronius (Cloud) | Unknown | Unknown | Check interface docs |
| Solis | Not documented | Unknown | Conservative polling recommended |
| SolarEdge | **300/site/day** | **3 per IP** | **Most restrictive** |
| Growatt | Not documented | Unknown | Account lock risk with password auth |

### Data Availability Matrix

| Field | Fronius | Solis | SolarEdge | Growatt |
|-------|---------|-------|-----------|---------|
| Current Power (W) | Yes | Yes | Yes | Yes |
| Daily Energy (kWh) | Yes (Wh) | Yes | Yes (Wh) | Yes |
| Lifetime Energy | Yes (Wh) | Yes | Yes (Wh) | Yes |
| AC Voltage | Yes | Yes | Yes | Yes |
| AC Current | Yes | Yes | Yes | Yes |
| DC Voltage | Yes | Partial | Yes | Yes |
| DC Current | Yes | Partial | Yes | Yes |
| Frequency | Yes | Yes | Yes | Yes |
| Temperature | Partial | Yes | Yes | Yes |
| Status Code | Yes | Yes | Yes | Yes |
| Per-Phase Data | Yes (3P) | Partial | Yes | Partial |

### Timestamp Formats

| Vendor | Format | Timezone |
|--------|--------|----------|
| Fronius (Local) | ISO-8601 | Inverter local time |
| Fronius (Cloud) | ISO-8601 | UTC (likely) |
| Solis | Unix epoch (ms) | UTC |
| SolarEdge | `yyyy-MM-dd HH:mm:ss` | Site local time |
| Growatt | Mixed (epoch / local strings) | Varies by endpoint |

### Energy Units

| Vendor | Power Unit | Energy Unit | Normalization Needed |
|--------|-----------|-------------|---------------------|
| Fronius | W | Wh | Divide by 1000 for kWh |
| Solis | W / kW | kWh | May need W-to-kW or vice versa |
| SolarEdge | W | Wh | Divide by 1000 for kWh |
| Growatt | W | kWh | Minimal |

### ETL Design Implications

1. **SolarEdge rate limits are the binding constraint** — with only 300 requests/day per site, the ETL must batch requests efficiently and cache data aggressively
2. **Solis authentication is the most complex** — the HMAC-SHA1 signing process requires careful implementation (Content-MD5, timestamps, canonical resource)
3. **Growatt requires manual API activation** — the client must have API access enabled before the ETL can pull data
4. **Timestamp normalization is critical** — all vendors use different formats and timezone conventions; everything must be converted to UTC ISO-8601
5. **Energy unit normalization** — Fronius and SolarEdge return Wh, Growatt returns kWh, Solis varies; the transform layer must handle all conversions to kWh
