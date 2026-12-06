import { contextBridge, ipcRenderer } from 'electron';
import type { UpdateStatus } from './updateStatus.js' with { 'resolution-mode': 'import' };

let pendingCloseRequest = false;
const closeRequestListeners = new Set<() => void>();

ipcRenderer.on('pos:app:close-requested', () => {
  if (closeRequestListeners.size === 0) {
    pendingCloseRequest = true;
    return;
  }
  closeRequestListeners.forEach((listener) => listener());
});

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  chooseProductImage: () => ipcRenderer.invoke('pos:choose-product-image'),
  readProductImage: (imagePath: string) => ipcRenderer.invoke('pos:read-product-image', imagePath),
  listPrinters: () => ipcRenderer.invoke('pos:list-printers'),
  printReceipt: (options?: {
    silent?: boolean;
    printerName?: string;
    pageSize?: { width: number; height: number };
    html?: string;
    copies?: number;
    scaling?: 'fit-to-page' | 'actual-size';
    exactPageSize?: boolean;
    orientation?: 'auto' | 'portrait' | 'landscape';
  }) =>
    ipcRenderer.invoke('pos:print-receipt', options || {}),
  exportPdf: (options: { fileName: string }) =>
    ipcRenderer.invoke('pos:export-report-pdf', options),
  exportDesignPdf: (options: {
    fileName: string;
    html: string;
    pageSize: { width: number; height: number };
  }) =>
    ipcRenderer.invoke('pos:export-design-pdf', options),
  shareReceiptToWhatsApp: (options: { phone: string; receiptNumber: string }) =>
    ipcRenderer.invoke('pos:share-receipt-whatsapp', options),
  getUpdateStatus: () => ipcRenderer.invoke('pos:updates:get-status'),
  checkForUpdates: () => ipcRenderer.invoke('pos:updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('pos:updates:download'),
  installUpdate: () => ipcRenderer.invoke('pos:updates:install'),
  setDefaultScreenMode: (mode: 'pos' | 'rpos' | 'erp') =>
    ipcRenderer.invoke('pos:app:set-default-screen-mode', mode),
  getCustomerDisplayStatus: () => ipcRenderer.invoke('pos:customer-display:get-status'),
  getCustomerDisplayInfo: () => ipcRenderer.invoke('pos:customer-display:get-info'),
  setCustomerDisplayEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('pos:customer-display:set-enabled', enabled),
  setCustomerDisplayOpen: (open: boolean) =>
    ipcRenderer.invoke('pos:customer-display:set-open', open),
  setCustomerDisplayPreviewOpen: (open: boolean) =>
    ipcRenderer.invoke('pos:customer-display:set-preview-open', open),
  onCustomerDisplayStatus: (listener: (open: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, open: boolean) => listener(open);
    ipcRenderer.on('pos:customer-display:status', handler);
    return () => ipcRenderer.removeListener('pos:customer-display:status', handler);
  },
  getBackupDirectory: () => ipcRenderer.invoke('pos:backup:get-directory'),
  getBackupConfiguration: () => ipcRenderer.invoke('pos:backup:get-configuration'),
  setBackupConfiguration: (configuration: { mode: 'on-close' | 'manual' | 'scheduled'; scheduledTime: string }) =>
    ipcRenderer.invoke('pos:backup:set-configuration', configuration),
  chooseBackupDirectory: () => ipcRenderer.invoke('pos:backup:choose-directory'),
  createDatabaseBackup: () => ipcRenderer.invoke('pos:backup:create'),
  getGoogleDriveStatus: () => ipcRenderer.invoke('pos:drive:get-status'),
  connectGoogleDrive: (clientId: string) => ipcRenderer.invoke('pos:drive:connect', clientId),
  disconnectGoogleDrive: () => ipcRenderer.invoke('pos:drive:disconnect'),
  getTerminalConfig: () => ipcRenderer.invoke('pos:terminal:get-config'),
  saveTerminalConfig: (config: {
    mode: 'standalone' | 'primary-server' | 'client';
    terminalName: string;
    serverHost: string;
    serverPort: number;
  }) => ipcRenderer.invoke('pos:terminal:save-config', config),
  getLocalSystemCode: () => ipcRenderer.invoke('pos:terminal:get-system-code'),
  discoverLanServers: () => ipcRenderer.invoke('pos:terminal:discover-lan'),
  testServerConnection: (host: string, port: number) =>
    ipcRenderer.invoke('pos:terminal:test-connection', { host, port }),
  configureWindowsFirewall: (port?: number) =>
    ipcRenderer.invoke('pos:terminal:configure-firewall', port),
  getAppVersion: () => ipcRenderer.invoke('pos:app:get-version'),
  resolveCloseRequest: (shouldClose: boolean) =>
    ipcRenderer.invoke('pos:app:resolve-close', shouldClose),
  onCloseRequested: (listener: () => void) => {
    closeRequestListeners.add(listener);
    if (pendingCloseRequest) {
      pendingCloseRequest = false;
      listener();
    }
    return () => closeRequestListeners.delete(listener);
  },
  openExternal: (url: string) => ipcRenderer.invoke('pos:open-external', url),
  onUpdateStatus: (listener: (status: UpdateStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => listener(status);
    ipcRenderer.on('pos:updates:status', handler);
    return () => ipcRenderer.removeListener('pos:updates:status', handler);
  },
});
