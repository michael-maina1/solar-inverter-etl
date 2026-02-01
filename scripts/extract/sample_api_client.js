/**
 * Solar Inverter ETL — Sample API Clients (Non-Production)
 *
 * Illustrative code demonstrating how each vendor's API would be called.
 * Uses MOCKED responses — no real API keys or endpoints are used.
 *
 * DO NOT use this in production. This is a proof-of-approach only.
 */

// ---------------------------------------------------------------------------
// Shared utilities
// ---------------------------------------------------------------------------

const MOCK_TIMESTAMP = '2026-01-31T10:15:00Z';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.status === 429) {
        const delay = Math.pow(2, attempt) * 1000;
        console.warn(`Rate limited. Retrying in ${delay}ms (attempt ${attempt}/${maxRetries})`);
        await sleep(delay);
        continue;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return await response.json();
    } catch (err) {
      if (attempt === maxRetries) throw err;
      const delay = Math.pow(2, attempt) * 1000;
      console.warn(`Request failed: ${err.message}. Retrying in ${delay}ms`);
      await sleep(delay);
    }
  }
}

// ---------------------------------------------------------------------------
// Fronius Client (Local Solar API V1)
// ---------------------------------------------------------------------------

class FroniusClient {
  constructor(inverterIp) {
    this.baseUrl = `http://${inverterIp}/solar_api/v1`;
  }

  async getSites() {
    // Fronius local API is per-inverter, so "site" is the inverter itself
    // In production: call GetLoggerInfo.cgi to get device info
    return [{ site_id: 'fronius-local-1', name: 'Local Inverter', timezone: 'Europe/Vienna' }];
  }

  async getInverters(siteId) {
    // In production: call GetInverterRealtimeData.cgi?Scope=System
    return [{ inverter_id: '1', model: 'Fronius Symo 10.0', serial: 'SYM10-001' }];
  }

