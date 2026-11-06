const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('island', {
  // island window
  onUsage: (cb) => ipcRenderer.on('usage', (_e, s) => cb(s)),
  onActive: (cb) => ipcRenderer.on('active', (_e, a) => cb(a)),
  onAppearance: (cb) => ipcRenderer.on('appearance', (_e, a) => cb(a)),
  onTogglePin: (cb) => ipcRenderer.on('toggle-pin', () => cb()),
  getAppearance: () => ipcRenderer.invoke('get-appearance'),
  setInteractive: (v) => ipcRenderer.send('interactive', !!v),
  refresh: () => ipcRenderer.send('refresh'),
  // settings window
  getSettings: () => ipcRenderer.invoke('get-settings'),
  update: (patch) => ipcRenderer.invoke('update-settings', patch),
  resetGlass: () => ipcRenderer.invoke('reset-glass'),
  setDisplay: (id) => ipcRenderer.invoke('set-display', id),
  setAutostart: (v) => ipcRenderer.invoke('set-autostart', !!v),
  getAccounts: () => ipcRenderer.invoke('get-accounts'),
  connect: (id) => ipcRenderer.invoke('connect-account', id),
  updateProvider: (id, patch) => ipcRenderer.invoke('update-provider', id, patch),
  setSecret: (id, value) => ipcRenderer.invoke('set-secret', id, value),
  clearSecret: (id) => ipcRenderer.invoke('clear-secret', id),
  getLlms: () => ipcRenderer.invoke('get-llms'),
  addLlm: (v) => ipcRenderer.invoke('llm-add', v),
  updateLlm: (id, patch) => ipcRenderer.invoke('llm-update', id, patch),
  removeLlm: (id) => ipcRenderer.invoke('llm-remove', id),
  resetLlm: (id) => ipcRenderer.invoke('llm-reset', id),
  openExternal: (u) => ipcRenderer.invoke('open-external', u),
  recheck: () => ipcRenderer.invoke('recheck'),
  closeSettings: () => ipcRenderer.send('close-settings'),
});
