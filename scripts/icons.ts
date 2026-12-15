import { deflateSync } from "node:zlib";

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const combined = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

/**
 * Renders a crisp anti-aliased VidGrab rounded-square icon with a play+download glyph.
 */
export function generateIconPng(size: number): Buffer {
  const pixels = Buffer.alloc(size * (1 + size * 4));
  const rCorner = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (1 + size * 4);
    pixels[rowOffset] = 0; // PNG filter type 0 (None)

    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // Signed distance to rounded rectangle [0.04, 0.96]
      const cx = Math.abs(x + 0.5 - size / 2) - (size * 0.46 - rCorner);
      const cy = Math.abs(y + 0.5 - size / 2) - (size * 0.46 - rCorner);
      const dist =
        Math.hypot(Math.max(cx, 0), Math.max(cy, 0)) +
        Math.min(Math.max(cx, cy), 0) -
        rCorner;

      if (dist > 0.75) {
        pixels[px] = 0;
        pixels[px + 1] = 0;
        pixels[px + 2] = 0;
        pixels[px + 3] = 0;
        continue;
      }

      const bgAlpha = Math.max(0, Math.min(1, 0.5 - dist));

      // Vibrant indigo -> cyan-teal diagonal gradient
      const t = Math.max(0, Math.min(1, nx * 0.65 + ny * 0.65 - 0.15));
      let r = Math.round(79 + (16 - 79) * t);
      let g = Math.round(70 + (185 - 70) * t);
      let b = Math.round(229 + (129 - 229) * t);

      // Subtle top-left highlight
      const hl = Math.max(0, 1 - Math.hypot(nx - 0.25, ny - 0.2) * 1.8) * 32;
      r = Math.min(255, Math.round(r + hl));
      g = Math.min(255, Math.round(g + hl));
      b = Math.min(255, Math.round(b + hl));

      // Draw crisp white download arrow glyph inside
      // Stem: x in [0.43, 0.57], y in [0.24, 0.56]
      const inStem = nx >= 0.42 && nx <= 0.58 && ny >= 0.22 && ny <= 0.56;
      // Arrowhead triangle: tip at (0.5, 0.72), base at y=0.49 from x=0.27 to 0.73
      const headProgress = (ny - 0.48) / (0.71 - 0.48);
      const inHead =
        ny >= 0.48 &&
        ny <= 0.71 &&
        Math.abs(nx - 0.5) <= (1 - headProgress) * 0.23;
      // Base tray bar: x in [0.27, 0.73], y in [0.75, 0.83]
      const inTray = nx >= 0.27 && nx <= 0.73 && ny >= 0.75 && ny <= 0.83;

      if (inStem || inHead || inTray) {
        r = 255;
        g = 255;
        b = 255;
      }

      pixels[px] = r;
      pixels[px + 1] = g;
      pixels[px + 2] = b;
      pixels[px + 3] = Math.round(bgAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(pixels, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
