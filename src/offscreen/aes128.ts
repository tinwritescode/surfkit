function parseHexBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.replace(/^0x/i, "").padStart(32, "0");
  const out = new Uint8Array(new ArrayBuffer(16));
  for (let i = 0; i < 16; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function sequenceToIv(sequence: number): Uint8Array<ArrayBuffer> {
  const iv = new Uint8Array(new ArrayBuffer(16));
  const view = new DataView(iv.buffer);
  const hi = Math.floor(sequence / 0x100000000);
  const lo = sequence >>> 0;
  view.setUint32(8, hi, false);
  view.setUint32(12, lo, false);
  return iv;
}

export async function importAes128Key(rawKey: ArrayBuffer): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", rawKey, { name: "AES-CBC" }, false, ["decrypt"]);
}

export async function decryptAes128Segment(params: {
  readonly ciphertext: Uint8Array;
  readonly key: CryptoKey;
  readonly ivHex?: string;
  readonly sequence: number;
}): Promise<Uint8Array> {
  const iv = params.ivHex ? parseHexBytes(params.ivHex) : sequenceToIv(params.sequence);
  const copy = new Uint8Array(new ArrayBuffer(params.ciphertext.byteLength));
  copy.set(params.ciphertext);
  const decrypted = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, params.key, copy);
  return new Uint8Array(decrypted);
}
