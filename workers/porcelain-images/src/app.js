import { passwordOk } from "./auth.js";
import { corsHeaders, foreignOrigin, jsonResponse } from "./cors.js";
import { DATE_RE, applyUpload, commitMessage } from "./digest.js";
import { gatePage } from "./gate.js";
import { createGitHub } from "./github.js";
import { resizeToJpeg, sniffImage } from "./image.js";
import { renderDigestPdf } from "./pdf.js";
import { authorized, clearCookie, sessionCookie } from "./session.js";

const MAX_BYTES = 8 * 1024 * 1024;

const PRIVATE = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

function pathOf(url) {
  return new URL(url).pathname.replace(/\/+$/, "") || "/";
}

function html(body, status, extraHeaders) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      ...PRIVATE,
      ...extraHeaders,
    },
  });
}

export function createApp({
  resizeImage = resizeToJpeg,
  github = createGitHub(),
  assets = {},
  fontBytes = null,
} = {}) {
  return {
    async fetch(request, env) {
      const path = pathOf(request.url);
      try {
        if (request.method === "OPTIONS") {
          if (foreignOrigin(request)) return new Response(null, { status: 403 });
          return new Response(null, { status: 204, headers: corsHeaders(request) });
        }
        if (foreignOrigin(request)) {
          return jsonResponse({ error: "来源不允许" }, 403, request);
        }
        if (path === "/login" && request.method === "POST") return await login(request, env);
        if (path === "/logout" && request.method === "POST") {
          return new Response(null, {
            status: 303,
            headers: { location: "/", "set-cookie": clearCookie(request), ...PRIVATE },
          });
        }

        const allowed = await authorized(request, env);
        if (path === "/" && request.method === "GET") {
          if (!env || !env.ADMIN_PASSWORD) return html(gatePage("Worker 还没设置 ADMIN_PASSWORD"), 503);
          if (!allowed) return html(gatePage(""));
          return serveAsset(assets, "/");
        }
        if (assets[path] && request.method === "GET") {
          if (!allowed) return new Response("找不到", { status: 404, headers: PRIVATE });
          return serveAsset(assets, path);
        }
        if ((path === "/api/index" || path.startsWith("/api/day/")) && request.method === "GET") {
          if (!env || !env.ADMIN_PASSWORD) return jsonResponse({ error: "Worker 还没设置 ADMIN_PASSWORD" }, 503, request);
          if (!allowed) return jsonResponse({ error: "口令不对" }, 401, request);
          return await proxyDigest(path, env, github, request);
        }
        if (path === "/api/pdf" && request.method === "GET") {
          if (!env || !env.ADMIN_PASSWORD) return jsonResponse({ error: "Worker 还没设置 ADMIN_PASSWORD" }, 503, request);
          if (!allowed) return jsonResponse({ error: "口令不对" }, 401, request);
          const date = new URL(request.url).searchParams.get("date") || "";
          return await pdfDownload(request, env, github, fontBytes, date);
        }
        if (path === "/upload" && request.method === "POST") {
          if (!env || !env.ADMIN_PASSWORD) return jsonResponse({ error: "Worker 还没设置 ADMIN_PASSWORD" }, 503, request);
          if (!allowed) return jsonResponse({ error: "口令不对" }, 401, request);
          return await upload(request, env, { resizeImage, github });
        }
        return jsonResponse({ error: "没有这个接口" }, 404, request);
      } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 500;
        const message = status === 500 ? "写入失败" : (error.message || "写入失败");
        console.log(JSON.stringify({
          msg: "request",
          ok: false,
          status,
          error: String(error && error.message ? error.message : error).slice(0, 200),
        }));
        if (path === "/" || path === "/login") return html(gatePage("进不去，请再试一次"), status === 500 ? 500 : status);
        return jsonResponse({ error: message }, status >= 400 && status < 600 ? status : 500, request);
      }
    },
  };
}

function serveAsset(assets, path) {
  const asset = assets[path];
  if (!asset || typeof asset.body !== "string") {
    return new Response("找不到", { status: 404, headers: PRIVATE });
  }
  return new Response(asset.body, {
    status: 200,
    headers: { "content-type": asset.type, ...PRIVATE },
  });
}

async function login(request, env) {
  if (!env || !env.ADMIN_PASSWORD) return html(gatePage("Worker 还没设置 ADMIN_PASSWORD"), 503);
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > 4096) return html(gatePage("口令不对"), 401);
  let password = "";
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => ({}));
    password = String(body.password || "");
  } else {
    const form = await request.formData();
    password = String(form.get("password") || "");
  }
  if (!(await passwordOk(password, env.ADMIN_PASSWORD))) return html(gatePage("口令不对"), 401);
  return new Response(null, {
    status: 303,
    headers: {
      location: "/",
      "set-cookie": await sessionCookie(env.ADMIN_PASSWORD, request),
      ...PRIVATE,
    },
  });
}

