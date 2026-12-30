const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Tray,
  Menu,
  globalShortcut,
  Notification,
  nativeImage,
  shell,
  session,
} = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let tray = null;
let serverProcess = null;
let serverPort = 34890;

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    toggleOrFocusWindow();
  });
}

function stopBackendServer() {
  if (!serverProcess) return;
  const proc = serverProcess;
  serverProcess = null;
  try {
    proc.kill('SIGTERM');
  } catch {
    try {
      proc.kill();
    } catch {
      // ignore already exited process
    }
  }
}

function findFreePort(startPort) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => resolve(findFreePort(startPort + 1)));
    server.listen(startPort, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(port, attempts = 40) {
  return new Promise((resolve, reject) => {
    let count = 0;
    const check = () => {
      count += 1;
      const req = http.get(`http://127.0.0.1:${port}/api/status`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (count >= attempts) {
          reject(new Error('Tempo limite excedido ao iniciar o servidor local da soph_I.A.'));
        } else {
          setTimeout(check, 200);
        }
      });
    };
    check();
  });
}

function loadLocalEnvFile(appDir) {
  const candidates = [
    path.join(path.dirname(process.execPath), '.env'),
    path.join(app.getPath('userData'), '.env'),
    path.join(appDir, '.env'),
  ];
  const loaded = {};
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        loaded[key] = val;
      }
    }
  }
  return loaded;
}

async function startBackendServer() {
  const isPackaged = app.isPackaged;
  const appRoot = isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
  const bundledServerCjs = path.join(appRoot, 'dist-server', 'server.cjs');
  const bundledServerMjs = path.join(appRoot, 'dist-server', 'server.mjs');
  const devServer = path.join(appRoot, 'server.ts');

  serverPort = await findFreePort(34890);
  const extraEnv = loadLocalEnvFile(appRoot);

  const userDataDir = app.getPath('userData');
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  const hasBundled = fs.existsSync(bundledServerCjs) || fs.existsSync(bundledServerMjs);
  const entry = fs.existsSync(bundledServerCjs)
    ? bundledServerCjs
    : fs.existsSync(bundledServerMjs)
      ? bundledServerMjs
      : devServer;
  const env = {
    ...process.env,
    ...extraEnv,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: isPackaged || hasBundled ? 'production' : 'development',
    PORT: String(serverPort),
    SOPH_APP_VERSION: app.getVersion(),
    KERNO_DIST_DIR: path.join(appRoot, 'dist'),
    KERNO_CONFIG_DIR: isPackaged ? path.join(userDataDir, '.kerno-config') : path.join(appRoot, '.kerno-config'),
    KERNO_WORKSPACE_ROOT:
      process.env.KERNO_WORKSPACE_ROOT ||
      extraEnv.KERNO_WORKSPACE_ROOT ||
      path.join(app.getPath('documents'), 'soph_I.A-Workspace'),
  };

  serverProcess = spawn(process.execPath, [entry], {
    cwd: appRoot,
    env,
    stdio: 'pipe',
    windowsHide: true,
  });

  serverProcess.stdout.on('data', (chunk) => {
    console.log(`[soph_I.A Server] ${chunk.toString().trim()}`);
  });
  serverProcess.stderr.on('data', (chunk) => {
    console.error(`[soph_I.A Server Error] ${chunk.toString().trim()}`);
  });

  await waitForServer(serverPort);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0B0F17',
    title: 'soph_I.A',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function toggleOrFocusWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function setupDesktopTrayAndShortcut() {
  try {
    const appRoot = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
    const iconCandidates = [
      path.join(appRoot, 'build', 'icon.ico'),
      path.join(appRoot, 'src', 'assets', 'images', 'sophia_app_icon_1797185865132.jpg'),
    ];
    let iconImg = nativeImage.createEmpty();
    for (const candidate of iconCandidates) {
      if (fs.existsSync(candidate)) {
        const img = nativeImage.createFromPath(candidate);
        if (!img.isEmpty()) {
          iconImg = img;
          break;
        }
      }
    }
    tray = new Tray(iconImg);
    tray.setToolTip('soph_I.A — Assistente Desktop (Ctrl+Shift+Space)');
    const menu = Menu.buildFromTemplate([
      { label: 'Abrir soph_I.A', click: () => toggleOrFocusWindow() },
      { label: 'Ocultar janela', click: () => mainWindow?.hide() },
      { type: 'separator' },
      { label: 'Sair', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => toggleOrFocusWindow());
  } catch (err) {
    console.warn('Tray setup skipped:', err instanceof Error ? err.message : err);
  }

  try {
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      if (mainWindow && mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        toggleOrFocusWindow();
      }
    });
  } catch (err) {
    console.warn('Global shortcut skipped:', err instanceof Error ? err.message : err);
  }
}

ipcMain.handle('kerno:pick-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar pasta do PC para autorizar a soph_I.A',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('sophia:pick-gguf-file', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar modelo GGUF (ex: NVIDIA Nemotron 3 Nano 4B)',
    properties: ['openFile'],
    filters: [
      { name: 'Modelos GGUF', extensions: ['gguf'] },
      { name: 'Todos os arquivos', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('sophia:pick-engine-file', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Selecionar motor llama-server (.exe ou .zip)',
    properties: ['openFile'],
    filters: [
      { name: 'Motor llama.cpp (.exe, .zip, .tar.gz)', extensions: ['exe', 'zip', 'gz', 'tgz'] },
      { name: 'Todos os arquivos', extensions: ['*'] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('sophia:notify', async (_event, payload) => {
  try {
    if (Notification.isSupported()) {
      const n = new Notification({
        title: String(payload?.title || 'soph_I.A'),
        body: String(payload?.body || ''),
      });
      n.show();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
});

ipcMain.handle('sophia:open-external', async (_event, url) => {
  const clean = String(url || '').trim();
  if (/^https?:\/\//i.test(clean)) {
    await shell.openExternal(clean);
    return true;
  }
  return false;
});

ipcMain.handle('sophia:quit-for-update', async () => {
  setTimeout(() => {
    stopBackendServer();
    app.quit();
  }, 400);
  return true;
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  try {
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      const isLocal = !requestingOrigin || requestingOrigin.startsWith('http://127.0.0.1');
      if (isLocal && (permission === 'media' || permission === 'audioCapture' || permission === 'microphone')) {
        return true;
      }
      return false;
    });
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      const origin = details?.requestingUrl || '';
      const isLocal = !origin || origin.startsWith('http://127.0.0.1');
      const mediaTypes = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
      const audioOnly = mediaTypes.length === 0 || mediaTypes.every((t) => t === 'audio');
      if (isLocal && (permission === 'media' || permission === 'audioCapture') && audioOnly) {
        callback(true);
        return;
      }
      callback(false);
    });

    await startBackendServer();
    createWindow();
    setupDesktopTrayAndShortcut();
  } catch (err) {
    console.error(err);
    dialog.showErrorBox(
      'Erro ao iniciar soph_I.A PC Agent',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }
});

app.on('before-quit', () => {
  stopBackendServer();
});

app.on('will-quit', () => {
  stopBackendServer();
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  stopBackendServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
