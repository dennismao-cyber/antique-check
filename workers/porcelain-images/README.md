# 缺图 Worker

手机后台在 `porcelain/admin/`，不挂在日报首页上。GitHub Pages 不能收图片，这个 Worker 负责收图、缩成 JPEG、写进仓库的 `main`。

页面：`https://dennismao-cyber.github.io/antique-check/porcelain/admin/`

## 合并之后要做的事

在本目录：

```bash
npm ci
npx wrangler login
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler deploy
```

`npx wrangler deploy` 会打印 `https://porcelain-missing-images.<账号>.workers.dev`。把这个地址填进 `porcelain/admin/config.js` 的 `workerUrl`（不要末尾斜杠），再提交到 `main`。Pages 更新后，用浏览器打开上面的后台，输入和 `ADMIN_PASSWORD` 一样的口令。口令只留在这台浏览器的 sessionStorage 里，不进仓库。

也可以先把地址填在后台页面上，存在这台手机里。要每台设备都能用，还是写进 `config.js`。

## Secret

只放在 Cloudflare，不写进 wrangler.toml、config.js 或前端。

| 名字 | 内容 |
| --- | --- |
| `ADMIN_PASSWORD` | 自己定的长口令。后台请求头 `X-Admin-Password` 会带上它。 |
| `GITHUB_TOKEN` | Fine-grained personal access token。仓库只选 `dennismao-cyber/antique-check`。权限只开 **Contents: Read and write**。 |

`main` 要允许这个 token 的账号直接推送。如果分支保护要求每个改动都走 Pull Request，上传会被 GitHub 拒绝。

`wrangler.toml` 里的 `GITHUB_OWNER`、`GITHUB_REPO`、`GITHUB_BRANCH` 不是密钥。默认分支不是 `main` 时，改 `GITHUB_BRANCH` 再部署。

本地试 Worker 时，把 `.dev.vars.example` 抄成 `.dev.vars` 再填这两个值。`.dev.vars` 已经被 git 忽略。

## Worker 会做什么

`POST /upload`，表单字段 `date`、`saleId`、`target`（`lot` 或 `cover`）、拍品的 `lot` 和 `lotIndex`，以及文件 `file`。

- 口令不对返回 401。没设置 secret 返回 503。
- 只收 JPEG、PNG、WebP、HEIC，最大 8MB。HEIC 在 Worker 里转不了时会说明；用 iPhone Safari 打开后台时，页面会先转成 JPEG。
- 最长边缩到 720，JPEG 质量 72，和 `tools/build_porcelain_digest.py` 一致。不放大。
- 文件只写到 `porcelain/images/YYYY-MM-DD/<专场 id>/lot-编号.jpg`（未编号用 `highlight-N.jpg`，封面用 `cover.jpg`）。
- 同时改 `porcelain/data/YYYY-MM-DD.json` 里对应的 `lot.image`。这场原来没有 `cover` 时，用这张图当封面。不改 `index.json`，也不改别的路径。
- 专场和拍品必须已经在当天 JSON 里。
- CORS 只放行 `https://dennismao-cyber.github.io`。从 localhost 打开后台可以看缺图列表，上传会被浏览器拦住。

提交人是 token 对应的 GitHub 账号。Pages 从 `main` 重新发布，通常一两分钟后日报里能看到图。
