// Node attaches a code, while Electron IPC and ACP can forward only the message.
export function isDiskFull(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOSPC') ||
    /(?:^|:\s*)ENOSPC(?:\s*:|$)/i.test(message);
}
