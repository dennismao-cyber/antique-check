// The admin is served from GitHub Pages. Do not reflect other origins.
export const PAGES_ORIGIN = "https://dennismao-cyber.github.io";

export function corsHeaders(origin) {
  const headers = { vary: "Origin" };
  if (origin !== PAGES_ORIGIN) return headers;
  headers["access-control-allow-origin"] = PAGES_ORIGIN;
  headers["access-control-allow-methods"] = "POST, OPTIONS";
  headers["access-control-allow-headers"] = "content-type, x-admin-password";
  headers["access-control-max-age"] = "86400";
  return headers;
}

export function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(origin),
    },
  });
}
