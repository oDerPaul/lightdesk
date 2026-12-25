/**
 * Optional audio helper for PCs that should analyse music without a browser.
 * Reads mono 16-bit PCM from ffmpeg (or stdin) and reports to the master.
 *
 *   node tools/audio-helper.js --url ws://192.168.200.10:8090/ws --device "Line (USB Audio)"
 *   arecord -f S16_LE -c1 -r44100 -t raw | node tools/audio-helper.js --stdin --url ws://localhost:8090/ws
 */
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import WebSocket from 'ws';
import { BeatDetector } from '../shared/beat-detector.js';

const { values: opt } = parseArgs({ options: {
  url: { type: 'string', default: 'ws://localhost:8090/ws' }, device: { type: 'string' }, stdin: { type: 'boolean', default: false },
  rate: { type: 'string', default: '44100' }, key: { type: 'string' }, list: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
} });
const windows = process.platform === 'win32';
const rate = Number(opt.rate);

if (opt.help || (!opt.stdin && !opt.list && windows && !opt.device)) {
  console.log('Optionen: --url ws://MASTER:8090/ws  --device NAME  --rate 44100  --stdin  --key ZUGANGSCODE  --list (Geräte anzeigen)');
  process.exit(opt.help ? 0 : 1);
}
if (opt.list) {
  const [cmd, args] = windows ? ['ffmpeg', ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy']] : ['arecord', ['-L']];
  spawn(cmd, args, { stdio: 'inherit' }).on('error', (e) => console.error(`${cmd}: ${e.message}`));
} else run();

function run() {
  let ws; let ready = false;
  const send = (m) => { if (ready) ws.send(JSON.stringify(m)); };
  const connect = () => {
    ws = new WebSocket(opt.url, { perMessageDeflate: false });
    ws.on('open', () => { ready = true; });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'access' && m.status === 'ok') { console.log(`Verbunden mit ${opt.url}`); send({ t: 'audioStart', name: `Audio-Helper (${opt.device ?? 'Standard'})` }); }
      if (m.t === 'access' && m.status !== 'ok') {
        if (m.status === 'key' && opt.key && !m.wrong) send({ t: 'access', secret: opt.key });
        else console.error('Kein Zugriff: Zugangscode mit --key angeben oder diesen PC am Master als feste Station eintragen.');
      }
      if (m.t !== 'audioDenied') return;
      console.log(`Quelle belegt durch: ${m.by}. Neuer Versuch in 10 s.`);
      setTimeout(() => send({ t: 'audioStart', name: 'Audio-Helper' }), 10_000);
    });
    ws.on('close', () => { ready = false; setTimeout(connect, 1000); });
    ws.on('error', (e) => console.error(`Verbindung: ${e.message}`));
  };
  connect();

  const detector = new BeatDetector(rate);
  let rest = Buffer.alloc(0);
  const onData = (chunk) => {
    const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    const n = buf.length >> 1;
    const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) pcm[i] = buf.readInt16LE(i * 2) / 32768;
    rest = buf.subarray(n * 2);
    for (const e of detector.process(pcm)) {
      if (e.type === 'beat') send({ t: 'audio', beat: e.bpm });
      else if (e.type === 'kick') send({ t: 'audio', kick: true });
      else send({ t: 'audio', level: { bass: e.bass, energy: e.energy, silent: e.silent } });
    }
  };
  if (opt.stdin) { process.stdin.on('data', onData).on('end', () => process.exit(0)); return; }

  const capture = () => {
    const input = windows ? ['-f', 'dshow', '-audio_buffer_size', '20', '-i', `audio=${opt.device}`] : ['-f', 'alsa', '-i', opt.device ?? 'default'];
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-fflags', 'nobuffer', ...input, '-ac', '1', '-ar', String(rate),
      '-f', 's16le', '-flush_packets', '1', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
    let again = false;
    const retry = (why) => { if (again) return; again = true; console.error(`ffmpeg: ${why}. Neuer Versuch in 3 s.`); setTimeout(capture, 3000); };
    ff.stdout.on('data', onData);
    ff.on('error', (e) => retry(e.message));
    ff.on('exit', (code) => retry(`beendet (${code})`));
  };
  capture();
}
