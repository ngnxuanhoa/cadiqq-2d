/* CADIQQ 2D - Cầu nối an toàn giữa giao diện và hệ điều hành */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('cadNative', {
  platform: process.platform,
  openFile: (p, opts) => ipcRenderer.invoke('open-file', p || null, opts || null),
  odaStatus: () => ipcRenderer.invoke('oda-status'),
  odaInstall: () => ipcRenderer.invoke('oda-install'),
  odaLocate: () => ipcRenderer.invoke('oda-locate'),
  odaPage: () => ipcRenderer.invoke('oda-page'),
  assocStatus: () => ipcRenderer.invoke('assoc-status'),
  assocSettings: () => ipcRenderer.invoke('assoc-settings'),
  onOdaProgress: (fn) => ipcRenderer.on('oda-progress', (_e, p) => fn(p)),
  saveFile: (o) => ipcRenderer.invoke('save-file', o),
  autosave: (key, json) => ipcRenderer.invoke('autosave-write', key, json),
  autosaveLatest: () => ipcRenderer.invoke('autosave-latest'),
  setDirty: (d) => ipcRenderer.send('set-dirty', d),
  crumb: (s) => ipcRenderer.send('crumb', s),
  setLang: (l) => ipcRenderer.send('set-lang', l),
  print: (svg, page) => ipcRenderer.send('print-svg', svg, page || null),
  printPdf: (o) => ipcRenderer.invoke('print-pdf', o),
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return null; } },
  onMenu: (fn) => ipcRenderer.on('menu', (_e, c) => fn(c)),
  ownTitleBar: process.platform !== 'darwin',
  menuLabels: () => ipcRenderer.invoke('menu-labels'),
  menuPopup: (i, x, y) => ipcRenderer.send('menu-popup', i, x, y),
  onMenuChanged: (fn) => ipcRenderer.on('menu-changed', () => fn()),
  onMenuClosed: (fn) => ipcRenderer.on('menu-closed', (_e, i) => fn(i)),
  updateState: () => ipcRenderer.invoke('update-state'),
  updateAction: () => ipcRenderer.invoke('update-action'),
  onUpdateState: (fn) => ipcRenderer.on('update-state', (_e, s) => fn(s)),
  onOpenPath: (fn) => ipcRenderer.on('open-path', (_e, r) => fn(r)),
});
