import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyUpload, assertWritable, fileNameForLot, lotFileName } from "../src/digest.js";

const dayPath = new URL("../../../porcelain/data/2026-11-29.json", import.meta.url);
const dayText = readFileSync(dayPath, "utf8");
const day = JSON.parse(dayText);

function lotIndex(saleId, lotNo) {
  const sale = day.sales.find((item) => item.id === saleId);
  const index = sale.lots.findIndex((lot) => String(lot.lot) === String(lotNo));
  assert.ok(index >= 0, `${saleId} ${lotNo}`);
  return index;
}

test("lot filenames match the daily builder", () => {
  assert.equal(lotFileName("7"), "lot-007.jpg");
  assert.equal(lotFileName("56"), "lot-056.jpg");
  assert.equal(lotFileName("374"), "lot-374.jpg");
  assert.equal(lotFileName("483"), "lot-483.jpg");
  assert.equal(lotFileName(""), "");
  assert.equal(lotFileName("../1"), "");
  const sale = {
    id: "demo-1",
    lots: [
      { lot: "1", image: null },
      { lot: "", image: null },
      { lot: "", image: "images/2026-11-29/demo-1/highlight-1.jpg" },
    ],
  };
  assert.equal(fileNameForLot(sale, 0), "lot-001.jpg");
  assert.equal(fileNameForLot(sale, 1), "highlight-2.jpg");
  assert.equal(fileNameForLot(sale, 2), "highlight-1.jpg");
});

test("refuses paths outside the day's images and json", () => {
  assert.doesNotThrow(() => assertWritable("porcelain/images/2026-11-29/christies-16/lot-056.jpg"));
  assert.doesNotThrow(() => assertWritable("porcelain/data/2026-11-29.json"));
  for (const path of [
    "porcelain/data/index.json",
    "porcelain/app.js",
    "porcelain/images/2026-11-29/../cover.jpg",
    "/porcelain/data/2026-11-29.json",
    "porcelain/images/2026-11-29/Christies-16/lot-056.jpg",
  ]) {
    assert.throws(() => assertWritable(path), { status: 400 }, path);
  }
});

test("updates only the missing lot, and the cover when the sale had none", () => {
  const christies = applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "christies-16",
    target: "lot",
    lot: "56",
    lotIndex: lotIndex("christies-16", "56"),
  });
  assert.equal(christies.repoPath, "porcelain/images/2026-11-29/christies-16/lot-056.jpg");
  assert.equal(christies.relative, "images/2026-11-29/christies-16/lot-056.jpg");
  assert.equal(christies.coverUpdated, false);
  const christiesJson = JSON.parse(christies.json);
  const christiesSale = christiesJson.sales.find((sale) => sale.id === "christies-16");
  const lot56 = christiesSale.lots.find((lot) => lot.lot === "56");
  assert.equal(lot56.image, christies.relative);
  assert.equal(lot56.imageNote, "");
  assert.equal(christiesSale.cover, "images/2026-11-29/christies-16/cover.jpg");
  assert.equal(christiesSale.lots.find((lot) => lot.lot === "58").image, null);

  const aguttes = applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "aguttes-6",
    target: "lot",
    lot: "",
    lotIndex: lotIndex("aguttes-6", ""),
  });
  assert.equal(aguttes.filename, "highlight-1.jpg");

  const lempertzIndex = lotIndex("lempertz-21", "395");
  const lempertz = applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "lempertz-21",
    target: "lot",
    lot: "395",
    lotIndex: lempertzIndex,
  });
  assert.equal(lempertz.coverUpdated, true);
  const lempertzSale = JSON.parse(lempertz.json).sales.find((sale) => sale.id === "lempertz-21");
  assert.equal(lempertzSale.cover, lempertz.relative);
  assert.equal(lempertzSale.lots[lempertzIndex].image, lempertz.relative);

  const again = applyUpload(christies.json, {
    date: "2026-11-29",
    saleId: "christies-16",
    target: "lot",
    lot: "56",
    lotIndex: lotIndex("christies-16", "56"),
  });
  assert.equal(again.json, christies.json);

  assert.throws(() => applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "../christies-16",
    target: "lot",
    lot: "56",
    lotIndex: 0,
  }), { status: 400 });
  assert.throws(() => applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "christies-16",
    target: "lot",
    lot: "56",
    lotIndex: day.sales.find((sale) => sale.id === "christies-16").lots.findIndex((lot) => lot.lot !== "56"),
  }), { status: 409 });
});

test("a cover upload writes cover.jpg and does not invent lots", () => {
  const result = applyUpload(dayText, {
    date: "2026-11-29",
    saleId: "woolley-29",
    target: "cover",
  });
  assert.equal(result.repoPath, "porcelain/images/2026-11-29/woolley-29/cover.jpg");
  const sale = JSON.parse(result.json).sales.find((item) => item.id === "woolley-29");
  assert.equal(sale.cover, result.relative);
  assert.deepEqual(sale.lots, []);
  const untouched = day.sales.find((item) => item.id === "sothebys-1");
  const after = JSON.parse(result.json).sales.find((item) => item.id === "sothebys-1");
  assert.deepEqual(after, untouched);
});
