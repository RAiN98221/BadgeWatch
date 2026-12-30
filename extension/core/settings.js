// The watched areas and the user's settings, with their defaults and limits. Pure functions.

export const AREAS = [
  { id: 'teams', name: 'Teams' },
  { id: 'outlook', name: 'Outlook' },
];

export const MIN_INTERVAL = 2;
export const MAX_INTERVAL = 600;
export const DEFAULT_INTERVAL = 10;

export function areaName(id) {
  return AREAS.find((area) => area.id === id)?.name ?? id;
}

/** A whole number of seconds within the allowed range; the default if the value is unusable. */
export function clampInterval(value) {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds)) return DEFAULT_INTERVAL;
  return Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, seconds));
}

/** Fills in defaults and repairs out-of-range values in stored settings. */
export function normalizeSettings(stored) {
  const enabled = {};
  for (const { id } of AREAS) enabled[id] = stored?.enabled?.[id] !== false;
  return {
    watching: stored?.watching !== false,
    intervalSeconds: clampInterval(stored?.intervalSeconds ?? DEFAULT_INTERVAL),
    enabled,
  };
}
