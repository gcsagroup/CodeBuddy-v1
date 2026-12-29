import { getAcpClient } from './acpConnection';
import type { DiagnosticsLevel, DiagnosticsReport } from '../types/diagnostics';

export async function getDiagnosticsReport(
  sessionId: string,
  level: DiagnosticsLevel
): Promise<DiagnosticsReport> {
  const client = await getAcpClient();
  const response = await client.goose.diagnosticsGet_unstable({
    sessionId,
    level,
  });
  return response.report as DiagnosticsReport;
}

const githubConnections = new Map<string, Promise<{ success: boolean; code?: string }>>();

export async function disconnectGitHubMcp(login: string): Promise<boolean> {
  const client = await getAcpClient();
  const result = await client.extMethod('_goose/unstable/github/mcp/disconnect', { login }) as {
    success?: boolean; removed?: boolean;
  };
  if (!result.success) throw new Error('GitHub disconnect failed');
  return result.removed === true;
}

export function connectGitHubMcp(login: string, background = false): Promise<{ success: boolean; code?: string }> {
  const pending = githubConnections.get(login);
  if (pending) return pending;
  const operation = connectAccount(login, background).finally(() => githubConnections.delete(login));
  githubConnections.set(login, operation);
  return operation;
}

async function connectAccount(login: string, background: boolean): Promise<{ success: boolean; code?: string }> {
  const client = await getAcpClient();
  const result = (await client.extMethod('_goose/unstable/github/mcp/connect', { login, ...(background && { _meta: { background } }) })) as {
    success?: unknown;
    code?: unknown;
  };
  if (typeof result?.success !== 'boolean') throw new Error('Invalid GitHub connection result');
  return {
    success: result.success,
    code: typeof result.code === 'string' ? result.code : undefined,
  };
}
