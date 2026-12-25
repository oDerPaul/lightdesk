import { notice } from './dom.js';
import { S, emit, on, send } from './store.js';

/** Audio analysis on this station: line-in → AudioWorklet → beats and levels to the master. */
const KEY = 'lightdesk.audio';
export const audio = { running: false, wanted: false, deviceId: '', level: null, error: '' };
let ctx; let stream; let retry;

try { Object.assign(audio, JSON.parse(localStorage.getItem(KEY)) ?? {}, { running: false }); } catch { /* fresh station */ }
const remember = () => localStorage.setItem(KEY, JSON.stringify({ wanted: audio.wanted, deviceId: audio.deviceId }));

export const audioPossible = () => Boolean(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode);

export async function devices() {
  if (!audioPossible()) return [];
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
}

function cleanup() {
  clearTimeout(retry);
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  ctx?.close().catch(() => {});
  ctx = null; stream = null; audio.running = false; audio.level = null;
}

export async function startAudio({ deviceId = audio.deviceId, force = false } = {}) {
  cleanup();
  audio.wanted = true; audio.deviceId = deviceId; audio.error = '';
  remember();
  try {
    if (!audioPossible()) throw new Error('Der Browser erlaubt Audio nur auf dem Master selbst (localhost), über HTTPS oder mit dem Kiosk-Startskript.');
    stream = await navigator.mediaDevices.getUserMedia({ audio: {
      ...(deviceId && { deviceId: { exact: deviceId } }), echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('/js/beat-worklet.js');
    const node = new AudioWorkletNode(ctx, 'beat-detector', { numberOfOutputs: 1, channelCount: 2, channelCountMode: 'max' });
    node.port.onmessage = ({ data: e }) => {
      if (e.type === 'beat') send({ t: 'audio', beat: e.bpm });
      else if (e.type === 'kick') send({ t: 'audio', kick: true });
      else { audio.level = e; send({ t: 'audio', level: { bass: e.bass, energy: e.energy, silent: e.silent } }); emit('audioLevel', e); }
    };
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination); // node outputs silence
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 500))]);
    const track = stream.getAudioTracks()[0];
    // USB interface unplugged: keep trying, the show free-runs meanwhile.
    track.onended = () => { audio.error = 'Audiogerät getrennt'; cleanup(); send({ t: 'audioStop' }); again(); emit('audio'); };
    audio.running = true;
    send({ t: 'audioStart', name: track.label || 'Audio-Eingang', force });
  } catch (e) {
    cleanup();
    audio.error = { NotAllowedError: 'Mikrofon-/Line-In-Zugriff wurde nicht erlaubt.', NotFoundError: 'Kein Audio-Eingang gefunden.', OverconstrainedError: 'Das gewählte Audiogerät ist nicht angeschlossen.' }[e.name] ?? e.message;
    if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') again();
  }
  emit('audio');
}

function again() { clearTimeout(retry); if (audio.wanted) retry = setTimeout(() => startAudio(), 5000); }

export function stopAudio() { audio.wanted = false; remember(); cleanup(); send({ t: 'audioStop' }); emit('audio'); }

on('access', (m) => {
  if (m.status !== 'ok' || m.mobile) return;
  if (audio.running) send({ t: 'audioStart', name: stream.getAudioTracks()[0].label || 'Audio-Eingang' });
  else if (audio.wanted) startAudio();
});
on('audioDenied', (m) => {
  if (!audio.running) return;
  cleanup();
  audio.error = `Die Musikanalyse läuft schon über: ${m.by}`;
  if (S.edit) notice(audio.error);
  emit('audio');
});
// Autoplay rules may hold the context back until the first touch.
window.addEventListener('pointerdown', () => { if (ctx?.state === 'suspended') ctx.resume(); });
