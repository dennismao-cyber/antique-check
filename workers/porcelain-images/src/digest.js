// Mutates one day's digest JSON. Paths stay inside porcelain/images and
// porcelain/data/<date>.json. index.json is never written.

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const SALE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const FILE_RE = /^(?:lot-\d{3,6}|highlight-\d{1,4}|cover)\.jpg$/;

const IMAGE_PATH_RE = /^porcelain\/images\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:lot-\d{3,6}|highlight-\d{1,4}|cover)\.jpg$/;
const DATA_PATH_RE = /^porcelain\/data\/\d{4}-\d{2}-\d{2}\.json$/;
const INDEX_PATH = "porcelain/data/index.json";

export class DigestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function lotFileName(lotNumber) {
  const raw = String(lotNumber ?? "").trim();
  if (!/^\d{1,6}$/.test(raw)) return "";
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) return "";
  return `lot-${String(value).padStart(3, "0")}.jpg`;
}

function existingFile(sale, image) {
  if (typeof image !== "string" || image === "") return "";
  if (image.includes("\\") || image.startsWith("/")) return "";
  const parts = image.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) return "";
  if (parts.length !== 4 || parts[0] !== "images" || parts[2] !== sale.id) return "";
  if (!DATE_RE.test(parts[1])) return "";
  const file = parts[3];
  if (!FILE_RE.test(file)) return "";
  return file;
}

export function fileNameForLot(sale, index) {
  const lot = sale.lots[index];
  const existing = existingFile(sale, lot && lot.image);
  // A lot that currently points at cover.jpg gets its own file, so a
  // replacement does not overwrite a separate sale cover.
  if (existing && existing !== "cover.jpg") return existing;
  const numeric = lotFileName(lot && lot.lot);
  if (numeric) return numeric;
  const used = new Set();
  sale.lots.forEach((other, otherIndex) => {
    if (otherIndex === index) return;
    const name = existingFile(sale, other && other.image);
    const match = name && /^highlight-(\d+)\.jpg$/.exec(name);
    if (match) used.add(Number(match[1]));
  });
  let position = 0;
  for (let i = 0; i <= index; i += 1) {
    if (!lotFileName(sale.lots[i] && sale.lots[i].lot)) position += 1;
  }
  let number = Math.max(1, position);
  while (used.has(number)) {
    number += 1;
    if (number > 200) throw new DigestError(400, "这场未编号拍品太多");
  }
  return `highlight-${number}.jpg`;
}

export function assertReadable(path) {
  if (unsafePath(path)) throw new DigestError(400, "路径不安全");
  if (path === INDEX_PATH || IMAGE_PATH_RE.test(path) || DATA_PATH_RE.test(path)) return;
  throw new DigestError(400, "只能读取日报 JSON 或当天图片");
}

export function assertWritable(path) {
  if (unsafePath(path)) throw new DigestError(400, "路径不安全");
  if (IMAGE_PATH_RE.test(path) || DATA_PATH_RE.test(path)) return;
  throw new DigestError(400, "只能写入这天的图片或当天 JSON");
}

function unsafePath(path) {
  return typeof path !== "string" || path.includes("..") || path.includes("\\") || path.startsWith("/");
}

function relativePath(date, saleId, filename) {
  if (!DATE_RE.test(date) || !SALE_RE.test(saleId) || !FILE_RE.test(filename)) {
    throw new DigestError(400, "路径不安全");
  }
  const relative = `images/${date}/${saleId}/${filename}`;
  assertWritable(`porcelain/${relative}`);
  return relative;
}

export function commitMessage(input) {
  const lot = String(input.lot ?? "").replace(/[\r\n]/g, " ").trim();
  const what = input.target === "cover" ? "cover" : `lot ${lot || "unnumbered"}`;
  return `porcelain: add ${input.date} ${input.saleId} ${what}`.replace(/[\r\n]/g, " ").slice(0, 120);
}

export function applyUpload(digestText, input) {
  let digest;
  try {
    digest = JSON.parse(digestText);
  } catch {
    throw new DigestError(400, "这一天的 JSON 读不了");
  }
  const date = String(input.date || "").trim();
  const saleId = String(input.saleId || "").trim();
  const target = String(input.target || "").trim();
  if (!DATE_RE.test(date)) throw new DigestError(400, "日期格式应为 YYYY-MM-DD");
  if (!SALE_RE.test(saleId)) throw new DigestError(400, "专场编号不能用");
  if (!digest || digest.date !== date) throw new DigestError(400, "日期和当天 JSON 对不上");
  const sale = (digest.sales || []).find((item) => item && item.id === saleId);
  if (!sale) throw new DigestError(404, "这场不在当天的日报里");
  if (!SALE_RE.test(sale.id)) throw new DigestError(400, "这场编号不能写入路径");

  let filename = "";
  let coverUpdated = false;
  if (target === "cover") {
    filename = "cover.jpg";
    sale.cover = relativePath(date, sale.id, filename);
    coverUpdated = true;
  } else if (target === "lot") {
    const lots = sale.lots || [];
    const index = input.lotIndex;
    if (!Number.isInteger(index) || index < 0 || index >= lots.length) {
      throw new DigestError(409, "这件拍品的位置变了，请刷新后再传");
    }
    const lot = lots[index];
    if (String(lot.lot ?? "").trim() !== String(input.lot ?? "").trim()) {
      throw new DigestError(409, "这件拍品的位置变了，请刷新后再传");
    }
    filename = fileNameForLot(sale, index);
    const relative = relativePath(date, sale.id, filename);
    lot.image = relative;
    lot.imageNote = "";
    if (!sale.cover) {
      sale.cover = relative;
      coverUpdated = true;
    }
  } else {
    throw new DigestError(400, "只能补拍品图或专场封面");
  }

  const relative = relativePath(date, sale.id, filename);
  const repoPath = `porcelain/${relative}`;
  const jsonPath = `porcelain/data/${date}.json`;
  assertWritable(repoPath);
  assertWritable(jsonPath);
  return {
    json: `${JSON.stringify(digest, null, 2)}\n`,
    jsonPath,
    repoPath,
    relative,
    filename,
    coverUpdated,
  };
}
