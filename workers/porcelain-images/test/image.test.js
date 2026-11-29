import assert from "node:assert/strict";
import test from "node:test";
import { PhotonImage } from "@cf-wasm/photon";
import { applyOrientation, jpegOrientation, resizeToJpeg, sniffImage, targetSize } from "../src/image.js";
import { png } from "./png.js";

function corner(image, which) {
  const width = image.get_width();
  const height = image.get_height();
  const pixels = image.get_raw_pixels();
  const spots = {
    tl: [1, 1],
    tr: [width - 2, 1],
    bl: [1, height - 2],
    br: [width - 2, height - 2],
  };
  const [x, y] = spots[which];
  const i = (y * width + x) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2]];
}

test("sniffs jpeg, png, webp, and heic; rejects other bytes", () => {
  assert.equal(sniffImage(Uint8Array.of(0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0)), "jpeg");
  assert.equal(sniffImage(png(2, 2, () => [1, 2, 3, 255])), "png");
  const webp = new Uint8Array(12);
  webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  assert.equal(sniffImage(webp), "webp");
  const heic = new Uint8Array(12);
  heic.set([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
  assert.equal(sniffImage(heic), "heic");
  assert.equal(sniffImage(Uint8Array.from(Buffer.from("GIF89a......"))), "");
});

test("shrinks the long edge to 720 and does not enlarge", () => {
  assert.deepEqual(targetSize(1000, 400), { width: 720, height: 288 });
  assert.deepEqual(targetSize(100, 80), { width: 100, height: 80 });
  const wide = resizeToJpeg(png(1000, 400, () => [20, 40, 80, 255]));
  const back = PhotonImage.new_from_byteslice(wide);
  try {
    assert.equal(back.get_width(), 720);
    assert.equal(back.get_height(), 288);
  } finally {
    back.free();
  }
  const small = resizeToJpeg(png(100, 80, () => [9, 9, 9, 255]));
  const again = PhotonImage.new_from_byteslice(small);
  try {
    assert.equal(again.get_width(), 100);
    assert.equal(again.get_height(), 80);
  } finally {
    again.free();
  }
});

test("exif orientation matches a 90 degree clockwise turn", () => {
  const source = png(40, 20, (x, y) => {
    if (x < 4 && y < 4) return [255, 0, 0, 255];
    if (x >= 36 && y < 4) return [0, 255, 0, 255];
    if (x < 4 && y >= 16) return [0, 0, 255, 255];
    if (x >= 36 && y >= 16) return [255, 255, 0, 255];
    return [10, 10, 10, 255];
  });
  const image = PhotonImage.new_from_byteslice(source);
  const turned = applyOrientation(image, 6);
  try {
    assert.equal(turned.get_width(), 20);
    assert.equal(turned.get_height(), 40);
    assert.deepEqual(corner(turned, "tl"), [0, 0, 255]);
    assert.deepEqual(corner(turned, "tr"), [255, 0, 0]);
  } finally {
    turned.free();
  }
});

test("reads an Exif orientation tag and rotates that jpeg", () => {
  const plain = resizeToJpeg(png(40, 20, () => [30, 30, 30, 255]));
  assert.equal(jpegOrientation(plain), 1);
  const tagged = withOrientation(plain, 6);
  assert.equal(jpegOrientation(tagged), 6);
  const rotated = resizeToJpeg(tagged);
  const image = PhotonImage.new_from_byteslice(rotated);
  try {
    assert.equal(image.get_width(), 20);
    assert.equal(image.get_height(), 40);
    assert.equal(jpegOrientation(rotated), 1);
  } finally {
    image.free();
  }
});

function withOrientation(jpeg, orientation) {
  const tiff = Buffer.alloc(8 + 2 + 12);
  tiff.write("MM", 0, "ascii");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  const exifHead = Buffer.from("Exif\0\0", "ascii");
  const payload = Buffer.concat([exifHead, tiff]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), length, payload]);
  return new Uint8Array(Buffer.concat([Buffer.from(jpeg.subarray(0, 2)), app1, Buffer.from(jpeg.subarray(2))]));
}
