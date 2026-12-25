const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lightdesk', {
  quit: () => ipcRenderer.send('quit'),
  setKiosk: (on, verified) => ipcRenderer.send('kiosk', on === true, verified === true),
  setLocked: (locked) => ipcRenderer.send('locked', locked !== false),
  onKiosk: (fn) => ipcRenderer.on('kiosk', (_e, on) => fn(on)),
  onDenied: (fn) => ipcRenderer.on('denied', () => fn()),
});
