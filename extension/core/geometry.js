// Converts between positions on the page and pixels of the remote screen's stream. Pure functions.
//
// A box is { x, y, w, h } in whole stream pixels. A rect is { x, y, width, height } in page pixels.

/** Smallest and largest side, in stream pixels, that a marked box may have. A Dock icon is well inside this range. */
export const MIN_BOX = 16;
export const MAX_BOX = 400;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** One object-position component, as an offset into the free space left around the picture. */
function offset(token, free) {
  const number = parseFloat(token);
  if (!Number.isFinite(number)) return free / 2;
  return token.endsWith('%') ? (free * number) / 100 : number;
}

/**
 * Where an element paints its picture inside its content box, following the CSS
 * object-fit and object-position rules.
 */
export function paintedRect(content, intrinsic, fit = 'fill', position = '50% 50%') {
  let scaleX = content.width / intrinsic.width;
  let scaleY = content.height / intrinsic.height;
  if (fit === 'contain') scaleX = scaleY = Math.min(scaleX, scaleY);
  else if (fit === 'cover') scaleX = scaleY = Math.max(scaleX, scaleY);
  else if (fit === 'none') scaleX = scaleY = 1;
  else if (fit === 'scale-down') scaleX = scaleY = Math.min(1, scaleX, scaleY);

  const width = intrinsic.width * scaleX;
  const height = intrinsic.height * scaleY;
  const [horizontal = '50%', vertical = '50%'] = String(position).trim().split(/\s+/);
  return {
    x: content.x + offset(horizontal, content.width - width),
    y: content.y + offset(vertical, content.height - height),
    width,
    height,
  };
}

/**
 * The stream pixels covered by a rectangle on the page, grown outward to whole pixels and
 * clipped to the stream. Null when the rectangle does not touch the picture.
 */
export function clientRectToStream(rect, painted, intrinsic) {
  const scaleX = intrinsic.width / painted.width;
  const scaleY = intrinsic.height / painted.height;
  const left = clamp(Math.floor((rect.x - painted.x) * scaleX), 0, intrinsic.width);
  const top = clamp(Math.floor((rect.y - painted.y) * scaleY), 0, intrinsic.height);
  const right = clamp(Math.ceil((rect.x + rect.width - painted.x) * scaleX), 0, intrinsic.width);
  const bottom = clamp(Math.ceil((rect.y + rect.height - painted.y) * scaleY), 0, intrinsic.height);
  if (right - left < 1 || bottom - top < 1) return null;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** The same box on a stream of a different resolution. */
export function rescaleBox(box, from, to) {
  if (from.width === to.width && from.height === to.height) return box;
  const scaleX = to.width / from.width;
  const scaleY = to.height / from.height;
  const x = clamp(Math.round(box.x * scaleX), 0, to.width - 1);
  const y = clamp(Math.round(box.y * scaleY), 0, to.height - 1);
  return {
    x,
    y,
    w: clamp(Math.round(box.w * scaleX), 1, to.width - x),
    h: clamp(Math.round(box.h * scaleY), 1, to.height - y),
  };
}

const sameSize = (a, b) => a.width === b.width && a.height === b.height;

/**
 * Where an area's box is on a stream of the given resolution: the marked box scaled to
 * that resolution, at the place the icon was last found if it has moved along the Dock.
 *
 * @param area { box, streamSize, moved? } where moved is { x, y, size }
 */
export function effectiveBox(area, size) {
  const box = rescaleBox(area.box, area.streamSize, size);
  if (!area.moved) return box;
  const exact = sameSize(area.moved.size, size);
  const x = exact ? area.moved.x : Math.round((area.moved.x * size.width) / area.moved.size.width);
  const y = exact ? area.moved.y : Math.round((area.moved.y * size.height) / area.moved.size.height);
  return { ...box, x: clamp(x, 0, size.width - box.w), y: clamp(y, 0, size.height - box.h) };
}

/** How far along the Dock an icon is looked for, in box widths to each side. */
const ROW_REACH = 6;
/** How many pixels up or down the icon may have moved. */
const ROW_SLACK = 4;

/** The strip of the stream around a box in which a moved icon is looked for. */
export function searchRow(box, size) {
  const left = clamp(box.x - ROW_REACH * box.w, 0, size.width);
  const right = clamp(box.x + (ROW_REACH + 1) * box.w, 0, size.width);
  const top = clamp(box.y - ROW_SLACK, 0, size.height);
  const bottom = clamp(box.y + box.h + ROW_SLACK, 0, size.height);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Why a box cannot be used as a watched area, or null if it can. */
export function boxProblem(box) {
  if (box.w < MIN_BOX || box.h < MIN_BOX) return 'too-small';
  if (box.w > MAX_BOX || box.h > MAX_BOX) return 'too-large';
  return null;
}
