// Starts real Chrome with the BadgeWatch extension loaded, plus a local server for the
// demo page and the test pages.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findChrome } from '../../tools/chrome.js';
import { startServer } from '../../tools/static-server.js';

const REPO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Set BADGEWATCH_EXTENSION_DIR to test a copy of the extension kept somewhere else.
const EXTENSION_DIR = process.env.BADGEWATCH_EXTENSION_DIR || path.join(REPO_DIR, 'extension');

export async function launch() {
  const server = await startServer(REPO_DIR);
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    pipe: true,
    enableExtensions: true,
  });
  const problems = [];
  // The background worker is watched from its start, and again each time Chrome restarts it.
  browser.on('targetcreated', async (target) => {
    if (target.type() !== 'service_worker') return;
    const worker = await target.worker().catch(() => null);
    worker?.on('console', (message) => {
      if (message.type() === 'error') problems.push(`background worker: ${message.text()}`);
    });
  });
  const extension = await browser.installExtension(EXTENSION_DIR);
  const pageUrl = (file) => `chrome-extension://${extension.id}/${file}`;

  /** Records anything a page logs as an error. */
  function watch(page, name) {
    page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`${name}: ${message.text()}`);
    });
  }

  async function open(url) {
    const page = await browser.newPage();
    watch(page, url);
    await page.goto(url, { waitUntil: 'load' });
    return page;
  }

  /** Opens the popup page in a tab and waits until it has drawn its tab list. */
  async function openPopup() {
    const page = await open(pageUrl('popup/popup.html'));
    await page.waitForSelector('#tabSelect option');
    return page;
  }

  /** Waits for an extension page that the extension opened itself, such as the detection window. */
  async function waitForExtensionPage(file) {
    const target = await browser.waitForTarget((candidate) => candidate.url() === pageUrl(file));
    const page = await target.asPage();
    watch(page, file);
    return page;
  }

  /** Stops the background worker, as Chrome does when it has been idle. */
  async function stopWorker() {
    const target = await browser.waitForTarget((candidate) => candidate.type() === 'service_worker');
    const worker = await target.worker();
    await worker.close();
  }

  /**
   * Reloads the extension the way the Reload button on chrome://extensions does: its pages
   * close and its session storage is cleared, while saved settings and tab ids stay.
   * Loading the folder again does this; chrome.runtime.reload() leaves the extension
   * blocked in an automated Chrome.
   */
  async function reloadExtension() {
    await browser.installExtension(EXTENSION_DIR);
  }

  return {
    problems,
    open,
    openPopup,
    waitForExtensionPage,
    stopWorker,
    reloadExtension,
    testPageUrl: (name) => `${server.origin}/test/e2e/pages/${name}.html`,
    demoUrl: (query = '') => `${server.origin}/demo/index.html${query}`,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

/** Picks the tab whose label starts with `title` in the popup, and waits for the popup to take it. */
export async function chooseTab(popup, title) {
  const value = await popup.evaluate((wanted) => {
    const option = [...document.querySelectorAll('#tabSelect option')].find((o) => o.textContent.startsWith(wanted));
    return option?.value ?? null;
  }, title);
  if (!value) throw new Error(`"${title}" is not in the tab list`);
  await popup.select('#tabSelect', value);
  await popup.waitForFunction(() => !document.querySelector('#showTab').disabled);
  return Number(value);
}

/** What the popup's tab picker currently shows. */
export function pickerState(popup) {
  return popup.evaluate(() => {
    const select = document.querySelector('#tabSelect');
    const hint = document.querySelector('#tabHint');
    return {
      options: [...select.options].filter((option) => option.value).map((option) => option.textContent),
      selected: select.value ? select.selectedOptions[0].textContent : null,
      selectDisabled: select.disabled,
      showTabDisabled: document.querySelector('#showTab').disabled,
      hint: hint.hidden ? null : hint.textContent,
      hintWarns: hint.classList.contains('warn'),
    };
  });
}

/** Everything the extension has stored, read through one of its pages. */
export function stored(extensionPage) {
  return extensionPage.evaluate(async () => ({
    ...(await chrome.storage.local.get(null)),
    ...(await chrome.storage.session.get(null)),
  }));
}

/** Runs one scenario in its own Chrome, and fails it if any page logged an error. */
export function scenario(name, run) {
  test(name, async () => {
    const chrome = await launch();
    try {
      await run(chrome);
      assert.deepEqual(chrome.problems, [], 'no page should log an error');
    } finally {
      await chrome.close();
    }
  });
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads a value again and again until `done` accepts it, and returns it. Polling from
 * here, not inside the page, keeps working while the page's tab is hidden.
 */
export async function until(read, done, { timeout = 10_000, what = 'the expected state' } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}. Last value: ${JSON.stringify(value)?.slice(0, 400)}`);
    await sleep(100);
  }
}
