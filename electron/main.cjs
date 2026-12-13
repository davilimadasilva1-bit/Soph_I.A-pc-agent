const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let serverProcess = null;
let serverPort = 34890;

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

app.whenReady().then(async () => {
  try {
    await startBackendServer();
    createWindow();
  } catch (err) {
    console.error(err);
    dialog.showErrorBox(
      'Erro ao iniciar soph_I.A PC Agent',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
