// Draws what the badge number reader needs, in real fonts, with Chrome. Run with: npm run digits
//
//   extension/core/digit-shapes.js   the digits 0 to 9 as the reader's built-in shapes
//   test/fixtures/badges/            sheets of badges in other fonts, for the unit tests
//
// The remote Mac's own font cannot be drawn here, so the built-in shapes come from several
// fonts of the same plain kind, and the tests use fonts the reader has not seen.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { digitShapes, likeness, packShape, unpackShape } from '../extension/core/digits.js';
import { findChrome } from './chrome.js';

const REPO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHAPES_FILE = path.join(REPO_DIR, 'extension', 'core', 'digit-shapes.js');
const SHEETS_DIR = path.join(REPO_DIR, 'test', 'fixtures', 'badges');

const SHAPE_FONTS = [
  ['Arial', 400], ['Arial', 700], ['Segoe UI', 400], ['Segoe UI', 600], ['Segoe UI', 700], ['Tahoma', 400], ['Tahoma', 700],
  ['Microsoft Sans Serif', 400], ['Bahnschrift', 400], ['Bahnschrift', 600], ['Franklin Gothic Medium', 400],
];
// Each digit is drawn large, for its clean outline, and at the size it has on a badge. The
// small one is also taken soft and softer, as a video stream may show it.
const SHAPE_SIZES = [40, 14];
const SOFTENINGS = [[1, 2], [1, 1]]; // how much a pixel takes from each neighbour, and from itself
const DIGITS = '0123456789';
// A badge can also show a sign such as the plus in "99+". The reader knows it, so that it is
// not taken for a digit.
const OTHER_SIGNS = '+';
// A shape this much like one that is already kept adds nothing.
const SAME_SHAPE = 0.9;

/** The picture with every pixel blended with its two neighbours, across and then down. */
function soften(image, [side, middle]) {
  const pass = (source, dx, dy) => {
    const data = new Uint8ClampedArray(source.data);
    const at = (x, y) => (Math.min(source.height - 1, Math.max(0, y)) * source.width + Math.min(source.width - 1, Math.max(0, x))) * 4;
    for (let y = 0; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        for (let channel = 0; channel < 3; channel += 1) {
          const sum = side * source.data[at(x - dx, y - dy) + channel] + middle * source.data[at(x, y) + channel] + side * source.data[at(x + dx, y + dy) + channel];
          data[at(x, y) + channel] = sum / (2 * side + middle);
        }
      }
    }
    return { ...source, data };
  };
  return pass(pass(image, 1, 0), 0, 1);
}

const SHEET_FONTS = [['Verdana', 400], ['Verdana', 700], ['Lucida Sans Unicode', 400], ['Calibri', 700], ['Trebuchet MS', 700]];
const SHEET = {
  cell: { width: 136, height: 72 },
  // Badge heights in pixels; the digits are about 0.43 times as tall.
  heights: [18, 22, 26, 32, 40],
  // The first column has no badge: it is the idle look for its row.
  numbers: ['', '1', '4', '7', '10', '11', '23', '58', '69', '100', '128', '999', '1234', '99+'],
};

/** Runs in the page: a digit, or a few characters, in white on badge red, as raw pixels. */
function drawDigit([family, weight], size, digit) {
  const canvas = new OffscreenCanvas(size * 4, size * 3);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#ff3b30';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#fff';
  context.font = `${weight} ${size}px "${family}"`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(digit, canvas.width / 2, canvas.height / 2);
  return { width: canvas.width, height: canvas.height, data: [...context.getImageData(0, 0, canvas.width, canvas.height).data] };
}

