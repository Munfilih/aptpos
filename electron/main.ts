import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, screen, session, shell, type IpcMainInvokeEvent } from 'electron';
import electronUpdater from 'electron-updater';
import { createHash, randomBytes } from 'node:crypto';
import type dgram from 'node:dgram';
import { mkdir, readFile, stat, unlink, writeFile } from 'fs/promises';
import path from 'path';
import http from 'http';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'node:module';
import type { Server } from 'http';
import type { UpdateStatus } from './updateStatus.js';
import {
  buildClientRecoveryHtml,
  configureWindowsFirewall,
  DEFAULT_SERVER_PORT,
  defaultTerminalConfig,
  discoverLanServers,
  readTerminalConfig,
  sanitizeTerminalConfig,
  startLanDiscoveryResponder,
  testServerConnection,
  writeTerminalConfig,
  type TerminalConfig,
} from './networkHelper.js';
import {
  readOrCreateLocalSystemIdentity,
  saveLocalSystemCode,
} from './installationIdentity.js';

// pdf-to-printer is CommonJS — load via createRequire to stay compatible with ESM Electron main
const _require = createRequire(import.meta.url);
const { print: pdfPrint } = _require('pdf-to-printer') as {
  print: (
    pdf: string,
    options?: {
      printer?: string;
      orientation?: 'portrait' | 'landscape';
      scale?: string;
      monochrome?: boolean;
      silent?: boolean;
      printDialog?: boolean;
      copies?: number;
      sumatraPdfPath?: string;
    }
  ) => Promise<void>;
};

const { autoUpdater } = electronUpdater;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PRODUCTION_PORT = 43187;
const LEGACY_APP_NAME = 'Counterline POS';
type AppScreenMode = 'pos' | 'rpos' | 'erp' | 'flyerp';

function parseAppScreenMode(value: string | undefined): AppScreenMode | null {
  switch (value?.toLowerCase()) {
    case 'pos':
    case 'aptpos':
      return 'pos';
    case 'rpos':
    case 'aptrpos':
      return 'rpos';
    case 'erp':
    case 'apterp':
      return 'erp';
    case 'flyerp':
    case 'aptflyerp':
      return 'flyerp';
    default:
      return null;
  }
}

function isAppScreenMode(value: unknown): value is AppScreenMode {
  return value === 'pos' || value === 'rpos' || value === 'erp' || value === 'flyerp';
}

function getAppScreenMode(args: readonly string[]): AppScreenMode {
  const screenArgument = args.find((argument) => argument.startsWith('--screen='));
  return parseAppScreenMode(screenArgument?.slice('--screen='.length)) || 'pos';
}

function getAppProductName(mode: AppScreenMode): string {
  return mode === 'rpos'
    ? 'aptRPOS'
    : mode === 'erp'
      ? 'aptERP'
      : mode === 'flyerp'
        ? 'aptFlyERP'
        : 'aptPOS';
}

function getScreenModePreferencesPath(): string {
  return path.join(app.getPath('userData'), 'screen-mode.json');
}

async function readDefaultScreenMode(): Promise<AppScreenMode | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(getScreenModePreferencesPath(), 'utf8'));
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('defaultScreenMode' in parsed) ||
      !isAppScreenMode(parsed.defaultScreenMode)
    ) {
      throw new Error('Saved default screen mode is invalid.');
    }
    return parsed.defaultScreenMode;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function writeDefaultScreenMode(mode: AppScreenMode): Promise<void> {
  const preferencesPath = getScreenModePreferencesPath();
  await mkdir(path.dirname(preferencesPath), { recursive: true });
  await writeFile(preferencesPath, JSON.stringify({ defaultScreenMode: mode }, null, 2), 'utf8');
}

function getCustomerDisplayPreferencesPath(): string {
  return path.join(app.getPath('userData'), 'customer-display.json');
}

function getProductImagePickerPreferencesPath(): string {
  return path.join(app.getPath('userData'), 'product-image-picker.json');
}

async function readLastProductImageDirectory(): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(getProductImagePickerPreferencesPath(), 'utf8')
    );
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('lastDirectory' in parsed) ||
      typeof parsed.lastDirectory !== 'string' ||
      !path.isAbsolute(parsed.lastDirectory)
    ) {
      console.error('Saved product image picker directory is invalid.');
      return null;
    }

    const directoryStats = await stat(parsed.lastDirectory);
    return directoryStats.isDirectory() ? parsed.lastDirectory : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    console.error('Could not read the saved product image picker directory.', error);
    return null;
  }
}

async function rememberProductImageDirectory(directory: string): Promise<void> {
  const preferencesPath = getProductImagePickerPreferencesPath();
  try {
    await mkdir(path.dirname(preferencesPath), { recursive: true });
    await writeFile(preferencesPath, JSON.stringify({ lastDirectory: directory }, null, 2), 'utf8');
  } catch (error) {
    console.error('Could not save the product image picker directory.', error);
  }
}

async function readCustomerDisplayEnabled(): Promise<boolean> {
  try {
    const parsed: unknown = JSON.parse(await readFile(getCustomerDisplayPreferencesPath(), 'utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'enabled' in parsed &&
      typeof parsed.enabled === 'boolean'
    ) {
      return parsed.enabled;
    }
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    console.error('Could not read customer display preferences; defaulting to disabled.', error);
    return false;
  }
}

async function writeCustomerDisplayEnabled(enabled: boolean): Promise<void> {
  const preferencesPath = getCustomerDisplayPreferencesPath();
  await mkdir(path.dirname(preferencesPath), { recursive: true });
  await writeFile(preferencesPath, JSON.stringify({ enabled }, null, 2), 'utf8');
}

function getAppIconPath(mode: AppScreenMode): string {
  const iconFile = mode === 'rpos'
    ? 'aptrpos.ico'
    : mode === 'erp' || mode === 'flyerp'
      ? 'apterp.ico'
      : 'aptpos.ico';
  return app.isPackaged
    ? path.join(process.resourcesPath, iconFile)
    : path.resolve(__dirname, '..', 'build-resources', iconFile);
}

const isDev = !app.isPackaged && !!process.env.ELECTRON_START_URL;
let currentScreenMode = getAppScreenMode(process.argv);

app.setName(LEGACY_APP_NAME);
app.setAppUserModelId('com.counterline.pos');

let mainWindow: BrowserWindow | null = null;
let backendServer: Server | null = null;
let discoverySocket: dgram.Socket | null = null;
let activeTerminalConfig: TerminalConfig = defaultTerminalConfig();
let localSystemCode = '';
let localInstallationId = '';
let isRecoveryScreenActive = false;
let trustedOrigin = '';
let customerDisplayEnabled = false;
let customerDisplayWindow: BrowserWindow | null = null;
let customerDisplayDisplayId: number | null = null;
let sharedPrintWindow: BrowserWindow | null = null;
let printWindowQueue: Promise<unknown> = Promise.resolve();

function getOrCreateSharedPrintWindow(): BrowserWindow {
  if (sharedPrintWindow && !sharedPrintWindow.isDestroyed()) {
    return sharedPrintWindow;
  }
  const win = new BrowserWindow({
    show: false,
    width: 820,
    height: 1200,
    backgroundColor: '#ffffff',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: true,
    },
  });
  win.on('closed', () => {
    if (sharedPrintWindow === win) {
      sharedPrintWindow = null;
    }
  });
  sharedPrintWindow = win;
  return win;
}

function runWithSharedPrintWindow<T>(task: (win: BrowserWindow) => Promise<T>): Promise<T> {
  const next = printWindowQueue.then(async () => {
    const win = getOrCreateSharedPrintWindow();
    return task(win);
  });
  printWindowQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}
let updateStatus: UpdateStatus = { state: 'idle' };
let currentReleaseNotes: string | undefined;
let closeApproved = false;
let closeRequestPending = false;
let closeHandlingPending = false;
let scheduledBackupTimer: ReturnType<typeof setInterval> | null = null;
let scheduledBackupCheckPending = false;
let lastScheduledBackupAttemptDate = '';
let backupInProgress: Promise<BackupResult> | null = null;

interface BackupPreferences {
  directory?: string;
  mode?: 'on-close' | 'manual' | 'scheduled';
  scheduledTime?: string;
  lastScheduledBackupDate?: string;
  googleDriveClientId?: string;
  encryptedGoogleDriveRefreshToken?: string;
}

