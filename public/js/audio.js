import { S, emit, on, send } from './store.js';

/** Audio analysis on this station: line-in → AudioWorklet → beats and levels to the master. */
const KEY = 'lightdesk.audio';
export const audio = { running: false, wanted: false, deviceId: '', level: null, error: '' };
let ctx; let stream; let retry; let node;
/** The gain is set at the master and applied here, where the sound comes in. */
const tune = () => { if (S.state) node?.port.postMessage({ auto: S.state.audioAuto, db: S.state.audioGain }); };
/** Pseudo device: whatever this PC is playing. */
export const DESKTOP = 'desktop';
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

try { Object.assign(audio, JSON.parse(localStorage.getItem(KEY)) ?? {}, { running: false }); } catch { /* fresh station */ }
const remember = () => localStorage.setItem(KEY, JSON.stringify({ wanted: audio.wanted, deviceId: audio.deviceId }));

export const audioPossible = () => Boolean(navigator.mediaDevices?.getUserMedia && window.AudioWorkletNode);

export const desktopPossible = () => audioPossible() && Boolean(navigator.mediaDevices.getDisplayMedia);

/** The desktop app answers this request itself; a browser shows its own picker. */
async function desktopStream() {
  const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { ...RAW, suppressLocalAudioPlayback: false }, systemAudio: 'include' });
  s.getVideoTracks().forEach((t) => t.stop()); // only the sound is of interest
  if (!s.getAudioTracks().length) throw new Error('Es wurde kein Ton freigegeben. Im Auswahlfenster den ganzen Bildschirm wählen und „Audio teilen“ einschalten.');
  return s;
}

export async function devices() {
  if (!audioPossible()) return [];
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
}

function cleanup() {
  clearTimeout(retry);
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  ctx?.close().catch(() => {});
  ctx = null; stream = null; node = null; audio.running = false; audio.level = null;
}

export async function startAudio({ deviceId = audio.deviceId } = {}) {
  cleanup();
  audio.wanted = true; audio.deviceId = deviceId; audio.error = '';
  remember();
  try {
    if (!audioPossible()) throw new Error('Der Browser erlaubt Audio nur auf dem Master selbst (localhost), im LightDesk-Programm oder über HTTPS.');
    const desktop = deviceId === DESKTOP;
    stream = desktop ? await desktopStream() : await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId && { deviceId: { exact: deviceId } }), ...RAW } });
    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('/js/beat-worklet.js');
    node = new AudioWorkletNode(ctx, 'beat-detector', { numberOfOutputs: 1, channelCount: 2, channelCountMode: 'max' });
    node.port.onmessage = ({ data: e }) => {
      if (e.type === 'beat') send({ t: 'audio', beat: e.bpm });
      else if (e.type === 'kick') send({ t: 'audio', kick: true });
      else { audio.level = e; send({ t: 'audio', level: { bass: e.bass, energy: e.energy, body: e.body, gain: e.gain, silent: e.silent } }); emit('audioLevel', e); }
    };
    tune();
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination); // node outputs silence
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 500))]);
    const track = stream.getAudioTracks()[0];
    // USB interface unplugged: keep trying, the show free-runs meanwhile.
    track.onended = () => { audio.error = 'Audiogerät getrennt'; cleanup(); send({ t: 'audioStop' }); again(); emit('audio'); };
    audio.name = desktop ? 'Desktop-Audio' : track.label || 'Audio-Eingang';
    audio.running = true;
    send({ t: 'audioStart', name: audio.name });
  } catch (e) {
    cleanup();
    audio.error = { NotAllowedError: deviceId === DESKTOP ? 'Desktop-Audio wurde nicht freigegeben oder ist hier nicht verfügbar.' : 'Mikrofon-/Line-In-Zugriff wurde nicht erlaubt.', NotFoundError: 'Kein Audio-Eingang gefunden.', OverconstrainedError: 'Das gewählte Audiogerät ist nicht angeschlossen.' }[e.name] ?? e.message;
    if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') again();
  }
  emit('audio');
}

/** Browsers share desktop sound only after a click. The desktop app does not need one. */
const canRestart = () => audio.deviceId !== DESKTOP || Boolean(window.lightdesk);

function again() { clearTimeout(retry); if (audio.wanted && canRestart()) retry = setTimeout(() => startAudio(), 5000); }

export function stopAudio() { audio.wanted = false; remember(); cleanup(); send({ t: 'audioStop' }); emit('audio'); }

on('state', tune);

/** A desk is connected. A slave starts even without its master, to be in step the moment it is back. */
on('station', () => {
  if (audio.running) send({ t: 'audioStart', name: audio.name });
  else if (audio.wanted && canRestart()) startAudio();
  else if (audio.wanted) { audio.error = 'Desktop-Audio muss im Browser nach jedem Neuladen von Hand gestartet werden.'; emit('audio'); }
});
// Autoplay rules may hold the context back until the first touch.
window.addEventListener('pointerdown', () => { if (ctx?.state === 'suspended') ctx.resume(); });
