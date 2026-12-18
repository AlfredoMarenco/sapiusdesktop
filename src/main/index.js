const { app, BrowserWindow, ipcMain, session, globalShortcut, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const axios = require('axios');
const { autoUpdater } = require('electron-updater');

function loadEnv() {
    const envPath = path.join(__dirname, '../../.env');
    if (fs.existsSync(envPath)) {
        const envContent = fs.readFileSync(envPath, 'utf8');
        envContent.split('\n').forEach(line => {
            const [key, value] = line.split('=');
            if (key && value) {
                process.env[key.trim()] = value.trim();
            }
        });
    }
}
loadEnv();

let mainWindow;
let userMac = '';
let apiToken = '';
let userRole = '';
let appIcon = null;
let isQuitting = false;
const isStoreBuild = Boolean(process.windowsStore || process.mas);

function registerStrikeFromMain(action, details) {
    if (!apiToken) return;

    axios.post(`${API_URL}/register-strike`, {
        action: action,
        details: details
    }, {
        headers: {
            'Authorization': `Bearer ${apiToken}`,
            'X-Sapius-MAC': userMac
        }
    })
    .then(response => {
        log(`Strike registrado en el servidor: ${action} - Status: ${response.data.status}`);
        if (response.data.status === 'blocked') {
            log('Cuenta bloqueada. Redirigiendo a locked.html');
            if (mainWindow) {
                const isDev = !app.isPackaged;
                if (isDev) {
                    mainWindow.loadURL('http://localhost:5173?view=locked');
                } else {
                    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'), { query: { view: 'locked' } });
                }
            }
        } else {
            if (mainWindow) {
                mainWindow.webContents.send('show-warning-strike', {
                    action: action,
                    strikes: response.data.strikes,
                    max_strikes: response.data.max_strikes
                });
            }
        }
    })
    .catch(err => {
        log(`Error al registrar strike en el servidor: ${err.message}`, 'ERROR');
    });
}

const PRODUCTION_URL = 'https://sapius.com.mx';

let config = { env: 'prod' };
try {
    const configPath = path.join(__dirname, '../../config.json');
    if (fs.existsSync(configPath)) {
        config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
} catch (e) {
    console.error('Error loading config.json:', e);
}

function getEffectiveBaseUrl() {
    try {
        const configPath = path.join(app.getPath('userData'), 'server_config.json');
        if (fs.existsSync(configPath)) {
            fs.unlinkSync(configPath);
        }
    } catch (e) {}

    return PRODUCTION_URL;
}

let BASE_URL = getEffectiveBaseUrl();
let API_URL = `${BASE_URL}/api`;

// Configuración de electron-updater
autoUpdater.autoDownload = true;
autoUpdater.forceDevUpdateConfig = true;
autoUpdater.logger = {
    info: (msg) => log(`[UPDATER] ${msg}`, 'INFO'),
    warn: (msg) => log(`[UPDATER] ${msg}`, 'WARN'),
    error: (msg) => log(`[UPDATER] ${msg}`, 'ERROR')
};

function setupAutoUpdater() {
    try {
        // Por defecto, buscar actualizaciones oficiales en el servidor de producción
        autoUpdater.setFeedURL({
            provider: 'generic',
            url: 'https://sapius.com.mx/updates/detector'
        });
        log('Configurando actualizador predeterminado con URL: https://sapius.com.mx/updates/detector');
    } catch (e) {
        log(`Error al configurar feed de actualización: ${e.message}`, 'ERROR');
    }

    autoUpdater.on('checking-for-update', () => {
        log('Buscando actualizaciones...');
    });

    autoUpdater.on('update-available', (info) => {
        log(`Actualización disponible: Versión ${info.version}`);
        if (mainWindow) {
            mainWindow.webContents.send('updater:update-available', info);
        }
    });

    autoUpdater.on('update-not-available', (info) => {
        log('No hay actualizaciones disponibles.');
        if (mainWindow) {
            mainWindow.webContents.send('updater:update-not-available', info);
        }
    });

    autoUpdater.on('error', (err) => {
        log(`Error del actualizador: ${err.message || err}`, 'ERROR');
        if (mainWindow) {
            mainWindow.webContents.send('updater:error', err.message || err);
        }
    });

    autoUpdater.on('download-progress', (progressObj) => {
        log(`Descargando actualización: ${progressObj.percent.toFixed(2)}%`);
        if (mainWindow) {
            mainWindow.webContents.send('updater:download-progress', progressObj.percent);
        }
    });

    autoUpdater.on('update-downloaded', (info) => {
        log('Actualización descargada. Lista para instalar.');
        if (mainWindow) {
            mainWindow.webContents.send('updater:update-downloaded', info);
        }
    });
}

if (!app.isPackaged) {
    app.commandLine.appendSwitch('ignore-certificate-errors');
}

const logPath = path.join(app.getPath('userData'), 'sapius-detector.log');
function log(msg, type = 'INFO') {
    const timestamp = new Date().toISOString();
    const formattedMsg = `[${timestamp}] [${type}] ${msg}\n`;
    console.log(formattedMsg.trim());
    try {
        fs.appendFileSync(logPath, formattedMsg);
    } catch (e) {}
}

function startBridgeServer() {
    const bridgeServer = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

        if (req.url === '/mac' && req.method === 'GET') {
            const interfaces = require('os').networkInterfaces();
            let mac = 'UNKNOWN';
            for (const name of Object.keys(interfaces)) {
                for (const iface of interfaces[name]) {
                    if (!iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00') {
                        mac = iface.mac; break;
                    }
                }
                if (mac !== 'UNKNOWN') break;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ mac }));
        } else {
            res.writeHead(404); res.end();
        }
    });
    bridgeServer.on('error', (err) => {
        log(`Bridge server error (puerto 3005): ${err.message}`, 'WARN');
    });
    bridgeServer.listen(3005, '127.0.0.1');
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        backgroundColor: '#0f172a',
        icon: path.join(__dirname, '../../icono-sapius.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webviewTag: true
        }
    });

    // Quitar menú superior (File, Edit, Help, etc.)
    mainWindow.removeMenu();

    // Activar protección de contenido a nivel de OS en producción (evita capturas/grabaciones)
    mainWindow.setContentProtection(app.isPackaged);

    const isDev = !app.isPackaged;
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
    } else {
        mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    }

    // Interceptar atajos de teclado del estudiante sin bloquear escritura normal ni Shift/AltGr
    mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;

        if (apiToken && userRole && userRole !== 'alumno') {
            return;
        }

        const isMac = process.platform === 'darwin';
        const isAltGr = !isMac && Boolean(input.control) && Boolean(input.alt);
        if (isAltGr) {
            return;
        }

        const hasCtrlOrMeta = Boolean(input.control || input.meta);
        const key = (input.key || '').toLowerCase();
        const code = (input.code || '').toLowerCase();

        // 1. PrintScreen
        if (key === 'printscreen' || code === 'printscreen') {
            event.preventDefault();
            registerStrikeFromMain('PrintScreen', 'PrintScreen key pressed');
            return;
        }

        // 2. Mac Screenshots: Cmd+Shift+3, 4, 5
        if (isMac && input.meta && input.shift && ['3', '4', '5'].includes(key)) {
            event.preventDefault();
            registerStrikeFromMain('Mac Screenshot', `Mac screenshot shortcut (Cmd+Shift+${key})`);
            return;
        }

        // 3. DevTools F12
        if (key === 'f12' || code === 'f12') {
            event.preventDefault();
            registerStrikeFromMain('F12', 'F12 key pressed');
            return;
        }

        // 4. DevTools Ctrl/Cmd+Shift+I / J / C
        if (!input.alt && hasCtrlOrMeta && input.shift && ['i', 'j', 'c'].includes(key)) {
            event.preventDefault();
            registerStrikeFromMain('DevTools', `DevTools shortcut (Ctrl/Cmd+Shift+${key.toUpperCase()})`);
            return;
        }

        // 5. Ctrl/Cmd + P (Print), S (Save), U (View Source)
        if (!input.alt && hasCtrlOrMeta && ['p', 's', 'u'].includes(key)) {
            event.preventDefault();
            let actionName = 'Shortcut';
            if (key === 'p') actionName = 'Shortcut Ctrl+P';
            if (key === 's') actionName = 'Save';
            if (key === 'u') actionName = 'View Source';
            registerStrikeFromMain(actionName, `Shortcut Ctrl/Cmd+${key.toUpperCase()}`);
            return;
        }
    });

    // Bloquear Clic Derecho fuera de campos editables (input/textarea/contenteditable) y registrar strike
    mainWindow.webContents.on('context-menu', (event, params) => {
        if (params && params.isEditable) {
            return;
        }
        if (apiToken && userRole && userRole !== 'alumno') {
            return;
        }
        event.preventDefault();
        if (apiToken) {
            registerStrikeFromMain('Right Click', 'Right click context menu attempt');
        }
    });
    
    mainWindow.on('close', (event) => {
        if (!isQuitting) {
            event.preventDefault();
            mainWindow.hide();
        }
    });

    // Capturar logs de la consola de la página web para depuración
    mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
        const levels = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
        const lvl = levels[level] || 'INFO';
        log(`[PAGE CONSOLE] (${path.basename(sourceId)}:${line}) ${message}`, lvl);
    });

    // Inyectar el encabezado X-Sapius-MAC en todas las peticiones a la plataforma de forma dinámica
    session.defaultSession.webRequest.onBeforeSendHeaders(
        { urls: ['*://*/*'] },
        (details, callback) => {
            const url = details.url;
            const isSapius = url.startsWith(BASE_URL) || 
                             url.includes('sapius.com.mx') || 
                             url.startsWith('http://localhost') || 
                             url.startsWith('http://127.0.0.1');

            if (isSapius) {
                if (userMac) {
                    details.requestHeaders['X-Sapius-MAC'] = userMac;
                }
                if (apiToken) {
                    details.requestHeaders['Authorization'] = `Bearer ${apiToken}`;
                }
            }
            callback({ requestHeaders: details.requestHeaders });
        }
    );

    // Habilitar CORS dinámicamente para peticiones a dominios de Sapius (evita bloqueos de origen cruzado)
    session.defaultSession.webRequest.onHeadersReceived(
        { urls: ['*://*/*'] },
        (details, callback) => {
            const responseHeaders = { ...(details.responseHeaders || {}) };
            const url = details.url;
            const isSapius = url.startsWith(BASE_URL) ||
                             url.includes('sapius.com.mx') ||
                             url.startsWith('http://localhost') ||
                             url.startsWith('http://127.0.0.1');

            if (isSapius) {
                Object.keys(responseHeaders).forEach((header) => {
                    if (header.toLowerCase().startsWith('access-control-')) {
                        delete responseHeaders[header];
                    }
                });
                responseHeaders['Access-Control-Allow-Origin'] = ['*'];
                responseHeaders['Access-Control-Allow-Headers'] = ['*'];
                responseHeaders['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS, PUT, DELETE'];
            }
            callback({ responseHeaders });
        }
    );
}

