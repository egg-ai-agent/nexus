// Loaded only by --verify-sandbox, exposes nothing to the page.
import electron = require('electron');

electron.ipcRenderer.send('nexus:verify-sandbox', process.sandboxed === true && process.contextIsolated === true);
