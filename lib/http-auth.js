/**
 * 调用宿主 `ctx.connection` 做 Host/Origin 与浏览器会话校验：
 * - 新版 DSH（0.3+）：`ctx.connection.admit(req)?.rejection`
 * - 旧版 DSH：`ctx.connection.requestRejection(req)`
 * - 无 connection 服务（如极简单测）：返回 undefined。
 */
export function getConnectionRejection(ctx, req) {
  const conn = (typeof ctx?.get === 'function' ? ctx.get('connection') : undefined) || ctx?.connection;
  if (typeof conn?.requestRejection === 'function') {
    return conn.requestRejection(req);
  }
  if (typeof conn?.admit === 'function') {
    try {
      const admission = conn.admit(req);
      return admission && typeof admission.rejection === 'number' ? admission.rejection : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
