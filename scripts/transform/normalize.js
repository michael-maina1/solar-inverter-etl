/**
 * Solar Inverter ETL — Transform / Normalize Layer (Non-Production)
 *
 * Converts raw vendor API responses into the unified data model.
 * See docs/data-model.md for the full schema specification.
 *
 * DO NOT use this in production. This is a proof-of-approach only.
 */

// ---------------------------------------------------------------------------
// Status mapping tables
// ---------------------------------------------------------------------------

const STATUS_MAP = {
  FRONIUS: {
    7: 'ACTIVE',     // Running
    8: 'IDLE',       // Standby
    9: 'IDLE',       // Startup
    10: 'ERROR',     // Error
    11: 'ERROR',     // Error
    _default: 'UNKNOWN',
  },
  SOLIS: {
    1: 'ACTIVE',     // Normal
    2: 'IDLE',       // Standby
    3: 'ERROR',      // Alarm
    4: 'ERROR',      // Fault
    5: 'OFFLINE',    // Offline
    _default: 'UNKNOWN',
  },
  SOLAREDGE: {
    MPPT: 'ACTIVE',
    PRODUCTION: 'ACTIVE',
    NIGHT: 'IDLE',
    WAKE_UP: 'IDLE',
    STARTING: 'IDLE',
    FAULT: 'ERROR',
    SHUTDOWN: 'ERROR',
    FORCED_SHUTDOWN: 'ERROR',
    OFF: 'OFFLINE',
    _default: 'UNKNOWN',
  },
  GROWATT: {
    0: 'IDLE',       // Waiting
    1: 'ACTIVE',     // Normal
    2: 'ERROR',      // Fault
    3: 'OFFLINE',    // Offline
    _default: 'UNKNOWN',
  },
};

// ---------------------------------------------------------------------------
// Unit conversion helpers
// ---------------------------------------------------------------------------

/** Convert energy to kWh */
function toKwh(value, unit) {
  if (value == null) return null;
  switch (unit) {
    case 'Wh':
      return value / 1000;
    case 'kWh':
      return value;
    case 'MWh':
      return value * 1000;
    default:
      return value;
  }
}

/** Convert power to W */
function toWatts(value, unit) {
  if (value == null) return null;
  switch (unit) {
    case 'W':
      return value;
    case 'kW':
      return value * 1000;
    case 'MW':
      return value * 1000000;
    default:
      return value;
  }
}

/** Map vendor status to normalized status */
function mapStatus(vendor, rawStatus) {
  const vendorMap = STATUS_MAP[vendor];
  if (!vendorMap) return 'UNKNOWN';
  return vendorMap[rawStatus] || vendorMap._default || 'UNKNOWN';
}

// ---------------------------------------------------------------------------
// Timestamp normalization
// ---------------------------------------------------------------------------

/**
 * Convert any vendor timestamp to UTC ISO-8601.
 *
 * Handles:
 * - ISO-8601 with timezone offset (Fronius local)
 * - Unix epoch in milliseconds (Solis)
 * - "yyyy-MM-dd HH:mm:ss" in site local time (SolarEdge, Growatt)
 */
function normalizeTimestamp(rawTimestamp, siteTimezone) {
  if (rawTimestamp == null) return null;

  // Unix epoch (milliseconds) — typically a large number
  if (typeof rawTimestamp === 'number') {
    return new Date(rawTimestamp).toISOString();
  }

  // ISO-8601 with offset (e.g., "2026-01-31T11:15:00+01:00")
  if (typeof rawTimestamp === 'string' && (rawTimestamp.includes('T') && (rawTimestamp.includes('+') || rawTimestamp.endsWith('Z')))) {
    return new Date(rawTimestamp).toISOString();
  }

  // "yyyy-MM-dd HH:mm:ss" format (local time)
  // In production: use a timezone library (e.g., luxon, dayjs/tz) to convert
  // For this sample, we treat it as UTC with a note
  if (typeof rawTimestamp === 'string' && rawTimestamp.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)) {
    // WARNING: In production, this MUST account for siteTimezone
    // Example with luxon: DateTime.fromFormat(rawTimestamp, 'yyyy-MM-dd HH:mm:ss', { zone: siteTimezone }).toUTC().toISO()
    return new Date(rawTimestamp.replace(' ', 'T') + 'Z').toISOString();
  }

  // Fallback: try native parsing
  const parsed = new Date(rawTimestamp);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  return null;
}

// ---------------------------------------------------------------------------
// Vendor-specific parsers
// ---------------------------------------------------------------------------

function parseFronius(rawReading) {
  const data = rawReading.raw.Body.Data;
  const head = rawReading.raw.Head;
  const meta = rawReading._meta;

  return {
    timestamp: normalizeTimestamp(head.Timestamp, meta.timezone),
    vendor: 'FRONIUS',
    site_id: meta.site_id,
    inverter_id: meta.inverter_id,
    power_w: toWatts(data.PAC?.Value, 'W'),
    energy_kwh: toKwh(data.DAY_ENERGY?.Value, 'Wh'),
    voltage_v: data.UAC?.Value ?? null,
    current_a: data.IAC?.Value ?? null,
    frequency_hz: data.FAC?.Value ?? null,
    temperature_c: null, // Not available in CommonInverterData
    status: mapStatus('FRONIUS', data.DeviceStatus?.StatusCode),
    raw_status: String(data.DeviceStatus?.StatusCode ?? ''),
  };
}

