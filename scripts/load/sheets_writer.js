/**
 * Solar Inverter ETL — Load Layer / Google Sheets Writer (Non-Production)
 *
 * Illustrative code showing how normalized records would be written to Google Sheets.
 * Uses MOCKED Sheets API — no real credentials or spreadsheet IDs are used.
 *
 * DO NOT use this in production. This is a proof-of-approach only.
 */

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const CONFIG = {
  spreadsheetId: 'MOCK_SPREADSHEET_ID',
  sheets: {
    dashboard: 'Dashboard',
    readings: 'Readings',
    sites: 'Sites',
    inverters: 'Inverters',
    errors: '_errors',
    config: '_config',
  },
  maxBatchSize: 500,
  dedupLookback: 200, // rows to check for duplicates
};

// ---------------------------------------------------------------------------
// Mock Google Sheets API (simulates googleapis)
// ---------------------------------------------------------------------------

/**
 * In production, initialize with:
 *
 * const { google } = require('googleapis');
 * const auth = new google.auth.GoogleAuth({
 *   keyFile: 'service-account.json',
 *   scopes: ['https://www.googleapis.com/auth/spreadsheets'],
 * });
 * const sheets = google.sheets({ version: 'v4', auth });
 */

const mockSheetsApi = {
  spreadsheets: {
    values: {
      get: async ({ spreadsheetId, range }) => {
        console.log(`  [Sheets API] GET ${range}`);
        // Return mock existing data for dedup check
        return {
          data: {
            values: [
              ['Timestamp', 'Vendor', 'Site ID', 'Inverter ID', 'Power (W)', 'Energy (kWh)', 'Voltage (V)', 'Current (A)', 'Frequency (Hz)', 'Temperature (°C)', 'Status', 'Raw Status'],
              // Simulate one existing row
              ['2026-01-31T10:00:00Z', 'SOLAREDGE', '12345', '7E1234AB-56', '4100', '17.5', '237.2', '17.3', '60.0', '41.8', 'ACTIVE', 'MPPT'],
            ],
          },
        };
      },

      append: async ({ spreadsheetId, range, valueInputOption, requestBody }) => {
        const rowCount = requestBody.values.length;
        console.log(`  [Sheets API] APPEND ${rowCount} rows to ${range} (${valueInputOption})`);
        return { data: { updates: { updatedRows: rowCount } } };
      },

      update: async ({ spreadsheetId, range, valueInputOption, requestBody }) => {
        const rowCount = requestBody.values.length;
        console.log(`  [Sheets API] UPDATE ${rowCount} rows at ${range} (${valueInputOption})`);
        return { data: { updatedRows: rowCount } };
      },

      clear: async ({ spreadsheetId, range }) => {
        console.log(`  [Sheets API] CLEAR ${range}`);
        return { data: { clearedRange: range } };
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Deduplication
// ---------------------------------------------------------------------------

/**
 * Checks existing rows in the Readings sheet and filters out duplicates.
 * A duplicate is a row with the same vendor + inverter_id + timestamp.
 */
async function dedup(sheets, records) {
  const range = `${CONFIG.sheets.readings}!A1:L${CONFIG.dedupLookback + 1}`;

  try {
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: CONFIG.spreadsheetId,
      range,
    });

    const existingRows = response.data.values || [];
    const existingKeys = new Set();

    // Skip header row (index 0), build set of existing keys
    for (let i = 1; i < existingRows.length; i++) {
      const row = existingRows[i];
      if (row.length >= 4) {
        const key = `${row[1]}|${row[3]}|${row[0]}`; // vendor|inverter_id|timestamp
        existingKeys.add(key);
      }
    }

    const newRecords = records.filter((r) => {
      const key = `${r.vendor}|${r.inverter_id}|${r.timestamp}`;
      return !existingKeys.has(key);
    });

    const dupeCount = records.length - newRecords.length;
    if (dupeCount > 0) {
      console.log(`  Dedup: filtered out ${dupeCount} duplicate(s)`);
    }

    return newRecords;
  } catch (err) {
    console.warn(`  Dedup check failed (${err.message}), proceeding without dedup`);
    return records;
  }
}

// ---------------------------------------------------------------------------
// Record to row conversion
// ---------------------------------------------------------------------------

function recordToRow(record) {
  return [
    record.timestamp,
    record.vendor,
    record.site_id,
    record.inverter_id,
    record.power_w,
    record.energy_kwh,
    record.voltage_v ?? '',
    record.current_a ?? '',
    record.frequency_hz ?? '',
    record.temperature_c ?? '',
    record.status,
    record.raw_status ?? '',
  ];
}

function errorToRow(error) {
  return [
    new Date().toISOString(),
    error.vendor || 'UNKNOWN',
    error.endpoint || '',
    error.error_type || 'validation',
    error.error || error.message || 'Unknown error',
    JSON.stringify(error.record || '').substring(0, 500),
  ];
}

// ---------------------------------------------------------------------------
// Write functions
// ---------------------------------------------------------------------------

/** Append new readings to the Readings sheet */
async function appendReadings(sheets, records) {
  if (records.length === 0) {
    console.log('  No new records to append.');
    return;
  }

  // Split into batches
  for (let i = 0; i < records.length; i += CONFIG.maxBatchSize) {
    const batch = records.slice(i, i + CONFIG.maxBatchSize);
    const rows = batch.map(recordToRow);

    await sheets.spreadsheets.values.append({
      spreadsheetId: CONFIG.spreadsheetId,
      range: `${CONFIG.sheets.readings}!A:L`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: rows },
    });
  }
}

/** Overwrite the Dashboard tab with latest readings per inverter */
async function updateDashboard(sheets, records) {
  // Group by inverter, keep latest reading per inverter
  const latestByInverter = new Map();
  for (const record of records) {
    const key = `${record.vendor}|${record.inverter_id}`;
    const existing = latestByInverter.get(key);
    if (!existing || record.timestamp > existing.timestamp) {
      latestByInverter.set(key, record);
    }
  }

  const header = ['Vendor', 'Site ID', 'Inverter ID', 'Last Update', 'Current Power (W)', 'Today Energy (kWh)', 'Status', 'Voltage (V)', 'Frequency (Hz)'];
  const rows = [header];

  for (const record of latestByInverter.values()) {
    rows.push([
      record.vendor,
      record.site_id,
      record.inverter_id,
      record.timestamp,
      record.power_w,
      record.energy_kwh,
      record.status,
      record.voltage_v ?? '',
      record.frequency_hz ?? '',
    ]);
  }

  // Clear and rewrite
  await sheets.spreadsheets.values.clear({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheets.dashboard}!A:I`,
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheets.dashboard}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });
}

/** Append errors to the _errors sheet */
async function appendErrors(sheets, errors) {
  if (errors.length === 0) return;

  const rows = errors.map(errorToRow);

  await sheets.spreadsheets.values.append({
    spreadsheetId: CONFIG.spreadsheetId,
    range: `${CONFIG.sheets.errors}!A:F`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: rows },
  });
}

// ---------------------------------------------------------------------------
// Main load function
// ---------------------------------------------------------------------------

async function loadAll(sheets, records, errors) {
  console.log('\n--- Load Phase ---\n');

  // Step 1: Dedup against existing data
  const newRecords = await dedup(sheets, records);

  // Step 2: Append new readings
  await appendReadings(sheets, newRecords);

  // Step 3: Update dashboard with latest snapshot
  await updateDashboard(sheets, records); // Use all records (not just new) for dashboard

  // Step 4: Log any errors
  await appendErrors(sheets, errors);

  console.log(`\n  Load complete: ${newRecords.length} new readings, ${errors.length} errors logged.`);
}

// ---------------------------------------------------------------------------
// Full ETL orchestrator
// ---------------------------------------------------------------------------

async function runETL() {
  console.log('=== Solar Inverter ETL Pipeline (Mock) ===\n');

  // Extract
  const { extractAll } = require('../extract/sample_api_client');
  const rawReadings = await extractAll();
  console.log(`\nExtracted ${rawReadings.length} raw readings.`);

  // Transform
  const { transformAll } = require('../transform/normalize');
  const { records, errors } = transformAll(rawReadings);
  console.log(`Transformed ${records.length} records, ${errors.length} errors.`);

  // Load
  await loadAll(mockSheetsApi, records, errors);

  console.log('\n=== ETL Pipeline Complete ===');
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = { loadAll, appendReadings, updateDashboard, appendErrors, dedup, CONFIG };

if (require.main === module) {
  runETL().catch(console.error);
}
