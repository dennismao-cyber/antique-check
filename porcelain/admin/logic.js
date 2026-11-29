// Pure helpers for the unlisted missing-image admin. No secrets.

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function httpUrl(value) {
  const url = String(value || "").trim();
  return /^https?:\/\//i.test(url) ? url : "";
}

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").toLowerCase();
  } catch {
    return "";
  }
}

export function isPdf(url) {
  return /\.pdf(?:$|[?#])/i.test(url) || /[?&]path=[^&#]*\.pdf/i.test(url);
}

export function isDepartment(url) {
  const path = pathOf(url);
  if (!path) return true;
  if (path.includes("/departments/") || path.includes("/department/") || path.includes("/fachgebiete/")) return true;
  return path === "/en" || path === "/cn" || path === "/home" || path === "/en/home";
}

function isSharedCatalog(url) {
  const path = pathOf(url);
  if (!path || path.includes("/lot/") || /\/l\/[^/]+/.test(path)) return false;
  return path.includes("/catalog/") || path.includes("/catalogue/");
}

export function officialLink(sale, lot) {
  const lotUrl = httpUrl(lot && lot.url);
  const saleUrl = httpUrl(sale && sale.url);
  const houseUrl = httpUrl(sale && sale.houseUrl);
  const url = lotUrl || saleUrl || houseUrl;
  if (!url) return { url: "", note: "没有官网链接" };
  if (isPdf(url)) return { url, note: "只有图录 PDF" };
  if (isDepartment(url)) return { url, note: "只有部门页" };
  if (!lotUrl) return { url, note: "只有专场页" };
  if (isSharedCatalog(url)) return { url, note: "专场目录，进图录再找这件" };
  return { url, note: "" };
}

function amount(price) {
  if (price.low != null && price.high != null && price.currency) {
    const fmt = (value) => Number(value).toLocaleString("en-US");
    return `${price.currency} ${fmt(price.low)}–${fmt(price.high)}`;
  }
  return String(price.text || "").replace(/^(估价|起拍价)\s*/, "").trim();
}

// Estimates are 标价. 起拍价 only when the data says kind "starting".
export function priceLine(price) {
  if (!price || typeof price !== "object") return "标价未写";
  if (price.kind === "starting") {
    const text = amount(price);
    return text ? `起拍价 ${text}` : "起拍价未写";
  }
  if (price.kind === "estimate") {
    const text = amount(price);
    return text ? `标价 ${text}` : "标价未写";
  }
  const text = String(price.text || "").replace(/或起拍价/g, "").replace(/起拍价/g, "").trim();
  return text || "标价未公布";
}

function lotNumber(lot) {
  const raw = String(lot && lot.lot != null ? lot.lot : "").trim();
  if (!/^\d{1,6}$/.test(raw)) return Number.MAX_SAFE_INTEGER;
  return Number(raw);
}

export function listWork(digest) {
  const houses = new Map((digest.houses || []).map((house) => [house.id, house]));
  const lots = [];
  const covers = [];
  for (const sale of digest.sales || []) {
    const items = sale.lots || [];
    const missing = items
      .map((lot, index) => ({ lot, index }))
      .filter((item) => !item.lot.image);
    missing.sort((a, b) => lotNumber(a.lot) - lotNumber(b.lot) || a.index - b.index);
    for (const item of missing) {
      lots.push({
        kind: "lot",
        sale,
        lot: item.lot,
        index: item.index,
        house: houses.get(sale.houseId) || null,
      });
    }
    const needsCover = !sale.cover && (items.length === 0 || items.every((lot) => lot.image));
    if (needsCover) {
      covers.push({
        kind: "cover",
        sale,
        lot: null,
        index: -1,
        house: houses.get(sale.houseId) || null,
      });
    }
  }
  return { lots, covers };
}

export function itemKey(item) {
  return `${item.kind}|${item.sale.id}|${item.kind === "lot" ? item.index : "cover"}`;
}
