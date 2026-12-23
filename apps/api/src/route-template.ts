import type { Context } from "hono";
import { matchedRoutes } from "hono/route";

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

/** Mẫu đường dẫn khai trong mã khớp với request (vd "GET /api/archive/:id"), không bao giờ là đường dẫn thật. */
export function routeTemplate(c: Context): string {
  const route = matchedRoutes(c).filter((r) => !r.path.endsWith("*")).pop();
  if (!route) return "(other)";
  return METHODS.has(c.req.method) ? `${c.req.method} ${route.path}` : route.path;
}
