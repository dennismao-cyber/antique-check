# 缺图后台

给瓷器日报补自动抓不到的拍品图。这个目录不从日报首页、导航或公开说明链出去。

打开：`https://dennismao-cyber.github.io/antique-check/porcelain/admin/`

本地看列表：在仓库根目录 `python3 -m http.server 8080`，然后打开 `http://localhost:8080/porcelain/admin/`。本地只能看缺图，上传要等下面的 Worker 部署好，并且从 GitHub Pages 的地址进。

页面读 `porcelain/data/index.json` 和当天 JSON。先列没有图片的拍品，再列还没有封面、图录往往还没出的专场。标价按数据里的估价写「标价」；只有 `kind` 是 `starting` 才写「起拍价」。

`config.js` 的 `workerUrl` 可以提交，里面没有口令。部署步骤、secret 名字 `ADMIN_PASSWORD` 和 `GITHUB_TOKEN` 写在 `workers/porcelain-images/README.md`。

合并之后：

1. 在 `workers/porcelain-images` 执行 `npm ci`、`npx wrangler secret put ADMIN_PASSWORD`、`npx wrangler secret put GITHUB_TOKEN`、`npx wrangler deploy`。
2. `GITHUB_TOKEN` 用 fine-grained token，仓库只给 `dennismao-cyber/antique-check`，权限只开 Contents 的读写。
3. 把 deploy 打印的 `https://….workers.dev` 填进 `config.js` 的 `workerUrl`，推到 `main`。
4. 用 Pages 上的这个页面输入口令，点「打开官网」，过了验证墙后上传图片。传成功的一行会显示缩略图，并可以从缺图列表里换掉。

Pages 刷新要一两分钟。不要把口令或 token 写进仓库。
