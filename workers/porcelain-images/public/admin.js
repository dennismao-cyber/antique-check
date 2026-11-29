import { DATE_RE, itemKey, listWork, officialLink, priceLine } from "./logic.js";

const STATUS = { live: "进行中", upcoming: "即将开始", ended: "刚结束" };

const app = document.getElementById("app");
const state = {
  index: null,
  digest: null,
  date: "",
  error: "",
  done: [],
  pending: "",
};

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loadIndex() {
  const response = await fetch("/api/index", { cache: "no-store" });
  if (response.status === 401) {
    location.assign("/");
    return;
  }
  if (!response.ok) throw new Error("读不到日期索引");
  state.index = await response.json();
  const latest = state.index.latest;
  if (!DATE_RE.test(latest || "")) throw new Error("日期索引不对");
  await loadDay(latest);
}

async function loadDay(date) {
  if (!DATE_RE.test(date)) throw new Error("日期不对");
  const response = await fetch(`/api/day/${date}`, { cache: "no-store" });
  if (response.status === 401) {
    location.assign("/");
    return;
  }
  if (!response.ok) throw new Error("读不到这一天的日报");
  const digest = await response.json();
  if (!digest || digest.date !== date) throw new Error("这一天的数据和日期对不上");
  state.digest = digest;
  state.date = date;
  state.done.forEach((item) => { if (item.preview) URL.revokeObjectURL(item.preview); });
  state.done = [];
  state.error = "";
}

function work() {
  return listWork(state.digest || { sales: [] });
}

