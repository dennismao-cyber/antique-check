import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listWork, officialLink, priceLine } from "../../../porcelain/admin/logic.js";

const day = JSON.parse(readFileSync(new URL("../../../porcelain/data/2026-11-29.json", import.meta.url), "utf8"));

test("2026-11-29 lists the 14 imageless lots before coverless sales", () => {
  const { lots, covers } = listWork(day);
  assert.deepEqual(lots.map((item) => [item.sale.id, String(item.lot.lot)]), [
    ["aguttes-6", ""],
    ["nagel-11", "374"],
    ["christies-16", "56"],
    ["christies-16", "58"],
    ["christies-16", "59"],
    ["artcurial-17", "1"],
    ["artcurial-17", "7"],
    ["artcurial-17", "22"],
    ["artcurial-17", "23"],
    ["lempertz-21", "395"],
    ["lempertz-21", "422"],
    ["beaussant-lef-vre-associ-s-24", "475"],
    ["beaussant-lef-vre-associ-s-24", "482"],
    ["beaussant-lef-vre-associ-s-24", "483"],
  ]);
  assert.ok(covers.length > 0);
  assert.ok(covers.every((item) => !item.sale.cover && (item.sale.lots || []).length === 0));
  assert.equal(covers.some((item) => item.sale.id === "lempertz-21"), false);
  assert.equal(covers.some((item) => item.sale.id === "sothebys-5"), true);
  assert.equal(covers.some((item) => item.sale.id === "woolley-29"), true);
});

test("prices say 标价 unless the data kind is a starting bid", () => {
  const lot = day.sales.find((sale) => sale.id === "christies-16").lots.find((item) => item.lot === "56");
  const line = priceLine(lot.price);
  assert.match(line, /^标价 EUR /);
  assert.equal(line.includes("起拍价"), false);
  assert.equal(priceLine({ kind: "starting", currency: "EUR", low: 100, high: 200, text: "起拍价 EUR 100–200" }), "起拍价 EUR 100–200");
  assert.equal(priceLine({ kind: "unknown", text: "未见估价或起拍价" }).includes("起拍价"), false);
  assert.equal(priceLine({ kind: "unverified", text: "估价待核实" }), "估价待核实");
});

test("official links name a pdf or a department page", () => {
  const nagel = day.sales.find((sale) => sale.id === "nagel-11");
  const nagelLot = nagel.lots.find((lot) => lot.lot === "374");
  assert.equal(officialLink(nagel, nagelLot).note, "只有图录 PDF");
  const christies = day.sales.find((sale) => sale.id === "christies-16");
  const lot56 = christies.lots.find((lot) => lot.lot === "56");
  assert.equal(officialLink(christies, lot56).note, "");
  assert.match(officialLink(christies, lot56).url, /christies\.com\/en\/lot\//);
  const artcurial = day.sales.find((sale) => sale.id === "artcurial-17");
  assert.equal(officialLink(artcurial, artcurial.lots.find((lot) => lot.lot === "1")).note, "专场目录，进图录再找这件");
  const woolley = day.sales.find((sale) => sale.id === "woolley-29");
  assert.equal(officialLink(woolley, null).note, "只有部门页");
  const sworders = day.sales.find((sale) => sale.id === "sworders-31");
  assert.equal(officialLink(sworders, null).note, "只有部门页");
  const beaussant = day.sales.find((sale) => sale.id === "beaussant-lef-vre-associ-s-24");
  assert.equal(officialLink(beaussant, beaussant.lots.find((lot) => lot.lot === "482")).note, "只有图录 PDF");
  assert.equal(officialLink(beaussant, beaussant.lots.find((lot) => lot.lot === "483")).note, "");
});
