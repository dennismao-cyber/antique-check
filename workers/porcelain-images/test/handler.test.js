import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { png } from "./png.js";
import { createApp } from "../src/app.js";
import { passwordOk } from "../src/auth.js";
import { COOKIE_NAME } from "../src/session.js";

const WORKER = "https://porcelain.example";
const jpeg = (() => {
  const bytes = new Uint8Array(32);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xd9;
  return bytes;
})();

function asset(name, type) {
  return {
    body: readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8"),
    type,
  };
}

const assets = {
  "/": asset("index.html", "text/html; charset=utf-8"),
  "/admin.css": asset("admin.css", "text/css; charset=utf-8"),
  "/admin.js": asset("admin.js", "text/javascript; charset=utf-8"),
  "/logic.js": asset("logic.js", "text/javascript; charset=utf-8"),
};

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
      if (path.endsWith("/index.json")) {
        return JSON.stringify({
          latest: "2026-11-29",
          days: [{ date: "2026-11-29", file: "2026-11-29.json", label: "2026年11月29日" }],
        });
      }
      if (path.endsWith(".json")) return text;
      const error = new Error("missing");
      error.status = 404;
      throw error;
    },
    async getBytes() {
      return jpeg;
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

function appWith(github, fontBytes) {
  return createApp({
    resizeImage: async (bytes) => {
      if (bytes[4] === 0x66) throw new Error("heic");
      return jpeg;
    },
    github,
    assets,
    fontBytes: fontBytes === undefined
      ? readFileSync(new URL("../fonts/wqy-subset.ttf", import.meta.url))
      : fontBytes,
  });
}

function uploadRequest({ password = "secret", origin = WORKER, cookie = "", file = png(8, 8, () => [1, 2, 3, 255]), fields = {} } = {}) {
  const form = new FormData();
  form.set("date", "2026-11-29");
  form.set("saleId", "christies-16");
  form.set("target", "lot");
  form.set("lot", "56");
  form.set("lotIndex", "0");
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("file", new File([file], "lot.png", { type: "image/png" }));
  const headers = {};
  if (origin) headers.origin = origin;
  if (password) headers["x-admin-password"] = password;
  if (cookie) headers.cookie = cookie;
  return new Request(`${WORKER}/upload`, { method: "POST", headers, body: form });
}

test("password compare does not accept a different secret", async () => {
  assert.equal(await passwordOk("secret", "secret"), true);
  assert.equal(await passwordOk("nope", "secret"), false);
  assert.equal(await passwordOk("secret", ""), false);
  assert.equal(await passwordOk("", "secret"), false);
});

test("the gate hides the admin until the password sets a cookie", async () => {
  const github = fakeGitHub(digestText());
  const app = appWith(github);

  const gate = await app.fetch(new Request(`${WORKER}/`), env());
  const gateHtml = await gate.text();
  assert.equal(gate.status, 200);
  assert.match(gateHtml, /action="\/login"/);
  assert.equal(gateHtml.includes("/admin.js"), false);
  assert.equal(gateHtml.includes("缺图拍品"), false);
  assert.equal(gateHtml.includes("workers.dev"), false);

  const script = await app.fetch(new Request(`${WORKER}/admin.js`), env());
  assert.equal(script.status, 404);
  assert.equal((await script.text()).includes("打开官网"), false);

  const hidden = await app.fetch(new Request(`${WORKER}/api/index`), env());
  assert.equal(hidden.status, 401);

  const wrong = await app.fetch(new Request(`${WORKER}/login`, {
    method: "POST",
    headers: { origin: WORKER, "content-type": "application/x-www-form-urlencoded" },
    body: "password=nope",
  }), env());
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);
  assert.match(await wrong.text(), /口令不对/);

  const login = await app.fetch(new Request(`${WORKER}/login`, {
    method: "POST",
    headers: { origin: WORKER, "content-type": "application/x-www-form-urlencoded" },
    body: "password=secret",
  }), env());
  assert.equal(login.status, 303);
  assert.equal(login.headers.get("location"), "/");
  const setCookie = login.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.equal(setCookie.includes("secret"), false);
  const cookie = setCookie.split(";")[0];
  assert.match(cookie, new RegExp(`^${COOKIE_NAME}=`));

  const home = await app.fetch(new Request(`${WORKER}/`, { headers: { cookie } }), env());
  const homeHtml = await home.text();
  assert.equal(home.status, 200);
  assert.match(homeHtml, /src="\/admin\.js"/);
  assert.match(homeHtml, /data-skin="oriental"/);
  assert.match(home.headers.get("cache-control"), /no-store/);

  const code = await app.fetch(new Request(`${WORKER}/admin.js`, { headers: { cookie } }), env());
  const source = await code.text();
  assert.equal(code.status, 200);
  assert.match(source, /打开官网/);
  assert.equal(source.includes("x-admin-password"), false);
  assert.equal(source.includes("config.js"), false);

  const index = await app.fetch(new Request(`${WORKER}/api/index`, { headers: { cookie } }), env());
  assert.equal(index.status, 200);
  assert.equal((await index.json()).latest, "2026-11-29");

  const pdf = await app.fetch(new Request(`${WORKER}/api/pdf?date=2026-11-29`, { headers: { cookie } }), env());
  const body = new Uint8Array(await pdf.arrayBuffer());
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get("content-type"), /application\/pdf/);
  assert.equal(String.fromCharCode(...body.slice(0, 5)), "%PDF-");
  const locked = await app.fetch(new Request(`${WORKER}/api/pdf?date=2026-11-29`), env());
  assert.equal(locked.status, 401);
});

test("upload commits the image and the day json, then retries a lost race", async () => {
  const github = fakeGitHub(digestText());
  github.failNext();
  const app = appWith(github);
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
  assert.equal(response.headers.get("access-control-allow-origin"), WORKER);
});

test("a session cookie can upload without sending the password again", async () => {
  const github = fakeGitHub(digestText());
  const app = appWith(github);
  const login = await app.fetch(new Request(`${WORKER}/login`, {
    method: "POST",
    headers: { origin: WORKER, "content-type": "application/x-www-form-urlencoded" },
    body: "password=secret",
  }), env());
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const response = await app.fetch(uploadRequest({ password: "", cookie }), env());
  assert.equal(response.status, 200);
  assert.equal(github.commits.length, 1);
});

test("a second upload of the same lot replaces the file without rewriting unchanged json", async () => {
  const github = fakeGitHub(digestText());
  const app = appWith(github);
  assert.equal((await app.fetch(uploadRequest(), env())).status, 200);
  assert.equal((await app.fetch(uploadRequest(), env())).status, 200);
  assert.equal(github.commits[1].paths.length, 1);
  assert.equal(github.commits[1].paths[0], "porcelain/images/2026-11-29/christies-16/lot-056.jpg");
});

test("auth, type, size, origin, and path checks fail closed", async () => {
  const github = fakeGitHub(digestText());
  const app = appWith(github);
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

  const pages = await app.fetch(uploadRequest({ origin: "https://dennismao-cyber.github.io" }), env());
  assert.equal(pages.status, 403);
  assert.equal(pages.headers.get("access-control-allow-origin"), null);
  assert.equal(github.commits.length, 0);

  const preflight = await app.fetch(new Request(`${WORKER}/upload`, {
    method: "OPTIONS",
    headers: { origin: WORKER },
  }), env());
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), WORKER);

  const blocked = await app.fetch(new Request(`${WORKER}/upload`, {
    method: "OPTIONS",
    headers: { origin: "https://dennismao-cyber.github.io" },
  }), env());
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});
