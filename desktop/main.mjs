import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

let mainWindow = null
let splashWindow = null
let phpServer = null
let isQuitting = false

const isPackaged = app.isPackaged

function resolvePaths() {
  const dataDir = path.join(app.getPath('userData'), 'data')
  const storageDir = path.join(dataDir, 'storage')
  const cacheDir = path.join(dataDir, 'cache')
  const backupsDir = path.join(dataDir, 'backups')
  const dbPath = path.join(dataDir, 'database.sqlite')
  const keyPath = path.join(dataDir, 'app.key')
  const logPath = path.join(storageDir, 'logs', 'desktop-boot.log')

  const backendDir = isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.resolve(__dirname, '..', 'backend')

  const devSpaDir = isPackaged
    ? null
    : path.resolve(__dirname, '..', 'frontend', 'dist')

  let phpDir = null
  let phpBin = process.env.PHP_BIN || 'php'
  let phpBaseArgs = []

  if (isPackaged && process.platform === 'win32') {
    phpDir = path.join(process.resourcesPath, 'php-win')
    phpBin = path.join(phpDir, 'php.exe')
    const phpIni = path.join(phpDir, 'php.ini')
    const phpExtDir = path.join(phpDir, 'ext')
    if (fs.existsSync(phpIni)) {
      phpBaseArgs.push('-c', phpIni)
    }
    if (fs.existsSync(phpExtDir)) {
      phpBaseArgs.push('-d', `extension_dir=${phpExtDir}`)
    }
  }

  return {
    dataDir,
    storageDir,
    cacheDir,
    backupsDir,
    dbPath,
    keyPath,
    logPath,
    backendDir,
    devSpaDir,
    phpDir,
    phpBin,
    phpBaseArgs,
  }
}

