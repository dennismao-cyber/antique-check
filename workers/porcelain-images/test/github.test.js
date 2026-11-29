import assert from "node:assert/strict";
import test from "node:test";
import { base64ToBytes, bytesToBase64, createGitHub } from "../src/github.js";

const env = {
  GITHUB_TOKEN: "test-token",
  GITHUB_OWNER: "dennismao-cyber",
  GITHUB_REPO: "antique-check",
  GITHUB_BRANCH: "main",
};

test("base64 round trip keeps chinese text", () => {
  const text = "缺图 估价";
  const bytes = new TextEncoder().encode(text);
  assert.equal(new TextDecoder().decode(base64ToBytes(bytesToBase64(bytes).replace(/(.{8})/g, "$1\n"))), text);
});

test("commit sends one tree update and does not follow redirects", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.authorization, "Bearer test-token");
    assert.equal(JSON.stringify(init.body || "").includes("test-token"), false);
    if (url.endsWith("/git/blobs")) {
      return Response.json({ sha: calls.length === 1 ? "blob-image" : "blob-json" });
    }
    if (url.endsWith("/git/trees")) return Response.json({ sha: "tree-new" });
    if (url.endsWith("/git/commits")) return Response.json({ sha: "commit-new" });
    if (url.includes("/git/refs/heads/main")) {
      return Response.json({ object: { sha: "commit-new" } });
    }
    return new Response("no", { status: 500 });
  };
  const github = createGitHub(fetchImpl);
  const result = await github.commit(env, {
    parentSha: "parent",
    baseTree: "tree-old",
    message: "porcelain: add 2026-11-29 christies-16 lot 56",
    files: [
      { path: "porcelain/images/2026-11-29/christies-16/lot-056.jpg", bytes: Uint8Array.of(1, 2, 3, 4) },
      { path: "porcelain/data/2026-11-29.json", text: "{\"date\":\"2026-11-29\"}\n" },
    ],
  });
  assert.equal(result.sha, "commit-new");
  const blobs = calls.filter((call) => call.url.endsWith("/git/blobs"));
  assert.equal(blobs[0].body.encoding, "base64");
  assert.equal(blobs[1].body.encoding, "utf-8");
  assert.equal(blobs[1].body.content.includes("2026-11-29"), true);
  const ref = calls.find((call) => call.url.includes("/git/refs/"));
  assert.equal(ref.init.method, "PATCH");
  assert.equal(ref.body.force, false);
  assert.equal(ref.body.sha, "commit-new");
  await assert.rejects(
    () => github.commit(env, {
      parentSha: "parent",
      baseTree: "tree-old",
      message: "nope",
      files: [{ path: "porcelain/data/index.json", text: "{}" }],
    }),
    { status: 400 },
  );
});

test("a non-fast-forward ref update can be retried", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/git/blobs")) return Response.json({ sha: "blob" });
    if (url.endsWith("/git/trees")) return Response.json({ sha: "tree" });
    if (url.endsWith("/git/commits")) return Response.json({ sha: "commit" });
    return Response.json({ message: "Update is not a fast forward" }, { status: 422 });
  };
  const github = createGitHub(fetchImpl);
  await assert.rejects(
    () => github.commit(env, {
      parentSha: "parent",
      baseTree: "tree-old",
      message: "porcelain: add image",
      files: [{ path: "porcelain/data/2026-11-29.json", text: "{}\n" }],
    }),
    { code: "not_fast_forward" },
  );
});

test("wrapped contents payload decodes", async () => {
  const text = `${JSON.stringify({ date: "2026-11-29", title: "缺图" }, null, 2)}\n`;
  const wrapped = bytesToBase64(new TextEncoder().encode(text)).replace(/(.{60})/g, "$1\n");
  const fetchImpl = async () => Response.json({ encoding: "base64", content: wrapped });
  const github = createGitHub(fetchImpl);
  const got = await github.getText(env, "porcelain/data/2026-11-29.json", "abc");
  assert.equal(got, text);
});
