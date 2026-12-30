// Draws the extension icons from the BadgeWatch logo. Run with: npm run icons
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findChrome } from './chrome.js';

const SIZES = [16, 32, 48, 128];
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension', 'icons');

// A dark rounded tile with a red badge at its top-right corner, as in the mockup.
const logo = (size) => `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">
    <rect x="4" y="18" width="78" height="78" rx="22" fill="#1d2129"/>
    <circle cx="72" cy="28" r="22" fill="#d92d20" stroke="#fff" stroke-width="6"/>
  </svg>`;

await mkdir(OUT_DIR, { recursive: true });
const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  const page = await browser.newPage();
  for (const size of SIZES) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:0;background:transparent">${logo(size)}</body>`);
    await page.screenshot({ path: path.join(OUT_DIR, `icon${size}.png`), omitBackground: true });
  }
} finally {
  await browser.close();
}
console.log(`Wrote ${SIZES.length} icons to ${OUT_DIR}`);
