import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { PassThrough } from 'node:stream';
import {
  buildContinuationDraftText,
  buildMinimalZipBuffer,
  exportAndCreateContinuationSession,
  exportSessionLogZipToDisk,
  pruneOldExports,
  readSessionModelSelection,
  resolveExportsDir,
} from '../lib/session-log-export.js';
import { createRuntimeBridge } from '../lib/runtime-bridge.js';
import { registerTodoRoutes } from '../lib/todo/index.js';

function withTempExportsDir(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-au-exports-'));
    const prev = process.env.DSH_AU_EXPORTS_DIR;
    process.env.DSH_AU_EXPORTS_DIR = dir;
    try {
      await fn(dir);
    } finally {
      if (prev === undefined) delete process.env.DSH_AU_EXPORTS_DIR;
      else process.env.DSH_AU_EXPORTS_DIR = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('pruneOldExports removes expired (>7d) and overflow (>30) archives without touching unrelated files', withTempExportsDir((dir) => {
  const missingResult = pruneOldExports(join(dir, 'nonexistent'));
  assert.deepEqual(missingResult, { removedCount: 0, keptCount: 0 });

  const now = 1_750_000_000_000;
  const eightDaysAgo = new Date(now - 8 * 24 * 60 * 60 * 1000);

  // 2 个超过 7 天的过期导出包
  for (const name of ['dsh-session-old1-20260101-000000.zip', 'dsh-session-old2-20260102-000000.zip']) {
    const p = join(dir, name);
    writeFileSync(p, 'stale');
    utimesSync(p, eightDaysAgo, eightDaysAgo);
  }

  // 33 个未过期的导出包（新旧间隔 10 秒）
  for (let i = 0; i < 33; i += 1) {
    const name = `dsh-session-keep${String(i).padStart(2, '0')}-20261209-120000.zip`;
    const p = join(dir, name);
    writeFileSync(p, `zip-${i}`);
    const ts = new Date(now - i * 10_000);
    utimesSync(p, ts, ts);
  }

  // 非目标文件与同名目录绝不可被误删
  const unrelatedTxt = join(dir, 'notes.txt');
  const unrelatedZip = join(dir, 'other-backup.zip');
  const unrelatedSubdir = join(dir, 'dsh-session-dir.zip');
  writeFileSync(unrelatedTxt, 'keep me');
  writeFileSync(unrelatedZip, 'keep me too');
  mkdirSync(unrelatedSubdir);
  utimesSync(unrelatedTxt, eightDaysAgo, eightDaysAgo);
  utimesSync(unrelatedZip, eightDaysAgo, eightDaysAgo);

  const result = pruneOldExports(dir, { now });
  assert.equal(result.removedCount, 5); // 2 expired + 3 overflow beyond 30
  assert.equal(result.keptCount, 30);

  const remainingNames = new Set(readdirSync(dir));
  assert.equal(remainingNames.has('notes.txt'), true);
  assert.equal(remainingNames.has('other-backup.zip'), true);
  assert.equal(remainingNames.has('dsh-session-dir.zip'), true);
  assert.equal(remainingNames.has('dsh-session-old1-20260101-000000.zip'), false);
  assert.equal(remainingNames.has('dsh-session-keep00-20261209-120000.zip'), true);
  assert.equal(remainingNames.has('dsh-session-keep29-20261209-120000.zip'), true);
  assert.equal(remainingNames.has('dsh-session-keep30-20261209-120000.zip'), false);
  assert.equal(remainingNames.has('dsh-session-keep32-20261209-120000.zip'), false);
}));

test('exportSessionLogZipToDisk writes a valid ZIP archive via fallback JSONL path and avoids collisions', withTempExportsDir(async (dir) => {
  assert.equal(resolveExportsDir(), dir);

  const ctx = {
    get: (key) => (key === 'sessionQuery'
      ? {
          readSession: async (sid) => {
            if (sid !== 'sess-abc_1234567890-tail') throw new Error('not found');
            return {
              session: { id: sid, version: 4, createdAt: 1700000000000, cwd: '/tmp/demo-workspace' },
              events: [
                { seq: 0, type: 'user/message', data: { content: [{ type: 'text', text: 'hello' }] } },
                { seq: 1, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'world' }] } } },
              ],
            };
          },
        }
      : undefined),
  };

  const missing = await exportSessionLogZipToDisk(ctx, 'sess-missing');
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);

  const fixedNow = new Date(2026, 11, 9, 14, 30, 5).getTime();
  const first = await exportSessionLogZipToDisk(ctx, 'sess-abc_1234567890-tail', { now: fixedNow });
  assert.equal(first.ok, true);
  assert.equal(isAbsolute(first.filePath), true);
  assert.equal(existsSync(first.filePath), true);
  assert.match(first.fileName, /^dsh-session-sess-abc_1234567-20261209-143005\.zip$/);

  const bytes = readFileSync(first.filePath);
  assert.equal(bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4B, 0x03, 0x04])), true);
  assert.equal(bytes.includes(Buffer.from('session.jsonl', 'utf8')), true);
  assert.equal(bytes.includes(Buffer.from('"text":"hello"', 'utf8')), true);
  assert.equal(bytes.includes(Buffer.from('"text":"world"', 'utf8')), true);

  // 同一秒再次导出不覆盖已有文件
  const second = await exportSessionLogZipToDisk(ctx, 'sess-abc_1234567890-tail', { now: fixedNow });
  assert.equal(second.ok, true);
  assert.notEqual(second.filePath, first.filePath);
  assert.match(second.fileName, /^dsh-session-sess-abc_1234567-20261209-143005-[0-9a-f]{4}\.zip$/);

  // buildMinimalZipBuffer 支持多条目打包
  const multiZip = buildMinimalZipBuffer([
    { name: 'a.txt', data: Buffer.from('alpha', 'utf8') },
    { name: 'b.txt', data: Buffer.from('beta', 'utf8') },
  ]);
  assert.equal(multiZip.subarray(0, 4).equals(Buffer.from([0x50, 0x4B, 0x03, 0x04])), true);
}));