/** Runs in the page: a sheet of Dock icons with badges, one row per badge height, as a PNG. */
function drawSheet([family, weight], sheet) {
  const { cell, heights, numbers } = sheet;
  const canvas = document.createElement('canvas');
  canvas.width = cell.width * numbers.length;
  canvas.height = cell.height * heights.length;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgb(38,40,48)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  heights.forEach((height, row) => {
    numbers.forEach((number, column) => {
      const left = column * cell.width;
      const top = row * cell.height;
      context.fillStyle = 'rgb(15,108,189)';
      context.beginPath();
      context.roundRect(left + 40, top + cell.height - 46, 44, 44, 10);
      context.fill();
      if (!number) return;
      context.font = `${weight} ${0.6 * height}px "${family}"`;
      const width = Math.max(height, context.measureText(number).width + 0.62 * height);
      const right = left + cell.width - 6;
      context.fillStyle = '#ff3b30';
      context.beginPath();
      context.roundRect(right - width, top + 5, width, height, height / 2);
      context.fill();
      context.fillStyle = '#fff';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(number, right - width / 2, top + 5 + height / 2 + height * 0.03);
    });
  });
  return canvas.toDataURL('image/png');
}

/** Runs in the page: whether a font is installed, judged by it changing how text is set. */
function hasFont(family) {
  const context = new OffscreenCanvas(1, 1).getContext('2d');
  const width = (font) => {
    context.font = `40px ${font}`;
    return context.measureText('0123456789 mmwwii').width;
  };
  return width(`"${family}", monospace`) !== width('monospace') || width(`"${family}", serif`) !== width('serif');
}

const slug = ([family, weight]) => `${family.toLowerCase().replaceAll(' ', '-')}-${weight}`;

const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
try {
  const page = await browser.newPage();
  for (const font of [...SHAPE_FONTS, ...SHEET_FONTS]) {
    if (!(await page.evaluate(hasFont, font[0]))) throw new Error(`The font "${font[0]}" is not installed.`);
  }

  const shapes = []; // [digit, packed shape]
  const kept = new Map(); // digit -> the shapes kept for it
  for (const font of SHAPE_FONTS) {
    for (const digit of DIGITS + OTHER_SIGNS) {
      // A sign is drawn after a digit, which gives it its place between the digits' top and bottom.
      const text = DIGITS.includes(digit) ? digit : `8${digit}`;
      const pictures = [];
      for (const size of SHAPE_SIZES) {
        const drawn = await page.evaluate(drawDigit, font, size, text);
        pictures.push({ ...drawn, data: Uint8ClampedArray.from(drawn.data) });
      }
      for (const weights of SOFTENINGS) pictures.push(soften(pictures[SHAPE_SIZES.length - 1], weights));
      for (const image of pictures) {
        const found = digitShapes(image, { x: 0, y: 0, w: image.width, h: image.height }, []);
        if (found.length !== text.length) {
          // On a soft picture a sign may run into the digit before it; the sharper ones will do.
          if (text.length > 1) continue;
          throw new Error(`"${digit}" in ${slug(font)} came out as ${found.length} shapes.`);
        }
        const shape = unpackShape(packShape(found.at(-1)));
        const others = kept.get(digit) ?? [];
        if (others.some((other) => likeness(shape, other) >= SAME_SHAPE)) continue;
        kept.set(digit, [...others, shape]);
        shapes.push([digit, packShape(shape)]);
      }
    }
  }
  const lines = shapes.sort().map(([digit, packed]) => `  ['${digit}', '${packed}'],`);
  await writeFile(
    SHAPES_FILE,
    [
      '// The digits 0 to 9, and the plus sign, as the badge number reader knows them from the start,',
      '// drawn in several plain fonts. Each entry is a character and its shape as packShape() stores it.',
      '// Written by tools/make-digits.js; change that and run "npm run digits", not this file.',
      'export const DIGIT_SHAPES = [',
      ...lines,
      '];',
      '',
    ].join('\n'),
  );

  await mkdir(SHEETS_DIR, { recursive: true });
  const sheets = [];
  for (const font of SHEET_FONTS) {
    const file = `${slug(font)}.png`;
    const png = await page.evaluate(drawSheet, font, SHEET);
    await writeFile(path.join(SHEETS_DIR, file), Buffer.from(png.split(',')[1], 'base64'));
    sheets.push({ file, font: `${font[0]} ${font[1]}` });
  }
  await writeFile(path.join(SHEETS_DIR, 'index.json'), `${JSON.stringify({ ...SHEET, sheets }, null, 2)}\n`);
  console.log(`Wrote ${shapes.length} digit shapes to ${SHAPES_FILE}\nWrote ${sheets.length} badge sheets to ${SHEETS_DIR}`);
} finally {
  await browser.close();
}
