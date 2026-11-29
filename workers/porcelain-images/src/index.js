import { passwordOk } from "./auth.js";
import { PAGES_ORIGIN, corsHeaders, jsonResponse } from "./cors.js";
import { DATE_RE, applyUpload, commitMessage } from "./digest.js";
import { createGitHub } from "./github.js";
import { resizeToJpeg, sniffImage } from "./image.js";

const MAX_BYTES = 8 * 1024 * 1024;

function uploadPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, "") || "/";
  return path === "/upload";
}

export function createApp({ resizeImage = resizeToJpeg, github = createGitHub() } = {}) {
  return {
    async fetch(request, env) {
      const origin = request.headers.get("origin") || "";
      try {
        if (request.method === "OPTIONS") {
          if (origin !== PAGES_ORIGIN) return new Response(null, { status: 403 });
          return new Response(null, { status: 204, headers: corsHeaders(origin) });
        }
        if (request.method !== "POST" || !uploadPath(request.url)) {
          return jsonResponse({ error: "没有这个接口" }, 404, origin);
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(length) && length > MAX_BYTES + 1024 * 1024) {
          return jsonResponse({ error: "图片太大，请控制在 8MB 以内" }, 413, origin);
        }
        if (!env || !env.ADMIN_PASSWORD) {
          return jsonResponse({ error: "Worker 还没设置 ADMIN_PASSWORD" }, 503, origin);
        }
        const provided = request.headers.get("x-admin-password") || "";
        if (!(await passwordOk(provided, env.ADMIN_PASSWORD))) {
          return jsonResponse({ error: "口令不对" }, 401, origin);
        }
        if (!env.GITHUB_TOKEN) {
          return jsonResponse({ error: "Worker 还没设置 GITHUB_TOKEN" }, 503, origin);
        }

        const form = await request.formData();
        const file = form.get("file");
        if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
          return jsonResponse({ error: "没有图片文件" }, 400, origin);
        }
        if (file.size > MAX_BYTES) {
          return jsonResponse({ error: "图片太大，请控制在 8MB 以内" }, 413, origin);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const kind = sniffImage(bytes);
        if (!kind) return jsonResponse({ error: "只收 JPEG、PNG、WebP 或 HEIC" }, 415, origin);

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
          return jsonResponse({ error: message }, 415, origin);
        }
        if (!jpeg || jpeg.length < 20 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
          return jsonResponse({ error: "缩图失败" }, 415, origin);
        }

        const input = {
          date: String(form.get("date") || "").trim(),
          saleId: String(form.get("saleId") || "").trim(),
          target: String(form.get("target") || "").trim(),
          lot: form.get("lot") == null ? "" : String(form.get("lot")),
          lotIndex: Number(form.get("lotIndex")),
        };
        if (!DATE_RE.test(input.date)) {
          return jsonResponse({ error: "日期格式应为 YYYY-MM-DD" }, 400, origin);
        }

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
        }, 200, origin);
      } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 500;
        const message = status === 500 ? "写入失败" : (error.message || "写入失败");
        console.log(JSON.stringify({
          msg: "upload",
          ok: false,
          status,
          error: String(error && error.message ? error.message : error).slice(0, 200),
        }));
        return jsonResponse({ error: message }, status >= 400 && status < 600 ? status : 500, origin);
      }
    },
  };
}

export default createApp();
