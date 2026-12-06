import type { UpdateStatus } from '../../electron/updateStatus';
import type { AppScreenMode, LanDiscoveredServer, TerminalConfig } from './pos';

declare global {
  interface Window {
    electronAPI?: {
      isElectron: boolean;
      chooseProductImage: () => Promise<string | null>;
      readProductImage: (imagePath: string) => Promise<string>;
      listPrinters: () => Promise<Array<{ name: string; displayName: string }>>;
      printReceipt: (options?: {
        silent?: boolean;
        printerName?: string;
        pageSize?: { width: number; height: number };
        html?: string;
        copies?: number;
        scaling?: 'fit-to-page' | 'actual-size';
        exactPageSize?: boolean;
        orientation?: 'auto' | 'portrait' | 'landscape';
      }) => Promise<{ ok: boolean; error?: string }>;
      exportPdf: (options: { fileName: string }) => Promise<{ canceled: boolean; filePath?: string }>;
      exportDesignPdf: (options: {
        fileName: string;
        html: string;
        pageSize: { width: number; height: number };
      }) => Promise<{ canceled: boolean; filePath?: string }>;
      shareReceiptToWhatsApp: (options: { phone: string; receiptNumber: string }) =>
        Promise<{ canceled: boolean; filePath?: string }>;
      getUpdateStatus: () => Promise<UpdateStatus>;
      checkForUpdates: () => Promise<UpdateStatus>;
      downloadUpdate: () => Promise<UpdateStatus>;
      installUpdate: () => Promise<{ cancelled: boolean }>;
      setDefaultScreenMode: (mode: AppScreenMode) => Promise<void>;
      getCustomerDisplayStatus: () => Promise<boolean>;
      getCustomerDisplayInfo?: () => Promise<{
        enabled: boolean;
        isOpen: boolean;
        hasSecondaryDisplay: boolean;
        secondaryDisplayResolution: string | null;
      }>;
      setCustomerDisplayEnabled?: (enabled: boolean) => Promise<{
        enabled: boolean;
        isOpen: boolean;
        hasSecondaryDisplay: boolean;
        secondaryDisplayResolution: string | null;
      }>;
      setCustomerDisplayOpen: (open: boolean) => Promise<boolean>;
      setCustomerDisplayPreviewOpen?: (open: boolean) => Promise<boolean>;
      onCustomerDisplayStatus: (listener: (open: boolean) => void) => () => void;
      getBackupDirectory: () => Promise<string>;
      getBackupConfiguration: () => Promise<{
        directory: string;
        mode: 'on-close' | 'manual' | 'scheduled';
        scheduledTime: string;
      }>;
      setBackupConfiguration: (configuration: {
        mode: 'on-close' | 'manual' | 'scheduled';
        scheduledTime: string;
      }) => Promise<{
        directory: string;
        mode: 'on-close' | 'manual' | 'scheduled';
        scheduledTime: string;
      }>;
      chooseBackupDirectory: () => Promise<string | null>;
      createDatabaseBackup: () => Promise<{ filePath: string; googleDriveUploaded: boolean }>;
      getGoogleDriveStatus: () => Promise<{ clientId: string; connected: boolean }>;
      connectGoogleDrive: (clientId: string) => Promise<{ clientId: string; connected: boolean }>;
      disconnectGoogleDrive: () => Promise<{ clientId: string; connected: boolean }>;
      getTerminalConfig: () => Promise<TerminalConfig>;
      saveTerminalConfig: (config: TerminalConfig) => Promise<TerminalConfig>;
      getLocalSystemCode: () => Promise<string>;
      discoverLanServers: () => Promise<LanDiscoveredServer[]>;
      testServerConnection: (host: string, port: number) => Promise<{
        ok: boolean;
        storeName?: string;
        primarySystemCode?: string;
        serverVersion?: string;
        minClientShellVersion?: string;
        dbEngine?: string;
        error?: string;
      }>;
      configureWindowsFirewall: (port?: number) => Promise<{ ok: boolean; message: string }>;
      getAppVersion: () => Promise<string>;
      openExternal?: (url: string) => Promise<void>;
      resolveCloseRequest: (shouldClose: boolean) => Promise<boolean>;
      onCloseRequested: (listener: () => void) => () => void;
      onUpdateStatus: (listener: (status: UpdateStatus) => void) => () => void;
    };
  }
}

export {};
