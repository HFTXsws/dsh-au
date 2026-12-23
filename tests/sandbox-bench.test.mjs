import './isolate-net-log.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  analyzeNetLogLines,
  diagnoseNetLogFile,
  formatDiagnoseText,
  runBenchSuite,
} from '../scripts/sandbox-bench.mjs';
import { runDryRun } from '../scripts/sandbox-bsk-verify.mjs';

test('analyzeNetLogLines handles empty and malformed lines cleanly', () => {
  const result = analyzeNetLogLines(['', 'not-json', '42', '{"event":"bridge.start"}']);
  assert.equal(result.totalEvents, 1);
  assert.equal(result.invalidLines, 2);
  assert.equal(result.level, 'ok');
  assert.equal(result.dimensions.unknownBurst.unknownCount, 0);
  assert.equal(result.dimensions.authFlood.total, 0);
});

test('analyzeNetLogLines detects all 6 diagnostic dimensions accurately', () => {
  const baseMs = Date.parse('2026-12-18T10:00:00.000Z');
  const iso = (offsetMs) => new Date(baseMs + offsetMs).toISOString();
  const lines = [
    // 1. unknownBurst: 12 client.unknown, 10 with session-sort-diag -> fail
    ...Array.from({ length: 10 }, (_, i) => JSON.stringify({
      ts: iso(i * 100), event: 'client.unknown', reason: 'session-sort-diag', deviceId: 'demo-dev-1',
    })),
    JSON.stringify({ ts: iso(1100), event: 'client.unknown', reason: 'other-client-event', deviceId: 'demo-dev-1' }),
    JSON.stringify({ ts: iso(1200), event: 'client.unknown', reason: 'other-client-event', deviceId: 'demo-dev-1' }),

    // 2. authFlood: 3 in minute 0, 22 in minute 1 -> peakPerMinute = 22, total = 25 -> fail
    ...Array.from({ length: 3 }, (_, i) => JSON.stringify({
      ts: iso(i * 1000), event: 'bridge.auth_failed', remote: '192.0.2.10',
    })),
    ...Array.from({ length: 22 }, (_, i) => JSON.stringify({
      ts: iso(60_000 + i * 1000), event: 'bridge.auth_failed', remote: '192.0.2.10',
    })),

    // 3. probeHealth: 4 probe.change (1 status_miss, 1 unknown, 1 both) + route.change flap within 30s
    JSON.stringify({ ts: iso(1000), event: 'probe.change', stage: 'status_miss', to: 'unknown' }),
    JSON.stringify({ ts: iso(2000), event: 'probe.change', stage: 'home', to: 'unknown' }),
    JSON.stringify({ ts: iso(3000), event: 'probe.change', stage: 'status_miss', to: 'offline' }),
    JSON.stringify({ ts: iso(4000), event: 'probe.change', stage: 'status', to: 'idle' }),
    JSON.stringify({ ts: iso(5000), event: 'route.change', deviceId: 'demo-dev-1', from: 'r-lan', to: 'r-v6' }),
    JSON.stringify({ ts: iso(15000), event: 'route.change', deviceId: 'demo-dev-1', from: 'r-v6', to: 'r-lan' }),
    // >30s gap should not count as flap
    JSON.stringify({ ts: iso(60000), event: 'route.change', deviceId: 'demo-dev-1', from: 'r-lan', to: 'r-v6' }),

    // 4. preloadEfficiency: client + backend
    JSON.stringify({ ts: iso(7000), event: 'client.session-preload', result: 'ready' }),
    JSON.stringify({ ts: iso(7100), event: 'client.session-preload', result: 'skipped', reason: 'catalog-ineligible' }),
    JSON.stringify({ ts: iso(7200), event: 'client.session-preload', result: 'timeout', reason: 'timeout' }),
    JSON.stringify({ ts: iso(7300), event: 'session.preload', result: 'ready', elapsedMs: 12 }),
    JSON.stringify({ ts: iso(7400), event: 'session.preload', result: 'failed', reason: 'stat-error', elapsedMs: 30 }),

    // 5. sessionOpenLatency
    JSON.stringify({ ts: iso(8000), event: 'client.session-open', stage: 'window-ready', elapsedMs: 12, cacheHit: true }),
    JSON.stringify({ ts: iso(8100), event: 'client.session-open', stage: 'follow-settled', elapsedMs: 100, cacheHit: true }),
    JSON.stringify({ ts: iso(8200), event: 'client.session-open', stage: 'follow-settled', elapsedMs: 3000, cacheHit: false }),

    // 6. disconnects
    JSON.stringify({ ts: iso(9000), event: 'remote.http.pending', path: '/plugins/events' }),
    JSON.stringify({ ts: iso(9100), event: 'remote.http.aborted', path: '/plugins/events' }),
    JSON.stringify({ ts: iso(9200), event: 'remote.http.error', path: '/api/session/list' }),
    JSON.stringify({ ts: iso(9300), event: 'remote.ws.close', firstCause: 'client-close' }),
    JSON.stringify({ ts: iso(9400), event: 'remote.ws.error', errorCode: 'ECONNRESET' }),
    JSON.stringify({ ts: iso(9500), event: 'remote.ws.rejected', httpStatus: 403 }),
  ];

  const analysis = analyzeNetLogLines(lines);
  assert.equal(analysis.level, 'fail');
  const d = analysis.dimensions;
  assert.equal(d.unknownBurst.unknownCount, 12);
  assert.equal(d.unknownBurst.sessionSortDiagCount, 10);
  assert.equal(d.unknownBurst.level, 'fail');

  assert.equal(d.authFlood.total, 25);
  assert.equal(d.authFlood.peakPerMinute, 22);
  assert.equal(d.authFlood.level, 'fail');

  assert.equal(d.probeHealth.probeChangeTotal, 4);
  assert.equal(d.probeHealth.statusMissCount, 2);
  assert.equal(d.probeHealth.unknownCount, 2);
  assert.equal(d.probeHealth.degradedRatio, 0.75);
  assert.equal(d.probeHealth.flapCount, 1);

  assert.equal(d.preloadEfficiency.client.total, 3);
  assert.equal(d.preloadEfficiency.client.ready, 1);
  assert.equal(d.preloadEfficiency.backend.total, 2);
  assert.equal(d.preloadEfficiency.backend.ready, 1);
  assert.equal(d.preloadEfficiency.hitRate, 0.4);
  assert.ok(d.preloadEfficiency.topReasons.some((r) => r.reason === 'catalog-ineligible'));

  assert.equal(d.sessionOpenLatency.sampleCount, 3);
  assert.equal(d.sessionOpenLatency.followSettled.count, 2);
  assert.equal(d.sessionOpenLatency.windowReady.count, 1);
  assert.equal(d.sessionOpenLatency.p50Ms, 100);
  assert.equal(d.sessionOpenLatency.p95Ms, 3000);
  assert.equal(d.sessionOpenLatency.cacheHitRate, 0.6667);

  assert.equal(d.disconnects.http.sse.total, 2);
  assert.equal(d.disconnects.http.normal.total, 1);
  assert.equal(d.disconnects.ws.total, 3);
  assert.equal(d.disconnects.ws.error, 1);
  assert.equal(d.disconnects.ws.rejected, 1);
});

