import assert from "node:assert/strict";
import test from "node:test";
import { png } from "./png.js";
import { PAGES_ORIGIN } from "../src/cors.js";
import { createApp } from "../src/index.js";
import { passwordOk } from "../src/auth.js";

const jpeg = (() => {
  const bytes = new Uint8Array(32);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xd9;
  return bytes;
})();

function digestText() {
  return `${JSON.stringify({
    date: "2026-11-29",
    sales: [{
      id: "christies-16",
      cover: "images/2026-11-29/christies-16/cover.jpg",
      lots: [{ lot: "56", title: "KEEP", image: null, imageNote: "这次没有取到这件的图片" }],
    }],
  }, null, 2)}\n`;
}

function fakeGitHub(initial) {
  let text = initial;
  let sha = "parent-sha";
  let failsLeft = 0;
  const commits = [];
  return {
    commits,
    failNext() { failsLeft += 1; },
    async getBranch() { return { sha }; },
    async getCommit() { return { treeSha: `tree-${sha}` }; },
    async getText(_env, path) {
      if (!path.endsWith(".json")) {
        const error = new Error("missing");
        error.status = 404;
        throw error;
      }
      return text;
    },
    async commit(_env, spec) {
      commits.push({
        message: spec.message,
        paths: spec.files.map((file) => file.path),
        text: spec.files.find((file) => file.text) && spec.files.find((file) => file.text).text,
      });
      if (failsLeft > 0) {
        failsLeft -= 1;
        text = text.replace("KEEP", "KEEP-RACE");
        sha = "moved-sha";
        const error = new Error("Update is not a fast forward");
        error.code = "not_fast_forward";
        error.status = 422;
        throw error;
      }
      const jsonFile = spec.files.find((file) => file.text);
      if (jsonFile) text = jsonFile.text;
      sha = "new-sha";
      return { sha };
    },
  };
}

function env(extra = {}) {
  return {
    ADMIN_PASSWORD: "secret",
    GITHUB_TOKEN: "test-token",
    GITHUB_OWNER: "dennismao-cyber",
    GITHUB_REPO: "antique-check",
    GITHUB_BRANCH: "main",
    ...extra,
  };
}

function uploadRequest({ password = "secret", origin = PAGES_ORIGIN, file = png(8, 8, () => [1, 2, 3, 255]), fields = {} } = {}) {
  const form = new FormData();
  form.set("date", "2026-11-29");
  form.set("saleId", "christies-16");
  form.set("target", "lot");
  form.set("lot", "56");
  form.set("lotIndex", "0");
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("file", new File([file], "lot.png", { type: "image/png" }));
  return new Request("https://porcelain-missing-images.example.workers.dev/upload", {
    method: "POST",
    headers: {
      origin,
      "x-admin-password": password,
    },
    body: form,
  });
}

test("password compare does not accept a different secret", async () => {
  assert.equal(await passwordOk("secret", "secret"), true);
  assert.equal(await passwordOk("nope", "secret"), false);
  assert.equal(await passwordOk("secret", ""), false);
  assert.equal(await passwordOk("", "secret"), false);
});

test("upload commits the image and the day json, then retries a lost race", async () => {
  const github = fakeGitHub(digestText());
  github.failNext();
  const app = createApp({ resizeImage: async () => jpeg, github });
  const response = await app.fetch(uploadRequest(), env());
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.image, "images/2026-11-29/christies-16/lot-056.jpg");
  assert.equal(body.coverUpdated, false);
  assert.equal(github.commits.length, 2);
  const saved = github.commits[1];
  assert.deepEqual(saved.paths, [
    "porcelain/images/2026-11-29/christies-16/lot-056.jpg",
    "porcelain/data/2026-11-29.json",
  ]);
  assert.match(saved.message, /^porcelain: add 2026-11-29 christies-16 lot 56$/);
  assert.match(saved.text, /KEEP-RACE/);
  assert.match(saved.text, /lot-056\.jpg/);
  assert.equal(response.headers.get("access-control-allow-origin"), PAGES_ORIGIN);
});

test("a second upload of the same lot replaces the file without rewriting unchanged json", async () => {
  const github = fakeGitHub(digestText());
  const app = createApp({ resizeImage: async () => jpeg, github });
  assert.equal((await app.fetch(uploadRequest(), env())).status, 200);
  assert.equal((await app.fetch(uploadRequest(), env())).status, 200);
  assert.equal(github.commits[1].paths.length, 1);
  assert.equal(github.commits[1].paths[0], "porcelain/images/2026-11-29/christies-16/lot-056.jpg");
});

test("auth, type, size, origin, and path checks fail closed", async () => {
  const github = fakeGitHub(digestText());
  const app = createApp({
    resizeImage: async (bytes) => {
      if (bytes[4] === 0x66) throw new Error("heic");
      return jpeg;
    },
    github,
  });
  assert.equal((await app.fetch(uploadRequest({ password: "nope" }), env())).status, 401);
  assert.equal(github.commits.length, 0);

  const missingSecret = await app.fetch(uploadRequest(), env({ ADMIN_PASSWORD: "" }));
  assert.equal(missingSecret.status, 503);

  const badType = await app.fetch(uploadRequest({ file: new TextEncoder().encode("hello world!!") }), env());
  assert.equal(badType.status, 415);

  const heic = new Uint8Array(16);
  heic.set([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  const heicResponse = await app.fetch(uploadRequest({ file: heic }), env());
  assert.equal(heicResponse.status, 415);
  assert.match((await heicResponse.json()).error, /HEIC/);

  const huge = new Uint8Array(8 * 1024 * 1024 + 1);
  huge.set([0xff, 0xd8, 0xff]);
  assert.equal((await app.fetch(uploadRequest({ file: huge }), env())).status, 413);

  const traversal = await app.fetch(uploadRequest({ fields: { saleId: "../christies-16" } }), env());
  assert.equal(traversal.status, 400);
  assert.equal(github.commits.length, 0);

  const foreign = await app.fetch(uploadRequest({ origin: "https://evil.example" }), env());
  assert.equal(foreign.status, 200);
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);

  const preflight = await app.fetch(new Request("https://porcelain-missing-images.example.workers.dev/upload", {
    method: "OPTIONS",
    headers: { origin: PAGES_ORIGIN },
  }), env());
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), PAGES_ORIGIN);
  assert.match(preflight.headers.get("access-control-allow-headers"), /x-admin-password/);

  const blocked = await app.fetch(new Request("https://porcelain-missing-images.example.workers.dev/upload", {
    method: "OPTIONS",
    headers: { origin: "https://evil.example" },
  }), env());
  assert.equal(blocked.status, 403);
});
