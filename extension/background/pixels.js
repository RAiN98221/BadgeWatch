// Turns the PNG pictures that travel between the parts of BadgeWatch into pixels.
import { resize } from '../core/detect.js';

/** The pixels of a PNG data URL, as { width, height, data }. */
export async function decode(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

// Idle looks are compared at every check, so the last few are kept decoded.
const KEPT = 8;
const idleLooks = new Map();

/** An idle look as pixels at the given size, scaled if it was captured at another one. */
export async function idleLook(dataUrl, width, height) {
  const key = `${width}x${height}:${dataUrl}`;
  let pixels = idleLooks.get(key);
  if (!pixels) {
    pixels = resize(await decode(dataUrl), width, height);
    if (idleLooks.size >= KEPT) idleLooks.delete(idleLooks.keys().next().value);
    idleLooks.set(key, pixels);
  }
  return pixels;
}