type BackupMode = NonNullable<BackupPreferences['mode']>;
type BackupResult = { filePath: string; googleDriveUploaded: boolean };

const DEFAULT_BACKUP_MODE: BackupMode = 'on-close';
const DEFAULT_SCHEDULED_BACKUP_TIME = '02:00';

function cleanReleaseNotes(notes: string): string | undefined {
  const cleaned = notes
    .replace(/<p>\s*<strong>\s*Full Changelog\s*<\/strong>\s*:[\s\S]*?<\/p>/gi, '')
    .replace(/^\s*(?:\*\*)?Full Changelog(?:\*\*)?\s*:\s*.*$/gim, '')
    .trim();
  return cleaned || undefined;
}

function normalizeReleaseNotes(releaseNotes: unknown): string | undefined {
  if (typeof releaseNotes === 'string') return cleanReleaseNotes(releaseNotes);
  if (!Array.isArray(releaseNotes)) return undefined;

  const notes = releaseNotes.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const note = 'note' in entry && typeof entry.note === 'string'
      ? cleanReleaseNotes(entry.note)
      : undefined;
    const version = 'version' in entry && typeof entry.version === 'string' ? entry.version.trim() : '';
    return note ? [`${version ? `v${version}\n` : ''}${note}`] : [];
  });
  return notes.length ? notes.join('\n\n') : undefined;
}

function publishUpdateStatus(status: UpdateStatus): void {
  updateStatus = status;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pos:updates:status', status);
  }
}

async function downloadAvailableUpdate(): Promise<UpdateStatus> {
  if (updateStatus.state !== 'available') {
    throw new Error('No update is currently available to download.');
  }

  const { version, releaseNotes } = updateStatus;
  publishUpdateStatus({
    state: 'downloading',
    version,
    percent: 0,
    ...(releaseNotes ? { releaseNotes } : {}),
  });
  await autoUpdater.downloadUpdate();
  return updateStatus;
}

async function confirmUpdateDownload(version: string): Promise<void> {
  const parent = mainWindow;
  if (!parent || parent.isDestroyed()) return;

  const { response } = await dialog.showMessageBox(parent, {
    type: 'info',
    title: 'Update available',
    message: `aptPOS ${version} is available.`,
    detail: 'Would you like to download this update now?',
    buttons: ['Download', 'Later'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });

  if (response === 0 && updateStatus.state === 'available' && updateStatus.version === version) {
    await downloadAvailableUpdate();
  }
}

function initializeAutoUpdater(): void {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    currentReleaseNotes = undefined;
    publishUpdateStatus({ state: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    currentReleaseNotes = normalizeReleaseNotes(info.releaseNotes);
    publishUpdateStatus({
      state: 'available',
      version: info.version,
      ...(currentReleaseNotes ? { releaseNotes: currentReleaseNotes } : {}),
    });
    void confirmUpdateDownload(info.version).catch((error: unknown) => {
      console.error('Failed to confirm update download:', error);
      const message = error instanceof Error ? error.message : 'The update download could not be started.';
      publishUpdateStatus({ state: 'error', message });
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    currentReleaseNotes = undefined;
    publishUpdateStatus({ state: 'up-to-date', version: info.version });
  });
  autoUpdater.on('download-progress', (progress) => {
    publishUpdateStatus({
      state: 'downloading',
      version: updateStatus.state === 'available' || updateStatus.state === 'downloading'
        ? updateStatus.version
        : app.getVersion(),
      percent: Number.isFinite(progress.percent)
        ? Math.max(0, Math.min(100, progress.percent))
        : 0,
      ...(currentReleaseNotes ? { releaseNotes: currentReleaseNotes } : {}),
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    currentReleaseNotes = normalizeReleaseNotes(info.releaseNotes) ?? currentReleaseNotes;
    publishUpdateStatus({
      state: 'downloaded',
      version: info.version,
      ...(currentReleaseNotes ? { releaseNotes: currentReleaseNotes } : {}),
    });
  });
  autoUpdater.on('error', (error) => {
    console.error('Application update check failed:', error);
    publishUpdateStatus({
      state: 'error',
      message: error.message || 'The update check failed. Please try again later.',
    });
  });
}

async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    publishUpdateStatus({
      state: 'error',
      message: 'Updates can only be checked from the installed desktop application.',
    });
    return updateStatus;
  }

  if (updateStatus.state === 'checking' || updateStatus.state === 'available' ||
      updateStatus.state === 'downloading' || updateStatus.state === 'backing-up' ||
      updateStatus.state === 'installing') {
    return updateStatus;
  }

  publishUpdateStatus({ state: 'checking' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The update check failed.';
    publishUpdateStatus({ state: 'error', message });
  }
  return updateStatus;
}

function assertTrustedSender(event: IpcMainInvokeEvent, allowRecoveryScreen = false): void {
  if (
    allowRecoveryScreen &&
    isRecoveryScreenActive &&
    mainWindow &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  ) {
    return;
  }

  let senderOrigin = '';
  try {
    senderOrigin = new URL(event.senderFrame?.url || '').origin;
  } catch {
    throw new Error('This application action is unavailable to this page.');
  }

  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame ||
    senderOrigin !== trustedOrigin
  ) {
    throw new Error('This application action is unavailable to this page.');
  }
}

function openExternalUrl(url: string): void {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return;
    void shell.openExternal(parsedUrl.toString()).catch((error: unknown) => {
      console.error('Failed to open external link:', error);
    });
  } catch (error) {
    console.error('Rejected an invalid external link:', error);
  }
}

function getDefaultBackupDirectory(): string {
  return path.join(app.getPath('documents'), 'aptPOS Backups');
}

function getBackupPreferencesPath(): string {
  return path.join(app.getPath('userData'), 'backup-preferences.json');
}

async function readBackupPreferences(): Promise<BackupPreferences> {
  try {
    const rawPreferences = await readFile(getBackupPreferencesPath(), 'utf8');
    const parsed: unknown = JSON.parse(rawPreferences);
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('Saved backup settings are invalid.');
    }
    if (
      ('directory' in parsed && (
        typeof parsed.directory !== 'string' || !path.isAbsolute(parsed.directory)
      )) ||
      ('mode' in parsed &&
        parsed.mode !== 'on-close' && parsed.mode !== 'manual' && parsed.mode !== 'scheduled') ||
      ('scheduledTime' in parsed &&
        (typeof parsed.scheduledTime !== 'string' ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(parsed.scheduledTime))) ||
      ('lastScheduledBackupDate' in parsed && typeof parsed.lastScheduledBackupDate !== 'string') ||
      ('googleDriveClientId' in parsed && typeof parsed.googleDriveClientId !== 'string') ||
      ('encryptedGoogleDriveRefreshToken' in parsed &&
        typeof parsed.encryptedGoogleDriveRefreshToken !== 'string')
    ) {
      throw new Error('Saved backup settings are invalid.');
    }

    return {
      ...('directory' in parsed && typeof parsed.directory === 'string'
        ? { directory: parsed.directory }
        : {}),
      ...('mode' in parsed &&
      (parsed.mode === 'on-close' || parsed.mode === 'manual' || parsed.mode === 'scheduled')
        ? { mode: parsed.mode }
        : {}),
      ...('scheduledTime' in parsed && typeof parsed.scheduledTime === 'string'
        ? { scheduledTime: parsed.scheduledTime }
        : {}),
      ...('lastScheduledBackupDate' in parsed && typeof parsed.lastScheduledBackupDate === 'string'
        ? { lastScheduledBackupDate: parsed.lastScheduledBackupDate }
        : {}),
      ...('googleDriveClientId' in parsed && typeof parsed.googleDriveClientId === 'string'
        ? { googleDriveClientId: parsed.googleDriveClientId }
        : {}),
      ...('encryptedGoogleDriveRefreshToken' in parsed &&
      typeof parsed.encryptedGoogleDriveRefreshToken === 'string'
        ? { encryptedGoogleDriveRefreshToken: parsed.encryptedGoogleDriveRefreshToken }
        : {}),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }
}

async function writeBackupPreferences(preferences: BackupPreferences): Promise<void> {
  const preferencesPath = getBackupPreferencesPath();
  await mkdir(path.dirname(preferencesPath), { recursive: true });
  await writeFile(preferencesPath, JSON.stringify(preferences, null, 2), 'utf8');
}

async function getBackupDirectory(): Promise<string> {
  const preferences = await readBackupPreferences();
  return preferences.directory || getDefaultBackupDirectory();
}

function isBackupMode(value: unknown): value is BackupMode {
  return value === 'on-close' || value === 'manual' || value === 'scheduled';
}

async function getBackupConfiguration(): Promise<{
  directory: string;
  mode: BackupMode;
  scheduledTime: string;
}> {
  const preferences = await readBackupPreferences();
  return {
    directory: preferences.directory || getDefaultBackupDirectory(),
    mode: preferences.mode || DEFAULT_BACKUP_MODE,
    scheduledTime: preferences.scheduledTime || DEFAULT_SCHEDULED_BACKUP_TIME,
  };
}

async function saveBackupConfiguration(modeValue: unknown, timeValue: unknown): Promise<{
  directory: string;
  mode: BackupMode;
  scheduledTime: string;
}> {
  if (!isBackupMode(modeValue)) throw new Error('Backup mode is invalid.');
  if (typeof timeValue !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeValue)) {
    throw new Error('Scheduled backup time is invalid.');
  }

  const preferences = await readBackupPreferences();
  await writeBackupPreferences({
    ...preferences,
    mode: modeValue,
    scheduledTime: timeValue,
  });
  return getBackupConfiguration();
}

async function saveBackupDirectory(directory: string): Promise<void> {
  if (!path.isAbsolute(directory)) {
    throw new Error('Backup folder path must be absolute.');
  }
  const preferences = await readBackupPreferences();
  await writeBackupPreferences({
    ...preferences,
    directory,
  });
}

async function readGoogleResponse(
  response: Response,
  operation: string
): Promise<Record<string, unknown>> {
  const responseText = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(responseText);
  } catch {
    throw new Error(`${operation} returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const detail =
      typeof payload === 'object' && payload !== null && 'error_description' in payload &&
      typeof payload.error_description === 'string'
        ? payload.error_description
        : typeof payload === 'object' && payload !== null && 'error' in payload &&
          typeof payload.error === 'string'
          ? payload.error
          : `HTTP ${response.status}`;
    throw new Error(`${operation} failed: ${detail}`);
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error(`${operation} returned an invalid response.`);
  }
  return payload as Record<string, unknown>;
}

async function getGoogleDriveAuthorizationCode(
  clientId: string,
  state: string,
  verifier: string
): Promise<{ code: string; redirectUri: string }> {
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.removeListener('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Could not start the Google Drive sign-in callback.');
  }

  const redirectUri = `http://127.0.0.1:${address.port}/oauth2callback`;
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const authorizationUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file',
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  let timeout: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let completeAuthorization: (result: { code: string } | { error: Error }) => void = () => {};
  const authorizationCode = new Promise<string>((resolve, reject) => {
    completeAuthorization = (result) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      server.removeListener('request', onRequest);
      server.close();
      if ('error' in result) reject(result.error);
      else resolve(result.code);
    };

    const onRequest = (request: http.IncomingMessage, response: http.ServerResponse) => {
      const callbackUrl = new URL(request.url || '/', `http://127.0.0.1:${address.port}`);
      if (callbackUrl.pathname !== '/oauth2callback') {
        response.writeHead(404);
        response.end('Not found.');
        return;
      }

      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      if (callbackUrl.searchParams.get('state') !== state) {
        response.writeHead(400);
        response.end('Google Drive authorization failed. Return to aptPOS.');
        completeAuthorization({ error: new Error('Google Drive authorization response was invalid.') });
        return;
      }

      const oauthError = callbackUrl.searchParams.get('error');
      if (oauthError) {
        response.writeHead(400);
        response.end('Google Drive authorization was not completed. Return to aptPOS.');
        completeAuthorization({
          error: new Error(
            oauthError === 'access_denied'
              ? 'Google Drive connection was cancelled.'
              : 'Google Drive authorization failed.'
          ),
        });
        return;
      }

      const code = callbackUrl.searchParams.get('code');
      if (!code) {
        response.writeHead(400);
        response.end('Google Drive authorization did not return a code. Return to aptPOS.');
        completeAuthorization({ error: new Error('Google Drive authorization did not return a code.') });
        return;
      }

      response.writeHead(200);
      response.end('Google Drive is connected. You can return to aptPOS.');
      completeAuthorization({ code });
    };
    server.on('request', onRequest);
    timeout = setTimeout(() => {
      completeAuthorization({ error: new Error('Google Drive connection timed out.') });
    }, 5 * 60 * 1000);
  });

  try {
    await shell.openExternal(authorizationUrl.toString());
    return { code: await authorizationCode, redirectUri };
  } catch (error) {
    if (!settled) {
      settled = true;
      if (timeout) clearTimeout(timeout);
      server.close();
    }
    throw error;
  }
}

async function connectGoogleDrive(clientIdValue: unknown): Promise<{ clientId: string; connected: true }> {
  const clientId = typeof clientIdValue === 'string' ? clientIdValue.trim() : '';
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Enter a valid Google OAuth Desktop app Client ID.');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable on this device.');
  }

  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('hex');
  const { code, redirectUri } = await getGoogleDriveAuthorizationCode(clientId, state, verifier);
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const tokenPayload = await readGoogleResponse(tokenResponse, 'Google Drive token exchange');
  const refreshToken = tokenPayload.refresh_token;
  if (typeof refreshToken !== 'string' || !refreshToken) {
    throw new Error('Google did not provide a refresh token. Disconnect and reconnect Google Drive.');
  }

  const preferences = await readBackupPreferences();
  await writeBackupPreferences({
    ...preferences,
    googleDriveClientId: clientId,
    encryptedGoogleDriveRefreshToken: safeStorage.encryptString(refreshToken).toString('base64'),
  });
  return { clientId, connected: true };
}

