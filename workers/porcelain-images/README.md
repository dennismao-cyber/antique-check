# 缺图 Worker

缺图后台只从本 Worker 进入。打开部署后打印的 Worker 地址，先填口令，通过之后才是补图页。

公开网页 `https://dennismao-cyber.github.io/antique-check/porcelain/` 只显示「日报已下线」。`/porcelain/admin/` 也不是入口。补图只从部署后 Wrangler 打印的 Worker 地址进入，补完再生成 PDF。步骤见上一节。不要把 Worker 地址写进 Pages 页面。

## 合并之后要做的事

在本目录：

```bash
npm ci
npx wrangler login
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put GITHUB_TOKEN
npx wrangler deploy
```

`npx wrangler deploy` 会打印 `https://porcelain-missing-images.<账号>.workers.dev`。用浏览器打开这个地址，输入和 `ADMIN_PASSWORD` 一样的口令。口令换来一枚 HttpOnly、Secure 的 cookie，大约 12 小时有效，不进仓库，也不放进前端源码。

不要把这个地址写进 Pages 页面或 `porcelain/admin/`。

## Secret

只放在 Cloudflare，不写进 wrangler.toml 或前端。

| 名字 | 内容 |
| --- | --- |
| `ADMIN_PASSWORD` | 自己定的长口令。登录页提交它，通过后写入会话 cookie。上传接口也接受请求头 `X-Admin-Password`，方便自己用 curl，页面本身不带这个头。 |
| `GITHUB_TOKEN` | Fine-grained personal access token。仓库只选 `dennismao-cyber/antique-check`。权限只开 **Contents: Read and write**。 |

`main` 要允许这个 token 的账号直接推送。如果分支保护要求每个改动都走 Pull Request，上传会被 GitHub 拒绝。

`wrangler.toml` 里的 `GITHUB_OWNER`、`GITHUB_REPO`、`GITHUB_BRANCH` 不是密钥。默认分支不是 `main` 时，改 `GITHUB_BRANCH` 再部署。

本地试 Worker 时，把 `.dev.vars.example` 抄成 `.dev.vars` 再填这两个值。`.dev.vars` 已经被 git 忽略。`npx wrangler dev` 在 http 上不会加 Secure，正式的 `https://` 地址会加。

## Worker 会做什么

未登录时，`GET /` 只显示口令页。`/admin.js`、`/admin.css`、`/logic.js` 和 `/api/` 都不会把补图页交出去。

登录是 `POST /login`。退出是 `POST /logout`。

补图页和上传都在这个 Worker 上，所以不再需要 `config.js`，也不再向 GitHub Pages 的后台地址开放 CORS。浏览器跨站请求会被拒绝。只有和 Worker 同一个来源可以读接口。

日报 JSON 由 Worker 在登录之后从仓库读取（`porcelain/data/`），不再向公开网页要。未登录读不到这个接口。仓库如果仍是公开的，知道路径的人仍可能直接打开 JSON；Pages 的构建会尽量不把 `data/` 和 `images/` 发到网站上。

登录后的页面有「生成 PDF」。它按当天 JSON 和已提交的图片做一份手机宽度的 PDF，只在这个 Worker 里下载，用来发邮件。图特别多时，Cloudflare 的子请求上限可能带不全图片，这时在仓库里跑：

```bash
python3 tools/build_porcelain_pdf.py --date YYYY-MM-DD
```

脚本用系统里的完整中文字体，写出 `porcelain/pdf/YYYY-MM-DD.pdf`。这个目录被 git 忽略，也不要放到 Pages 上。Worker 里的 PDF 用的是文泉驿微米黑的一块子集，个别生僻字可能空一格；要逐字都在，用脚本。

`POST /upload` 需要会话 cookie，或请求头 `X-Admin-Password`。

- 口令不对返回 401。没设置 secret 返回 503。
- 只收 JPEG、PNG、WebP、HEIC，最大 8MB。HEIC 在 Worker 里转不了时会说明；用 iPhone Safari 打开本页时，页面会先转成 JPEG。
- 最长边缩到 720，JPEG 质量 72，和 `tools/build_porcelain_digest.py` 一致。不放大。
- 文件只写到 `porcelain/images/YYYY-MM-DD/<专场 id>/lot-编号.jpg`（未编号用 `highlight-N.jpg`，封面用 `cover.jpg`）。
- 同时改 `porcelain/data/YYYY-MM-DD.json` 里对应的 `lot.image`。这场原来没有 `cover` 时，用这张图当封面。不改 `index.json`，也不改别的路径。
- 专场和拍品必须已经在当天 JSON 里。

提交人是 token 对应的 GitHub 账号。图片进仓库，公开网页不再展示日报。要在 PDF 里看到新图，再点一次「生成 PDF」，或再跑上面的脚本。
