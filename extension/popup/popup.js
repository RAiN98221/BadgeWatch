import { badgeThreshold } from '../core/detect.js';
import { MAX_INTERVAL, MAX_SENSITIVITY, MIN_INTERVAL, MIN_SENSITIVITY } from '../core/settings.js';
import { tabLabel } from '../core/watched-tab.js';
import { patchSettings } from '../shared/store.js';
import { chooseWatchedTab, findWatchedTab } from '../shared/tabs.js';
import { drawAreaCards } from '../ui/area-card.js';
import { checkInfo, keepFresh, loadModel, request, saveScreenshot } from '../ui/model.js';

const DETECTION_URL = chrome.runtime.getURL('detection/detection.html');
// True when this page is the toolbar popup, which should get out of the way for marking.
const IS_TOOLBAR_POPUP = chrome.extension.getViews({ type: 'popup' }).includes(window);

const $ = (selector) => document.querySelector(selector);
const tabSelect = $('#tabSelect');
const showTabButton = $('#showTab');
const tabHint = $('#tabHint');
const watchingSwitch = $('#watching');
const intervalInput = $('#interval');
const sensitivityInput = $('#sensitivity');
const followDockSwitch = $('#followDock');

let found = { status: 'none', tab: null, saved: null, open: [] };
let model = null;
let drawnPicker = '';
// Set while the user corrects a badge number: { areaId, live }, with the picture it is about.
let correcting = null;

function drawTabPicker() {
  let hint = null;
  if (found.status === 'none') hint = { text: 'Pick the tab that shows your PiKVM remote screen.' };
  if (found.status === 'missing') {
    const name = found.saved.title ? `"${found.saved.title}"` : 'The tab you chose';
    hint = { text: `${name} is no longer open. Pick the tab again.`, warn: true };
  }
  const options = found.open.map((tab) => [String(tab.id), tabLabel(tab)]);

  // Redrawn only when something changed, so that an open dropdown is not closed by a check.
  const drawing = JSON.stringify([options, found.tab?.id, hint]);
  if (drawing === drawnPicker) return;
  drawnPicker = drawing;

  const placeholder = new Option(options.length ? 'Choose a tab…' : 'No web pages are open', '');
  placeholder.disabled = true;
  placeholder.hidden = true;
  tabSelect.replaceChildren(placeholder, ...options.map(([value, label]) => new Option(label, value)));
  tabSelect.value = found.tab ? String(found.tab.id) : '';
  tabSelect.disabled = options.length === 0;
  showTabButton.disabled = !found.tab;
  tabHint.textContent = hint?.text ?? '';
  tabHint.classList.toggle('warn', Boolean(hint?.warn));
  tabHint.hidden = !hint;
}

/** Says what a sensitivity step means: the share of the marked box a badge has to cover. */
function drawSensitivityHint(step) {
  const share = (badgeThreshold(step) * 100).toFixed(1);
  $('#sensitivityHint').textContent = `A badge counts when it covers at least ${share}% of the marked box. Further right notices smaller badges.`;
}

function drawCards() {
  drawAreaCards($('#areaCards'), model, { controls: true, tabFound: Boolean(found.tab), correcting: correcting?.areaId });
}

function drawModel() {
  watchingSwitch.checked = model.settings.watching;
  if (document.activeElement !== intervalInput) intervalInput.value = model.settings.intervalSeconds;
  if (document.activeElement !== sensitivityInput) {
    sensitivityInput.value = model.settings.sensitivity;
    drawSensitivityHint(model.settings.sensitivity);
  }
  followDockSwitch.checked = model.settings.followDock;
  const taught = model.taughtCount;
  $('#taughtInfo').textContent = taught ? `${taught} taught digit ${taught === 1 ? 'shape' : 'shapes'}` : 'No taught digits yet';
  $('#forgetDigits').disabled = !taught;
  // While a number is being corrected the cards keep still, so that the picture the user
  // is looking at stays the one that is learned from.
  if (!correcting) drawCards();
  $('#checkInfo').textContent = checkInfo(model);
}

async function refresh() {
  [found, model] = await Promise.all([findWatchedTab(), loadModel()]);
  drawTabPicker();
  drawModel();
}

async function showTab(tab) {
  const shown = await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(shown.windowId, { focused: true });
}