async function proxyDigest(path, env, github, request) {
  let file = "index.json";
  if (path.startsWith("/api/day/")) {
    const date = path.slice("/api/day/".length);
    if (!DATE_RE.test(date) || date.includes("/")) {
      return jsonResponse({ error: "日期格式应为 YYYY-MM-DD" }, 400, request);
    }
    file = `${date}.json`;
  }
  const branch = await github.getBranch(env);
  let text;
  try {
    text = await github.getText(env, `porcelain/data/${file}`, branch.sha);
  } catch (error) {
    if (error.status === 404) return jsonResponse({ error: "读不到日报" }, 404, request);
    throw error;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "日报读不了" }, 502, request);
  }
  if (file !== "index.json" && data.date !== file.slice(0, 10)) {
    return jsonResponse({ error: "这一天的数据和日期对不上" }, 502, request);
  }
  return new Response(text, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...PRIVATE,
      ...corsHeaders(request),
    },
  });
}

async function pdfDownload(request, env, github, fontBytes, date) {
  if (!DATE_RE.test(date)) return jsonResponse({ error: "日期格式应为 YYYY-MM-DD" }, 400, request);
  if (!fontBytes) return jsonResponse({ error: "Worker 还没放进中文字体" }, 500, request);
  const branch = await github.getBranch(env);
  const text = await github.getText(env, `porcelain/data/${date}.json`, branch.sha);
  const digest = JSON.parse(text);
  if (digest.date !== date) return jsonResponse({ error: "这一天的数据和日期对不上" }, 502, request);
  const pdf = await renderDigestPdf({
    digest,
    fontBytes,
    loadImage: (repoPath) => github.getBytes(env, repoPath, branch.sha),
  });
  return new Response(pdf, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="porcelain-${date}.pdf"`,
      ...PRIVATE,
      ...corsHeaders(request),
    },
  });
}

async function upload(request, env, { resizeImage, github }) {
  if (!env.GITHUB_TOKEN) return jsonResponse({ error: "Worker 还没设置 GITHUB_TOKEN" }, 503, request);
  const length = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > MAX_BYTES + 1024 * 1024) {
    return jsonResponse({ error: "图片太大，请控制在 8MB 以内" }, 413, request);
  }
  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return jsonResponse({ error: "没有图片文件" }, 400, request);
  }
  if (file.size > MAX_BYTES) return jsonResponse({ error: "图片太大，请控制在 8MB 以内" }, 413, request);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return jsonResponse({ error: "只收 JPEG、PNG、WebP 或 HEIC" }, 415, request);

  let jpeg;
  try {
    jpeg = await resizeImage(bytes);
  } catch (error) {
    console.log(JSON.stringify({
      msg: "resize",
      ok: false,
      kind,
      error: String(error && error.message ? error.message : error).slice(0, 160),
    }));
    const message = kind === "heic"
      ? "这是 HEIC，Worker 转不了。请在相册里导出 JPEG，或用 iPhone 的 Safari 打开本页再传。"
      : "这张图读不了，请换 JPEG、PNG 或 WebP。";
    return jsonResponse({ error: message }, 415, request);
  }
  if (!jpeg || jpeg.length < 20 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    return jsonResponse({ error: "缩图失败" }, 415, request);
  }

  const input = {
    date: String(form.get("date") || "").trim(),
    saleId: String(form.get("saleId") || "").trim(),
    target: String(form.get("target") || "").trim(),
    lot: form.get("lot") == null ? "" : String(form.get("lot")),
    lotIndex: Number(form.get("lotIndex")),
  };
  if (!DATE_RE.test(input.date)) return jsonResponse({ error: "日期格式应为 YYYY-MM-DD" }, 400, request);

  let applied;
  let committed;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const branch = await github.getBranch(env);
    const commit = await github.getCommit(env, branch.sha);
    const original = await github.getText(env, `porcelain/data/${input.date}.json`, branch.sha);
    applied = applyUpload(original, input);
    const files = [{ path: applied.repoPath, bytes: jpeg }];
    if (applied.json !== original) files.push({ path: applied.jsonPath, text: applied.json });
    try {
      committed = await github.commit(env, {
        parentSha: branch.sha,
        baseTree: commit.treeSha,
        message: commitMessage(input),
        files,
      });
      break;
    } catch (error) {
      if (error.code === "not_fast_forward" && attempt < 3) continue;
      if (error.code === "not_fast_forward") {
        error.status = 409;
        error.message = "仓库连续被别人更新，请再传一次";
      }
      throw error;
    }
  }

  console.log(JSON.stringify({
    msg: "upload",
    ok: true,
    date: input.date,
    saleId: input.saleId,
    target: input.target,
    bytes: jpeg.length,
    commit: String(committed.sha || "").slice(0, 12),
  }));
  return jsonResponse({
    ok: true,
    image: applied.relative,
    coverUpdated: applied.coverUpdated,
    commit: committed.sha,
  }, 200, request);
}
