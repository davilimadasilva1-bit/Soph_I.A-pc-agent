const { contextBridge, ipcRenderer } = require('electron');

const desktopBridge = {
  isElectron: true,
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke('kerno:pick-folder'),
};

contextBridge.exposeInMainWorld('sophiaDesktop', desktopBridge);
contextBridge.exposeInMainWorld('kernoDesktop', desktopBridge);

