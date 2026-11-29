import { DigestError, assertReadable, assertWritable } from "./digest.js";

export class GitHubError extends Error {
  constructor(message, status, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(input) {
  const binary = atob(String(input).replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function repoCoords(env) {
  const owner = String(env.GITHUB_OWNER || "");
  const repo = String(env.GITHUB_REPO || "");
  const branch = String(env.GITHUB_BRANCH || "main");
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new GitHubError("GitHub 仓库名配置不对", 500);
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes("..")) {
    throw new GitHubError("分支名配置不对", 500);
  }
  return { owner, repo, branch };
}

function encodePath(path) {
  return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}

async function readMessage(response) {
  try {
    const body = await response.json();
    const message = String(body.message || response.statusText || "");
    return message.replace(/gh[pousr]_[A-Za-z0-9_]+/g, "[redacted]").slice(0, 180);
  } catch {
    return String(response.statusText || "").slice(0, 180);
  }
}

export function createGitHub(fetchImpl = fetch) {
  async function request(env, path, { method = "GET", body } = {}) {
    const token = env.GITHUB_TOKEN;
    if (!token) throw new GitHubError("Worker 还没设置 GITHUB_TOKEN", 503);
    const { owner, repo } = repoCoords(env);
    const response = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "porcelain-missing-images",
        "x-github-api-version": "2022-11-28",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) {
      throw new GitHubError("GitHub 返回了跳转，已停止", 502);
    }
    return response;
  }

  return {
    async getBranch(env) {
      const { branch } = repoCoords(env);
      const response = await request(env, `/git/ref/heads/${encodePath(branch)}`);
      if (response.status === 404) throw new GitHubError("分支不存在，检查 GITHUB_BRANCH", 502);
      if (!response.ok) {
        const message = await readMessage(response);
        throw new GitHubError(message || "读不到分支", response.status === 401 || response.status === 403 ? 502 : 502);
      }
      const body = await response.json();
      const sha = body && body.object && body.object.sha;
      if (!sha) throw new GitHubError("分支没有提交", 502);
      return { sha };
    },

    async getCommit(env, sha) {
      const response = await request(env, `/git/commits/${encodeURIComponent(sha)}`);
      if (!response.ok) throw new GitHubError("读不到当前提交", 502);
      const body = await response.json();
      const treeSha = body && body.tree && body.tree.sha;
      if (!treeSha) throw new GitHubError("当前提交没有文件树", 502);
      return { treeSha };
    },

    async getText(env, path, ref) {
      assertReadable(path);
      const response = await request(env, `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
      if (response.status === 404) throw new GitHubError("这一天的日报不在仓库里", 404);
      if (!response.ok) throw new GitHubError("读不到当天 JSON", 502);
      const body = await response.json();
      if (!body || body.encoding !== "base64" || typeof body.content !== "string") {
        throw new GitHubError("当天 JSON 读不了", 502);
      }
      return new TextDecoder().decode(base64ToBytes(body.content));
    },

    async getBytes(env, path, ref) {
      assertReadable(path);
      const response = await request(env, `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
      if (response.status === 404) return null;
      if (!response.ok) return null;
      const body = await response.json();
      if (!body || body.encoding !== "base64" || typeof body.content !== "string") return null;
      return base64ToBytes(body.content);
    },

    async commit(env, { parentSha, baseTree, message, files }) {
      if (!parentSha || !baseTree) throw new GitHubError("缺少提交基线", 500);
      if (!Array.isArray(files) || files.length === 0 || files.length > 2) {
        throw new DigestError(400, "这次提交的文件不对");
      }
      const tree = [];
      for (const file of files) {
        assertWritable(file.path);
        let content;
        let encoding;
        if (file.bytes) {
          content = bytesToBase64(file.bytes);
          encoding = "base64";
        } else if (typeof file.text === "string") {
          content = file.text;
          encoding = "utf-8";
        } else {
          throw new DigestError(400, "这次提交的文件不对");
        }
        const blob = await request(env, "/git/blobs", { method: "POST", body: { content, encoding } });
        if (!blob.ok) throw new GitHubError("图片或 JSON 没能写入 GitHub", 502);
        const created = await blob.json();
        if (!created.sha) throw new GitHubError("GitHub 没有返回文件编号", 502);
        tree.push({ path: file.path, mode: "100644", type: "blob", sha: created.sha });
      }
      const treeResponse = await request(env, "/git/trees", {
        method: "POST",
        body: { base_tree: baseTree, tree },
      });
      if (!treeResponse.ok) throw new GitHubError("没能生成提交树", 502);
      const treeBody = await treeResponse.json();
      const commitResponse = await request(env, "/git/commits", {
        method: "POST",
        body: {
          message: String(message || "porcelain: add image").slice(0, 120),
          tree: treeBody.sha,
          parents: [parentSha],
        },
      });
      if (!commitResponse.ok) throw new GitHubError("没能生成提交", 502);
      const commitBody = await commitResponse.json();
      const { branch } = repoCoords(env);
      const refResponse = await request(env, `/git/refs/heads/${encodePath(branch)}`, {
        method: "PATCH",
        body: { sha: commitBody.sha, force: false },
      });
      if (refResponse.status === 422) {
        const detail = await readMessage(refResponse);
        if (/fast forward/i.test(detail)) {
          throw new GitHubError("仓库刚被更新，正在重试", 422, "not_fast_forward");
        }
        throw new GitHubError(detail || "分支没有接受这次提交", 502);
      }
      if (!refResponse.ok) {
        const detail = await readMessage(refResponse);
        if (refResponse.status === 401 || refResponse.status === 403 || refResponse.status === 409) {
          throw new GitHubError(
            "GitHub 拒绝了这次提交。token 需要 antique-check 的 Contents 写权限，并且 main 要允许这个账号直接推送。",
            502,
          );
        }
        throw new GitHubError(detail || "分支没有更新", 502);
      }
      return { sha: commitBody.sha };
    },
  };
}
