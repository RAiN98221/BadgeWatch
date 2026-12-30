// The card that shows one watched area, used by the popup and the detection window.
import { AREAS } from '../core/settings.js';
import { areaStatus, metricRows } from '../core/status.js';

function make(tag, properties = {}, children = []) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

function figure(image, caption) {
  const picture = image ? make('img', { className: 'crop', src: image, alt: caption }) : make('div', { className: 'crop' });
  return make('figure', {}, [picture, make('figcaption', { textContent: caption })]);
}

/** The numbers behind the status, shown next to the crops. */
function metrics(latest) {
  const list = make('dl', { className: 'metrics' });
  for (const [term, value] of metricRows(latest.metrics, latest.state)) {
    list.append(make('dt', { textContent: term }), make('dd', { textContent: value }));
  }
  return list;
}

function actionButton(label, action, areaId, enabled = true) {
  const button = make('button', { className: 'btn small', type: 'button', textContent: label, disabled: !enabled });
  button.dataset.action = action;
  button.dataset.area = areaId;
  return button;
}

/**
 * @param model    what the stores hold: { settings, areas, check }
 * @param controls true in the popup, where the area can be switched off and marked
 * @param tabFound whether the watched tab is open, so that marking can start
 */
function areaCard({ id, name }, model, { controls, tabFound }) {
  const area = model.areas[id];
  const latest = model.check.areas[id];
  const enabled = model.settings.enabled[id];
  const status = areaStatus({ area, enabled, watching: model.settings.watching, check: model.check, latest });

  const header = make('header', {}, [
    make('span', { className: `swatch ${id}` }),
    make('strong', { textContent: name }),
    make('span', { className: `chip ${status.key}`, textContent: status.label }),
  ]);
  if (controls) {
    const toggle = make('input', { type: 'checkbox', checked: enabled });
    toggle.dataset.areaToggle = id;
    header.append(make('label', { className: 'switch', title: 'Watch this area' }, [toggle, make('span', { className: 'track' })]));
  }

  const card = make('article', { className: 'area' }, [header]);
  card.dataset.area = id;

  if (area) {
    const crops = make('div', { className: 'crops' }, [figure(latest?.live, 'Live'), figure(area.idle, 'Idle look')]);
    if (latest?.metrics && status.key !== 'none') crops.append(metrics(latest));
    card.append(crops);
    if (status.detail) card.append(make('p', { className: 'hint warn', textContent: status.detail }));
    if (latest?.resized) {
      const now = `${latest.size.width}×${latest.size.height}`;
      const marked = `${area.streamSize.width}×${area.streamSize.height}`;
      card.append(
        make('p', {
          className: 'hint warn',
          textContent: `The remote screen is now ${now}; this area was marked at ${marked}. Check that the box still covers the icon, or re-mark it.`,
        }),
      );
    }
  } else {
    card.append(make('p', { className: 'empty', textContent: `No area marked yet. Mark the ${name} icon on the watched tab.` }));
  }

  const actions = make('div', { className: 'area-actions' });
  if (controls) {
    actions.append(actionButton(area ? 'Re-mark area' : 'Mark area', 'mark', id, tabFound));
    if (area) actions.append(actionButton('Re-capture idle look', 'recapture', id, tabFound));
  }
  if (latest?.live) actions.append(actionButton('Save screenshot', 'save-shot', id));
  card.append(actions);
  return card;
}

/** Draws a card for every area into `container`, replacing what was there. */
export function drawAreaCards(container, model, options) {
  container.replaceChildren(...AREAS.map((area) => areaCard(area, model, options)));
}