function shortWhen(value) {
  const text = String(value || "").split(/[（(]/)[0].trim();
  if (!text) return "";
  const lead = text.match(/^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/);
  if (lead) return lead[0];
  return text.length > 28 ? `${text.slice(0, 28)}…` : text;
}

function houseName(item) {
  return (item.house && item.house.name) || item.sale.houseId || "";
}

function card(item, extra) {
  const link = officialLink(item.sale, item.lot);
  const key = itemKey(item);
  const pending = state.pending === key;
  const priceSource = item.kind === "lot" ? item.lot.price : item.sale.price;
  const price = priceLine(priceSource);
  const priceClass = priceSource && (priceSource.kind === "estimate" || priceSource.kind === "starting") ? "estimate" : "quiet";
  const title = item.kind === "lot"
    ? (item.lot.title || "未命名拍品")
    : (item.sale.title || "未命名专场");
  const lotNo = item.kind === "lot"
    ? (String(item.lot.lot || "").trim() ? `拍品号 ${item.lot.lot}` : "未编号")
    : "还没有逐件拍品";
  const saleLine = item.kind === "lot" ? `<p class="meta">${esc(item.sale.title || "")}</p>` : "";
  const whenText = shortWhen(item.sale.whenShanghai);
  const when = whenText ? `<p class="meta">${esc(whenText)}</p>` : "";
  const period = item.kind === "lot" && item.lot.period ? `<p class="meta">${esc(item.lot.period)}</p>` : "";
  const low = item.kind === "cover" ? '<span class="badge low">较低优先级</span>' : "";
  const note = link.note ? `<p class="link-note">${esc(link.note)}</p>` : "";
  const open = link.url
    ? `<a class="open" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">打开官网</a>${note}`
    : `<p class="link-note">${esc(link.note)}</p>`;
  const photo = extra && extra.preview
    ? `<div class="gap-photo"><img src="${esc(extra.preview)}" alt=""></div>`
    : "";
  const fileLabel = extra && extra.preview ? "更换图片" : "上传图片";
  const hint = extra && extra.coverUpdated ? `<p class="status is-ok">这场原来没有封面，已用这张当封面。</p>` : "";
  const wrote = extra && extra.image ? `<p class="status is-ok">已写入 ${esc(extra.image)}。Pages 更新后日报里能看到。</p>` : "";
  const problem = extra && extra.error ? `<p class="status is-bad">${esc(extra.error)}</p>` : "";
  return `<article class="gap" data-key="${esc(key)}">` +
    photo +
    `<p class="badges"><span class="badge house">${esc(houseName(item))}</span>` +
      `<span class="badge ${esc(item.sale.status || "")}">${esc(STATUS[item.sale.status] || item.sale.status || "")}</span>` +
      low +
    `</p>` +
    `<h2>${esc(title)}</h2>` +
    saleLine +
    `<p class="lot-no">${esc(lotNo)}</p>` +
    when + period +
    `<p class="${priceClass}">${esc(price)}</p>` +
    open +
    `<label class="file${pending ? " is-busy" : ""}">${pending ? "正在写入…" : fileLabel}` +
      `<input type="file" accept="image/*" aria-label="${esc(fileLabel)}"${pending ? " disabled" : ""}>` +
    `</label>` +
    hint + wrote + problem +
  `</article>`;
}

function render() {
  if (!state.digest && !state.error) return;
  if (state.error) {
    app.innerHTML = `<p class="error">${esc(state.error)}</p>`;
    return;
  }
  const days = (state.index && state.index.days) || [];
  const options = days.map((day) => {
    const on = day.date === state.date ? " selected" : "";
    return `<option value="${esc(day.date)}"${on}>${esc(day.label || day.date)}</option>`;
  }).join("");
  const { lots, covers } = work();
  const doneKeys = new Set(state.done.map((item) => item.key));
  const missing = lots.filter((item) => !doneKeys.has(itemKey(item)));
  const low = covers.filter((item) => !doneKeys.has(itemKey(item)));
  const doneHtml = state.done.length
    ? `<p class="section-label">刚补上</p>` + state.done.map((item) => card(item.item, item)).join("")
    : "";
  const missingHtml = missing.length
    ? `<p class="section-label">缺图拍品</p>` + missing.map((item) => card(item)).join("")
    : `<p class="empty">这一天没有缺图的拍品。</p>`;
  const lowHtml = low.length
    ? `<p class="section-label">较低优先级</p><p class="scope">这些场还没有封面，图录往往还没出。先补一张封面即可。</p>` + low.map((item) => card(item)).join("")
    : "";
  const y = window.scrollY;
  app.innerHTML =
    `<div class="date-line"><label for="day">日期</label><select id="day" data-day>${options}</select></div>` +
    `<p class="summary"><span class="num">${missing.length}</span> 件拍品缺图，<span class="num">${low.length}</span> 场还没有封面</p>` +
    `<p class="pdf-row"><button type="button" class="pdf-btn" data-action="pdf">生成 PDF</button></p>` +
    `<p class="status" data-pdf-status hidden></p>` +
    doneHtml + missingHtml + lowHtml +
    `<footer class="foot"><p class="fine">传上去会直接提交到仓库的 main。生成的 PDF 只在这里下载，用来发邮件，不放到公开网页上。</p></footer>`;
  window.scrollTo(0, y);
}

function findItem(key) {
  const done = state.done.find((item) => item.key === key);
  if (done) return done.item;
  const { lots, covers } = work();
  return lots.concat(covers).find((item) => itemKey(item) === key) || null;
}

async function prepareFile(file) {
  if (!file || file.size === 0) throw new Error("没有选到图片");
  if (file.size > 12 * 1024 * 1024) throw new Error("图片超过 12MB");
  try {
    const bitmap = await orientedBitmap(file);
    const edge = Math.max(bitmap.width, bitmap.height);
    const scale = Math.min(1, 1600 / edge);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("转不成 JPEG");
    return new File([blob], "upload.jpg", { type: "image/jpeg" });
  } catch (error) {
    const name = String(file.name || "").toLowerCase();
    const type = String(file.type || "").toLowerCase();
    const heic = type.includes("heic") || type.includes("heif") || name.endsWith(".heic") || name.endsWith(".heif");
    if (heic) throw new Error("这台浏览器读不了 HEIC。请改存成 JPEG，或截一张图再传。");
    if (file.size <= 8 * 1024 * 1024 && /jpeg|png|webp/.test(type)) return file;
    throw error instanceof Error ? error : new Error("这张图读不了");
  }
}

async function orientedBitmap(file) {
  const probe = await createImageBitmap(file, { imageOrientation: "from-image" });
  const edge = Math.max(probe.width, probe.height);
  if (edge <= 1600) return probe;
  const scale = 1600 / edge;
  const width = Math.max(1, Math.round(probe.width * scale));
  const height = Math.max(1, Math.round(probe.height * scale));
  if (probe.close) probe.close();
  try {
    return await createImageBitmap(file, {
      imageOrientation: "from-image",
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
    });
  } catch {
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }
}

async function onFile(input) {
  const cardEl = input.closest("[data-key]");
  if (!cardEl) return;
  const key = cardEl.dataset.key;
  const item = findItem(key);
  const file = input.files && input.files[0];
  input.value = "";
  if (!item || !file) return;
  state.pending = key;
  showStatus(cardEl, "正在写入仓库…", false);
  input.disabled = true;
  try {
    const prepared = await prepareFile(file);
    const body = new FormData();
    body.set("date", state.date);
    body.set("saleId", item.sale.id);
    body.set("target", item.kind);
    if (item.kind === "lot") {
      body.set("lot", item.lot.lot == null ? "" : String(item.lot.lot));
      body.set("lotIndex", String(item.index));
    }
    body.set("file", prepared, prepared.name || "upload.jpg");
    const response = await fetch("/upload", { method: "POST", body });
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (response.status === 401) {
      location.assign("/");
      return;
    }
    if (!response.ok) throw new Error(payload.error || "写入失败");
    const preview = URL.createObjectURL(prepared);
    const previous = state.done.find((entry) => entry.key === key);
    if (previous && previous.preview) URL.revokeObjectURL(previous.preview);
    state.done = [{
      key,
      item,
      preview,
      image: payload.image || "",
      coverUpdated: !!payload.coverUpdated,
      error: "",
    }].concat(state.done.filter((existing) => existing.key !== key));
    state.pending = "";
    render();
  } catch (error) {
    state.pending = "";
    input.disabled = false;
    showStatus(cardEl, error.message || "写入失败", true);
  }
}

function showStatus(cardEl, text, bad) {
  let status = cardEl.querySelector(".status");
  if (!status) {
    status = document.createElement("p");
    cardEl.appendChild(status);
  }
  status.className = bad ? "status is-bad" : "status";
  status.textContent = text;
}

app.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action=pdf]");
  if (button) downloadPdf(button);
});