async function uploadBackupToGoogleDrive(buffer: Buffer, fileName: string): Promise<void> {
  const preferences = await readBackupPreferences();
  if (!preferences.googleDriveClientId || !preferences.encryptedGoogleDriveRefreshToken) {
    throw new Error('Google Drive is not connected.');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable on this device.');
  }

  const refreshToken = safeStorage.decryptString(
    Buffer.from(preferences.encryptedGoogleDriveRefreshToken, 'base64')
  );
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: preferences.googleDriveClientId,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const tokenPayload = await readGoogleResponse(tokenResponse, 'Google Drive token refresh');
  const accessToken = tokenPayload.access_token;
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new Error('Google did not return an access token.');
  }

  const boundary = `aptpos-${randomBytes(16).toString('hex')}`;
  const metadata = JSON.stringify({ name: fileName, mimeType: 'application/x-sqlite3' });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: application/x-sqlite3\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const uploadResponse = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!uploadResponse.ok) {
    const detail = (await uploadResponse.text()).slice(0, 400).trim();
    throw new Error(detail || `Google Drive upload failed (HTTP ${uploadResponse.status}).`);
  }
}

async function performLocalDatabaseBackup(): Promise<BackupResult> {
  if (!trustedOrigin) throw new Error('The local POS server is not ready.');
  const response = await fetch(new URL('/api/database/backup', trustedOrigin));
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400).trim();
    throw new Error(detail || `Database backup failed (HTTP ${response.status}).`);
  }

  const backup = Buffer.from(await response.arrayBuffer());
  if (backup.length === 0) throw new Error('The database backup was empty.');

  const directory = await getBackupDirectory();
  await mkdir(directory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(directory, `aptpos-backup-${timestamp}.sqlite`);
  await writeFile(filePath, backup, { flag: 'wx' });
  const preferences = await readBackupPreferences();
  if (preferences.googleDriveClientId && preferences.encryptedGoogleDriveRefreshToken) {
    try {
      await uploadBackupToGoogleDrive(backup, path.basename(filePath));
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown Google Drive error.';
      throw new Error(`Local backup saved to ${filePath}, but Google Drive upload failed: ${detail}`);
    }
    return { filePath, googleDriveUploaded: true };
  }
  return { filePath, googleDriveUploaded: false };
}

