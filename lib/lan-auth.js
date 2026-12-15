import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// 局域网接入密码：本机配置只保存 scrypt 加盐哈希，格式 `scrypt$<saltHex>$<hashHex>`。
const KEY_LEN = 32;
export const LAN_PASSWORD_MIN_LENGTH = 4;
export const LAN_SESSION_COOKIE_NAME = 'dsh_au_lan_sid';

/** 生成密码哈希；明文不落盘。 */
export function hashLanPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, KEY_LEN);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

/** 校验明文是否匹配已保存哈希；格式损坏一律视为不匹配。 */
export function verifyLanPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
    return expected.length === KEY_LEN && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** 只认格式正确的哈希，脏数据按“未设置密码”处理。 */
export function normalizeLanPasswordHash(value) {
  return typeof value === 'string' && /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(value) ? value : '';
}

/** 从 Authorization: Basic 头取出密码；账号部分忽略，访问方可随意填写。 */
export function readBasicAuthPassword(header) {
  const match = /^Basic\s+(.+)$/i.exec(String(header || '').trim());
  if (!match) return null;
  let decoded = '';
  try { decoded = Buffer.from(match[1], 'base64').toString('utf8'); } catch { return null; }
  const sep = decoded.indexOf(':');
  return sep >= 0 ? decoded.slice(sep + 1) : null;
}

/**
 * 按来源 IP 计数的失败限速：连续失败 MAX_FAILURES 次后锁定 LOCK_MS，防止局域网内暴力猜密码。
 * 成功一次即清零。
 */
export function createLanAuthLimiter({ maxFailures = 5, lockMs = 60_000, now = () => Date.now() } = {}) {
  const records = new Map();
  return {
    isLocked(ip) {
      const rec = records.get(ip);
      if (!rec || !rec.lockedUntil) return false;
      if (rec.lockedUntil > now()) return true;
      records.delete(ip);
      return false;
    },
    fail(ip) {
      const rec = records.get(ip) || { count: 0, lockedUntil: 0 };
      rec.count += 1;
      if (rec.count >= maxFailures) { rec.lockedUntil = now() + lockMs; rec.count = 0; }
      records.set(ip, rec);
    },
    succeed(ip) { records.delete(ip); },
  };
}

/** 从 Cookie 请求头中安全解析指定名称的会话 Cookie 值；不匹配返回空串。 */
export function readLanSessionCookie(cookieHeader, cookieName = LAN_SESSION_COOKIE_NAME) {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  if (typeof raw !== 'string' || !raw || typeof cookieName !== 'string' || !cookieName) return '';
  for (const item of raw.split(';')) {
    const part = item.trim();
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === cookieName) {
      return part.slice(eq + 1).trim();
    }
  }
  return '';
}

/** 从 Cookie 请求头中剥离指定会话 Cookie，避免透传给本地上游 DSH。 */
export function stripLanSessionCookie(cookieHeader, cookieName = LAN_SESSION_COOKIE_NAME) {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  if (typeof raw !== 'string' || !raw) return '';
  if (typeof cookieName !== 'string' || !cookieName) return raw.trim();
  const kept = [];
  for (const item of raw.split(';')) {
    const part = item.trim();
    if (!part) continue;
    const eq = part.indexOf('=');
    const name = eq > 0 ? part.slice(0, eq).trim() : '';
    if (name === cookieName) continue;
    kept.push(part);
  }
  return kept.join('; ');
}

/**
 * 局域网桥接会话仓库：
 * - issue(passwordHash)：签发 32 字节随机 hex token，超上限时淘汰最旧条目；
 * - verify(token, currentPasswordHash)：校验未过期且密码哈希未变更后滑动续期，否则删除失效条目。
 */
export function createLanSessionStore({ ttlMs = 7 * 24 * 3600 * 1000, maxSessions = 64, now = () => Date.now() } = {}) {
  const sessions = new Map();
  const ttl = Number.isFinite(ttlMs) ? ttlMs : 7 * 24 * 3600 * 1000;
  const cap = Number.isFinite(maxSessions) && maxSessions >= 1 ? Math.floor(maxSessions) : 64;
  return {
    issue(passwordHash) {
      if (typeof passwordHash !== 'string' || !passwordHash) return '';
      const token = randomBytes(32).toString('hex');
      sessions.set(token, { passwordHash, expiresAt: now() + ttl });
      while (sessions.size > cap) {
        const oldest = sessions.keys().next().value;
        if (oldest !== undefined) sessions.delete(oldest);
        else break;
      }
      return token;
    },
    verify(token, currentPasswordHash) {
      if (typeof token !== 'string' || !token) return false;
      const rec = sessions.get(token);
      if (!rec) return false;
      const currentNow = now();
      if (typeof currentPasswordHash !== 'string' || !currentPasswordHash || rec.expiresAt <= currentNow || rec.passwordHash !== currentPasswordHash) {
        sessions.delete(token);
        return false;
      }
      rec.expiresAt = currentNow + ttl;
      return true;
    },
  };
}
