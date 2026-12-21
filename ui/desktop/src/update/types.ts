export type UpdateChannel = 'stable' | 'preview';
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';
export type DownloadProgress = {
  received: number;
  total: number;
  bytesPerSecond: number;
  retry?: number;
};
export type UpdateState = {
  phase: UpdatePhase;
  currentVersion: string;
  channel: UpdateChannel;
  version?: string;
  notes?: string;
  percent?: number;
  transfer?: DownloadProgress;
  error?: string;
  checkStatus?: 'waiting' | 'checking' | 'success' | 'failed' | 'disabled' | 'network-blocked';
  lastCheckedAt?: number;
  nextCheckAt?: number;
  checkError?: string;
  checkRetryable?: boolean;
};
export type UpdateArtifact = {
  platform: 'win32' | 'darwin';
  arch: 'x64' | 'arm64';
  name: string;
  size: number;
  sha256: string;
};
export type UpdateManifest = {
  schemaVersion: 1;
  version: string;
  artifacts: UpdateArtifact[];
};
