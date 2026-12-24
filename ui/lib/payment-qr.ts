import QRCode, { type BitMatrix } from "qrcode";

export const buildMoneroUri = (address: string, amount: string) => {
  const params = new URLSearchParams();
  params.set("tx_amount", amount);
  return `monero:${address}?${params.toString()}`;
};

// Drawn instead of a payment QR code on sample pages, about as dense as a real one. It holds no address,
// and the page covers its middle, so scanning it leads nowhere.
export const SAMPLE_QR_TEXT = "SAMPLE ".repeat(16);

// Pixels per QR module. The image is about as large as it is shown, so it stays
// sharp even where the browser smooths scaled images.
export const QR_MODULE_PIXELS = 4;

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes: number[]) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const uint32 = (value: number) => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

const chunk = (type: string, data: number[]) => {
  const body = [...type].map((char) => char.charCodeAt(0)).concat(data);
  return [...uint32(data.length), ...body, ...uint32(crc32(body))];
};

// Wraps the pixel rows in a zlib stream of uncompressed ("stored") blocks:
// no compression code is needed, and the output is the same everywhere.
const zlibStored = (raw: number[]) => {
  const out = [0x78, 0x01];
  for (let start = 0; start < raw.length; start += 65535) {
    const length = Math.min(65535, raw.length - start);
    const last = start + length === raw.length ? 1 : 0;
    out.push(last, length & 0xff, length >>> 8, ~length & 0xff, (~length >>> 8) & 0xff);
    for (let i = start; i < start + length; i += 1) out.push(raw[i]);
  }
  let a = 1;
  let b = 0;
  for (const byte of raw) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return out.concat(uint32(((b << 16) | a) >>> 0));
};

// Draws the payment QR code as a black-and-white PNG during render, so it is
// already in the server HTML. PNG rather than SVG, because Tor Browser's
// "Safest" level blocks SVG images. Returns null if the text cannot be encoded.
export function paymentQrDataUrl(uri: string, withLogo: boolean): string | null {
  let modules: BitMatrix;
  try {
    modules = QRCode.create(uri, { errorCorrectionLevel: "H" }).modules;
  } catch {
    return null;
  }
  const scale = QR_MODULE_PIXELS;
  // One module of white margin on each side.
  const width = (modules.size + 2) * scale;
  // A white centre square leaves room for the logo drawn over the image.
  const blank = Math.round(width * 0.28);
  const offset = Math.round((width - blank) / 2);
  const isLogoSpace = (x: number, y: number) =>
    withLogo && x >= offset && x < offset + blank && y >= offset && y < offset + blank;
  const isDark = (x: number, y: number) => {
    const row = Math.floor(y / scale) - 1;
    const col = Math.floor(x / scale) - 1;
    return row >= 0 && col >= 0 && row < modules.size && col < modules.size
      && Boolean(modules.get(row, col)) && !isLogoSpace(x, y);
  };
  // 1-bit greyscale: each row starts with filter type 0, then 8 pixels per
  // byte, leftmost pixel in the high bit, 1 for white.
  const rowBytes = Math.ceil(width / 8);
  const raw: number[] = [];
  for (let y = 0; y < width; y += 1) {
    raw.push(0);
    for (let byteIndex = 0; byteIndex < rowBytes; byteIndex += 1) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = byteIndex * 8 + bit;
        if (x >= width || !isDark(x, y)) byte |= 0x80 >> bit;
      }
      raw.push(byte);
    }
  }
  const png = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...uint32(width), ...uint32(width), 1, 0, 0, 0, 0]),
    ...chunk("IDAT", zlibStored(raw)),
    ...chunk("IEND", []),
  ];
  let binary = "";
  for (const byte of png) binary += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(binary)}`;
}
