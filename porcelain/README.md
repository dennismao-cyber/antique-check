# 瓷器日报

公开网页不再提供这份日报。`https://dennismao-cyber.github.io/antique-check/porcelain/` 只显示「日报已下线」，没有专场，也没有拍品列表。

阅读用 PDF。图片补齐之后：

```bash
python3 tools/build_porcelain_pdf.py --date YYYY-MM-DD
```

不写 `--date` 时用 `data/index.json` 的 `latest`。文件在 `porcelain/pdf/YYYY-MM-DD.pdf`，给邮件当附件，不要提交，也不要放到 Pages 上。依赖：`python3`、`fpdf2`，以及系统里的文泉驿微米黑（或 `--font` 指向一个中文 TTF/TTC）。

手机上的私人补图入口是部署后的 Worker，步骤在 `workers/porcelain-images/README.md`。登录后可以上传还没有的图片，并下载同一天的 PDF。

## 数据还在仓库里

`data/` 和 `images/` 仍由每日脚本和补图 Worker 写入，供生成 PDF。仓库根目录的 `_config.yml` 让 GitHub Pages 的 Jekyll 构建不要把这些目录、`app.js` 和样式发到网站上。

仓库本身仍是公开的。知道路径的人仍可能从 GitHub 直接打开 JSON 或图片。这次没有改写历史。鉴定游戏仍在网站根目录，不受影响。

## 换一天的数据

```bash
python3 tools/build_porcelain_digest.py \
  --xlsx /path/to/chinese-porcelain-auctions-YYYY-MM-DD.xlsx \
  --date YYYY-MM-DD
```

脚本只改 `data/` 和 `images/`。价格字段 `kind`：`estimate` 在 PDF 里写「标价」，`starting` 才写「起拍价」。

已经下过图、只改表格文字时可以加 `--skip-fetch`。
