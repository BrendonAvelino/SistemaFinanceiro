'use strict';
const { app, BrowserWindow, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');

let serverProcess = null;
let mainWindow = null;
let stopping = false;
const appDir = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const serverFile = path.join(appDir, 'server.js');
const appUrl = 'http://127.0.0.1:3000';

function waitForServer(timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      const req = http.get(appUrl, res => { res.resume(); resolve(); });
      req.setTimeout(1000, () => req.destroy());
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) return reject(new Error('O servidor não iniciou a tempo. Confira se o Node.js 22.13 ou superior está instalado e se a porta 3000 está livre.'));
        setTimeout(check, 300);
      });
    };
    check();
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const node = process.env.FINANCE_NODE || 'node';
    serverProcess = spawn(node, [serverFile], {
      cwd: appDir,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '3000' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let logs = '';
    serverProcess.stdout.on('data', d => { logs += d.toString(); });
    serverProcess.stderr.on('data', d => { logs += d.toString(); });
    serverProcess.once('error', err => reject(new Error(`Não foi possível iniciar o servidor Node.js: ${err.message}`)));
    serverProcess.once('exit', code => {
      if (!stopping && !mainWindow) reject(new Error(`O servidor encerrou durante a inicialização (código ${code}). ${logs}`));
    });
    waitForServer().then(resolve).catch(err => reject(new Error(`${err.message}\n${logs}`)));
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 900,
    minHeight: 650,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f4f7fb',
    title: 'Meu Controle Financeiro',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.loadURL(appUrl);
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  try {
    await startServer();
    createWindow();
  } catch (err) {
    dialog.showErrorBox('Meu Controle Financeiro — não foi possível iniciar', err.message);
    app.quit();
  }
});

app.on('before-quit', () => {
  stopping = true;
  if (serverProcess && !serverProcess.killed) {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(serverProcess.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    else serverProcess.kill('SIGTERM');
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0 && serverProcess) createWindow(); });
