// Hash both values first so the compare is fixed-length. Prefer the
// Web Crypto helper when this runtime has it (Workers); otherwise compare
// the digests without bailing out early.
export async function passwordOk(provided, expected) {
  if (typeof expected !== "string" || expected.length === 0) return false;
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(provided ?? ""))),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const timingSafeEqual = crypto.subtle.timingSafeEqual;
  if (typeof timingSafeEqual === "function") {
    return timingSafeEqual.call(crypto.subtle, providedHash, expectedHash);
  }
  const left = new Uint8Array(providedHash);
  const right = new Uint8Array(expectedHash);
  let diff = left.length ^ right.length;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}
