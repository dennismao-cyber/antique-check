import { passwordOk } from "./auth.js";

export const COOKIE_NAME = "porcelain_session";
const SESSION_LABEL = "porcelain-admin-session-v1";
const MAX_AGE = 60 * 60 * 12;

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return "";
}

export async function sessionToken(password) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(SESSION_LABEL));
  return base64url(new Uint8Array(signature));
}

export async function authorized(request, env) {
  const password = env && env.ADMIN_PASSWORD;
  if (!password) return false;
  const header = request.headers.get("x-admin-password") || "";
  if (header && await passwordOk(header, password)) return true;
  const token = await sessionToken(password);
  return passwordOk(readCookie(request, COOKIE_NAME), token);
}

export async function sessionCookie(password, request) {
  const token = await sessionToken(password);
  const secure = new URL(request.url).protocol === "https:";
  const parts = [
    `${COOKIE_NAME}=${token}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Strict",
    `Max-Age=${MAX_AGE}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(request) {
  const secure = new URL(request.url).protocol === "https:";
  const parts = [
    `${COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/",
    "SameSite=Strict",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
