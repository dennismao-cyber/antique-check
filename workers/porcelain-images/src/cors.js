// The admin is same-origin with this Worker. Do not reflect other sites.
export function requestOrigin(request) {
  return new URL(request.url).origin;
}

export function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  const headers = { vary: "Origin" };
  if (!origin || origin !== requestOrigin(request)) return headers;
  headers["access-control-allow-origin"] = origin;
  headers["access-control-allow-methods"] = "GET, POST, OPTIONS";
  headers["access-control-allow-headers"] = "content-type, x-admin-password";
  headers["access-control-allow-credentials"] = "true";
  headers["access-control-max-age"] = "86400";
  return headers;
}

export function jsonResponse(body, status, request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      ...corsHeaders(request),
    },
  });
}

export function foreignOrigin(request) {
  const origin = request.headers.get("origin") || "";
  return Boolean(origin) && origin !== requestOrigin(request);
}