function createLocalDatabaseBackup(): Promise<BackupResult> {
  if (backupInProgress) return backupInProgress;
  const operation = performLocalDatabaseBackup();
  backupInProgress = operation;
  void operation.then(
    () => {
      if (backupInProgress === operation) backupInProgress = null;
    },
    () => {
      if (backupInProgress === operation) backupInProgress = null;
    }
  );
  return operation;
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function runScheduledBackupIfDue(): Promise<void> {
  if (scheduledBackupCheckPending) return;
  scheduledBackupCheckPending = true;
  try {
    const preferences = await readBackupPreferences();
    if ((preferences.mode || DEFAULT_BACKUP_MODE) !== 'scheduled') return;

    const scheduledTime = preferences.scheduledTime || DEFAULT_SCHEDULED_BACKUP_TIME;
    const [scheduledHour, scheduledMinute] = scheduledTime.split(':').map(Number);
    const now = new Date();
    const today = localDateKey(now);
    const currentMinute = now.getHours() * 60 + now.getMinutes();
    if (
      currentMinute < scheduledHour * 60 + scheduledMinute ||
      preferences.lastScheduledBackupDate === today ||
      lastScheduledBackupAttemptDate === today
    ) {
      return;
    }

    lastScheduledBackupAttemptDate = today;
    try {
      const result = await createLocalDatabaseBackup();
      const latestPreferences = await readBackupPreferences();
      await writeBackupPreferences({
        ...latestPreferences,
        lastScheduledBackupDate: today,
      });
      console.info(
        `Scheduled database backup saved to ${result.filePath}` +
        `${result.googleDriveUploaded ? ' and uploaded to Google Drive.' : '.'}`
      );
    } catch (error) {
      console.error('Scheduled database backup failed:', error);
    }
  } catch (error) {
    console.error('Could not check scheduled backup settings:', error);
  } finally {
    scheduledBackupCheckPending = false;
  }
}

function requestCloseConfirmation(): void {
  if (!mainWindow || mainWindow.isDestroyed() || closeRequestPending) return;
  closeRequestPending = true;
  mainWindow.webContents.send('pos:app:close-requested');
}

async function handleAppCloseAttempt(): Promise<void> {
  if (
    closeApproved ||
    !mainWindow ||
    mainWindow.isDestroyed() ||
    closeHandlingPending ||
    closeRequestPending
  ) {
    return;
  }

  // Client Mode PCs do not own the database — close immediately without local DB backup prompts
  if (activeTerminalConfig.mode === 'client' || isRecoveryScreenActive) {
    closeApproved = true;
    mainWindow?.close();
    return;
  }

  closeHandlingPending = true;
  try {
    const preferences = await readBackupPreferences();
    if ((preferences.mode || DEFAULT_BACKUP_MODE) === 'on-close') {
      requestCloseConfirmation();
      return;
    }

    closeApproved = true;
    mainWindow?.close();
  } catch (error) {
    console.error('Could not read backup mode before closing:', error);
    requestCloseConfirmation();
  } finally {
    closeHandlingPending = false;
  }
}

async function startBackendServer(config: TerminalConfig): Promise<number> {
  const port = config.serverPort || PRODUCTION_PORT;
  process.env.NODE_ENV = 'production';
  process.env.POS_DATA_DIR = path.join(app.getPath('userData'), 'data');
  process.env.POS_SYSTEM_CODE = localSystemCode;
  process.env.POS_PORT = String(port);
  process.env.POS_HOST = config.mode === 'primary-server' ? '0.0.0.0' : '127.0.0.1';
  process.env.POS_TERMINAL_MODE = config.mode;
  process.env.POS_SERVER_AUTOSTART = 'false';
  delete process.env.POS_TEMPLATE_DB;

  const serverModulePath = pathToFileURL(path.join(__dirname, 'server.js')).href;
  const serverModule = await import(serverModulePath) as { startServer: () => Promise<Server> };
  backendServer = await serverModule.startServer();

  if (config.mode === 'primary-server') {
    if (discoverySocket) {
      try {
        discoverySocket.close();
      } catch {
        // Ignore
      }
      discoverySocket = null;
    }
    discoverySocket = startLanDiscoveryResponder(async () => {
      const check = await testServerConnection('127.0.0.1', port, 1500);
      return {
        port,
        storeName: check.storeName || 'aptPOS Primary Server',
        primarySystemCode: check.primarySystemCode || localSystemCode,
        serverVersion: check.serverVersion || app.getVersion(),
      };
    });
  }

  return port;
}

function attachClientIdentityHeaders(targetOrigin: string, systemCode: string, terminalName: string): void {
  if (!systemCode) return;
  const normalizedTarget = targetOrigin.replace(/\/+$/, '');
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: [`${normalizedTarget}/*`] },
    (details, callback) => {
      const headers = {
        ...details.requestHeaders,
        'X-Terminal-System-Code': systemCode,
        'X-Terminal-Name': terminalName || '',
        'X-Terminal-Shell-Version': app.getVersion(),
      };
      callback({ requestHeaders: headers });
    }
  );
}

function waitForServer(url: string, retries = 30): Promise<void> {
  return new Promise((resolve, reject) => {
    let attempts = 0;

    const check = () => {
      let retryScheduled = false;
      const retry = () => {
        if (retryScheduled) return;
        retryScheduled = true;
        attempts += 1;
        if (attempts >= retries) {
          reject(new Error(`The local application server at ${url} did not become ready.`));
        } else {
          setTimeout(check, 300);
        }
      };

      const request = http.get(url, (response) => {
        response.resume();
        if (response.statusCode === 200) {
          resolve();
        } else {
          retry();
        }
      });
      request.setTimeout(1500, () => request.destroy(new Error('Server health check timed out.')));
      request.on('error', retry);
    };

    check();
  });
}

function createWindow(targetUrl: string, screenMode: AppScreenMode): void {
  currentScreenMode = screenMode;
  const iconPath = getAppIconPath(screenMode);
  const { workArea } = screen.getPrimaryDisplay();
  trustedOrigin = new URL(targetUrl).origin;
  mainWindow = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    minWidth: 900,
    minHeight: 640,
    title: getAppProductName(screenMode),
    icon: iconPath,
    backgroundColor: '#f8fafc',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: isDev,
    },
  });
  mainWindow.removeMenu();
  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    let targetOrigin = '';
    try {
      targetOrigin = new URL(url).origin;
    } catch {
      event.preventDefault();
      return;
    }

    if (targetOrigin !== trustedOrigin) {
      event.preventDefault();
      openExternalUrl(url);
    }
  });

  mainWindow.webContents.on('did-navigate', (_event, url) => {
    try {
      const screenMode = parseAppScreenMode(new URL(url).searchParams.get('aptposMode') || undefined);
      if (!screenMode) return;
      currentScreenMode = screenMode;
      mainWindow?.setTitle(getAppProductName(screenMode));
      mainWindow?.setIcon(getAppIconPath(screenMode));
    } catch (error) {
      console.error('Failed to apply app screen branding:', error);
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!mainWindow) return;
    if (!isDev && input.type === 'keyDown') {
      const key = input.key.toLowerCase();
      const isDevToolsShortcut =
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'));
      if (isDevToolsShortcut) {
        event.preventDefault();
        return;
      }
    }
    if (input.type === 'keyDown' && input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
    if (input.type === 'keyDown' && input.key === 'Escape' && mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
    if (customerDisplayEnabled && getSecondaryDisplay()) {
      void openCustomerDisplayWindow({ focus: false }).catch((error: unknown) => {
        console.error('Could not automatically open the customer display:', error);
      });
    }
    // Pre-warm the hidden print renderer so the first Sales Invoice / KOT prints with zero cold-start delay.
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          const warmWin = getOrCreateSharedPrintWindow();
          void warmWin.loadURL('about:blank');
        } catch {
          // Non-fatal pre-warm safety
        }
      }
    }, 600);
  });
  mainWindow.on('close', (event) => {
    if (closeApproved) return;
    event.preventDefault();
    void handleAppCloseAttempt();
  });
  mainWindow.on('closed', () => {
    customerDisplayWindow?.close();
    customerDisplayWindow = null;
    customerDisplayDisplayId = null;
    if (sharedPrintWindow && !sharedPrintWindow.isDestroyed()) {
      sharedPrintWindow.destroy();
    }
    sharedPrintWindow = null;
    mainWindow = null;
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  const launchUrl = new URL(targetUrl);
  launchUrl.searchParams.set('aptposMode', screenMode);
  void mainWindow.loadURL(launchUrl.toString());
}

function getSecondaryDisplay() {
  const primaryDisplay = screen.getPrimaryDisplay();
  return screen.getAllDisplays().find((display) => display.id !== primaryDisplay.id) || null;
}

function getCustomerDisplayInfoSnapshot() {
  const secondaryDisplay = getSecondaryDisplay();
  return {
    enabled: customerDisplayEnabled,
    isOpen: Boolean(customerDisplayWindow && !customerDisplayWindow.isDestroyed()),
    hasSecondaryDisplay: Boolean(secondaryDisplay),
    secondaryDisplayResolution: secondaryDisplay
      ? `${secondaryDisplay.bounds.width}×${secondaryDisplay.bounds.height}`
      : null,
  };
}

function notifyCustomerDisplayStatus(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(
      'pos:customer-display:status',
      Boolean(customerDisplayWindow && !customerDisplayWindow.isDestroyed())
    );
  }
}

