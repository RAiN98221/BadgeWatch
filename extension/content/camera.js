// BadgeWatch camera: runs in the watched tab and, when asked, copies small boxes out of the
// remote screen picture. It never runs on its own, so Chrome slowing down the timers of a
// hidden tab does not affect it.
(() => {
  try {
    globalThis.__badgeWatchCamera?.dispose();
  } catch {
    // An older copy from before an extension reload; it can no longer be reached.
  }

  // A fallback picture must be at least this big, so a logo is never taken for the screen.
  const MIN_SCREEN_WIDTH = 320;
  const MIN_SCREEN_HEIGHT = 200;

  /** The picture's own size in pixels, whatever size the page shows it at. */
  function intrinsicSize(element) {
    if (element instanceof HTMLVideoElement) return { width: element.videoWidth, height: element.videoHeight };
    if (element instanceof HTMLImageElement) return { width: element.naturalWidth, height: element.naturalHeight };
    return { width: element.width, height: element.height };
  }

  const pixels = (element) => {
    const size = intrinsicSize(element);
    return size.width * size.height;
  };

  /** Every element on the page that currently holds a picture. */
  function pictures() {
    return [...document.querySelectorAll('video, canvas, img')].filter((element) => pixels(element) > 0);
  }

  const largest = (elements) => elements.reduce((best, element) => (!best || pixels(element) > pixels(best) ? element : best), null);

  /**
   * The element an area was marked on. If it is gone or empty, for example because the
   * remote screen switched to another video mode, the largest screen-sized picture is used.
   */
  function findStream(source) {
    const all = pictures();
    const marked = source.id ? all.find((element) => element.id === source.id && element.tagName === source.tag) : null;
    if (marked) return marked;
    const screens = all.filter((element) => {
      const size = intrinsicSize(element);
      return size.width >= MIN_SCREEN_WIDTH && size.height >= MIN_SCREEN_HEIGHT;
    });
    return largest(screens.filter((element) => element.tagName === source.tag)) ?? largest(screens);
  }

  function captureArea({ box, source }) {
    const element = findStream(source);
    if (!element) return { problem: 'no-stream' };
    if (element instanceof HTMLVideoElement && element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return { problem: 'not-ready' };
    }
    const canvas = document.createElement('canvas');
    canvas.width = box.w;
    canvas.height = box.h;
    try {
      canvas.getContext('2d').drawImage(element, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
      return {
        image: canvas.toDataURL('image/png'),
        size: intrinsicSize(element),
        kind: element.tagName.toLowerCase(),
        frames: element instanceof HTMLVideoElement ? element.getVideoPlaybackQuality().totalVideoFrames : null,
      };
    } catch {
      // The picture comes from another site that does not allow it to be read.
      return { problem: 'blocked' };
    }
  }

  function onMessage(message, sender, sendResponse) {
    if (message?.type !== 'bw:capture') return;
    const areas = {};
    for (const area of message.areas) areas[area.id] = captureArea(area);
    sendResponse({ hidden: document.hidden, areas });
  }

  chrome.runtime.onMessage.addListener(onMessage);
  globalThis.__badgeWatchCamera = {
    intrinsicSize,
    pictures,
    largest,
    dispose: () => chrome.runtime.onMessage.removeListener(onMessage),
  };
})();
