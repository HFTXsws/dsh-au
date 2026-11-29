#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ZERO_SHA = '0'.repeat(40);
const CONVENTIONAL_SUBJECT_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: \S.*$/;
const AUTO_GENERATED_SUBJECT_RE = /^(Merge |Revert "|(?:fixup|squash|amend)! )/;
const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
];
const PRIVATE_CONTEXT_RE = /外公内私|公司电脑|公司机|家庭设备|私人敏感词/;

export function parsePrePushLines(stdinText) {
  return String(stdinText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [localRef = '', localSha = '', remoteRef = '', remoteSha = ''] = line.split(/\s+/);
      return { localRef, localSha, remoteRef, remoteSha };
    });
}

export function validatePrePush({ remoteName, stdinText, env = process.env }) {
  if (env?.DSH_AU_SKIP_PRE_PUSH_CHECK === '1') {
    return { ok: true, errors: [] };
  }
  if (remoteName !== 'origin') {
    return { ok: true, errors: [] };
  }

  const updates = parsePrePushLines(stdinText);
  const errors = [];

  for (const { localRef, localSha, remoteRef } of updates) {
    const isDelete = localRef === '(delete)' || localSha === ZERO_SHA;
    if (remoteRef === 'refs/heads/main') {
      if (isDelete) {
        errors.push('禁止在公开远端 origin 删除 main 分支。');
      } else if (localRef !== 'refs/heads/main') {
        errors.push(
          `禁止直接将 ${localRef} 推送到 origin/main；请先切到 main 执行 git merge --squash dev 并审查提交信息。`,
        );
      }
      continue;
    }

    if (remoteRef.startsWith('refs/tags/v')) {
      continue;
    }

    errors.push(
      `公开远端 origin 仅允许推送 main 分支与 v* 版本标签，已拦截: ${localRef} -> ${remoteRef}（日常开发请推至 private 远端，例如 git push private dev）。`,
    );
  }

  return { ok: errors.length === 0, errors };
}

export function extractCommitText(rawMessage) {
  const lines = String(rawMessage || '')
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('#'));
  return lines.join('\n').trim();
}

export function validateCommitMessage({ branch, rawMessage, env = process.env }) {
  if (env?.DSH_AU_SKIP_COMMIT_MSG_CHECK === '1') {
    return { ok: true, errors: [] };
  }
  if (branch !== 'main') {
    return { ok: true, errors: [] };
  }

  const text = extractCommitText(rawMessage);
  const errors = [];
  if (!text) {
    return { ok: false, errors: ['main 分支提交信息不能为空。'] };
  }

  const subject = text.split(/\r?\n/, 1)[0].trim();
  if (!AUTO_GENERATED_SUBJECT_RE.test(subject)) {
    if (!CONVENTIONAL_SUBJECT_RE.test(subject)) {
      errors.push(
        `main 分支首行必须符合 Conventional Commits 格式（如 feat(sync): 支持双层配置叠加），当前: "${subject}"`,
      );
    }
    if (subject.length > 100) {
      errors.push(`main 分支首行长度超过 100 字符（当前 ${subject.length}），请精简标题并把细节写进正文。`);
    }
  }

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(text)) {
      errors.push('提交信息疑似包含密钥/令牌凭据，已阻止提交。');
      break;
    }
  }

  const contextMatch = text.match(PRIVATE_CONTEXT_RE);
  if (contextMatch) {
    errors.push(
      `main 分支面向公开开源用户，提交信息中请勿使用维护者私有环境表述（命中 "${contextMatch[0]}"），建议改为通用开源措辞。`,
    );
  }

  return { ok: errors.length === 0, errors };
}

function getCurrentBranch() {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function main() {
  const [hookName, ...args] = process.argv.slice(2);
  if (hookName === 'pre-push') {
    const [remoteName = ''] = args;
    const stdinText = readFileSync(0, 'utf8');
    const result = validatePrePush({ remoteName, stdinText });
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`[dsh-au pre-push] ${err}`);
      }
      process.exit(1);
    }
    return;
  }

  if (hookName === 'commit-msg') {
    const [msgFile] = args;
    if (!msgFile) {
      console.error('[dsh-au commit-msg] 缺少提交信息文件路径参数。');
      process.exit(2);
    }
    const branch = getCurrentBranch();
    const rawMessage = readFileSync(msgFile, 'utf8');
    const result = validateCommitMessage({ branch, rawMessage });
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`[dsh-au commit-msg] ${err}`);
      }
      process.exit(1);
    }
    return;
  }

  console.error(`[dsh-au git-hooks] 未知钩子类型: ${hookName || '(empty)'}`);
  process.exit(2);
}

const isEntrypoint =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  main();
}
