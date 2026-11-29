import { PDFDocument, PDFName, PDFString, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

// Phone-width page. 108mm x 192mm in PDF points.
const PAGE_W = 306;
const PAGE_H = 544;
const MARGIN = 16;
const INK = rgb(31 / 255, 26 / 255, 20 / 255);
const MUTED = rgb(111 / 255, 103 / 255, 94 / 255);
const QINGHUA = rgb(42 / 255, 98 / 255, 143 / 255);
const CINNABAR = rgb(196 / 255, 71 / 255, 58 / 255);
const PAPER = rgb(247 / 255, 244 / 255, 239 / 255);
const STATUS = { live: "进行中", upcoming: "即将开始", ended: "刚结束" };

export function priceLine(price) {
  if (!price || typeof price !== "object") return "标价未写";
  const amount = priceAmount(price);
  if (price.kind === "starting") return amount ? `起拍价 ${amount}` : "起拍价未写";
  if (price.kind === "estimate") return amount ? `标价 ${amount}` : "标价未写";
  const text = String(price.text || "").replace(/或起拍价/g, "").replace(/起拍价/g, "").trim();
  return text || "标价未公布";
}

function priceAmount(price) {
  if (price.low != null && price.high != null && price.currency) {
    const fmt = (value) => Number(value).toLocaleString("en-US");
    return `${price.currency} ${fmt(price.low)}–${fmt(price.high)}`;
  }
  return String(price.text || "").replace(/^(估价|起拍价)\s*/, "").trim();
}

function httpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

function officialUrl(sale, lot) {
  return httpUrl(lot && lot.url) || httpUrl(sale && sale.url) || httpUrl(sale && sale.houseUrl);
}

function shortWhen(value) {
  const text = String(value || "").split(/[（(]/)[0].trim();
  if (!text) return "";
  const lead = text.match(/^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/);
  return lead ? lead[0] : text;
}

export async function renderDigestPdf({ digest, fontBytes, loadImage }) {
  if (!digest || typeof digest !== "object") throw new Error("没有这天的日报");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, { subset: true });
  const glyphs = new Set(font.getCharacterSet());
  const draw = createDrawer(doc, font, glyphs);
  draw.text("古董捡漏", 20, INK, 2);
  draw.text("中国瓷器海外拍卖日报", 11, MUTED, 2);
  draw.text(String(digest.date || ""), 12, INK, 2);
  draw.text("标价是拍卖行公开的估价。只有数据写明起拍价时，才标起拍价。", 8, MUTED, 8);
  const houses = new Map((digest.houses || []).map((house) => [house.id, house]));
  for (const sale of digest.sales || []) {
    const house = houses.get(sale.houseId);
    const houseName = (house && house.name) || sale.houseId || "";
    const status = STATUS[sale.status] || sale.status || "";
    draw.text([houseName, status].filter(Boolean).join("  ·  "), 9, QINGHUA, 2);
    draw.text(sale.title || "未命名专场", 14, INK, 2);
    const when = shortWhen(sale.whenShanghai);
    if (when) draw.text(`上海时间 ${when}`, 9, MUTED, 2);
    if (sale.city) draw.text(String(sale.city).split(/[（(]/)[0].trim(), 9, MUTED, 2);
    const lots = sale.lots || [];
    if (!lots.length) draw.text("这次没有逐件拍品。", 9, MUTED, 8);
    for (const lot of lots) {
      if (lot.image && loadImage) {
        const bytes = await loadImage(`porcelain/${String(lot.image).replace(/^\/+/, "")}`);
        if (bytes) await draw.image(bytes);
      }
      const number = String(lot.lot || "").trim();
      draw.text(number ? `拍品号 ${number}` : "未编号", 9, MUTED, 1);
      draw.text(lot.title || "未命名拍品", 12, INK, 1);
      const line = priceLine(lot.price);
      draw.text(line, 11, line.startsWith("起拍价") || line.startsWith("标价") ? CINNABAR : MUTED, 1);
      const url = officialUrl(sale, lot);
      if (url) draw.link(url, 7);
      draw.gap(6);
    }
    draw.gap(8);
  }
  return doc.save();
}

function createDrawer(doc, font, glyphs) {
  let page = null;
  let y = 0;
  function newPage() {
    page = doc.addPage([PAGE_W, PAGE_H]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: PAPER });
    y = PAGE_H - MARGIN;
  }
  function ensure(height) {
    if (!page || y - height < MARGIN) newPage();
  }
  function usable(text) {
    let out = "";
    for (const ch of String(text || "")) {
      out += glyphs.has(ch.codePointAt(0)) ? ch : " ";
    }
    return out.replace(/[ \t]+\n/g, "\n").trim() ? out : " ";
  }
  function wrap(text, size) {
    const max = PAGE_W - MARGIN * 2;
    const lines = [];
    let line = "";
    for (const ch of usable(text)) {
      const next = line + ch;
      if (line && font.widthOfTextAtSize(next, size) > max) {
        lines.push(line);
        line = ch.trim() ? ch : "";
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [" "];
  }
  function text(value, size, color, gap = 3) {
    const lineH = size + 4;
    for (const line of wrap(value, size)) {
      ensure(lineH);
      y -= lineH;
      page.drawText(line, { x: MARGIN, y, size, font, color });
    }
    y -= gap;
  }
  function gap(amount) {
    y -= amount;
  }
  async function image(bytes) {
    if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
    let jpg;
    try {
      jpg = await doc.embedJpg(bytes);
    } catch {
      return;
    }
    const maxW = PAGE_W - MARGIN * 2;
    const maxH = 170;
    const scale = Math.min(maxW / jpg.width, maxH / jpg.height, 1);
    const width = jpg.width * scale;
    const height = jpg.height * scale;
    ensure(height + 4);
    y -= height;
    page.drawImage(jpg, { x: MARGIN, y, width, height });
    y -= 4;
  }
  function link(url, size) {
    const shown = url.length > 52 ? `${url.slice(0, 49)}…` : url;
    const lineH = size + 4;
    ensure(lineH);
    y -= lineH;
    const safe = usable(shown);
    page.drawText(safe, { x: MARGIN, y, size, font, color: QINGHUA });
    const width = Math.min(font.widthOfTextAtSize(safe, size), PAGE_W - MARGIN * 2);
    const annot = doc.context.register(doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [MARGIN, y - 1, MARGIN + width, y + size],
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
    }));
    const key = PDFName.of("Annots");
    const existing = page.node.lookup(key);
    if (existing) existing.push(annot);
    else page.node.set(key, doc.context.obj([annot]));
    y -= 2;
  }
  newPage();
  return { text, gap, image, link };
}
