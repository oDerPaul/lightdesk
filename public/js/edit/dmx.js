import { S, edit } from '../store.js';

/** Raw values on the wire, shared by the DMX tester and the live test of the profiles. A station has one test at a time. */
let queued; let last = 0;

/** At most 40 messages per second, the newest state always arrives. */
export function sendTest(test) {
  clearTimeout(queued);
  const go = () => { last = performance.now(); if (S.edit) edit('dmx', test()); };
  const wait = 25 - (performance.now() - last);
  if (wait <= 0) go(); else queued = setTimeout(go, wait);
}

export function endTest() {
  clearTimeout(queued);
  if (S.edit) edit('dmx', { universe: 0, values: [] });
}

export const byte = (v) => Math.min(255, Math.max(0, Math.round(Number(v) || 0)));
export { restValue } from '/shared/ranges.js';