async function openCustomerDisplayWindow(options?: { focus?: boolean }): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('The main POS window is not available.');
  }

  const primaryDisplay = screen.getPrimaryDisplay();
  const secondaryDisplay = getSecondaryDisplay();
  const hasSecondary = Boolean(secondaryDisplay);
  const shouldFocus = options?.focus ?? !hasSecondary;

  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
    if (hasSecondary && customerDisplayDisplayId === null && secondaryDisplay) {
      customerDisplayWindow.close();
    } else {
      if (shouldFocus) customerDisplayWindow.focus();
      return true;
    }
  }

  const targetBounds = secondaryDisplay
    ? secondaryDisplay.bounds
    : {
        x: Math.round(primaryDisplay.workArea.x + (primaryDisplay.workArea.width - 1160) / 2),
        y: Math.round(primaryDisplay.workArea.y + (primaryDisplay.workArea.height - 760) / 2),
        width: Math.min(1160, primaryDisplay.workArea.width - 40),
        height: Math.min(760, primaryDisplay.workArea.height - 40),
      };

  const rawMainUrl = mainWindow.webContents.getURL() || trustedOrigin;
  if (!rawMainUrl) {
    throw new Error('The main POS window URL is not ready yet.');
  }
  const customerUrl = new URL(rawMainUrl);
  customerUrl.searchParams.set('aptposMode', currentScreenMode);
  customerUrl.searchParams.set('customerDisplay', '1');
  const displayWindow = new BrowserWindow({
    ...targetBounds,
    title: hasSecondary ? 'aptPOS Customer Display' : 'aptPOS Customer Display (Preview)',
    icon: getAppIconPath(currentScreenMode),
    backgroundColor: '#12081f',
    autoHideMenuBar: true,
    frame: !hasSecondary,
    fullscreen: hasSecondary,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: isDev,
    },
  });
  displayWindow.removeMenu();
  displayWindow.setMenuBarVisibility(false);
  customerDisplayWindow = displayWindow;
  customerDisplayDisplayId = secondaryDisplay ? secondaryDisplay.id : null;

  displayWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  displayWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== trustedOrigin) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  displayWindow.once('ready-to-show', () => {
    if (displayWindow.isDestroyed()) return;
    displayWindow.show();
    if (!shouldFocus && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
    }
  });
  displayWindow.on('closed', () => {
    if (customerDisplayWindow !== displayWindow) return;
    customerDisplayWindow = null;
    customerDisplayDisplayId = null;
    notifyCustomerDisplayStatus();
  });
  notifyCustomerDisplayStatus();

  try {
    await displayWindow.loadURL(customerUrl.toString());
  } catch (error) {
    if (!displayWindow.isDestroyed()) displayWindow.close();
    throw error;
  }
  return true;
}

ipcMain.handle('pos:choose-product-image', async (event) => {
  assertTrustedSender(event);
  const lastDirectory = await readLastProductImageDirectory();
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow!, {
    title: 'Choose Product Image',
    defaultPath: lastDirectory || app.getPath('pictures'),
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
  });
  if (canceled) return null;

  const imagePath = filePaths[0] || null;
  if (!imagePath) return null;
  await rememberProductImageDirectory(path.dirname(imagePath));
  return imagePath;
});

ipcMain.handle('pos:read-product-image', async (event, rawPath: unknown) => {
  assertTrustedSender(event);
  const imagePath = typeof rawPath === 'string' ? rawPath : '';
  if (!path.isAbsolute(imagePath)) throw new Error('Product image path must be absolute.');

  const mimeTypeByExtension: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  const mimeType = mimeTypeByExtension[path.extname(imagePath).toLowerCase()];
  if (!mimeType) throw new Error('Product image must be a JPG, PNG, or WebP file.');

  const fileStats = await stat(imagePath);
  if (!fileStats.isFile() || fileStats.size > 10 * 1024 * 1024) {
    throw new Error('Product image must be a file smaller than 10 MB.');
  }

  const imageBuffer = await readFile(imagePath);
  if (imageBuffer.length > 10 * 1024 * 1024) {
    throw new Error('Product image must be a file smaller than 10 MB.');
  }
  const isValidImage =
    (mimeType === 'image/jpeg' && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff) ||
    (mimeType === 'image/png' && imageBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mimeType === 'image/webp' && imageBuffer.toString('ascii', 0, 4) === 'RIFF' && imageBuffer.toString('ascii', 8, 12) === 'WEBP');
  if (!isValidImage) throw new Error('The selected file is not a valid image.');

  return `data:${mimeType};base64,${imageBuffer.toString('base64')}`;
});

ipcMain.handle('pos:list-printers', async (event) => {
  assertTrustedSender(event);
  const printers = await mainWindow!.webContents.getPrintersAsync();
  return printers.map((printer) => ({
    name: printer.name,
    displayName: printer.displayName || printer.name,
  }));
});