async function openDetectionWindow() {
  const existing = (await chrome.tabs.query({})).find((tab) => tab.url === DETECTION_URL);
  if (existing) await showTab(existing);
  else await chrome.windows.create({ url: DETECTION_URL, type: 'popup', width: 440, height: 560 });
}

/** Shows why something the user asked for did not happen, or that it did, or clears the note. */
function notify(text = '', good = false) {
  $('#notice').textContent = text;
  $('#notice').className = good ? 'hint good' : 'hint warn';
  $('#notice').hidden = !text;
}

const TEACH_PROBLEMS = {
  'not-a-number': 'Type the number the badge shows, digits only.',
  'no-badge': 'BadgeWatch could not find that many digits on the badge in this picture. Cancel, wait for the next check and try again.',
};

const ACTIONS = {
  'check-now': () => request('check-now'),
  'open-detection': openDetectionWindow,
  'save-shot': (areaId) => saveScreenshot(areaId, model.check.areas[areaId]?.live),
  async recapture(areaId) {
    const reply = await request('recapture-idle', { areaId });
    if (!reply?.ok) notify('The idle look was not changed: BadgeWatch could not read the remote screen on the watched tab.');
  },
  async mark(areaId) {
    const reply = await request('mark', { areaId });
    if (!reply?.ok) notify('Marking could not start: BadgeWatch cannot reach the watched tab. Reload that tab and try again.');
    else if (IS_TOOLBAR_POPUP) window.close();
  },
  correct(areaId) {
    correcting = { areaId, live: model.check.areas[areaId]?.live };
    drawCards();
    $('[data-teach-input]').focus();
  },
  'stop-correcting': () => {
    correcting = null;
    drawCards();
  },
  async teach(areaId) {
    const digits = $('[data-teach-input]').value.trim();
    const reply = await request('teach-number', { areaId, digits, live: correcting.live });
    if (!reply?.ok) {
      notify(TEACH_PROBLEMS[reply?.reason] ?? 'The number could not be learned. Try again after the next check.');
      return;
    }
    correcting = null;
    await refresh();
    notify('Learned. BadgeWatch will know these digits from now on.', true);
  },
  'forget-digits': () => request('forget-digits'),
};

document.addEventListener('click', async (event) => {
  const view = event.target.closest('[data-view]');
  if (view) {
    for (const button of document.querySelectorAll('[data-view]')) button.classList.toggle('on', button === view);
    for (const body of document.querySelectorAll('[data-body]')) body.hidden = body.dataset.body !== view.dataset.view;
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  button.disabled = true;
  notify();
  try {
    await ACTIONS[button.dataset.action](button.dataset.area);
  } finally {
    button.disabled = false;
  }
});

document.addEventListener('change', async (event) => {
  const target = event.target;
  if (target === watchingSwitch) await patchSettings({ watching: target.checked });
  else if (target.dataset.areaToggle) await patchSettings({ enabled: { [target.dataset.areaToggle]: target.checked } });
  else if (target === intervalInput) {
    const settings = await patchSettings({ intervalSeconds: target.value });
    target.value = settings.intervalSeconds;
  } else if (target === sensitivityInput) await patchSettings({ sensitivity: target.value });
  else if (target === followDockSwitch) await patchSettings({ followDock: target.checked });
  else if (target === tabSelect) {
    const tab = found.open.find((candidate) => String(candidate.id) === tabSelect.value);
    if (tab) await chooseWatchedTab(tab);
  }
});

showTabButton.addEventListener('click', async () => {
  try {
    await showTab(found.tab);
  } catch {
    // The tab was closed while the popup was open; show the current state instead.
    await refresh();
  }
});

sensitivityInput.addEventListener('input', () => drawSensitivityHint(Number(sensitivityInput.value)));

// Enter in the correction field does what its Teach button does.
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.dataset?.teachInput) $('[data-action="teach"]').click();
});

intervalInput.min = MIN_INTERVAL;
intervalInput.max = MAX_INTERVAL;
sensitivityInput.min = MIN_SENSITIVITY;
sensitivityInput.max = MAX_SENSITIVITY;
await keepFresh(refresh);
setInterval(() => {
  $('#checkInfo').textContent = checkInfo(model);
}, 1000);