app.whenReady().then(() => {
    createWindow();
    startBridgeServer();
    if (!isStoreBuild) {
        setupAutoUpdater();

        // Buscar actualizaciones al iniciar (solo en canal web NSIS; Microsoft/Mac Store actualizan de forma nativa)
        setTimeout(() => {
            autoUpdater.checkForUpdates().catch(err => {
                log(`Fallo inicial al buscar actualizaciones: ${err.message}`, 'ERROR');
            });
        }, 3000);
    } else {
        log('Ejecutando en entorno Store: autoUpdater desactivado.');
    }
    
    if (!app.isPackaged) {
        globalShortcut.register('F12', () => {
            const win = BrowserWindow.getFocusedWindow();
            if (win) {
                win.webContents.toggleDevTools();
            }
        });
    }

    // Atajos globales y monitoreo de portapapeles desactivados por solicitud de desactivación de antiplagio

    const iconPath = path.join(__dirname, '../../icono-sapius.png');
    const icon = nativeImage.createFromPath(iconPath);
    appIcon = new Tray(icon.resize({ width: 16, height: 16 }));
    
    const contextMenu = Menu.buildFromTemplate([
        { label: 'Abrir Sapius', click: () => mainWindow.show() },
        { type: 'separator' },
        { label: 'Salir', click: () => { isQuitting = true; app.quit(); } }
    ]);
    appIcon.setToolTip('Sapius | Plataforma Activa');
    appIcon.setContextMenu(contextMenu);
    appIcon.on('click', () => mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show());
});

