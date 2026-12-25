const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lightdesk', {
  quit: () => ipcRenderer.send('quit'),
  toggleKiosk: () => ipcRenderer.send('toggle-kiosk'),
});
