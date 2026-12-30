// Helpers for driving the demo page (the fake remote Mac) and BadgeWatch together.
import assert from 'node:assert/strict';
import { chooseTab, stored, until } from './harness.js';

export const COLORS = { teams: [91, 95, 199], outlook: [15, 108, 189], badge: [255, 59, 48] };

/** Waits until the demo's stream element holds a picture, optionally of a given size. */
export function pictureReady(demo, size) {
  return until(
    () =>
      demo.evaluate(() => {
        const element = window.demo.element();
        if (element instanceof HTMLVideoElement) {
          return element.readyState >= 2 ? { width: element.videoWidth, height: element.videoHeight } : null;
        }
        if (element instanceof HTMLImageElement) return { width: element.naturalWidth, height: element.naturalHeight };
        return { width: element.width, height: element.height };
      }),
    (picture) => picture?.width > 0 && (!size || (picture.width === size.width && picture.height === size.height)),
    { what: 'the demo picture' },
  );
}

/** Opens the demo and the popup, and chooses the demo as the tab to watch. */
export async function openDemo(chrome, { mode = 'video', res = '1080', viewport = { width: 1280, height: 800 } } = {}) {
  const demo = await chrome.open(chrome.demoUrl(`?mode=${mode}&res=${res}`));
  await demo.setViewport(viewport);
  await pictureReady(demo);
  const popup = await chrome.openPopup();
  await chooseTab(popup, 'BadgeWatch demo');
  return { demo, popup };
}

const near = (colour, wanted) => wanted.every((channel, index) => Math.abs(colour[index] - channel) <= 30);