function appendBootLog(logPath, message) {
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true })
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`)
  } catch {
    // Ignore logging errors during startup failure reporting.
  }
}

function ensureDataLayout(paths) {
  const directories = [
    paths.dataDir,
    paths.cacheDir,
    paths.backupsDir,
    path.join(paths.storageDir, 'app', 'public'),
    path.join(paths.storageDir, 'framework', 'cache', 'data'),
    path.join(paths.storageDir, 'framework', 'sessions'),
    path.join(paths.storageDir, 'framework', 'testing'),
    path.join(paths.storageDir, 'framework', 'views'),
    path.join(paths.storageDir, 'logs'),
  ]

  for (const dir of directories) {
    fs.mkdirSync(dir, { recursive: true })
  }

  if (!fs.existsSync(paths.dbPath)) {
    fs.writeFileSync(paths.dbPath, '')
  }

  let appKey
  if (fs.existsSync(paths.keyPath)) {
    appKey = fs.readFileSync(paths.keyPath, 'utf8').trim()
  }
  if (!appKey || !appKey.startsWith('base64:')) {
    appKey = `base64:${crypto.randomBytes(32).toString('base64')}`
    fs.writeFileSync(paths.keyPath, appKey, { mode: 0o600 })
  }

  createDailyBackupIfNeeded(paths)

  return appKey
}

function createDailyBackupIfNeeded(paths) {
  try {
    const stat = fs.statSync(paths.dbPath)
    if (stat.size === 0) return

    const today = new Date().toISOString().slice(0, 10)
    const target = path.join(paths.backupsDir, `gym-${today}.sqlite`)
    if (!fs.existsSync(target)) {
      fs.copyFileSync(paths.dbPath, target)
    }

    const backups = fs
      .readdirSync(paths.backupsDir)
      .filter((name) => /^gym-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name))
      .sort()
      .reverse()

    for (const stale of backups.slice(14)) {
      fs.rmSync(path.join(paths.backupsDir, stale), { force: true })
    }
  } catch (error) {
    appendBootLog(paths.logPath, `Daily backup warning: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function buildLaravelEnv(paths, appKey, port) {
  const pathSep = process.platform === 'win32' ? ';' : ':'
  const existingPath = process.env.PATH || process.env.Path || ''
  const combinedPath = paths.phpDir ? `${paths.phpDir}${pathSep}${existingPath}` : existingPath

  const env = {
    ...process.env,
    PATH: combinedPath,
    ...(process.platform === 'win32' ? { Path: combinedPath } : {}),
    APP_NAME: 'Moicano Boxing Club',
    APP_ENV: 'production',
    APP_DEBUG: 'false',
    APP_KEY: appKey,
    APP_URL: `http://127.0.0.1:${port}`,
    APP_LOCALE: 'es',
    APP_FALLBACK_LOCALE: 'en',
    APP_TIMEZONE: 'UTC',
    APP_STORAGE: paths.storageDir,
    APP_SERVICES_CACHE: path.join(paths.cacheDir, 'services.php'),
    APP_PACKAGES_CACHE: path.join(paths.cacheDir, 'packages.php'),
    APP_CONFIG_CACHE: path.join(paths.cacheDir, 'config.php'),
    APP_ROUTES_CACHE: path.join(paths.cacheDir, 'routes-v7.php'),
    APP_EVENTS_CACHE: path.join(paths.cacheDir, 'events.php'),
    DB_CONNECTION: 'sqlite',
    DB_DATABASE: paths.dbPath,
    DB_FOREIGN_KEYS: 'true',
    DB_BUSY_TIMEOUT: '5000',
    DB_JOURNAL_MODE: 'WAL',
    DB_SYNCHRONOUS: 'NORMAL',
    SESSION_DRIVER: 'file',
    CACHE_STORE: 'file',
    QUEUE_CONNECTION: 'sync',
    LOG_CHANNEL: 'single',
    LOG_LEVEL: 'warning',
    BCRYPT_ROUNDS: '12',
    DESKTOP_ADMIN_NAME: process.env.DESKTOP_ADMIN_NAME || 'Administrador',
    DESKTOP_ADMIN_EMAIL: process.env.DESKTOP_ADMIN_EMAIL || 'admin@moicano.local',
    DESKTOP_ADMIN_PASSWORD: process.env.DESKTOP_ADMIN_PASSWORD || 'Admin1234!',
  }

  if (paths.devSpaDir) {
    env.DESKTOP_SPA_DIR = paths.devSpaDir
  }

  return env
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function runArtisan(paths, env, artisanArgs) {
  const args = [...paths.phpBaseArgs, path.join(paths.backendDir, 'artisan'), ...artisanArgs]
  try {
    const { stdout, stderr } = await execFileAsync(paths.phpBin, args, {
      cwd: paths.backendDir,
      env,
      windowsHide: true,
      timeout: 60000,
    })
    if (stdout.trim()) appendBootLog(paths.logPath, `artisan ${artisanArgs.join(' ')}: ${stdout.trim()}`)
    if (stderr.trim()) appendBootLog(paths.logPath, `artisan stderr: ${stderr.trim()}`)
  } catch (error) {
    const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
    const code = error?.code ?? 'unknown'
    appendBootLog(
      paths.logPath,
      `artisan ${artisanArgs.join(' ')} failed (code=${code})\nSTDOUT:\n${stdout || '(empty)'}\nSTDERR:\n${stderr || '(empty)'}`,
    )
    const detail = [stderr, stdout].filter(Boolean).join('\n').slice(0, 900)
    throw new Error(
      `Falló artisan ${artisanArgs.join(' ')} (código ${code}).${detail ? `\n\nDetalle:\n${detail}` : ''}`,
    )
  }
}

function startPhpServer(paths, env, port) {
  const args = [
    ...paths.phpBaseArgs,
    '-S',
    `127.0.0.1:${port}`,
    '-t',
    path.join(paths.backendDir, 'public'),
    path.join(paths.backendDir, 'desktop-router.php'),
  ]

  const child = spawn(paths.phpBin, args, {
    cwd: paths.backendDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  child.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8').trim()
    if (text && !text.includes('Accepted') && !text.includes('Closing')) {
      appendBootLog(paths.logPath, `php-server: ${text}`)
    }
  })

  child.on('exit', (code, signal) => {
    appendBootLog(paths.logPath, `php-server exited (code=${code}, signal=${signal})`)
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox(
        'Servidor local detenido',
        `El servicio local se detuvo inesperadamente (código ${code ?? signal}). Reinicia la aplicación.\n\nRegistro: ${paths.logPath}`,
      )
      app.quit()
    }
  })

  return child
}

function waitForHealth(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(`http://127.0.0.1:${port}/api/health`, (response) => {
        response.resume()
        if (response.statusCode === 200) {
          resolve()
        } else if (Date.now() < deadline) {
          setTimeout(attempt, 200)
        } else {
          reject(new Error(`Health check devolvió estado ${response.statusCode}`))
        }
      })

      request.on('error', () => {
        if (Date.now() < deadline) {
          setTimeout(attempt, 200)
        } else {
          reject(new Error('El servidor PHP local no respondió a tiempo en /api/health.'))
        }
      })

      request.setTimeout(1500, () => {
        request.destroy()
      })
    }

    attempt()
  })
}

function stopPhpServer() {
  if (!phpServer || phpServer.killed) return
  const pid = phpServer.pid
  phpServer = null

  if (!pid) return

  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true })
  } else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // Process already exited.
    }
  }
}

async function createLiveSqliteBackup(paths, destinationPath) {
  if (fs.existsSync(destinationPath)) {
    fs.rmSync(destinationPath, { force: true })
  }

  const phpCode =
    '$pdo = new PDO("sqlite:" . $argv[1]); $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION); $pdo->exec("VACUUM INTO " . $pdo->quote($argv[2]));'
  const args = [...paths.phpBaseArgs, '-r', phpCode, paths.dbPath, destinationPath]
  const pathSep = process.platform === 'win32' ? ';' : ':'
  const existingPath = process.env.PATH || process.env.Path || ''
  const combinedPath = paths.phpDir ? `${paths.phpDir}${pathSep}${existingPath}` : existingPath

  await execFileAsync(paths.phpBin, args, {
    env: {
      ...process.env,
      PATH: combinedPath,
      ...(process.platform === 'win32' ? { Path: combinedPath } : {}),
    },
    windowsHide: true,
    timeout: 30000,
  })
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 260,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#111111',
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  void splashWindow.loadFile(path.join(__dirname, 'splash.html'))
}

