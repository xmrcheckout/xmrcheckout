import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateSync } from 'node:zlib';
import QRCode from 'qrcode';
import { QR_MODULE_PIXELS, buildMoneroUri, paymentQrDataUrl } from '../lib/payment-qr.ts';

const address = '4' + 'A'.repeat(94);
const uri = buildMoneroUri(address, '0.125');
const scale = QR_MODULE_PIXELS;

// Reads the PNG back with Node's own zlib, checking every chunk's CRC.
function decode(dataUrl) {
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const png = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.subarray(at + 4, at + 8).toString('ascii');
    const data = png.subarray(at + 8, at + 8 + length);
    assert.equal(png.readUInt32BE(at + 8 + length), crc32(png.subarray(at + 4, at + 8 + length)), `${type} CRC`);
    chunks.push({ type, data });
    at += 12 + length;
  }
  assert.deepEqual(chunks.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
  const header = chunks[0].data;
  const width = header.readUInt32BE(0);
  assert.equal(header.readUInt32BE(4), width, 'square');
  assert.deepEqual([...header.subarray(8)], [1, 0, 0, 0, 0], '1-bit greyscale, no interlace');
  const raw = inflateSync(chunks[1].data);
  const rowBytes = Math.ceil(width / 8);
  assert.equal(raw.length, (rowBytes + 1) * width);
  const dark = (x, y) => {
    assert.equal(raw[y * (rowBytes + 1)], 0, 'filter type 0');
    return !(raw[y * (rowBytes + 1) + 1 + (x >> 3)] & (0x80 >> (x & 7)));
  };
  return { width, dark };
}

test('monero URI keeps its existing form', () => {
  assert.equal(uri, `monero:${address}?tx_amount=0.125`);
  assert.equal(buildMoneroUri('addr', '1.5'), 'monero:addr?tx_amount=1.5');
});

test('PNG draws exactly the QR modules with a one-module white margin', () => {
  const { modules } = QRCode.create(uri, { errorCorrectionLevel: 'H' });
  const { width, dark } = decode(paymentQrDataUrl(uri, false));
  assert.equal(width, (modules.size + 2) * scale);
  for (let y = 0; y < width; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const row = Math.floor(y / scale) - 1;
      const col = Math.floor(x / scale) - 1;
      const inside = row >= 0 && col >= 0 && row < modules.size && col < modules.size;
      assert.equal(dark(x, y), inside && Boolean(modules.get(row, col)), `pixel ${x},${y}`);
    }
  }
});

test('logo space is blank only when asked for', () => {
  const plain = decode(paymentQrDataUrl(uri, false));
  const withLogo = decode(paymentQrDataUrl(uri, true));
  const blank = Math.round(plain.width * 0.28);
  const offset = Math.round((plain.width - blank) / 2);
  let darkPlain = 0;
  for (let y = 0; y < plain.width; y += 1) {
    for (let x = 0; x < plain.width; x += 1) {
      const centre = x >= offset && x < offset + blank && y >= offset && y < offset + blank;
      if (centre) {
        assert.equal(withLogo.dark(x, y), false, `logo space ${x},${y}`);
        if (plain.dark(x, y)) darkPlain += 1;
      } else {
        assert.equal(withLogo.dark(x, y), plain.dark(x, y), `outside logo space ${x},${y}`);
      }
    }
  }
  assert.ok(darkPlain > 0, 'without a logo the centre keeps its modules');
});

test('output is the same on every call', () => {
  assert.equal(paymentQrDataUrl(uri, true), paymentQrDataUrl(uri, true));
});

test('the largest QR code still decodes', () => {
  const long = 'x'.repeat(1200);
  const { modules } = QRCode.create(long, { errorCorrectionLevel: 'H' });
  assert.equal(decode(paymentQrDataUrl(long, true)).width, (modules.size + 2) * scale);
});

test('text too long for a QR code gives no image', () => {
  assert.equal(paymentQrDataUrl('x'.repeat(5000), true), null);
});
