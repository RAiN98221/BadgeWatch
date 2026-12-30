// Small drawing kit for the unit tests: builds pictures of a Dock icon the way a marked box
// would show it, and loads the crops cut from real screenshots.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../tools/png.js';

const SCREENS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'screens');

/** A crop cut from a screenshot of the real remote Mac. */
export const screen = (name) => decodePng(fs.readFileSync(path.join(SCREENS, `${name}.png`)));

export const RED = [255, 59, 48];
export const WHITE = [255, 255, 255];
export const DOCK = [38, 40, 48];
export const PURPLE = [91, 95, 199];
export const BLUE = [15, 108, 189];

export function blank(width, height, colour = DOCK) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set([...colour, 255], at);
  return { width, height, data };
}

export const copy = (image) => ({ ...image, data: new Uint8ClampedArray(image.data) });

function put(image, x, y, colour) {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  image.data.set(colour, (y * image.width + x) * 4);
}

export function rect(image, x, y, w, h, colour) {
  for (let py = y; py < y + h; py += 1) for (let px = x; px < x + w; px += 1) put(image, px, py, colour);
  return image;
}

export function disc(image, cx, cy, radius, colour) {
  for (let py = Math.floor(cy - radius); py <= cy + radius; py += 1) {
    for (let px = Math.floor(cx - radius); px <= cx + radius; px += 1) {
      if ((px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 <= radius ** 2) put(image, px, py, colour);
    }
  }
  return image;
}

/** A rectangle with fully round ends, like a badge that holds several digits. */
export function pill(image, x, y, w, h, colour) {
  rect(image, x + h / 2, y, w - h, h, colour);
  disc(image, x + h / 2, y + h / 2, h / 2, colour);
  disc(image, x + w - h / 2, y + h / 2, h / 2, colour);
  return image;
}

function paste(target, source, x, y) {
  for (let py = 0; py < source.height; py += 1) {
    for (let px = 0; px < source.width; px += 1) {
      const at = (py * source.width + px) * 4;
      put(target, x + px, y + py, source.data.subarray(at, at + 3));
    }
  }
  return target;
}

/** The same picture with every colour channel moved by up to `amount`, as compression does. */
export function noisy(image, amount, seed = 1) {
  const result = copy(image);
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let at = 0; at < result.data.length; at += 1) {
    if (at % 4 !== 3) result.data[at] = result.data[at] + Math.round((next() * 2 - 1) * amount);
  }
  return result;
}

/** The same picture slightly out of focus: every pixel averaged with its neighbours. */
export function blurred(image) {
  const result = copy(image);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) continue;
            sum += image.data[(ny * image.width + nx) * 4 + channel];
            count += 1;
          }
        }
        result.data[(y * image.width + x) * 4 + channel] = sum / count;
      }
    }
  }
  return result;
}

/**
 * The same picture with its colour, but not its brightness, shared between each two by two
 * pixels, as H.264 video stores it.
 */
export function chromaHalved(image) {
  const result = copy(image);
  const { width, height, data } = image;
  for (let by = 0; by < height; by += 2) {
    for (let bx = 0; bx < width; bx += 2) {
      const block = [];
      let cb = 0;
      let cr = 0;
      for (let y = by; y < Math.min(height, by + 2); y += 1) {
        for (let x = bx; x < Math.min(width, bx + 2); x += 1) {
          const at = (y * width + x) * 4;
          const luma = 0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2];
          block.push([at, luma]);
          cb += (data[at + 2] - luma) / 1.772;
          cr += (data[at] - luma) / 1.402;
        }
      }
      cb /= block.length;
      cr /= block.length;
      for (const [at, luma] of block) {
        result.data[at] = luma + 1.402 * cr;
        result.data[at + 1] = luma - 0.344136 * cb - 0.714136 * cr;
        result.data[at + 2] = luma + 1.772 * cb;
      }
    }
  }
  return result;
}

/** The same picture a little soft, as scaling and compression leave it: each pixel takes a quarter from its neighbours. */
export function softened(image) {
  const pass = (source, dx, dy) => {
    const result = copy(source);
    for (let y = 0; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        const before = (Math.min(source.height - 1, Math.max(0, y - dy)) * source.width + Math.min(source.width - 1, Math.max(0, x - dx))) * 4;
        const after = (Math.min(source.height - 1, Math.max(0, y + dy)) * source.width + Math.min(source.width - 1, Math.max(0, x + dx))) * 4;
        const at = (y * source.width + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) {
          result.data[at + channel] = (source.data[before + channel] + 6 * source.data[at + channel] + source.data[after + channel]) / 8;
        }
      }
    }
    return result;
  };
  return pass(pass(image, 1, 0), 0, 1);
}

/** The marked box: 78 pixels square, with the icon's 64-pixel tile at the bottom left. */
export const BOX = 78;
const TILE = 64;

/**
 * A marked box showing an app icon in the Dock: the tile with a white mark on it, room for a
 * badge at the top right, and a strip at the top that shows what is behind the Dock.
 */
export function iconBox({ tile = PURPLE, backdrop = DOCK, mark = 'bars' } = {}) {
  const image = blank(BOX, BOX);
  rect(image, 0, 0, BOX, 8, backdrop);
  rect(image, 0, BOX - TILE, TILE, TILE, tile);
  if (mark === 'bars') {
    rect(image, 16, 32, 32, 8, WHITE);
    rect(image, 28, 40, 8, 26, WHITE);
  } else {
    disc(image, 32, 46, 16, WHITE);
    disc(image, 32, 46, 9, tile);
  }
  return image;
}

/** Puts a one-digit badge on an icon box, at the tile's top right corner. */
export function withBadge(image, radius = 11) {
  const result = copy(image);
  disc(result, TILE - 2, BOX - TILE + 4, radius, RED);
  rect(result, TILE - 3, BOX - TILE - 2, 3, 12, WHITE); // the digit 1
  return result;
}

/** Puts the remote mouse pointer on the middle of the icon. */
export function withPointer(image, x = 30, y = 38) {
  const result = copy(image);
  for (let row = 0; row < 17; row += 1) {
    const width = row < 12 ? row + 1 : Math.max(2, 16 - row);
    rect(result, x, y + row, width, 1, [0, 0, 0]);
    put(result, x + width, y + row, WHITE);
    put(result, x - 1, y + row, WHITE);
  }
  return result;
}

/** A Dock row with icons side by side; `icons` are boxes from iconBox(), `gap` pixels apart. */
export function dockRow(icons, { gap = 0, lead = 0, height = BOX + 8 } = {}) {
  const width = lead + icons.length * (BOX + gap);
  const row = blank(width, height);
  icons.forEach((icon, index) => paste(row, icon, lead + index * (BOX + gap), 4));
  return row;
}
