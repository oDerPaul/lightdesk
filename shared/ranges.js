/**
 * Value ranges of a DMX channel ("capabilities"), used by the engine and the editor.
 * A range is {min, max, label, type}, colours also have `color`, speeds may run backwards (`reverse`).
 *   off = shutter open / no gobo / no prism / standing still, closed = shutter shut,
 *   left / right = rotation, shake = shaking gobo, strobe = flashing, on = effect in
 */
export const RANGE_TYPES = ['off', 'closed', 'strobe', 'color', 'gobo', 'shake', 'left', 'right', 'on', 'other'];
export const SPEED_TYPES = ['strobe', 'shake', 'left', 'right'];

/** One value inside a range: the default if it lies there, otherwise the middle, far from both neighbours. */
export const valueIn = (channel, r) => (channel.default >= r.min && channel.default <= r.max ? channel.default : Math.round((r.min + r.max) / 2));

/** What a channel gets while nothing uses it: "off" as defined for this lamp, otherwise its default. */
export function restValue(channel) {
  const off = channel.ranges?.find((r) => r.type === 'off');
  return off ? valueIn(channel, off) : channel.default;
}

/** `speed` 0..1 from slow to fast. */
export const speedValue = (r, speed) => Math.round(r.reverse ? r.max - speed * (r.max - r.min) : r.min + speed * (r.max - r.min));
