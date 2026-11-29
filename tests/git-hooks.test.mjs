import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCommitMessage, validatePrePush } from '../scripts/git-hooks.mjs';

const SHA_A = '1'.repeat(40);
const SHA_B = '2'.repeat(40);
const ZERO_SHA = '0'.repeat(40);

test('pre-push 仅允许 origin 推送 main 与 v* 标签，拦截 dev 与删除 main', () => {
  assert.equal(
    validatePrePush({
      remoteName: 'origin',
      stdinText: `refs/heads/main ${SHA_A} refs/heads/main ${SHA_B}\n`,
      env: {},
    }).ok,
    true,
  );

  assert.equal(
    validatePrePush({
      remoteName: 'origin',
      stdinText: `refs/tags/v0.2.3 ${SHA_A} refs/tags/v0.2.3 ${ZERO_SHA}\n`,
      env: {},
    }).ok,
    true,
  );

  const devToOrigin = validatePrePush({
    remoteName: 'origin',
    stdinText: `refs/heads/dev ${SHA_A} refs/heads/dev ${ZERO_SHA}\n`,
    env: {},
  });
  assert.equal(devToOrigin.ok, false);
  assert.match(devToOrigin.errors[0], /origin 仅允许推送 main/);

  const devToOriginMain = validatePrePush({
    remoteName: 'origin',
    stdinText: `refs/heads/dev ${SHA_A} refs/heads/main ${SHA_B}\n`,
    env: {},
  });
  assert.equal(devToOriginMain.ok, false);
  assert.match(devToOriginMain.errors[0], /merge --squash dev/);

  const deleteMain = validatePrePush({
    remoteName: 'origin',
    stdinText: `(delete) ${ZERO_SHA} refs/heads/main ${SHA_B}\n`,
    env: {},
  });
  assert.equal(deleteMain.ok, false);

  assert.equal(
    validatePrePush({
      remoteName: 'private',
      stdinText: `refs/heads/dev ${SHA_A} refs/heads/dev ${ZERO_SHA}\n`,
      env: {},
    }).ok,
    true,
  );
});

test('commit-msg 在 dev 放行，在 main 强制 Conventional Commits 与开源口径校验', () => {
  assert.equal(
    validateCommitMessage({
      branch: 'dev',
      rawMessage: '随便暂存一下\n',
      env: {},
    }).ok,
    true,
  );

  assert.equal(
    validateCommitMessage({
      branch: 'main',
      rawMessage: 'feat(sync): 支持可选叠加配置目录并展示来源标签\n',
      env: {},
    }).ok,
    true,
  );

  const badFormat = validateCommitMessage({
    branch: 'main',
    rawMessage: '更新了一下同步功能\n',
    env: {},
  });
  assert.equal(badFormat.ok, false);
  assert.match(badFormat.errors[0], /Conventional Commits/);

  const privateWord = validateCommitMessage({
    branch: 'main',
    rawMessage: 'feat(sync): 适配公司电脑不拉取的叠加层\n',
    env: {},
  });
  assert.equal(privateWord.ok, false);
  assert.match(privateWord.errors[0], /维护者私有环境表述/);

  const leakedToken = validateCommitMessage({
    branch: 'main',
    rawMessage: 'fix(auth): test ghp_1234567890123456789012345\n',
    env: {},
  });
  assert.equal(leakedToken.ok, false);
  assert.match(leakedToken.errors[0], /密钥\/令牌/);

  assert.equal(
    validateCommitMessage({
      branch: 'main',
      rawMessage: 'Revert "feat(sync): 支持叠加层"\n',
      env: {},
    }).ok,
    true,
  );
});