async function downloadPdf(button) {
  const status = document.querySelector("[data-pdf-status]");
  if (!state.date) return;
  button.disabled = true;
  if (status) {
    status.hidden = false;
    status.textContent = "正在生成 PDF…";
    status.className = "status";
  }
  try {
    const response = await fetch("/api/pdf?date=" + encodeURIComponent(state.date));
    if (response.status === 401) {
      location.assign("/");
      return;
    }
    if (!response.ok) {
      let message = "PDF 没生成";
      try { message = (await response.json()).error || message; } catch { /* keep */ }
      throw new Error(message);
    }
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "porcelain-" + state.date + ".pdf";
    link.click();
    if (status) {
      status.textContent = "PDF 已下载，可以当邮件附件发出去。";
      status.className = "status is-ok";
    }
  } catch (error) {
    if (status) {
      status.hidden = false;
      status.textContent = error.message || "PDF 没生成";
      status.className = "status is-bad";
    }
  } finally {
    button.disabled = false;
  }
}

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target.matches("select[data-day]")) {
    loadDay(target.value).then(render).catch((error) => {
      state.error = error.message || "读不到这一天";
      render();
    });
  }
  if (target.matches("input[type=file]")) onFile(target);
});

loadIndex().then(render).catch((error) => {
  state.error = error.message || "读不到日报";
  render();
});