/** The colour of one pixel of the stream as the page holds it right now, as [r, g, b, a]. */
function streamColour(demo, point) {
  return demo.evaluate((spot) => {
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(window.demo.element(), Math.round(spot.x), Math.round(spot.y), 1, 1, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, point);
}

/**
 * Waits until one pixel of the stream itself has about the given colour. The video runs a
 * few frames behind the demo's controls, so a test that changes the picture waits here
 * before it has the stream read.
 */
function streamShows(demo, point, colour, what) {
  return until(() => streamColour(demo, point), (seen) => near(seen, colour), { what: `the stream to show ${what}` });
}

/** Waits until the stream shows an icon's tile where the demo now draws it, and returns the tile. */
export async function streamShowsIcon(demo, areaId) {
  const tile = await iconTile(demo, areaId);
  await streamShows(demo, { x: tile.x + tile.size * 0.2, y: tile.y + tile.size * 0.8 }, COLORS[areaId], `the ${areaId} icon in its new place`);
  return tile;
}

/** Changes the demo and waits until the stream shows the change at `point`. */
export async function setDemo(demo, patch, point, colour, what) {
  await demo.evaluate((change) => window.demo.set(change), patch);
  await streamShows(demo, point, colour, what);
}

/** Sets an icon's badge number and waits until the stream shows the badge, or the icon without it. */
export async function setBadge(demo, areaId, count) {
  await demo.evaluate((change) => window.demo.set(change), { [areaId]: count });
  const tile = await iconTile(demo, areaId);
  // Just inside the badge's right end, which is red whatever the number of digits.
  const spot = { x: tile.x + tile.size * 1.05, y: tile.y + tile.size * 0.08 };
  await until(() => streamColour(demo, spot), (seen) => near(seen, COLORS.badge) === count > 0, {
    what: `the stream to show the ${areaId} badge ${count > 0 ? 'on' : 'off'}`,
  });
  return tile;
}

/** The badge on BadgeWatch's own toolbar button. */
export function toolbar(extensionPage) {
  return extensionPage.evaluate(async () => {
    const [red, green, blue] = await chrome.action.getBadgeBackgroundColor({});
    return { text: await chrome.action.getBadgeText({}), color: [red, green, blue] };
  });
}

/** Waits until the toolbar button shows the given text. */
export function toolbarShows(extensionPage, text) {
  return until(() => toolbar(extensionPage), (now) => now.text === text, { what: `the toolbar button to show "${text}"` });
}

/** An icon's tile in stream pixels: { id, x, y, size }. */
export function iconTile(demo, id) {
  return demo.evaluate((wanted) => window.demo.layout().icons.find((icon) => icon.id === wanted), id);
}

/** The box a careful user would drag: the tile plus room for the badge at its top-right corner. */
export function boxAround(tile) {
  const margin = Math.round(tile.size * 0.2);
  return { x: tile.x, y: tile.y - margin, w: tile.size + margin, h: tile.size + margin };
}

/** A stream position as a page position, worked out here and not by the extension. */
export function toPage(demo, point) {
  return demo.evaluate((p) => {
    const bounds = window.demo.element().getBoundingClientRect();
    const { width, height } = window.demo.layout();
    const scale = Math.min(bounds.width / width, bounds.height / height);
    return {
      x: bounds.left + (bounds.width - width * scale) / 2 + p.x * scale,
      y: bounds.top + (bounds.height - height * scale) / 2 + p.y * scale,
    };
  }, point);
}

export async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

/** Clicks a button in an extension page, whether or not its tab is in front. */
export function press(page, selector) {
  return page.evaluate((wanted) => document.querySelector(wanted).click(), selector);
}

const OVERLAY = 'html > div';

/** Clicks "Mark area" in the popup and waits for the overlay on the demo. */
export async function startMarking(demo, popup, areaId) {
  await press(popup, `[data-action="mark"][data-area="${areaId}"]`);
  await demo.waitForSelector(OVERLAY);
}

export const overlayShown = (demo) => demo.evaluate((selector) => Boolean(document.querySelector(selector)), OVERLAY);

/** Marks an area by dragging a box around its icon, and waits until it is saved and read. */
export async function markArea(demo, popup, areaId) {
  const since = Date.now();
  await startMarking(demo, popup, areaId);
  const tile = await iconTile(demo, areaId);
  const box = boxAround(tile);
  await drag(demo, await toPage(demo, { x: box.x, y: box.y }), await toPage(demo, { x: box.x + box.w, y: box.y + box.h }));
  const state = await until(
    () => stored(popup),
    (now) => now.areas?.[areaId]?.markedAt >= since && now.check?.areas?.[areaId]?.live,
    { what: `the ${areaId} area to be saved` },
  );
  return { tile, box, saved: state.areas[areaId], state };
}

/** Clicks "Check now" and waits for the result of that check. */
export async function checkNow(popup) {
  const before = (await stored(popup)).check?.lastCheckAt ?? 0;
  await press(popup, '[data-action="check-now"]');
  return until(() => stored(popup), (now) => now.check?.lastCheckAt > before, { what: 'a new check' });
}

/** The colour of one pixel of a crop, as [r, g, b, a]. */
export function pixel(extensionPage, image, x, y) {
  return extensionPage.evaluate(
    async (url, px, py) => {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const context = canvas.getContext('2d');
      context.drawImage(picture, 0, 0);
      return [...context.getImageData(px, py, 1, 1).data];
    },
    image,
    Math.round(x),
    Math.round(y),
  );
}

export function assertColor(actual, expected, message) {
  const off = expected.some((channel, index) => Math.abs(actual[index] - channel) > 30);
  assert.ok(!off, `${message}: got rgb(${actual.slice(0, 3)}), expected about rgb(${expected})`);
}

/** Checks that a crop taken with `box` shows the plain colour of the icon's tile. */
export async function assertShowsIcon(extensionPage, image, areaId, tile, box, message) {
  // A spot in the lower left of the tile, away from its letter and its rounded corner.
  const colour = await pixel(extensionPage, image, tile.x - box.x + tile.size * 0.2, tile.y - box.y + tile.size * 0.8);
  assertColor(colour, COLORS[areaId], message);
}

/** A spot inside a one-digit badge, left of the digit. */
export function badgeSpot(tile, box) {
  const left = tile.x + tile.size * 1.12 - tile.size * 0.4;
  const top = tile.y - tile.size * 0.12;
  return { x: left + tile.size * 0.06 - box.x, y: top + tile.size * 0.2 - box.y };
}

/** What the area cards in the popup or the detection window show. */
export function cards(extensionPage) {
  return extensionPage.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('.area')].map((card) => [
        card.dataset.area,
        {
          chip: card.querySelector('.chip').textContent,
          chipKind: card.querySelector('.chip').className.replace('chip', '').trim(),
          live: card.querySelector('.crops figure:nth-child(1) img')?.src ?? null,
          idle: card.querySelector('.crops figure:nth-child(2) img')?.src ?? null,
          hints: [...card.querySelectorAll('.hint')].map((hint) => hint.textContent),
          metrics: Object.fromEntries([...card.querySelectorAll('.metrics dt')].map((term) => [term.textContent, term.nextElementSibling.textContent])),
          empty: card.querySelector('.empty')?.textContent ?? null,
          buttons: Object.fromEntries([...card.querySelectorAll('button')].map((button) => [button.textContent, !button.disabled])),
          toggle: card.querySelector('[data-area-toggle]')?.checked ?? null,
        },
      ]),
    ),
  );
}

/** Changes a setting control in the popup the way typing or clicking would. */
export function setControl(popup, selector, value) {
  return popup.evaluate(
    (wanted, next) => {
      const control = document.querySelector(wanted);
      if (control.type === 'checkbox') control.checked = next;
      else control.value = next;
      control.dispatchEvent(new Event('change', { bubbles: true }));
    },
    selector,
    value,
  );
}
