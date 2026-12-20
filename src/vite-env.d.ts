/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_ENABLE_ENCRYPTED_VAULT?: string;
  readonly VITE_ENABLE_SOCIAL_AUTH?: string;
  readonly VITE_ENABLE_IOS_SOCIAL_AUTH?: string;
  readonly VITE_ENABLE_DESKTOP_SOCIAL_AUTH?: string;
  readonly VITE_ENABLE_APPLE_REVOCATION?: string;
  readonly VITE_ENABLE_ACCOUNT_DELETION?: string;
  readonly VITE_DESKTOP_WEB_URL?: string;
  readonly VITE_IOS_DOWNLOAD_URL?: string;
  readonly VITE_APP_VERSION?: string;
  readonly VITE_APP_ENV?: string;
  readonly VITE_APP_STORE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface DucatDesktopArchiveKeyBridge {
  status(uid: string): Promise<{ available: boolean; configured: boolean }>;
  get(uid: string): Promise<string | null>;
  set(uid: string, value: string): Promise<boolean>;
  remove(uid: string): Promise<void>;
}

interface DucatDesktopBridge {
  readonly platform: string;
  readonly version: string;
  saveFile(filename: string, bytes: Uint8Array): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  archiveKey: DucatDesktopArchiveKeyBridge;
  onDeepLink(listener: (url: string) => void): () => void;
}

interface Window {
  ducatDesktop?: DucatDesktopBridge;
}