test('analyzeNetLogLines redacts sensitive IPs, domains, cookies, and tokens', () => {
  const lines = [
    JSON.stringify({
      event: 'bridge.auth_failed',
      remote: '192.0.2.55',
      url: 'https://demo-secret.example.test:8443/?token=topsecret',
      cookie: 'sid=demo-cookie-val',
      password: 'demo-password-val',
    }),
    JSON.stringify({
      event: 'client.session-preload',
      result: 'error',
      reason: 'https://demo-secret.example.test/fail?token=leak',
    }),
    JSON.stringify({
      event: 'remote.ws.error',
      firstCause: '192.0.2.55:8443',
      errorCode: 'Cookie=abc',
    }),
    JSON.stringify({
      event: 'route.change',
      deviceId: 'demo-sensitive-device-name',
      from: '192.0.2.55',
      to: 'https://demo-secret.example.test/',
    }),
  ];

  const analysis = analyzeNetLogLines(lines);
  const serialized = JSON.stringify(analysis);
  const formatted = formatDiagnoseText({ exists: true, filesRead: 1, lineCount: lines.length, analysis });
  for (const forbidden of ['192.0.2.55', 'demo-secret.example.test', 'topsecret', 'demo-cookie-val', 'demo-password-val', 'demo-sensitive-device-name']) {
    assert.equal(serialized.includes(forbidden), false, `serialized output leaked ${forbidden}`);
    assert.equal(formatted.includes(forbidden), false, `formatted output leaked ${forbidden}`);
  }
});

test('diagnoseNetLogFile handles missing file gracefully and reads .1 backup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-diag-test-'));
  try {
    const missing = diagnoseNetLogFile(join(dir, 'nonexistent.jsonl'));
    assert.equal(missing.exists, false);
    assert.equal(missing.analysis, null);

    const logFile = join(dir, 'dsh-au-net.jsonl');
    writeFileSync(`${logFile}.1`, `${JSON.stringify({ event: 'client.unknown', reason: 'session-sort-diag' })}\n`, 'utf8');
    writeFileSync(logFile, `${JSON.stringify({ event: 'bridge.auth_failed' })}\n`, 'utf8');
    const report = diagnoseNetLogFile(logFile);
    assert.equal(report.exists, true);
    assert.equal(report.filesRead, 2);
    assert.equal(report.analysis.dimensions.unknownBurst.sessionSortDiagCount, 1);
    assert.equal(report.analysis.dimensions.authFlood.total, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runBenchSuite runs all 6 scenarios and closes all local servers cleanly', async () => {
  const result = await runBenchSuite({
    tcpReuse: { requestCount: 6, requestDelayMs: 5 },
    slowDeviceIsolation: { fastDelayMs: 5, slowDelayMs: 250 },
    authCircuitBreaker: { rounds: 5 },
    preloadCache: { sessionCount: 4, observeDelayMs: 2 },
  });
  assert.equal(result.ok, true);
  const s = result.scenarios;
  assert.equal(s.tcpReuse.ok, true);
  assert.equal(s.tcpReuse.requests, 6);
  assert.equal(s.slowDeviceIsolation.ok, true);
  assert.equal(s.slowDeviceIsolation.fastCardsReturned, 3);
  assert.equal(s.authCircuitBreaker.ok, true);
  assert.equal(s.preloadCache.ok, true);
  assert.equal(s.preloadCache.warmHits, 4);
  assert.equal(s.statusLatency.ok, true);
  assert.equal(s.sseStability.ok, true);
  assert.equal(s.sseStability.passthroughOk, true);
  assert.equal(s.sseStability.upstreamClosedOnAbort, true);
});

test('sandbox-bsk-verify dry-run succeeds cleanly without touching port 11347', async () => {
  const dry = await runDryRun();
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.notEqual(dry.port, 11347);
  assert.equal(dry.sessionCount, 20);
  assert.equal(dry.preloadResult, 'ready');
  assert.equal(dry.disconnectScheduled, true);

  const cliOut = execFileSync(process.execPath, ['scripts/sandbox-bsk-verify.mjs', '--dry-run', '--json'], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  const parsed = JSON.parse(cliOut);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessionCount, 20);
});
