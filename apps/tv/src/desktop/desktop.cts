import electron = require('electron');
import fs = require('node:fs/promises');
import path = require('node:path');

const { app, BrowserWindow, ipcMain, protocol, session } = electron;

const scheme = 'nexus-demo';
const origin = `${scheme}://tv`;
const entry = `${origin}/`;
const partition = 'nexus-demo'; // No "persist:" prefix; no cookies/profile carry over.
const verifySandbox = process.argv.includes('--verify-sandbox');
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.webp', 'image/webp'],
]);
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true } }]);
app.enableSandbox();

function isLocal(url: string) {
  const parsed = new URL(url);
  return parsed.protocol === `${scheme}:` && parsed.host === 'tv' && !parsed.username && !parsed.password;
}

async function serve(request: Request) {
  const { pathname } = new URL(request.url);
  const file = pathname === '/' ? '/index.html' : pathname;
  const contentType = mime.get(path.extname(file));
  // Only known build-output prefixes, a single basename, and expected types.
  const allowed = file === '/index.html' || /^\/(?:assets|artwork)\/[a-zA-Z0-9_-]+\.(?:js|css|webp)$/.test(file);
  if (request.method !== 'GET' || !isLocal(request.url) || !allowed || !contentType) {
    return new Response(null, { status: 404 });
  }
  try {
    const bytes = await fs.readFile(path.join(__dirname, 'renderer', file));
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': contentType, 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function checkSandbox(window: Electron.BrowserWindow) {
  return new Promise<boolean>(resolve => {
    const channel = 'nexus:verify-sandbox';
    const finish = (result: boolean) => {
      clearTimeout(timeout);
      ipcMain.removeListener(channel, receive);
      resolve(result);
    };
    const receive: Parameters<typeof ipcMain.on>[1] = (event, sandboxed: unknown) => {
      if (event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame) {
        finish(sandboxed === true);
      }
    };
    const timeout = setTimeout(() => finish(false), 8000);
    ipcMain.on(channel, receive);
  });
}

async function start() {
  if (app.commandLine.hasSwitch('no-sandbox')) throw new Error('Electron sandbox cannot be disabled');
  const demo = session.fromPartition(partition);
  demo.setPermissionCheckHandler(() => false);
  demo.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  demo.on('will-download', event => event.preventDefault());
  demo.webRequest.onBeforeRequest((request, respond) => respond({ cancel: !isLocal(request.url) }));
  demo.protocol.handle(scheme, serve);

  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 840, minHeight: 600, backgroundColor: '#0b1010',
    autoHideMenuBar: true, show: false,
    webPreferences: {
      session: demo, sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, webviewTag: false, devTools: false,
      ...(verifySandbox ? { preload: path.join(__dirname, 'verify-sandbox.cjs') } : {}),
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-frame-navigate', event => event.preventDefault());
  window.webContents.on('will-redirect', event => event.preventDefault());
  window.webContents.on('will-attach-webview', event => event.preventDefault());

  const sandbox = verifySandbox ? checkSandbox(window) : undefined;
  await window.loadURL(entry);
  if (!sandbox) {
    window.show();
    return;
  }

  const verified = await sandbox && await window.webContents.executeJavaScript(`
    new Promise(resolve => {
      if (typeof process !== 'undefined' || typeof require !== 'undefined') {
        resolve(false);
        return;
      }
      const deadline = Date.now() + 5000;
      function check() {
        const hero = document.querySelector('.hero-art');
        if (hero?.complete && hero.naturalWidth > 0 && document.querySelector('h1')?.textContent === 'The Quiet North') {
          resolve(getComputedStyle(hero).objectFit === 'cover');
        } else if (Date.now() >= deadline) {
          resolve(false);
        } else {
          setTimeout(check, 50);
        }
      }
      check();
    })
  `);
  if (!verified) throw new Error('Sandbox or bundled UI smoke check failed');
  console.log('Sandbox smoke: sandboxed renderer, context isolation, no renderer Node access, bundled UI loaded.');
  app.exit(0);
}

app.whenReady().then(start).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Nexus failed to start');
  app.exit(1);
});
app.on('window-all-closed', () => app.quit());