function parseSolis(rawReading) {
  const data = rawReading.raw.data;
  const meta = rawReading._meta;

  return {
    timestamp: normalizeTimestamp(data.dataTimestamp, meta.timezone),
    vendor: 'SOLIS',
    site_id: meta.site_id,
    inverter_id: meta.inverter_id,
    power_w: toWatts(data.pac, 'W'),
    energy_kwh: toKwh(data.eToday, 'kWh'),
    voltage_v: data.uAc1 ?? null,
    current_a: data.iAc1 ?? null,
    frequency_hz: data.fac ?? null,
    temperature_c: data.temperature ?? null,
    status: mapStatus('SOLIS', data.state),
    raw_status: String(data.state ?? ''),
  };
}

function parseSolarEdge(rawReading) {
  const overview = rawReading.raw.overview;
  const telemetry = rawReading.raw.telemetry;
  const meta = rawReading._meta;

  return {
    timestamp: normalizeTimestamp(telemetry.date, meta.timezone),
    vendor: 'SOLAREDGE',
    site_id: meta.site_id,
    inverter_id: meta.inverter_id,
    power_w: toWatts(telemetry.totalActivePower, 'W'),
    energy_kwh: toKwh(telemetry.totalEnergy, 'Wh'),
    voltage_v: telemetry.L1Data?.acVoltage ?? null,
    current_a: telemetry.L1Data?.acCurrent ?? null,
    frequency_hz: telemetry.L1Data?.acFrequency ?? null,
    temperature_c: telemetry.temperature ?? null,
    status: mapStatus('SOLAREDGE', telemetry.inverterMode),
    raw_status: telemetry.inverterMode ?? '',
  };
}

function parseGrowatt(rawReading) {
  const data = rawReading.raw.data;
  const meta = rawReading._meta;

  return {
    timestamp: normalizeTimestamp(data.lastUpdateTime, meta.timezone),
    vendor: 'GROWATT',
    site_id: meta.site_id,
    inverter_id: meta.inverter_id,
    power_w: toWatts(data.pac, 'W'),
    energy_kwh: toKwh(data.eToday, 'kWh'),
    voltage_v: data.vac1 ?? null,
    current_a: data.iac1 ?? null,
    frequency_hz: data.fac ?? null,
    temperature_c: data.temperature ?? null,
    status: mapStatus('GROWATT', data.status),
    raw_status: String(data.status ?? ''),
  };
}

// ---------------------------------------------------------------------------
// Parser registry
// ---------------------------------------------------------------------------

const PARSERS = {
  FRONIUS: parseFronius,
  SOLIS: parseSolis,
  SOLAREDGE: parseSolarEdge,
  GROWATT: parseGrowatt,
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validate(record) {
  const errors = [];

  if (!record.timestamp) errors.push('Missing or invalid timestamp');
  if (!['FRONIUS', 'SOLIS', 'SOLAREDGE', 'GROWATT'].includes(record.vendor)) errors.push(`Unknown vendor: ${record.vendor}`);
  if (record.power_w != null && record.power_w < 0) {
    record.power_w = 0;
    errors.push('Negative power clamped to 0');
  }
  if (record.energy_kwh != null && record.energy_kwh < 0) {
    record.energy_kwh = 0;
    errors.push('Negative energy clamped to 0');
  }
  if (record.voltage_v != null && (record.voltage_v < 0 || record.voltage_v > 1000)) {
    record.voltage_v = null;
    errors.push('Voltage out of range, set to null');
  }
  if (record.current_a != null && (record.current_a < 0 || record.current_a > 500)) {
    record.current_a = null;
    errors.push('Current out of range, set to null');
  }
  if (!['ACTIVE', 'IDLE', 'ERROR', 'OFFLINE', 'UNKNOWN'].includes(record.status)) {
    record.status = 'UNKNOWN';
  }

  return { record, errors, valid: errors.filter((e) => !e.includes('clamped') && !e.includes('set to null')).length === 0 };
}

// ---------------------------------------------------------------------------
// Main transform function
// ---------------------------------------------------------------------------

function transformAll(rawReadings) {
  const results = [];
  const errors = [];

  for (const raw of rawReadings) {
    const parser = PARSERS[raw.vendor];
    if (!parser) {
      errors.push({ vendor: raw.vendor, error: `No parser for vendor: ${raw.vendor}` });
      continue;
    }

    try {
      const record = parser(raw);
      const validation = validate(record);

      if (validation.valid) {
        results.push(validation.record);
      } else {
        errors.push({ vendor: raw.vendor, error: validation.errors.join('; '), record: validation.record });
      }

      // Log warnings even for valid records
      if (validation.errors.length > 0) {
        console.warn(`[${raw.vendor}] Validation warnings: ${validation.errors.join('; ')}`);
      }
    } catch (err) {
      errors.push({ vendor: raw.vendor, error: err.message });
      console.error(`[${raw.vendor}] Transform error: ${err.message}`);
    }
  }

  return { records: results, errors };
}

// ---------------------------------------------------------------------------
// Demo execution
// ---------------------------------------------------------------------------

async function main() {
  const { extractAll } = require('../extract/sample_api_client');

  console.log('--- Solar Inverter ETL: Transform Phase (Mock) ---\n');

  const rawReadings = await extractAll();
  const { records, errors } = transformAll(rawReadings);

  console.log(`\nTransformed ${records.length} records, ${errors.length} errors:\n`);

  for (const record of records) {
    console.log(`  [${record.vendor}] ${record.timestamp} | ${record.power_w}W | ${record.energy_kwh}kWh | ${record.status}`);
  }

  if (errors.length > 0) {
    console.log('\nErrors:');
    for (const err of errors) {
      console.log(`  [${err.vendor}] ${err.error}`);
    }
  }

  return { records, errors };
}

module.exports = { transformAll, validate, normalizeTimestamp, toKwh, toWatts, mapStatus };

if (require.main === module) {
  main().catch(console.error);
}
