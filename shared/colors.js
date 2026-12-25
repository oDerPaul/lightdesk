/** Colours the DJ can switch on and off. Programs that follow the pool use only the active ones. */
export const POOL = [
  { id: 'rot', name: 'Rot', css: '#ff0a14', rgb: [1, 0.02, 0.05] },
  { id: 'amber', name: 'Amber', css: '#ffa000', rgb: [1, 0.55, 0] },
  { id: 'gruen', name: 'Grün', css: '#00ff40', rgb: [0, 1, 0.2] },
  { id: 'cyan', name: 'Cyan', css: '#00d8ff', rgb: [0, 0.85, 1] },
  { id: 'blau', name: 'Blau', css: '#0a28ff', rgb: [0.02, 0.12, 1] },
  { id: 'magenta', name: 'Magenta', css: '#ff10b0', rgb: [1, 0.04, 0.68] },
  { id: 'weiss', name: 'Weiß', css: '#ffffff', rgb: [1, 1, 1] },
  { id: 'uv', name: 'UV', css: '#6a20ff', rgb: [0, 0, 0, 1] }, // fourth value: UV emitter
];
export const POOL_DEFAULT = ['cyan', 'blau', 'magenta'];

/** Tabs of the DJ screen; each one fits on the screen without scrolling. */
export const CATEGORIES = [['combo', 'Kombi'], ['looks', 'Farbwelten'], ['wash', 'Washer'], ['heads', 'Heads'], ['white', 'Weiß']];
export const PER_CATEGORY = 12;
