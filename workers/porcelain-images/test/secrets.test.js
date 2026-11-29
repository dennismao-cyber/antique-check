import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../../..", import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".wrangler" || name === ".git") continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, out);
    else if (/\.(js|mjs|css|html|json|md|toml|example|txt)$/.test(name)) out.push(path);
  }
  return out;
}

test("the repo does not contain a GitHub token or admin password", () => {
  const banned = [/ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/];
  const files = walk(root);
  assert.ok(files.some((path) => path.endsWith("porcelain/admin/index.html")));
  for (const path of files) {
    const text = readFileSync(path, "utf8");
    for (const pattern of banned) assert.equal(pattern.test(text), false, `${path} ${pattern}`);
  }
  const toml = readFileSync(join(root, "workers/porcelain-images/wrangler.toml"), "utf8");
  assert.equal(/ADMIN_PASSWORD\s*=/.test(toml), false);
  assert.equal(/GITHUB_TOKEN\s*=/.test(toml), false);
  assert.match(toml, /secret put ADMIN_PASSWORD/);
  assert.match(toml, /secret put GITHUB_TOKEN/);
  const closed = readFileSync(join(root, "porcelain/admin/index.html"), "utf8");
  assert.match(closed, /这个入口已关闭/);
  assert.equal(closed.includes("workers.dev"), false);
  assert.equal(closed.includes("缺图拍品"), false);
  assert.equal(closed.includes("admin.js"), false);
  assert.equal(closed.includes("打开官网"), false);
});

test("the public digest does not link to the admin", () => {
  const pages = [
    "index.html",
    "README.md",
    "porcelain/index.html",
    "porcelain/app.js",
    "porcelain/README.md",
    "porcelain/europe/index.html",
    "porcelain/europe/app.js",
    "porcelain/europe/README.md",
    "js/game.js",
  ];
  for (const page of pages) {
    const text = readFileSync(join(root, page), "utf8");
    assert.equal(text.includes("porcelain/admin"), false, page);
    assert.equal(text.includes("缺图"), false, page);
  }
});