function buildAppMenu(paths) {
  const template = [
    {
      label: 'Archivo',
      submenu: [
        {
          label: 'Respaldar base de datos ahora...',
          accelerator: 'CmdOrCtrl+B',
          click: async () => {
            if (!mainWindow) return
            const today = new Date().toISOString().slice(0, 10)
            const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
              title: 'Guardar respaldo de base de datos',
              defaultPath: path.join(app.getPath('documents'), `moicano-respaldo-${today}.sqlite`),
              filters: [{ name: 'Base de datos SQLite', extensions: ['sqlite', 'db'] }],
            })
            if (canceled || !filePath) return
            try {
              await createLiveSqliteBackup(paths, filePath)
              await dialog.showMessageBox(mainWindow, {
                type: 'info',
                title: 'Respaldo completado',
                message: 'La base de datos se respaldó correctamente.',
                detail: filePath,
              })
            } catch (error) {
              dialog.showErrorBox(
                'Error al respaldar',
                `No se pudo crear el respaldo: ${error instanceof Error ? error.message : String(error)}`,
              )
            }
          },
        },
        {
          label: 'Abrir carpeta de datos y respaldos',
          click: () => {
            void shell.openPath(paths.dataDir)
          },
        },
        { type: 'separator' },
        {
          label: 'Imprimir pantalla actual',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            mainWindow?.webContents.print({ silent: false, printBackground: true })
          },
        },
        { type: 'separator' },
        {
          label: 'Salir',
          role: 'quit',
        },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { label: 'Deshacer', role: 'undo' },
        { label: 'Rehacer', role: 'redo' },
        { type: 'separator' },
        { label: 'Cortar', role: 'cut' },
        { label: 'Copiar', role: 'copy' },
        { label: 'Pegar', role: 'paste' },
        { label: 'Seleccionar todo', role: 'selectAll' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Recargar', role: 'reload' },
        { label: 'Zoom normal', role: 'resetZoom' },
        { label: 'Acercar', role: 'zoomIn' },
        { label: 'Alejar', role: 'zoomOut' },
        { type: 'separator' },
        { label: 'Pantalla completa', role: 'togglefullscreen' },
        ...(!isPackaged ? [{ type: 'separator' }, { label: 'Herramientas de desarrollo', role: 'toggleDevTools' }] : []),
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function boot() {
  const paths = resolvePaths()
  createSplashWindow()

  try {
    const appKey = ensureDataLayout(paths)
    const port = await getFreePort()
    const env = buildLaravelEnv(paths, appKey, port)

    appendBootLog(paths.logPath, `Starting Moicano Boxing Club desktop (port=${port}, packaged=${isPackaged})`)

    await runArtisan(paths, env, ['migrate', '--force'])
    await runArtisan(paths, env, ['desktop:ensure-admin'])

    phpServer = startPhpServer(paths, env, port)
    await waitForHealth(port)

    buildAppMenu(paths)

    const iconPath = isPackaged
      ? undefined
      : path.resolve(__dirname, '..', 'frontend', 'public', 'images', 'moicano-login-logo.png')

    mainWindow = new BrowserWindow({
      width: 1360,
      height: 860,
      minWidth: 1024,
      minHeight: 680,
      title: 'Moicano Boxing Club',
      backgroundColor: '#f7f8fa',
      show: false,
      ...(iconPath && fs.existsSync(iconPath) ? { icon: iconPath } : {}),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
      },
    })

    mainWindow.once('ready-to-show', () => {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close()
        splashWindow = null
      }
      mainWindow?.show()
    })

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://127.0.0.1:')) {
        return { action: 'allow' }
      }
      void shell.openExternal(url)
      return { action: 'deny' }
    })

    mainWindow.on('closed', () => {
      mainWindow = null
    })

    await mainWindow.loadURL(`http://127.0.0.1:${port}/`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendBootLog(paths.logPath, `Fatal startup error: ${message}`)
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close()
      splashWindow = null
    }
    stopPhpServer()
    dialog.showErrorBox(
      'No se pudo iniciar Moicano Boxing Club',
      `${message}\n\nRevisa el archivo de registro en:\n${paths.logPath}`,
    )
    app.quit()
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    void boot()
  })

  app.on('before-quit', () => {
    isQuitting = true
    stopPhpServer()
  })

  app.on('will-quit', () => {
    isQuitting = true
    stopPhpServer()
  })

  app.on('window-all-closed', () => {
    isQuitting = true
    stopPhpServer()
    app.quit()
  })
}
