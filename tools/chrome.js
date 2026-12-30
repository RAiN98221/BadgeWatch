// Locates the installed Chrome for the dev tools and the browser tests.
import { existsSync } from 'node:fs';
import path from 'node:path';

export function findChrome() {
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA];
  const candidates = [
    process.env.CHROME_PATH,
    ...roots.filter(Boolean).map((root) => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error('Chrome was not found. Set CHROME_PATH to the full path of the Chrome executable.');
  return found;
}
