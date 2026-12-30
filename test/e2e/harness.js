// Starts real Chrome with the BadgeWatch extension loaded, plus a local server for test pages.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findChrome } from '../../tools/chrome.js';
import { startServer } from '../server.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Set BADGEWATCH_EXTENSION_DIR to test a copy of the extension kept somewhere else.
const EXTENSION_DIR = process.env.BADGEWATCH_EXTENSION_DIR || path.join(HERE, '..', '..', 'extension');
const PAGES_DIR = path.join(HERE, 'pages');

export async function launch() {
  const server = await startServer(PAGES_DIR);
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    pipe: true,
    enableExtensions: true,
  });
  const extension = await browser.installExtension(EXTENSION_DIR);
  const popupUrl = `chrome-extension://${extension.id}/popup/popup.html`;
  const problems = [];

  /** Opens a page and records anything it logs as an error. */
  async function open(url) {
    const page = await browser.newPage();
    page.on('pageerror', (error) => problems.push(`${url}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`${url}: ${message.text()}`);
    });
    await page.goto(url, { waitUntil: 'load' });
    return page;
  }

  /** Opens the popup page in a tab and waits until it has drawn its tab list. */
  async function openPopup() {
    const page = await open(popupUrl);
    await page.waitForSelector('#tabSelect option');
    return page;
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
    reloadExtension,
    pageUrl: (name) => `${server.origin}/${name}.html`,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

/** What the popup currently shows. */
export function popupState(popup) {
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
