// Pill window: read-only usage events plus its own window controls. No settings, secrets or links.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('island', {
  onUsage: (cb) => ipcRenderer.on('usage', (_e, s) => cb(s)),
  onActive: (cb) => ipcRenderer.on('active', (_e, a) => cb(a)),
  onAppearance: (cb) => ipcRenderer.on('appearance', (_e, a) => cb(a)),
  onTogglePin: (cb) => ipcRenderer.on('toggle-pin', (_e, how) => cb(how || {})),
  getAppearance: () => ipcRenderer.invoke('get-appearance'),
  setInteractive: (v) => ipcRenderer.send('interactive', !!v),
  // ask for a window size that fits the content; resolves with what the screen allows
  resize: (width, height) => ipcRenderer.invoke('island-resize', { width: Number(width), height: Number(height) }),
  // keyboard pin (Ctrl+Alt+I): the window may take focus while pinned, and gives it back after
  setKeyboard: (v) => ipcRenderer.send('island-keyboard', !!v),
});