  async getReadings(siteId, inverterId) {
    // In production:
    // const url = `${this.baseUrl}/GetInverterRealtimeData.cgi?Scope=Device&DeviceId=${inverterId}&DataCollection=CommonInverterData`;
    // const data = await fetchWithRetry(url, {});

    // MOCKED response matching Fronius Solar API V1 CommonInverterData format
    return {
      vendor: 'FRONIUS',
      raw: {
        Body: {
          Data: {
            DAY_ENERGY: { Value: 18700, Unit: 'Wh' },
            PAC: { Value: 4200, Unit: 'W' },
            UAC: { Value: 237.8, Unit: 'V' },
            IAC: { Value: 17.6, Unit: 'A' },
            FAC: { Value: 50.01, Unit: 'Hz' },
            IDC: { Value: 12.3, Unit: 'A' },
            UDC: { Value: 380.5, Unit: 'V' },
            DeviceStatus: { StatusCode: 7, MgmtTimerRemainingTime: -1, ErrorCode: 0, LEDColor: 2, LEDState: 0, StateToReset: false },
          },
        },
        Head: {
          RequestArguments: { DeviceClass: 'Inverter', DeviceId: '1', Scope: 'Device' },
          Status: { Code: 0, Reason: '', UserMessage: '' },
          Timestamp: '2026-01-31T11:15:00+01:00',
        },
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Solis Client (SolisCloud API)
// ---------------------------------------------------------------------------

class SolisClient {
  constructor(keyId, keySecret) {
    this.baseUrl = 'https://www.soliscloud.com:13333';
    this.keyId = keyId;
    this.keySecret = keySecret;
  }

  /**
   * In production, every request requires HMAC-SHA1 signing:
   *
   * Headers:
   *   Content-Type: application/json
   *   Content-MD5: <MD5 hash of body>
   *   Date: <RFC 2822 timestamp>
   *   Authorization: API <KeyID>:<HMAC-SHA1 signature>
   *
   * Signature = HMAC-SHA1(KeySecret, "POST\n{Content-MD5}\napplication/json\n{Date}\n{Path}")
   */
  _signRequest(path, body) {
    // In production: compute Content-MD5 and HMAC-SHA1 signature
    // const crypto = require('crypto');
    // const bodyStr = JSON.stringify(body);
    // const contentMd5 = crypto.createHash('md5').update(bodyStr).digest('base64');
    // const date = new Date().toUTCString();
    // const signStr = `POST\n${contentMd5}\napplication/json\n${date}\n${path}`;
    // const signature = crypto.createHmac('sha1', this.keySecret).update(signStr).digest('base64');
    return {
      'Content-Type': 'application/json',
      'Content-MD5': 'mock-md5',
      Date: new Date().toUTCString(),
      Authorization: `API ${this.keyId}:mock-signature`,
    };
  }

  async getSites() {
    // In production: POST to /v1/api/userStationList
    return [{ site_id: '1234567', name: 'Solar Farm Alpha', timezone: 'Asia/Shanghai' }];
  }

  async getInverters(siteId) {
    // In production: POST to /v1/api/inverterList with { stationId: siteId }
    return [{ inverter_id: 'INV-SOLIS-001', model: 'Solis S6-GR1P5K', serial: 'SLS5K-001' }];
  }

  async getReadings(siteId, inverterId) {
    // In production:
    // const path = '/v1/api/inverterDetail';
    // const body = { id: inverterId, sn: serial };
    // const headers = this._signRequest(path, body);
    // const data = await fetchWithRetry(`${this.baseUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });

    // MOCKED response matching SolisCloud inverterDetail format
    return {
      vendor: 'SOLIS',
      raw: {
        success: true,
        code: '0',
        msg: 'success',
        data: {
          id: inverterId,
          sn: 'SLS5K-001',
          pac: 3850,
          eToday: 15.2,
          eMonth: 420.5,
          eYear: 4800.3,
          eTotal: 28500.7,
          uAc1: 235.4,
          iAc1: 16.3,
          fac: 50.02,
          uPv1: 370.2,
          iPv1: 10.8,
          temperature: 38.5,
          state: 1, // 1 = Normal
          dataTimestamp: 1738314900000, // Unix epoch ms
        },
      },
    };
  }
}

// ---------------------------------------------------------------------------
// SolarEdge Client (Monitoring API)
// ---------------------------------------------------------------------------

class SolarEdgeClient {
  constructor(apiKey) {
    this.baseUrl = 'https://monitoringapi.solaredge.com';
    this.apiKey = apiKey;
  }

  async getSites() {
    // In production: GET /sites/list?api_key=XXX
    // Rate limit: 300 requests/day/site, max 3 concurrent
    return [{ site_id: '12345', name: 'Office Rooftop', timezone: 'America/New_York' }];
  }

  async getInverters(siteId) {
    // In production: GET /equipment/{siteId}/list?api_key=XXX
    return [{ inverter_id: '7E1234AB-56', model: 'SE10K', serial: '7E1234AB-56' }];
  }

  async getReadings(siteId, inverterId) {
    // In production:
    // const url = `${this.baseUrl}/site/${siteId}/overview?api_key=${this.apiKey}`;
    // const overview = await fetchWithRetry(url, {});
    //
    // For detailed telemetry:
    // const url2 = `${this.baseUrl}/equipment/${siteId}/${inverterId}/data?startTime=...&endTime=...&api_key=${this.apiKey}`;
    // const telemetry = await fetchWithRetry(url2, {});

    // MOCKED response combining overview + equipment telemetry
    return {
      vendor: 'SOLAREDGE',
      raw: {
        overview: {
          lastUpdateTime: '2026-01-31 10:15:00',
          lifeTimeData: { energy: 58500000 }, // Wh
          lastYearData: { energy: 12400000 },
          lastMonthData: { energy: 980000 },
          lastDayData: { energy: 18700 }, // Wh
          currentPower: { power: 4200 }, // W
          measuredBy: 'INVERTER',
        },
        telemetry: {
          date: '2026-01-31 10:15:00',
          totalActivePower: 4200, // W
          totalEnergy: 18700, // Wh (day)
          temperature: 42.3, // °C
          dcVoltage: 380.5,
          inverterMode: 'MPPT',
          operationMode: 0, // On-grid
          L1Data: {
            acCurrent: 17.6,
            acVoltage: 238.5,
            acFrequency: 60.01,
            activePower: 4200,
            apparentPower: 4230,
            reactivePower: 120,
            cosPhi: 0.99,
          },
        },
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Growatt Client (OpenAPI)
// ---------------------------------------------------------------------------

class GrowattClient {
  constructor(token, region = 'international') {
    const servers = {
      international: 'https://openapi.growatt.com',
      china: 'https://openapi-cn.growatt.com',
      us: 'https://openapi-us.growatt.com',
      au: 'http://openapi-au.growatt.com',
    };
    this.baseUrl = servers[region] || servers.international;
    this.token = token;
  }

  async getSites() {
    // In production: GET plant_list with token auth
    return [{ site_id: 'PLANT-001', name: 'Warehouse South', timezone: 'Europe/Berlin' }];
  }

  async getInverters(siteId) {
    // In production: GET device_list(plant_id) with pagination (max 100/page)
    return [{ inverter_id: 'GRW-INV-001', model: 'MIC 3000TL-X', serial: 'GRW3K-001' }];
  }

  async getReadings(siteId, inverterId) {
    // In production:
    // Uses token-based auth header
    // GET /v1/device/inverter/detail?device_sn=XXX
    // Pagination: page=1, perpage=100

    // MOCKED response matching Growatt OpenAPI format
    return {
      vendor: 'GROWATT',
      raw: {
        error_code: 0,
        error_msg: '',
        data: {
          deviceSn: 'GRW3K-001',
          pac: 3100, // W
          eToday: 12.8, // kWh
          eMonth: 380.2,
          eYear: 4200.5,
          eTotal: 22000.1,
          vac1: 232.1, // V
          iac1: 13.4, // A
          fac: 50.0, // Hz
          vpv1: 360.8, // V (DC)
          ipv1: 9.2, // A (DC)
          temperature: 35.8, // °C
          status: 1, // 1 = Normal
          lastUpdateTime: '2026-01-31 11:15:00',
        },
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Orchestrator — runs all clients and collects raw data
// ---------------------------------------------------------------------------

async function extractAll() {
  // These would come from environment variables in production
  const clients = [
    new FroniusClient('192.168.1.100'),
    new SolisClient('MOCK_KEY_ID', 'MOCK_KEY_SECRET'),
    new SolarEdgeClient('MOCK_API_KEY'),
    new GrowattClient('MOCK_TOKEN', 'international'),
  ];

  const allRawReadings = [];

  for (const client of clients) {
    try {
      const sites = await client.getSites();
      for (const site of sites) {
        const inverters = await client.getInverters(site.site_id);
        for (const inv of inverters) {
          const reading = await client.getReadings(site.site_id, inv.inverter_id);
          allRawReadings.push({
            ...reading,
            _meta: {
              site_id: site.site_id,
              site_name: site.name,
              timezone: site.timezone,
              inverter_id: inv.inverter_id,
              model: inv.model,
            },
          });
        }
      }
    } catch (err) {
      console.error(`Failed to extract from ${client.constructor.name}: ${err.message}`);
      // In production: log to _errors sheet and continue
    }
  }

  return allRawReadings;
}

// ---------------------------------------------------------------------------
// Demo execution
// ---------------------------------------------------------------------------

async function main() {
  console.log('--- Solar Inverter ETL: Extract Phase (Mock) ---\n');

  const rawReadings = await extractAll();

  console.log(`Extracted ${rawReadings.length} readings from ${new Set(rawReadings.map((r) => r.vendor)).size} vendors:\n`);

  for (const reading of rawReadings) {
    console.log(`  [${reading.vendor}] Site: ${reading._meta.site_name}, Inverter: ${reading._meta.inverter_id}`);
  }

  console.log('\nRaw data ready for transform phase.');
  return rawReadings;
}

// Export for use by transform layer
module.exports = { FroniusClient, SolisClient, SolarEdgeClient, GrowattClient, extractAll };

// Run if executed directly
if (require.main === module) {
  main().catch(console.error);
}
