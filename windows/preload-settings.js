// Settings window.
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('limitlight', {
  themeSync: () => ipcRenderer.sendSync('theme-sync'),
  getSettings: invoke('get-settings'),
  update: invoke('update-settings'),
  resetGlass: invoke('reset-glass'),
  setDisplay: invoke('set-display'),
  setAutostart: (v) => ipcRenderer.invoke('set-autostart', !!v),
  getAccounts: invoke('get-accounts'),
  connect: invoke('connect-account'),
  updateProvider: invoke('update-provider'),
  setSecret: invoke('set-secret'),
  clearSecret: invoke('clear-secret'),
  recheck: invoke('recheck'),
  getSchedule: invoke('get-schedule'),
  getLlms: invoke('get-llms'),
  addLlm: invoke('llm-add'),
  updateLlm: invoke('llm-update'),
  removeLlm: invoke('llm-remove'),
  restoreLlm: invoke('llm-restore'),
  resetLlm: invoke('llm-reset'),
  testLlm: invoke('llm-test'),
  setLlmToken: invoke('llm-token'),
  detectLlms: invoke('llm-detect'),
  listModels: invoke('list-models'),
  takeoverLlm: invoke('llm-takeover'),
  openExternal: invoke('open-external'),
  openLogFolder: invoke('open-log-folder'),
  clearLog: invoke('clear-log'),
  getDiagnostics: invoke('get-diagnostics'),
  finishOnboarding: invoke('finish-onboarding'),
  closeSettings: () => ipcRenderer.send('close-settings'),
});
