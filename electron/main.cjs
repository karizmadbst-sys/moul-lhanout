const { app, BrowserWindow, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ALLOWED_PERMISSIONS = new Set(['media', 'audioCapture', 'pointerLock', 'fullscreen']);
const LAN_PORT = 3000;

function startEmbeddedLanServer() {
  const serverBundle = path.join(__dirname, 'lan-server.cjs');
  if (!fs.existsSync(serverBundle)) return false;
  try {
    process.env.NODE_ENV = 'production';
    process.env.PORT = String(LAN_PORT);
    process.env.DISABLE_HMR = 'true';
    require(serverBundle);
    return true;
  } catch {
    return false;
  }
}

function waitForLocalServer(timeoutMs = 2500) {
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${LAN_PORT}/api/health`, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => {
        if (Date.now() - started >= timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, 120);
        }
      });
      req.setTimeout(500, () => {
        req.destroy();
      });
    };
    check();
  });
}

async function createMainWindow() {
  const serverStarted = startEmbeddedLanServer();
  const localReady = serverStarted ? await waitForLocalServer() : false;

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 450,
    backgroundColor: '#0a2118',
    title: 'مول الحانوت — Moul Lhanout',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setMenuBarVisibility(false);

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith(`http://127.0.0.1:${LAN_PORT}`)) {
      event.preventDefault();
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });

  if (localReady) {
    win.loadURL(`http://127.0.0.1:${LAN_PORT}`);
  } else {
    win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });

  void createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
