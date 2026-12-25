import { h } from './dom.js';
import { S } from './store.js';

/** Live 2D view. Row 0 (FOH) is drawn at the top. Optional selection and dragging for the editor. */
export function roomView({ onSelect, onMove, selected = () => new Set(), names = false } = {}) {
  const canvas = h('canvas', { class: 'room', role: 'img', 'aria-label': 'Raumansicht' });
  const g = canvas.getContext('2d');
  let drag = null;
  const M = () => (names ? 34 : 13);
  /** The small live picture is wide, so it shows the room lying on its side: FOH left, DJ right. */
  const sideways = () => !names && canvas.clientWidth > canvas.clientHeight * 1.2;
  const place = (f) => { const m = M(); if (sideways()) return [34 + f.y * (canvas.clientWidth - 62), m + f.x * (canvas.clientHeight - 2 * m)]; return [m + f.x * (canvas.clientWidth - 2 * m), m + f.y * (canvas.clientHeight - 2 * m)]; };

  const draw = () => {
    const w = canvas.clientWidth; const ht = canvas.clientHeight; const dpr = window.devicePixelRatio || 1;
    if (!w || !S.show) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(ht * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    const side = sideways();
    g.fillStyle = '#8a919c'; g.font = `600 ${names ? 13 : 10}px system-ui`; g.textAlign = 'center';
    if (side) { g.textAlign = 'left'; g.fillText(S.show.room.frontLabel, 0, ht / 2); g.textAlign = 'right'; g.fillText(S.show.room.backLabel, w, ht / 2); } else {
      g.fillText(S.show.room.frontLabel, w / 2, names ? 16 : 10); g.fillText(S.show.room.backLabel, w / 2, ht - (names ? 6 : 2));
    }
    const stage = S.show.fixtures.filter((f) => f.zone === 'stage');
    if (stage.length && !side) { const y = place(stage.reduce((a, b) => (a.y < b.y ? a : b)))[1] - (names ? 26 : 10); g.fillStyle = '#23272e'; g.fillRect(0, y, w, 1); }
    const sel = selected(); const r = names ? 13 : Math.max(4, Math.min(9, (side ? ht : w) / 14));
    S.show.fixtures.forEach((f, i) => {
      const [x, y] = drag?.id === f.id ? [drag.x, drag.y] : place(f);
      const [rgb = 0, pan = 0, tilt = 0] = S.live?.f[i] ?? [];
      const color = `#${rgb.toString(16).padStart(6, '0')}`;
      const p = S.show.profiles.find((q) => q.id === f.profileId);
      g.fillStyle = rgb ? color : '#1b1f25'; g.strokeStyle = sel.has(f.id) ? '#ffb020' : '#4a515c'; g.lineWidth = sel.has(f.id) ? 3 : 1;
      g.beginPath();
      if (p?.type === 'moving-head') g.arc(x, y, r, 0, 7); else g.roundRect(x - r, y - r * 0.75, 2 * r, 1.5 * r, 2);
      g.fill(); g.stroke();
      if (p?.type === 'moving-head') { // needle: deflection from the centre position
        g.beginPath(); const a = ((pan - 128) / 64) * r * 1.9; const b = ((tilt - 128) / 64) * r * 1.9;
        g.moveTo(x, y); g.lineTo(x + (side ? b : a), y + (side ? a : b));
        g.strokeStyle = rgb ? color : '#6b7280'; g.lineWidth = 2; g.stroke();
      }
      if (names) { g.fillStyle = '#c4c9d1'; g.font = '11px system-ui'; g.fillText(f.name.replace(/^(Washer|Head|Bühne) /, ''), x, y + r + 13); }
    });
  };

  const pos = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  if (onSelect) {
    canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = pos(e);
      let hit = null; let best = 24;
      for (const f of S.show.fixtures) { const [a, b] = place(f); const d = Math.hypot(a - x, b - y); if (d < best) { best = d; hit = f; } }
      onSelect(hit?.id ?? null);
      if (hit && onMove) { canvas.setPointerCapture(e.pointerId); drag = { id: hit.id, x, y, x0: x, y0: y, moved: false }; }
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const [x, y] = pos(e);
      if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) < 8) return;
      drag.moved = true; drag.x = x; drag.y = y; draw();
    });
    canvas.addEventListener('pointerup', () => {
      if (!drag) return;
      const d = drag; drag = null;
      const m = M(); const snap = (v) => Math.round(Math.min(1, Math.max(0, v)) * 50) / 50;
      if (d.moved) onMove(d.id, snap((d.x - m) / (canvas.clientWidth - 2 * m)), snap((d.y - m) / (canvas.clientHeight - 2 * m)));
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
  }
  canvas.draw = draw;
  return canvas;
}