// IPC Handlers
ipcMain.handle('auth:login', async (event, credentials) => {
    try {
        const response = await axios.post(`${API_URL}/login`, credentials, { timeout: 10000 });
        apiToken = response.data.api_token;
        
        // El rol viene como un array de roles de Caffeinated Shinobi (ej: [{"name":"Alumno","slug":"alumno"}])
        const roles = response.data.user.rol;
        log(`Roles recibidos de la API: ${JSON.stringify(roles)}`);
        
        if (Array.isArray(roles)) {
            const hasAlumno = roles.some(r => r.slug === 'alumno' || (r.name && r.name.toLowerCase() === 'alumno'));
            userRole = hasAlumno ? 'alumno' : 'admin';
        } else if (typeof roles === 'string') {
            userRole = roles.toLowerCase();
        } else {
            userRole = 'alumno'; // Fallback por seguridad
        }
        
        log(`Rol procesado y asignado: ${userRole}`);
        return { success: true, data: response.data };
    } catch (error) {
        log(`Error al iniciar sesión: ${error.message}`, 'ERROR');
        return { success: false, message: error.response?.data?.message || 'Error de conexión.' };
    }
});

ipcMain.handle('auth:validate-mac', async (event, input) => {
    const payload = typeof input === 'string'
        ? { mac_address: input }
        : (input && typeof input === 'object' ? input : {});
    const mac = String(payload.mac_address || '');
    userMac = mac;
    try {
        const response = await axios.post(`${API_URL}/validate-mac`, 
            {
                mac_address: mac,
                platform: payload.platform || 'windows',
                device_name: payload.device_name || os.hostname(),
                app_version: payload.app_version || app.getVersion(),
            },
            { headers: { 'Authorization': `Bearer ${apiToken}` }, timeout: 10000 }
        );
        return response.data;
    } catch (error) {
        const data = error.response?.data || {};
        return { 
            success: false, 
            message: data.message || 'Error de validación.',
            is_blocked: Boolean(data.is_blocked),
            pending_request: Boolean(data.pending_request),
            license_required: Boolean(data.license_required),
            limit_reached: Boolean(data.limit_reached),
            used_slots: data.used_slots,
            allowed_slots: data.allowed_slots,
            max_slots: data.max_slots
        };
    }
});

