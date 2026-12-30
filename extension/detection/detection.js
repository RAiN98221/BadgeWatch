import { streamInfoText } from '../core/status.js';
import { drawAreaCards } from '../ui/area-card.js';
import { checkInfo, keepFresh, loadModel, request, saveScreenshot } from '../ui/model.js';

const $ = (selector) => document.querySelector(selector);

let model = null;

async function refresh() {
  model = await loadModel();
  drawAreaCards($('#areaCards'), model, { controls: false });
  const streamInfo = streamInfoText(model.check.stream);
  $('#streamInfo').textContent = streamInfo;
  $('#streamInfo').hidden = !streamInfo;
  $('#checkInfo').textContent = checkInfo(model);
}

const ACTIONS = {
  'check-now': () => request('check-now'),
  'save-shot': (areaId) => saveScreenshot(areaId, model.check.areas[areaId]?.live),
};

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  button.disabled = true;
  try {
    await ACTIONS[button.dataset.action](button.dataset.area);
  } finally {
    button.disabled = false;
  }
});

await keepFresh(refresh);
setInterval(() => {
  $('#checkInfo').textContent = checkInfo(model);
}, 1000);
