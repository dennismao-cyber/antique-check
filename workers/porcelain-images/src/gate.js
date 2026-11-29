export function gatePage(message) {
  const note = message ? `<p class="bad">${escapeHtml(message)}</p>` : "";
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#f7f4ef" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
  <title>缺图 · 瓷器日报</title>
  <style>
    :root { --paper: #f7f4ef; --ink: #1f1a14; --qinghua: #2a628f; --cinnabar: #c4473a; --muted: #8a8178; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100dvh; color: var(--ink);
      font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      background: radial-gradient(rgba(90, 70, 40, 0.035) 0.7px, transparent 0.7px), #ebe3d6;
      background-size: 3px 3px, auto;
    }
    .sheet {
      width: min(420px, 100%); min-height: 100dvh; margin: 0 auto; padding: 28px 16px;
      background: radial-gradient(rgba(90, 70, 40, 0.03) 0.6px, transparent 0.6px), var(--paper);
      background-size: 3px 3px, auto;
    }
    h1 {
      margin: 0; font-family: "Songti SC", "STSong", "Noto Serif SC", "SimSun", serif;
      font-size: 32px; font-weight: 600; letter-spacing: 0.22em;
    }
    .sub { margin: 6px 0 28px; color: #8d847a; font-size: 13px; letter-spacing: 0.08em; }
    label { color: var(--muted); font-size: 13px; }
    input {
      width: 100%; min-height: 44px; margin-top: 6px; padding: 0 12px;
      border: 1px solid rgba(47, 42, 36, 0.1); border-radius: 12px; background: #fff; font: inherit; font-size: 16px;
    }
    button {
      display: flex; align-items: center; justify-content: center; width: 100%; min-height: 44px; margin-top: 12px;
      border: 0; border-radius: 999px; background: var(--qinghua); color: #fff; letter-spacing: 0.12em; font: inherit; font-size: 16px;
    }
    .bad { color: var(--cinnabar); font-size: 14px; }
  </style>
</head>
<body>
  <div class="sheet" data-skin="oriental">
    <h1>缺图</h1>
    <p class="sub">瓷器日报 · 补图</p>
    <form method="post" action="/login">
      <label for="password">口令</label>
      <input id="password" name="password" type="password" autocomplete="current-password" enterkeyhint="go" required />
      <button type="submit">进入</button>
    </form>
    ${note}
  </div>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