ipcMain.handle('pos:print-receipt', async (event, rawOptions: unknown) => {
  assertTrustedSender(event);
  if (!rawOptions || typeof rawOptions !== 'object') {
    throw new Error('Printer options are invalid.');
  }
  const options = rawOptions as {
    silent?: unknown;
    printerName?: unknown;
    pageSize?: unknown;
    html?: unknown;
    copies?: unknown;
    scaling?: unknown;
    exactPageSize?: unknown;
    orientation?: unknown;
  };
  const copies = options.copies === undefined ? 1 : options.copies;
  const scaling = options.scaling === undefined ? 'actual-size' : options.scaling;
  const exactPageSize = options.exactPageSize === true;
  const requestedOrientation = options.orientation;
  let pageSize: { width: number; height: number } | undefined;
  if (
    (options.silent !== undefined && typeof options.silent !== 'boolean') ||
    (options.printerName !== undefined && typeof options.printerName !== 'string') ||
    (options.html !== undefined && typeof options.html !== 'string') ||
    (options.exactPageSize !== undefined && typeof options.exactPageSize !== 'boolean') ||
    (requestedOrientation !== undefined &&
      requestedOrientation !== 'auto' &&
      requestedOrientation !== 'portrait' &&
      requestedOrientation !== 'landscape') ||
    typeof copies !== 'number' ||
    !Number.isInteger(copies) ||
    copies < 1 ||
    copies > 99 ||
    (scaling !== 'fit-to-page' && scaling !== 'actual-size')
  ) {
    throw new Error('Printer options are invalid.');
  }
  if (options.pageSize !== undefined) {
    if (!options.pageSize || typeof options.pageSize !== 'object') {
      throw new Error('Printer page size is invalid.');
    }
    const candidate = options.pageSize as { width?: unknown; height?: unknown };
    const width = candidate.width;
    const height = candidate.height;
    const isA4PageSize = width === 210000 && height === 297000;
    const isSupportedCustomSize =
      typeof width === 'number' &&
      typeof height === 'number' &&
      width >= 30000 &&
      width <= 5000000 &&
      height >= 10000 &&
      height <= 5000000;
    if (
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      (!isA4PageSize && !isSupportedCustomSize)
    ) {
      throw new Error('Printer page size is invalid.');
    }
    pageSize = { width, height };
  }
  const printerName = typeof options.printerName === 'string' ? options.printerName : undefined;
  const html = typeof options.html === 'string' && options.html.trim().length > 0
    ? options.html
    : undefined;
  const isSilent = options.silent === true;

  // --- SumatraPDF path (unpacked from asar in production) ---
  const sumatraPdfPath = app.isPackaged
    ? path.join(
        process.resourcesPath,
        'app.asar.unpacked',
        'node_modules',
        'pdf-to-printer',
        'dist',
        'SumatraPDF-3.4.6-32.exe'
      )
    : path.join(__dirname, '..', 'node_modules', 'pdf-to-printer', 'dist', 'SumatraPDF-3.4.6-32.exe');

  // Helper: load HTML into a hidden BrowserWindow and wait briefly for local fonts & inline images.
  const loadHtmlIntoPrintWindow = async (win: BrowserWindow, htmlContent: string): Promise<void> => {
    const tempHtmlPath = path.join(
      app.getPath('temp'),
      `aptpos-print-${randomBytes(8).toString('hex')}.html`
    );
    await writeFile(tempHtmlPath, htmlContent, 'utf8');
    try {
      await win.loadFile(tempHtmlPath);
      await win.webContents
        .executeJavaScript(`
          Promise.all([
            Promise.race([
              document.fonts ? document.fonts.ready : Promise.resolve(),
              new Promise((res) => setTimeout(res, 150)),
            ]),
            ...Array.from(document.images).map((img) =>
              img.complete
                ? Promise.resolve()
                : Promise.race([
                    new Promise((res) => { img.onload = res; img.onerror = res; }),
                    new Promise((res) => setTimeout(res, 250)),
                  ])
            ),
          ])
        `)
        .catch(() => {});
    } finally {
      await unlink(tempHtmlPath).catch(() => {});
    }
  };

  // ============================================================
  // Render the exact page to PDF first, then hand that fixed-size PDF to the
  // printer subsystem so A4 and continuous thermal receipts share the same path.
  // Fixed-size die-cut barcode labels (exactPageSize=true) bypass SumatraPDF
  // and print directly via Chromium GDI webContents.print so wide labels
  // (e.g. 50x25mm) are never auto-rotated 90° left or fed across blank labels.
  // ============================================================
  if (html && pageSize && !exactPageSize) {
    let tempPdfPath: string | null = null;
    try {
      const isThermalJob = pageSize.width <= 90_000;
      // Guarantee height > width on continuous thermal receipt rolls so 1-item KOTs / short receipts never rotate 90° to Landscape.
      // Preserve exact dimensions for fixed-size jobs such as die-cut barcode labels.
      const effectiveHeightMicrons =
        isThermalJob && !exactPageSize
          ? Math.max(pageSize.height, pageSize.width + 22_000)
          : pageSize.height;
      const preparedHtml =
        isThermalJob && !exactPageSize && effectiveHeightMicrons !== pageSize.height
          ? html.replace(
              /@page\s*\{\s*size:\s*[^;]+;/i,
              `@page { size: ${pageSize.width / 1000}mm ${effectiveHeightMicrons / 1000}mm;`
            )
          : html;

      const widthIn = pageSize.width / 25400;
      const heightIn = effectiveHeightMicrons / 25400;

      const pdfBuffer = await runWithSharedPrintWindow(async (printWin) => {
        await loadHtmlIntoPrintWindow(printWin, preparedHtml);
        return printWin.webContents.printToPDF({
          printBackground: true,
          landscape: false,
          pageSize: { width: widthIn, height: heightIn },
          preferCSSPageSize: true,
        });
      });

      tempPdfPath = path.join(
        app.getPath('temp'),
        `aptpos-receipt-${randomBytes(8).toString('hex')}.pdf`
      );
      await writeFile(tempPdfPath, pdfBuffer);

      const normalizedPrinterName =
        printerName && !/^(system default|default)\b/i.test(printerName.trim())
          ? printerName.trim()
          : undefined;

      const pdfOrientation: 'portrait' | 'landscape' | undefined =
        requestedOrientation === 'portrait' || requestedOrientation === 'landscape'
          ? requestedOrientation
          : requestedOrientation === 'auto' || exactPageSize
            ? undefined
            : 'portrait';

      await pdfPrint(tempPdfPath, {
        ...(normalizedPrinterName ? { printer: normalizedPrinterName } : {}),
        ...(pdfOrientation ? { orientation: pdfOrientation } : {}),
        scale: scaling === 'fit-to-page' ? 'shrink' : 'noscale',
        copies,
        silent: isSilent,
        sumatraPdfPath,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    } finally {
      if (tempPdfPath) await unlink(tempPdfPath).catch(() => {});
    }
  }

  // ============================================================
  // NON-THERMAL (A4), exactPageSize (die-cut barcode labels), or no html —
  // use Chromium's native webContents.print directly to the Windows GDI driver.
  // ============================================================
  const normalizedGdiPrinterName =
    printerName && !/^(system default|default)\b/i.test(printerName.trim())
      ? printerName.trim()
      : undefined;

  const printWithWebContents = async (targetContents: Electron.WebContents): Promise<{ ok: boolean; error?: string }> => {
    const runAttempt = (useDefaultSize: boolean) =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        targetContents.print(
          {
            silent: isSilent,
            ...(normalizedGdiPrinterName ? { deviceName: normalizedGdiPrinterName } : {}),
            ...(!useDefaultSize && pageSize ? { pageSize } : { usePrinterDefaultPageSize: true }),
            landscape: requestedOrientation === 'landscape',
            color: !exactPageSize,
            copies,
            scaleFactor: 100,
            printBackground: true,
            margins: { marginType: 'none' },
          },
          (success, failureReason) => resolve({ ok: success, error: failureReason })
        );
      });

    const firstResult = await runAttempt(false);
    const errLower = (firstResult.error || '').toLowerCase();
    const isCancelled = errLower === 'cancelled' || errLower === 'canceled';
    if (!firstResult.ok && !isCancelled && isSilent && pageSize) {
      return runAttempt(true);
    }
    return firstResult;
  };

  if (html) {
    return runWithSharedPrintWindow(async (printWin) => {
      await loadHtmlIntoPrintWindow(printWin, html);
      return printWithWebContents(printWin.webContents);
    });
  }

  if (!mainWindow || mainWindow.isDestroyed()) {
    return { ok: false, error: 'Main window is not available.' };
  }
  return printWithWebContents(mainWindow.webContents);
});

ipcMain.handle('pos:export-report-pdf', async (event, rawOptions: unknown) => {
  assertTrustedSender(event);
  const options = rawOptions && typeof rawOptions === 'object'
    ? rawOptions as { fileName?: unknown }
    : {};
  const safeFileName = String(options.fileName || 'sales-report.pdf').replace(
    /[<>:"/\\|?*\x00-\x1F]/g,
    '-'
  );
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow!, {
    title: 'Export report as PDF',
    defaultPath: safeFileName.endsWith('.pdf') ? safeFileName : `${safeFileName}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const pdf = await mainWindow!.webContents.printToPDF({
    printBackground: true,
    pageSize: 'A4',
    margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
    preferCSSPageSize: true,
  });
  await writeFile(filePath, pdf);
  return { canceled: false, filePath };
});

ipcMain.handle('pos:export-design-pdf', async (event, rawOptions: unknown) => {
  assertTrustedSender(event);
  if (!rawOptions || typeof rawOptions !== 'object') {
    throw new Error('Design PDF options are invalid.');
  }
  const options = rawOptions as {
    fileName?: unknown;
    html?: unknown;
    pageSize?: unknown;
  };
  if (
    typeof options.fileName !== 'string' ||
    typeof options.html !== 'string' ||
    options.html.length === 0 ||
    options.html.length > 5_000_000 ||
    !options.pageSize ||
    typeof options.pageSize !== 'object'
  ) {
    throw new Error('Design PDF options are invalid.');
  }
  const candidate = options.pageSize as { width?: unknown; height?: unknown };
  const width = candidate.width;
  const height = candidate.height;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 30000 ||
    width > 5000000 ||
    height < 10000 ||
    height > 5000000
  ) {
    throw new Error('Design PDF page size is invalid.');
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is not available.');
  }

  const safeFileName = options.fileName.replace(/[<>:"/\\|?*\x00-\x1F]/g, '-');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save document as PDF',
    defaultPath: safeFileName.toLowerCase().endsWith('.pdf')
      ? safeFileName
      : `${safeFileName}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const tempHtmlPath = path.join(
    app.getPath('temp'),
    `aptpos-design-${randomBytes(8).toString('hex')}.html`
  );
  const printWindow = new BrowserWindow({
    show: false,
    width: 820,
    height: 1200,
    backgroundColor: '#ffffff',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  });
  try {
    await writeFile(tempHtmlPath, options.html, 'utf8');
    await printWindow.loadFile(tempHtmlPath);
    const pdf = await printWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: { width: width / 25400, height: height / 25400 },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      preferCSSPageSize: true,
    });
    await writeFile(filePath, pdf);
    return { canceled: false, filePath };
  } finally {
    if (!printWindow.isDestroyed()) printWindow.close();
    await unlink(tempHtmlPath).catch(() => {});
  }
});

ipcMain.handle('pos:share-receipt-whatsapp', async (event, rawOptions: unknown) => {
  assertTrustedSender(event);
  if (!rawOptions || typeof rawOptions !== 'object') {
    throw new Error('Receipt sharing options are invalid.');
  }
  const options = rawOptions as { phone?: unknown; receiptNumber?: unknown };
  const phone = typeof options.phone === 'string' ? options.phone : '';
  if (!/^[1-9]\d{7,14}$/.test(phone)) {
    throw new Error('Enter a valid phone number with country code and without the + sign.');
  }

  const safeReceiptNumber = String(options.receiptNumber || 'receipt').replace(
    /[<>:"/\\|?*\x00-\x1F]/g,
    '-'
  );
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow!, {
    title: 'Save invoice PDF for WhatsApp',
    defaultPath: `receipt-${safeReceiptNumber}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const pdf = await mainWindow!.webContents.printToPDF({
    printBackground: true,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
    preferCSSPageSize: true,
  });
  await writeFile(filePath, pdf);
  try {
    await shell.openExternal(`whatsapp://send?phone=${phone}`);
  } catch {
    await shell.openExternal(`https://wa.me/${phone}`);
  }
  shell.showItemInFolder(filePath);
  return { canceled: false, filePath };
});

ipcMain.handle('pos:updates:get-status', (event) => {
  assertTrustedSender(event);
  return updateStatus;
});

ipcMain.handle('pos:updates:check', async (event) => {
  assertTrustedSender(event);
  return checkForUpdates();
});

ipcMain.handle('pos:updates:download', async (event) => {
  assertTrustedSender(event);
  return downloadAvailableUpdate();
});

ipcMain.handle('pos:updates:install', async (event) => {
  assertTrustedSender(event);
  if (updateStatus.state !== 'downloaded') {
    throw new Error('No downloaded update is ready to install.');
  }
  const { version, releaseNotes } = updateStatus;
  const { response } = await dialog.showMessageBox(mainWindow!, {
    type: 'question',
    title: 'Install aptPOS update',
    message: `aptPOS ${version} is ready to install.`,
    detail: 'Create a database backup before installing and restarting?',
    buttons: ['Back Up & Install', 'Install Without Backup', 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  if (response === 2) return { cancelled: true };
  if (updateStatus.state !== 'downloaded' || updateStatus.version !== version) {
    throw new Error('The downloaded update is no longer ready to install.');
  }
  if (response === 0) {
    publishUpdateStatus({
      state: 'backing-up',
      version,
      ...(releaseNotes ? { releaseNotes } : {}),
    });
    try {
      await createLocalDatabaseBackup();
    } catch (error) {
      publishUpdateStatus({
        state: 'downloaded',
        version,
        ...(releaseNotes ? { releaseNotes } : {}),
      });
      throw error;
    }
  }
  closeApproved = true;
  publishUpdateStatus({ state: 'installing' });
  autoUpdater.quitAndInstall(false, true);
  return { cancelled: false };
});

ipcMain.handle('pos:app:set-default-screen-mode', async (event, rawMode: unknown) => {
  assertTrustedSender(event);
  if (!isAppScreenMode(rawMode)) {
    throw new Error('Choose a valid screen mode.');
  }

  await writeDefaultScreenMode(rawMode);
  currentScreenMode = rawMode;
  mainWindow?.setTitle(getAppProductName(rawMode));
  mainWindow?.setIcon(getAppIconPath(rawMode));
  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
    customerDisplayWindow.setIcon(getAppIconPath(rawMode));
  }
});

ipcMain.handle('pos:customer-display:get-status', (event) => {
  assertTrustedSender(event);
  return Boolean(customerDisplayWindow && !customerDisplayWindow.isDestroyed());
});

ipcMain.handle('pos:customer-display:get-info', (event) => {
  assertTrustedSender(event);
  return getCustomerDisplayInfoSnapshot();
});

ipcMain.handle('pos:customer-display:set-enabled', async (event, rawEnabled: unknown) => {
  assertTrustedSender(event);
  if (typeof rawEnabled !== 'boolean') {
    throw new Error('Customer display setting is invalid.');
  }
  customerDisplayEnabled = rawEnabled;
  await writeCustomerDisplayEnabled(rawEnabled);
  if (rawEnabled) {
    if (getSecondaryDisplay()) {
      await openCustomerDisplayWindow({ focus: false });
    } else {
      notifyCustomerDisplayStatus();
    }
  } else {
    customerDisplayWindow?.close();
    notifyCustomerDisplayStatus();
  }
  return getCustomerDisplayInfoSnapshot();
});

ipcMain.handle('pos:customer-display:set-open', async (event, rawOpen: unknown) => {
  assertTrustedSender(event);
  if (typeof rawOpen !== 'boolean') {
    throw new Error('Customer display state is invalid.');
  }
  customerDisplayEnabled = rawOpen;
  await writeCustomerDisplayEnabled(rawOpen);
  if (rawOpen) return openCustomerDisplayWindow({ focus: !getSecondaryDisplay() });

  customerDisplayWindow?.close();
  notifyCustomerDisplayStatus();
  return false;
});

ipcMain.handle('pos:customer-display:set-preview-open', async (event, rawOpen: unknown) => {
  assertTrustedSender(event);
  if (typeof rawOpen !== 'boolean') {
    throw new Error('Customer display preview state is invalid.');
  }
  if (rawOpen) return openCustomerDisplayWindow({ focus: !getSecondaryDisplay() });

  customerDisplayWindow?.close();
  notifyCustomerDisplayStatus();
  return false;
});

ipcMain.handle('pos:backup:get-directory', (event) => {
  assertTrustedSender(event);
  return getBackupDirectory();
});

ipcMain.handle('pos:backup:get-configuration', (event) => {
  assertTrustedSender(event);
  return getBackupConfiguration();
});

ipcMain.handle('pos:backup:set-configuration', async (event, rawConfiguration: unknown) => {
  assertTrustedSender(event);
  if (!rawConfiguration || typeof rawConfiguration !== 'object') {
    throw new Error('Backup settings are invalid.');
  }
  const configuration = rawConfiguration as { mode?: unknown; scheduledTime?: unknown };
  const saved = await saveBackupConfiguration(configuration.mode, configuration.scheduledTime);
  void runScheduledBackupIfDue();
  return saved;
});

ipcMain.handle('pos:backup:choose-directory', async (event) => {
  assertTrustedSender(event);
  const currentDirectory = await getBackupDirectory();
  let defaultPath = currentDirectory;
  try {
    if (!(await stat(currentDirectory)).isDirectory()) {
      defaultPath = path.dirname(currentDirectory);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    defaultPath = path.dirname(currentDirectory);
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow!, {
    title: 'Choose Backup Folder',
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled) return null;

  const directory = filePaths[0];
  if (!directory) return null;
  await saveBackupDirectory(directory);
  return directory;
});

ipcMain.handle('pos:backup:create', (event) => {
  assertTrustedSender(event);
  return createLocalDatabaseBackup();
});

ipcMain.handle('pos:drive:get-status', async (event) => {
  assertTrustedSender(event);
  const preferences = await readBackupPreferences();
  return {
    clientId: preferences.googleDriveClientId || '',
    connected: Boolean(preferences.encryptedGoogleDriveRefreshToken),
  };
});

ipcMain.handle('pos:drive:connect', async (event, clientId: unknown) => {
  assertTrustedSender(event);
  return connectGoogleDrive(clientId);
});

ipcMain.handle('pos:drive:disconnect', async (event) => {
  assertTrustedSender(event);
  const preferences = await readBackupPreferences();
  await writeBackupPreferences({
    ...(preferences.directory ? { directory: preferences.directory } : {}),
    ...(preferences.googleDriveClientId
      ? { googleDriveClientId: preferences.googleDriveClientId }
      : {}),
  });
  return {
    clientId: preferences.googleDriveClientId || '',
    connected: false,
  };
});

ipcMain.handle('pos:terminal:get-config', (event) => {
  assertTrustedSender(event, true);
  return activeTerminalConfig;
});

ipcMain.handle('pos:terminal:save-config', async (event, rawConfig: unknown) => {
  assertTrustedSender(event, true);
  const nextConfig = sanitizeTerminalConfig(rawConfig);
  if (nextConfig.mode === 'client' && !nextConfig.serverHost) {
    throw new Error('Enter the Primary Server IP address or hostname.');
  }
  const saved = await writeTerminalConfig(app.getPath('userData'), nextConfig);
  activeTerminalConfig = saved;
  // Relaunch cleanly into the new mode (Standalone / Primary Server / Client)
  closeApproved = true;
  app.relaunch();
  app.exit(0);
  return saved;
});

ipcMain.handle('pos:terminal:get-system-code', async (event) => {
  assertTrustedSender(event, true);
  if (!localSystemCode) {
    const identity = await readOrCreateLocalSystemIdentity(app.getPath('userData'));
    localInstallationId = identity.installationId;
    localSystemCode = identity.systemCode;
    process.env.POS_SYSTEM_CODE = localSystemCode;
    process.env.POS_SYSTEM_CODE_AUTHORITATIVE = String(identity.preferPersistedSystemCode);
  }
  return localSystemCode;
});

ipcMain.handle('pos:terminal:discover-lan', async (event) => {
  assertTrustedSender(event, true);
  return discoverLanServers(1800);
});

ipcMain.handle('pos:terminal:test-connection', async (event, rawOptions: unknown) => {
  assertTrustedSender(event, true);
  const opts = rawOptions && typeof rawOptions === 'object'
    ? (rawOptions as { host?: unknown; port?: unknown })
    : {};
  const host = typeof opts.host === 'string' ? opts.host : '';
  const port = Number(opts.port) || DEFAULT_SERVER_PORT;
  return testServerConnection(host, port);
});

ipcMain.handle('pos:terminal:configure-firewall', async (event, rawPort: unknown) => {
  assertTrustedSender(event, true);
  const port = typeof rawPort === 'number' && Number.isInteger(rawPort) ? rawPort : DEFAULT_SERVER_PORT;
  return configureWindowsFirewall(port);
});

ipcMain.handle('pos:app:get-version', (event) => {
  assertTrustedSender(event, true);
  return app.getVersion();
});

ipcMain.handle('pos:open-external', (event, url: unknown) => {
  assertTrustedSender(event);
  if (typeof url === 'string') openExternalUrl(url);
});

ipcMain.handle('pos:app:resolve-close', (event, shouldClose: unknown) => {
  assertTrustedSender(event);
  if (typeof shouldClose !== 'boolean') {
    throw new Error('Close confirmation choice is invalid.');
  }
  if (!closeRequestPending) return false;

  closeRequestPending = false;
  if (shouldClose) {
    closeApproved = true;
    mainWindow?.close();
  }
  return true;
});

app.on('before-quit', (event) => {
  if (!closeApproved && mainWindow && !mainWindow.isDestroyed()) {
    event.preventDefault();
    void handleAppCloseAttempt();
    return;
  }
  if (scheduledBackupTimer) {
    clearInterval(scheduledBackupTimer);
    scheduledBackupTimer = null;
  }
  if (discoverySocket) {
    try {
      discoverySocket.close();
    } catch {
      // Ignore
    }
    discoverySocket = null;
  }
  if (!backendServer) return;
  backendServer.close((error) => {
    if (error) console.error('Failed to stop the local application server:', error);
  });
  backendServer = null;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    screen.on('display-added', () => {
      notifyCustomerDisplayStatus();
      if (
        customerDisplayEnabled &&
        !isRecoveryScreenActive &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        void openCustomerDisplayWindow({ focus: false }).catch((error: unknown) => {
          console.error('Could not open customer display on newly connected monitor:', error);
        });
      }
    });
    screen.on('display-removed', (_event, display) => {
      if (display.id === customerDisplayDisplayId) {
        customerDisplayWindow?.close();
      } else {
        notifyCustomerDisplayStatus();
      }
    });

    try {
      try {
        const preferredScreenMode = await readDefaultScreenMode();
        currentScreenMode = preferredScreenMode || (app.isPackaged ? 'pos' : currentScreenMode);
      } catch (error) {
        console.error('Could not load the saved screen mode; using the launch mode.', error);
      }
      customerDisplayEnabled = await readCustomerDisplayEnabled();
      activeTerminalConfig = await readTerminalConfig(app.getPath('userData'));
      const localIdentity = await readOrCreateLocalSystemIdentity(app.getPath('userData'));
      localInstallationId = localIdentity.installationId;
      localSystemCode = localIdentity.systemCode;
      process.env.POS_SYSTEM_CODE = localSystemCode;
      process.env.POS_SYSTEM_CODE_AUTHORITATIVE = String(
        localIdentity.preferPersistedSystemCode
      );
      initializeAutoUpdater();

      if (!isDev && activeTerminalConfig.mode === 'client') {
        const host = activeTerminalConfig.serverHost.trim();
        const port = activeTerminalConfig.serverPort || DEFAULT_SERVER_PORT;
        const targetOrigin = `http://${host}:${port}`;
        const connection = await testServerConnection(host, port, 4000);
        if (!connection.ok) {
          isRecoveryScreenActive = true;
          const recoveryHtml = buildClientRecoveryHtml(
            activeTerminalConfig,
            localSystemCode,
            connection.error || `Could not connect to Primary Server at ${host}:${port}.`
          );
          const { workArea } = screen.getPrimaryDisplay();
          trustedOrigin = '';
          mainWindow = new BrowserWindow({
            x: workArea.x,
            y: workArea.y,
            width: Math.min(920, workArea.width),
            height: Math.min(720, workArea.height),
            title: 'aptPOS — Connect to Primary Server',
            icon: getAppIconPath(currentScreenMode),
            backgroundColor: '#0f172a',
            autoHideMenuBar: true,
            webPreferences: {
              preload: path.join(__dirname, 'preload.cjs'),
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
              webSecurity: true,
              devTools: isDev,
            },
          });
          mainWindow.removeMenu();
          mainWindow.setMenuBarVisibility(false);
          await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(recoveryHtml)}`);
          return;
        }
        isRecoveryScreenActive = false;
        attachClientIdentityHeaders(
          targetOrigin,
          localSystemCode,
          activeTerminalConfig.terminalName
        );
        createWindow(targetOrigin, currentScreenMode);
        if (app.isPackaged) {
          setTimeout(() => {
            void checkForUpdates();
          }, 5000);
        }
        return;
      }

      const port = isDev ? 3000 : await startBackendServer(activeTerminalConfig);
      const targetUrl = isDev
        ? process.env.ELECTRON_START_URL!
        : `http://127.0.0.1:${port}`;
      await waitForServer(`${new URL(targetUrl).origin}/api/health`);
      const codeResponse = await fetch(`http://127.0.0.1:${port}/api/registration/system-code`);
      const codeResult = await codeResponse.json() as { systemCode?: unknown; error?: unknown };
      const systemCode = typeof codeResult.systemCode === 'string'
        ? codeResult.systemCode.trim().toUpperCase()
        : '';
      if (!codeResponse.ok || !/^\d{12}$/.test(systemCode)) {
        throw new Error(
          typeof codeResult.error === 'string'
            ? codeResult.error
            : 'Could not load this installation’s System Code.'
        );
      }
      localSystemCode = systemCode;
      await saveLocalSystemCode(app.getPath('userData'), systemCode, localInstallationId);
      process.env.POS_SYSTEM_CODE = systemCode;
      process.env.POS_SYSTEM_CODE_AUTHORITATIVE = 'true';
      createWindow(targetUrl, currentScreenMode);
      if (app.isPackaged) {
        setTimeout(() => {
          void checkForUpdates();
        }, 5000);
      }
      void runScheduledBackupIfDue();
      scheduledBackupTimer = setInterval(() => {
        void runScheduledBackupIfDue();
      }, 60_000);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown startup error.';
      console.error('Failed to start aptPOS:', error);
      dialog.showErrorBox('aptPOS could not start', message);
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && trustedOrigin) {
      createWindow(trustedOrigin, currentScreenMode);
    }
  });
}