test('exportAndCreateContinuationSession exports ZIP, reuses workspace & model, produces draftText, and never sends prompt', withTempExportsDir(async () => {
  const createCalls = [];
  const selectModelCalls = [];
  const promptCalls = [];

  const ctx = {
    get: (key) => {
      if (key === 'sessionQuery') {
        return {
          readSession: async (sid) => {
            if (sid !== 'sess-source-1') throw new Error('missing');
            return {
              session: { id: sid, cwd: '/tmp/demo-workspace' },
              events: [
                { seq: 0, type: 'model/selected', data: { provider: 'fallback-p', model: 'fallback-m' } },
              ],
            };
          },
        };
      }
      if (key === 'workspaceRegistry') {
        return {
          list: () => [
            { workspaceId: 'ws-demo-01', title: 'demo-workspace', path: '/tmp/demo-workspace', sessionIds: ['sess-source-1'] },
          ],
        };
      }
      if (key === 'sessionController') {
        return {
          modelCatalog: async ({ sessionId }) => {
            assert.equal(sessionId, 'sess-source-1');
            return {
              ok: true,
              value: {
                current: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' },
              },
            };
          },
          create: async (payload) => {
            createCalls.push(payload);
            return { ok: true, value: { sessionId: 'sess-new-blank', workspaceId: payload.workspaceId } };
          },
          selectModel: async (payload) => {
            selectModelCalls.push(payload);
            return { ok: true, selected: payload };
          },
          prompt: async (payload) => {
            promptCalls.push(payload);
            return { ok: true };
          },
        };
      }
      return undefined;
    },
  };

  const result = await exportAndCreateContinuationSession(ctx, { sessionId: 'sess-source-1' });
  assert.equal(result.ok, true);
  assert.equal(existsSync(result.exportPath), true);
  assert.equal(result.newSessionId, 'sess-new-blank');
  assert.equal(result.workspaceId, 'ws-demo-01');
  assert.equal(result.cwd, '/tmp/demo-workspace');
  assert.deepEqual(result.selection, { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' });
  assert.equal(result.draftText, buildContinuationDraftText(result.exportPath));
  assert.match(result.draftText, /先告诉我目标，和预期执行的步骤，以及下一步是什么$/);
  assert.deepEqual(createCalls, [{ workspaceId: 'ws-demo-01' }]);
  assert.deepEqual(selectModelCalls, [{
    sessionId: 'sess-new-blank',
    provider: 'deepseek',
    model: 'deepseek-reasoner',
    reasoningEffort: 'high',
  }]);
  assert.equal(promptCalls.length, 0, 'must never auto-send prompt into the new blank session');
}));

test('readSessionModelSelection falls back to session events and selectModel failure emits modelWarning without blocking creation', withTempExportsDir(async () => {
  const ctx = {
    get: (key) => {
      if (key === 'sessionQuery') {
        return {
          readSession: async () => ({
            session: { id: 'sess-ev-model', cwd: '/tmp/unregistered-ws' },
            events: [
              { seq: 0, type: 'assistant/message', data: { message: { provider: 'openai', model: 'gpt-demo', reasoningEffort: 'medium' } } },
            ],
          }),
        };
      }
      if (key === 'sessionController') {
        return {
          create: async (payload) => ({ ok: true, sessionId: 'sess-new-fallback', cwd: payload.cwd }),
          selectModel: async () => ({ ok: false, error: 'model offline' }),
        };
      }
      return undefined;
    },
  };

  const parsed = await readSessionModelSelection(ctx, 'sess-ev-model');
  assert.deepEqual(parsed, { provider: 'openai', model: 'gpt-demo', reasoningEffort: 'medium' });

  const res = await exportAndCreateContinuationSession(ctx, { sessionId: 'sess-ev-model' });
  assert.equal(res.ok, true);
  assert.equal(res.newSessionId, 'sess-new-fallback');
  assert.equal(res.cwd, '/tmp/unregistered-ws');
  assert.equal(res.selection, null);
  assert.equal(res.modelWarning, 'model offline');
}));

test('registerTodoRoutes prunes on startup and handles local and cross-device exportAndContinueSession', withTempExportsDir(async (dir) => {
  const stalePath = join(dir, 'dsh-session-stale-20260101-000000.zip');
  writeFileSync(stalePath, 'stale');
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
  utimesSync(stalePath, eightDaysAgo, eightDaysAgo);

  const ctx = {
    get: (key) => {
      if (key === 'sessionQuery') {
        return {
          readSession: async (sid) => ({
            session: { id: sid, cwd: '/tmp/demo-ws' },
            events: [{ seq: 0, type: 'user/message', data: { content: [{ type: 'text', text: 'hi' }] } }],
          }),
        };
      }
      if (key === 'workspaceRegistry') {
        return { list: () => [{ workspaceId: 'ws-local', path: '/tmp/demo-ws', sessionIds: ['sess-local-1'] }] };
      }
      if (key === 'sessionController') {
        return {
          modelCatalog: async () => ({ ok: true, value: { current: { provider: 'p1', model: 'm1' } } }),
          create: async (payload) => ({ ok: true, sessionId: 'sess-local-new', workspaceId: payload.workspaceId }),
          selectModel: async () => ({ ok: true }),
        };
      }
      return undefined;
    },
  };

  const realBridge = createRuntimeBridge({
    ctx,
    getConfig: () => ({ localDeviceId: 'dev-local' }),
    getLocalHostInfo: () => ({ hostname: 'demo-host', ips: [] }),
  });

  const forwarded = [];
  const bridge = {
    ...realBridge,
    requestDevice: async (deviceId, path, body) => {
      forwarded.push({ deviceId, path, body });
      if (deviceId === 'dev-remote-ok') {
        return {
          ok: true,
          exportPath: '/tmp/remote-exports/dsh-session-r1.zip',
          fileName: 'dsh-session-r1.zip',
          newSessionId: 'sess-remote-new',
          workspaceId: 'ws-remote',
          cwd: '/tmp/remote-ws',
          selection: { provider: 'rp', model: 'rm' },
          draftText: '请先读取以下历史会话日志压缩包，基于其中的完整上下文继续后续工作：\n/tmp/remote-exports/dsh-session-r1.zip\n先告诉我目标，和预期执行的步骤，以及下一步是什么',
        };
      }
      if (deviceId === 'dev-remote-legacy') {
        return { ok: false, httpStatus: 404, error: 'Not Found' };
      }
      return { ok: false, error: '远端导出失败：磁盘只读' };
    },
  };

  let handler = null;
  const server = { register: (route) => { handler = route.handler; return () => { handler = null; }; } };
  const call = async (payload) => {
    const req = new PassThrough();
    req.method = 'POST';
    const res = { status: 0, body: '', writeHead(status) { this.status = status; }, end(text) { this.body = text; } };
    const pending = handler(req, res);
    req.end(JSON.stringify(payload));
    await pending;
    return { status: res.status, json: JSON.parse(res.body) };
  };

  delete globalThis.__dshAuTodoApplyActive;
  const dispose = registerTodoRoutes({ server, bridge, isEnabled: () => true });
  try {
    // 启动时已自动清理超 7 天的过期压缩包
    assert.equal(existsSync(stalePath), false);

    // 1. 本机请求
    const localRes = await call({ action: 'exportAndContinueSession', deviceId: 'local', sessionId: 'sess-local-1' });
    assert.equal(localRes.status, 200);
    assert.equal(localRes.json.ok, true);
    assert.equal(localRes.json.newSessionId, 'sess-local-new');
    assert.equal(existsSync(localRes.json.exportPath), true);
    assert.deepEqual(localRes.json.selection, { provider: 'p1', model: 'm1' });
    assert.equal(localRes.json.draftText, buildContinuationDraftText(localRes.json.exportPath));

    // 2. 跨设备成功透传
    const remoteOk = await call({
      action: 'exportAndContinueSession',
      deviceId: 'dev-remote-ok',
      sessionId: 'sess-r1',
      workspaceId: 'ws-remote',
      cwd: '/tmp/remote-ws',
    });
    assert.equal(remoteOk.status, 200);
    assert.equal(remoteOk.json.ok, true);
    assert.equal(remoteOk.json.exportPath, '/tmp/remote-exports/dsh-session-r1.zip');
    assert.equal(remoteOk.json.newSessionId, 'sess-remote-new');
    assert.deepEqual(remoteOk.json.selection, { provider: 'rp', model: 'rm' });
    assert.equal(forwarded[0].deviceId, 'dev-remote-ok');
    assert.equal(forwarded[0].path, '/dsh-au-todo/api');
    assert.equal(forwarded[0].body.deviceId, 'local');

    // 3. 远端 404 不得误落到本机执行
    const remoteLegacy = await call({ action: 'exportAndContinueSession', deviceId: 'dev-remote-legacy', sessionId: 'sess-r1' });
    assert.equal(remoteLegacy.json.ok, false);
    assert.match(remoteLegacy.json.error, /目标设备尚未加载/);

    // 4. 远端真实报错透传不吞错
    const remoteErr = await call({ action: 'exportAndContinueSession', deviceId: 'dev-remote-err', sessionId: 'sess-r1' });
    assert.equal(remoteErr.json.ok, false);
    assert.equal(remoteErr.json.error, '远端导出失败：磁盘只读');
  } finally {
    dispose();
  }
}));
