import { PhotonImage, SamplingFilter, fliph, flipv, resize, rotate } from "@cf-wasm/photon";

// Same bounds as tools/build_porcelain_digest.py save_jpeg().
export const MAX_EDGE = 720;
export const JPEG_QUALITY = 72;
const MAX_PIXELS = 16_000_000;

export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return "";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "webp";
  if (isHeic(bytes)) return "heic";
  return "";
}

function isHeic(bytes) {
  if (bytes.length < 12) return false;
  if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  return ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand);
}

export function targetSize(width, height, maxEdge = MAX_EDGE) {
  const edge = Math.max(width, height);
  if (edge <= maxEdge) return { width, height };
  const scale = maxEdge / edge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// JPEG APP1 Exif orientation. Photon does not apply it on decode.
export function jpegOrientation(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let offset = 2;
  const limit = Math.min(bytes.length, 65536);
  while (offset + 4 < limit) {
    if (bytes[offset] !== 0xff) return 1;
    let marker = bytes[offset + 1];
    offset += 2;
    while (marker === 0xff && offset < limit) {
      marker = bytes[offset];
      offset += 1;
    }
    if (marker === 0xd9 || marker === 0xda) return 1;
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return 1;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return 1;
    if (marker === 0xe1 && length >= 8) {
      const start = offset + 2;
      if (
        bytes[start] === 0x45 && bytes[start + 1] === 0x78 && bytes[start + 2] === 0x69 &&
        bytes[start + 3] === 0x66 && bytes[start + 4] === 0 && bytes[start + 5] === 0
      ) {
        const orientation = readTiffOrientation(bytes, start + 6, offset + length);
        if (orientation >= 1 && orientation <= 8) return orientation;
      }
    }
    offset += length;
  }
  return 1;
}

function readTiffOrientation(bytes, tiffStart, segmentEnd) {
  if (tiffStart + 8 > segmentEnd) return 1;
  const little = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const big = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d;
  if (!little && !big) return 1;
  const u16 = (pos) => (little ? bytes[pos] | (bytes[pos + 1] << 8) : (bytes[pos] << 8) | bytes[pos + 1]);
  const u32 = (pos) => (little
    ? (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24)) >>> 0
    : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0);
  if (u16(tiffStart + 2) !== 42) return 1;
  const ifd = tiffStart + u32(tiffStart + 4);
  if (ifd < tiffStart || ifd + 2 > segmentEnd) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > segmentEnd) return 1;
    if (u16(entry) === 0x0112 && u16(entry + 2) === 3) return u16(entry + 8);
  }
  return 1;
}

function replace(previous, next) {
  previous.free();
  return next;
}

// Match Pillow's exif_transpose, which the daily builder uses.
export function applyOrientation(image, orientation) {
  if (orientation === 2) {
    fliph(image);
    return image;
  }
  if (orientation === 3) return replace(image, rotate(image, 180));
  if (orientation === 4) {
    flipv(image);
    return image;
  }
  if (orientation === 5) {
    const turned = replace(image, rotate(image, 90));
    fliph(turned);
    return turned;
  }
  if (orientation === 6) return replace(image, rotate(image, 90));
  if (orientation === 7) {
    const turned = replace(image, rotate(image, 270));
    fliph(turned);
    return turned;
  }
  if (orientation === 8) return replace(image, rotate(image, 270));
  return image;
}

export function resizeToJpeg(bytes) {
  const kind = sniffImage(bytes);
  if (!kind) throw new Error("unsupported image");
  const orientation = kind === "jpeg" ? jpegOrientation(bytes) : 1;
  let image = PhotonImage.new_from_byteslice(bytes);
  try {
    image = applyOrientation(image, orientation);
    const width = image.get_width();
    const height = image.get_height();
    if (width < 1 || height < 1 || width > 8000 || height > 8000 || width * height > MAX_PIXELS) {
      throw new Error("image dimensions");
    }
    const next = targetSize(width, height);
    if (next.width !== width || next.height !== height) {
      const resized = resize(image, next.width, next.height, SamplingFilter.Lanczos3);
      image.free();
      image = resized;
    }
    const encoded = image.get_bytes_jpeg(JPEG_QUALITY);
    const jpeg = new Uint8Array(encoded);
    if (jpeg.length < 20 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
      throw new Error("jpeg encode");
    }
    return jpeg;
  } finally {
    image.free();
  }
}
