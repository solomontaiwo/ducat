export interface ArchiveKeyStatus {
  available: boolean;
  configured: boolean;
}

export interface DucatDesktopBridge {
  readonly platform: string;
  readonly version: string;
  saveFile(filename: string, bytes: Uint8Array): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  archiveKey: {
    status(uid: string): Promise<ArchiveKeyStatus>;
    get(uid: string): Promise<string | null>;
    set(uid: string, value: string): Promise<boolean>;
    remove(uid: string): Promise<void>;
  };
  onDeepLink(listener: (url: string) => void): () => void;
}
