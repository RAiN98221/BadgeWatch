// The shapes the badge number reader compares with: the built-in ones and the ones the user
// has taught by correcting a number. Pure functions.
//
// Taught digits are stored as [{ digit, shape, at }], with the shape as packShape() writes it.
import { DIGIT_SHAPES } from './digit-shapes.js';
import { likeness, packShape, unpackShape } from './digits.js';

/** At most this many taught shapes are kept for one digit; the oldest go first. */
export const MAX_TAUGHT_PER_DIGIT = 12;
// A taught shape this much like one already taught for the same digit only renews it.
const SAME_SHAPE = 0.95;

const BUILT_IN = DIGIT_SHAPES.map(([digit, packed]) => ({ digit, shape: unpackShape(packed) }));

/** Everything the reader knows: the built-in shapes and the taught ones that are intact. */
export function knownShapes(taught) {
  const learned = taught.map(({ digit, shape }) => ({ digit, shape: unpackShape(shape) })).filter((entry) => entry.shape);
  return [...BUILT_IN, ...learned];
}

/**
 * The taught digits with some more added.
 *
 * @param digits the characters the user typed, one for each of `shapes`
 * @param now    the time, which decides what is dropped first when a digit has too many
 */
export function withTaught(taught, digits, shapes, now) {
  let result = [...taught];
  shapes.forEach((shape, index) => {
    const digit = digits[index];
    const twin = result.find((entry) => entry.digit === digit && likeness(shape, unpackShape(entry.shape) ?? new Uint8Array(shape.length)) >= SAME_SHAPE);
    if (twin) result = result.map((entry) => (entry === twin ? { ...entry, at: now } : entry));
    else result.push({ digit, shape: packShape(shape), at: now });
  });
  for (const digit of new Set(digits)) {
    const mine = result.filter((entry) => entry.digit === digit).sort((a, b) => b.at - a.at);
    const dropped = new Set(mine.slice(MAX_TAUGHT_PER_DIGIT));
    result = result.filter((entry) => !dropped.has(entry));
  }
  return result;
}
