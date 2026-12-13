import electron = require('electron');
import type { LocalApi } from './local-contract.mjs';

const api: LocalApi = {
  snapshot: () => electron.ipcRenderer.invoke('nexus:local:snapshot'),
  command: input => electron.ipcRenderer.invoke('nexus:local:command', input),
};

electron.contextBridge.exposeInMainWorld('nexusLocal', api);
