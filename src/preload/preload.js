'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drinkAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('config:save', cfg),
  getStats: () => ipcRenderer.invoke('stats:get'),
  testReminder: () => ipcRenderer.invoke('reminder:test'),
  getPanelState: () => ipcRenderer.invoke('panel:state'),
  resetPanelPosition: () => ipcRenderer.invoke('panel:reset-position'),
  openSettings: () => ipcRenderer.invoke('app:open-settings'),
  closeSettings: () => ipcRenderer.invoke('settings:close'),
  quit: () => ipcRenderer.invoke('app:quit'),
  reminderAction: (action, snoozeMinutes) =>
    ipcRenderer.invoke('reminder:action', { action, snoozeMinutes }),
  onConfigUpdated: (cb) => {
    ipcRenderer.on('config:updated', (_e, cfg) => cb(cfg));
  },
  onStatsUpdated: (cb) => {
    ipcRenderer.on('stats:updated', () => cb());
  },
  onPanelState: (cb) => {
    ipcRenderer.on('panel:state', (_e, state) => cb(state));
  }
});