ipcMain.on('open-dashboard', () => {
    const isDev = !app.isPackaged;
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
    } else {
        mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    }
});

ipcMain.on('auth:logout', () => {
    apiToken = '';
    userMac = '';
    userRole = '';
    
    const isDev = !app.isPackaged;
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
    } else {
        mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
    }
});

ipcMain.handle('auth:clear-session', () => {
    apiToken = '';
    userMac = '';
    userRole = '';
    return { success: true };
});

ipcMain.handle('api:get', async (event, endpoint) => {
    try {
        const response = await axios.get(`${API_URL}${endpoint}`, {
            headers: { 'Authorization': `Bearer ${apiToken}`, 'X-Sapius-MAC': userMac }
        });
        const dataVal = response.data && Object.prototype.hasOwnProperty.call(response.data, 'data') ? response.data.data : response.data;
        const isBlocked = Boolean(response.data && (response.data.is_blocked || response.data.blocked));
        return { success: true, data: dataVal, ...(isBlocked ? { is_blocked: true } : {}) };
    } catch (error) {
        if (error.response?.status === 401 && apiToken) {
            return {
                success: false,
                session_displaced: true,
                status: 401,
                message: 'Tu sesión fue cerrada porque se inició sesión en otro dispositivo autorizado.'
            };
        }
        return { 
            success: false, 
            message: error.response?.data?.message || 'Error api.',
            is_blocked: error.response?.data?.is_blocked || false,
            status: error.response?.status
        };
    }
});

ipcMain.handle('api:post', async (event, { endpoint, payload, isMultipart = false }) => {
    try {
        let headers = {
            'Authorization': `Bearer ${apiToken}`,
            'X-Sapius-MAC': userMac
        };

        let data = payload;

        const response = await axios.post(`${API_URL}${endpoint}`, data, { headers });
        const isBlocked = Boolean(response.data && (response.data.is_blocked || response.data.blocked));
        return { success: true, data: response.data.data || response.data, ...(isBlocked ? { is_blocked: true } : {}) };
    } catch (error) {
        if (error.response?.status === 401 && apiToken) {
            return {
                success: false,
                session_displaced: true,
                status: 401,
                message: 'Tu sesión fue cerrada porque se inició sesión en otro dispositivo autorizado.'
            };
        }
        return { 
            success: false, 
            message: error.response?.data?.message || 'Error api.',
            is_blocked: error.response?.data?.is_blocked || false,
            status: error.response?.status
        };
    }
});

ipcMain.handle('get-env-urls', () => ({
    dev: PRODUCTION_URL,
    prod: PRODUCTION_URL,
    local: PRODUCTION_URL
}));

ipcMain.handle('set-server-url', () => {
    BASE_URL = PRODUCTION_URL;
    API_URL = `${PRODUCTION_URL}/api`;
    return { success: true, baseUrl: BASE_URL };
});

ipcMain.handle('get-base-url', () => BASE_URL);

ipcMain.on('log-message', (event, { msg, type }) => log(`[RENDERER] ${msg}`, type));

// Updater IPC Listeners
ipcMain.on('updater:check-for-updates', (event) => {
    if (isStoreBuild) {
        if (event && event.sender) {
            event.sender.send('updater:update-not-available', {});
        }
        return;
    }
    autoUpdater.checkForUpdates().catch(err => {
        log(`Fallo al solicitar buscar actualizaciones: ${err.message}`, 'ERROR');
    });
});

ipcMain.on('updater:quit-and-install', () => {
    if (isStoreBuild) return;
    log('Instalando actualización y reiniciando...');
    isQuitting = true;
    autoUpdater.quitAndInstall();
});

ipcMain.handle('get-app-version', () => app.getVersion());
