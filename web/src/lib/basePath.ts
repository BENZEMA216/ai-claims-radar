/**
 * Base path utilities for static subpath deployments (e.g., GitHub Pages at /ai-claims-radar).
 *
 * Next.js `<Link href="...">` automatically prepends `basePath`, whereas raw `<img>`,
 * SVG `<image>`, Canvas `new Image()`, `<a href="/api/...">`, `<a href="/llms.txt">`,
 * and `metadata.icons` do NOT — wrap all raw static asset paths with `withBasePath(...)`.
 */

const rawBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").trim();

export const BASE_PATH =
  rawBasePath && rawBasePath !== "/"
    ? `/${rawBasePath.replace(/^\/+|\/+$/g, "")}`
    : "";

export function withBasePath(path: string): string {
  if (!path) return path;
  if (
    path.startsWith("http://") ||
    path.startsWith("https://") ||
    path.startsWith("data:") ||
    path.startsWith("blob:") ||
    path.startsWith("mailto:") ||
    path.startsWith("#")
  ) {
    return path;
  }
  if (!BASE_PATH) return path;
  if (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`)) {
    return path;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${BASE_PATH}${normalized}`;
}
