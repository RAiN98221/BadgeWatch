// Reads PNG files as plain pixels, for the unit tests that work on saved screenshots.
// Handles what Chrome and screenshot tools write: 8-bit RGB or RGBA, not interlaced.
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paeth(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const dLeft = Math.abs(estimate - left);
  const dUp = Math.abs(estimate - up);
  const dUpLeft = Math.abs(estimate - upLeft);
  if (dLeft <= dUp && dLeft <= dUpLeft) return left;
  return dUp <= dUpLeft ? up : upLeft;
}

/** @returns {{width: number, height: number, data: Uint8ClampedArray}} RGBA pixels */
export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG file');
  let width = 0;
  let height = 0;
  let channels = 0;
  const packed = [];
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const colorType = body[9];
      if (body[8] !== 8 || (colorType !== 2 && colorType !== 6) || body[12] !== 0) {
        throw new Error('Only 8-bit RGB or RGBA PNG files that are not interlaced are supported');
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === 'IDAT') packed.push(body);
    at += 12 + length;
  }

  const raw = zlib.inflateSync(Buffer.concat(packed));
  const stride = width * channels;
  const rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? rows[line + x - channels] : 0;
      const up = y > 0 ? rows[line - stride + x] : 0;
      const upLeft = x >= channels && y > 0 ? rows[line - stride + x - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) predicted = paeth(left, up, upLeft);
      rows[line + x] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255;
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    data[pixel * 4] = rows[pixel * channels];
    data[pixel * 4 + 1] = rows[pixel * channels + 1];
    data[pixel * 4 + 2] = rows[pixel * channels + 2];
    data[pixel * 4 + 3] = channels === 4 ? rows[pixel * channels + 3] : 255;
  }
  return { width, height, data };
}

/** A rectangular part of an image. */
export function crop(image, x, y, width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const from = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}
