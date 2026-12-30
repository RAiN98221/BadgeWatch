// BadgeWatch marker: the drag-a-box overlay shown on the watched tab when an area is marked.
// Loaded after camera.js, whose helpers it uses.
(() => {
  try {
    globalThis.__badgeWatchMarker?.dispose();
  } catch {
    // An older copy from before an extension reload; it can no longer be reached.
  }

  const camera = globalThis.__badgeWatchCamera;
  const MIN_DRAG = 4;
  const SAVED_NOTE_MS = 2500;

  const PROBLEMS = {
    'too-small': 'That box is too small. Drag a box around the whole icon.',
    'too-large': 'That box is too large. Drag a box around just the icon.',
    outside: 'There is no remote screen under that box. Drag on the remote screen picture.',
    'wrong-tab': 'This is not the tab chosen in BadgeWatch.',
  };
  const UNREADABLE = 'BadgeWatch could not read the remote screen there. Try again.';

  const STYLE = `
    :host { all: initial; }
    .layer { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.28); cursor: crosshair; touch-action: none;
             font: 13px/1.45 system-ui, "Segoe UI", sans-serif; }
    .layer.done { background: transparent; cursor: default; pointer-events: none; }
    .tip { position: absolute; top: 40px; left: 50%; transform: translateX(-50%); max-width: min(560px, 90vw); text-align: center;
           background: #1d2129; color: #fff; padding: 9px 14px; border-radius: 8px; pointer-events: none; }
    .box { position: absolute; border: 2px solid #ff4d4f; outline: 1px solid #fff; background: rgba(255,255,255,.12); pointer-events: none; }
    [hidden] { display: none; }
  `;

  let stop = null; // ends the marking in progress, if any

  /** The inside of an element, without its border and padding, in page pixels. */
  function contentRect(element) {
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const side = (name) => (parseFloat(style[`border${name}Width`]) || 0) + (parseFloat(style[`padding${name}`]) || 0);
    return {
      x: bounds.left + side('Left'),
      y: bounds.top + side('Top'),
      width: bounds.width - side('Left') - side('Right'),
      height: bounds.height - side('Top') - side('Bottom'),
    };
  }

  /** The picture shown at a point of the page: the topmost one, or failing that the largest. */
  function pictureAt(x, y) {
    const all = camera.pictures();
    const topmost = document.elementsFromPoint(x, y).find((element) => all.includes(element));
    if (topmost) return topmost;
    return camera.largest(
      all.filter((element) => {
        const bounds = element.getBoundingClientRect();
        return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
      }),
    );
  }

  function start(areaId, name) {
    stop?.();

    const make = (tag, className) => Object.assign(document.createElement(tag), { className });
    const host = document.createElement('div');
    const style = make('style', '');
    style.textContent = STYLE;
    const layer = make('div', 'layer');
    const tip = make('div', 'tip');
    const box = make('div', 'box');
    box.hidden = true;
    layer.append(tip, box);
    host.attachShadow({ mode: 'closed' }).append(style, layer);
    const guide = `Drag a box around the ${name} icon, including the corner where the badge appears. Do this while the icon shows no badge. Esc cancels.`;
    tip.textContent = guide;

    let from = null;
    let busy = false;
    let closeTimer = null;

    const dragged = (event) => ({
      x: Math.min(event.clientX, from.x),
      y: Math.min(event.clientY, from.y),
      width: Math.abs(event.clientX - from.x),
      height: Math.abs(event.clientY - from.y),
    });
    const show = (rect) => {
      Object.assign(box.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      box.hidden = false;
    };

    async function finish(rect) {
      if (rect.width < MIN_DRAG || rect.height < MIN_DRAG) return PROBLEMS['too-small'];
      const element = pictureAt(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!element) return PROBLEMS.outside;
      const shown = getComputedStyle(element);
      const reply = await chrome.runtime.sendMessage({
        type: 'marked',
        areaId,
        drag: rect,
        element: {
          tag: element.tagName,
          id: element.id,
          content: contentRect(element),
          intrinsic: camera.intrinsicSize(element),
          fit: shown.objectFit,
          position: shown.objectPosition,
        },
      });
      return reply?.ok ? null : (PROBLEMS[reply?.reason] ?? UNREADABLE);
    }

    layer.addEventListener('pointerdown', (event) => {
      if (busy || event.button !== 0) return;
      from = { x: event.clientX, y: event.clientY };
      layer.setPointerCapture(event.pointerId);
      show({ ...from, width: 0, height: 0 });
    });
    layer.addEventListener('pointermove', (event) => {
      if (from) show(dragged(event));
    });
    layer.addEventListener('pointerup', async (event) => {
      if (!from) return;
      const rect = dragged(event);
      from = null;
      busy = true;
      let problem;
      try {
        problem = await finish(rect);
      } catch {
        problem = UNREADABLE;
      }
      busy = false;
      box.hidden = true;
      if (problem) {
        tip.textContent = `${problem} ${guide}`;
        return;
      }
      tip.textContent = `${name} area saved. Open BadgeWatch from the toolbar to see it.`;
      layer.classList.add('done');
      closeTimer = setTimeout(end, SAVED_NOTE_MS);
    });
    layer.addEventListener('pointercancel', () => {
      from = null;
      box.hidden = true;
    });

    // What happens on the overlay stays on the overlay: the page, which may pass mouse
    // input on to the remote machine, does not get to see it.
    const MOUSE_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel'];
    for (const type of MOUSE_EVENTS) host.addEventListener(type, (event) => event.stopPropagation());

    // Esc cancels. The press and its release are kept from the page, which would otherwise
    // pass them on to the remote machine.
    const swallow = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      swallow(event);
      end();
      const onKeyUp = (release) => {
        if (release.key !== 'Escape') return;
        swallow(release);
        window.removeEventListener('keyup', onKeyUp, true);
      };
      window.addEventListener('keyup', onKeyUp, true);
    };
    window.addEventListener('keydown', onKeyDown, true);

    function end() {
      clearTimeout(closeTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      host.remove();
      stop = null;
    }

    stop = end;
    document.documentElement.append(host);
  }

  function onMessage(message, sender, sendResponse) {
    if (message?.type !== 'bw:mark') return;
    start(message.areaId, message.name);
    sendResponse({ ok: true });
  }

  chrome.runtime.onMessage.addListener(onMessage);
  globalThis.__badgeWatchMarker = {
    dispose: () => {
      stop?.();
      chrome.runtime.onMessage.removeListener(onMessage);
    },
  };
})();
