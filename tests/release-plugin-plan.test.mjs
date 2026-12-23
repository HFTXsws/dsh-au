import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { runClientBuildCheck } from '../.agents/skills/au-plugin-release/scripts/release-plugin.mjs';

function makeTempRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-au-release-plan-'));
  t.after(() => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    assert.ok(basename(dir).startsWith('dsh-au-release-plan-'));
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('plan 模式严格只读：仅执行 --check，产物过期时不改写文件并如实回报失败', (t) => {
  const repoRoot = makeTempRepo(t);
  const clientFile = join(repoRoot, 'client', 'client.js');
  mkdirSync(dirname(clientFile), { recursive: true });
  writeFileSync(clientFile, '// stale bundle\n', 'utf8');
  const past = new Date('2020-01-01T00:00:00Z');
  utimesSync(clientFile, past, past);
  const before = statSync(clientFile, { bigint: true });

  const calls = [];
  const res = runClientBuildCheck({
    mode: 'plan',
    repoRoot,
    runCmdFn: (cmd, args) => {
      calls.push({ cmd, args });
      return { ok: false, stdout: '', stderr: 'client/client.js 与 client/src 不一致', error: null };
    },
  });

  assert.equal(calls.length, 1, 'plan 模式只能调用一次检查命令，不能触发写入型构建');
  assert.deepEqual(calls[0].args, ['scripts/build-client.js', '--check']);
  assert.equal(res.ok, false);
  assert.match(res.message, /不一致/);
  assert.equal(readFileSync(clientFile, 'utf8'), '// stale bundle\n');
  assert.equal(statSync(clientFile, { bigint: true }).mtimeNs, before.mtimeNs);
});

test('apply 模式先构建再校验，校验通过时返回 ok: true', (t) => {
  const repoRoot = makeTempRepo(t);
  const calls = [];
  const res = runClientBuildCheck({
    mode: 'apply',
    repoRoot,
    runCmdFn: (cmd, args) => {
      calls.push({ cmd, args });
      return { ok: true, stdout: args.includes('--check') ? 'client/client.js 与源文件一致' : '已生成', stderr: '', error: null };
    },
  });

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].args, ['scripts/build-client.js']);
  assert.deepEqual(calls[1].args, ['scripts/build-client.js', '--check']);
  assert.equal(res.ok, true);
  assert.match(res.message, /一致/);
});
