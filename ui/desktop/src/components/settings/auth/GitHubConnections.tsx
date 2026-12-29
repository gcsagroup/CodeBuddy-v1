import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { getConfiguredExtensions, testConfigExtension } from '../../../acp/extensions';
import { GITHUB_VERIFICATION_URI } from '../../../github/githubCliTypes';
import type { GitHubCliChallenge, GitHubCliStatus } from '../../../github/githubCliTypes';
import { defineMessages, useIntl } from '../../../i18n';
import { Button } from '../../ui/button';
import { ConfirmationModal } from '../../ui/ConfirmationModal';
import { connectGitHubMcp, disconnectGitHubMcp } from '../../../acp/diagnostics';
import { selectNativeText } from '../../../utils/nativeLocalization';

const messages = defineMessages({
  restartRequired: {
    id: 'githubConnections.restartRequired',
    defaultMessage:
      'The desktop app is still running an older version. Restart CodeBuddy to enable GitHub sign-in.',
  },
  restart: { id: 'githubConnections.restart', defaultMessage: 'Restart CodeBuddy' },
  check: { id: 'githubConnections.check', defaultMessage: 'Check connection' },
  checking: { id: 'githubConnections.checking', defaultMessage: 'Checking connections…' },
  connected: { id: 'githubConnections.connected', defaultMessage: 'GitHub account: {login}' },
  disconnected: {
    id: 'githubConnections.disconnected',
    defaultMessage: 'Sign in to use GitHub.',
  },
  unavailable: {
    id: 'githubConnections.unavailable',
    defaultMessage: 'Install GitHub CLI to sign in with your browser.',
  },
  failed: {
    id: 'githubConnections.failed',
    defaultMessage: 'Connection check failed. Check your network or sign in again.',
  },
  login: { id: 'githubConnections.login', defaultMessage: 'Connect GitHub' },
  logout: { id: 'githubConnections.logout', defaultMessage: 'Sign out' },
  logoutTitle: { id: 'githubConnections.logoutTitle', defaultMessage: 'Sign out of GitHub?' },
  logoutMessage: {
    id: 'githubConnections.logoutMessage',
    defaultMessage:
      'Sign out {login} from the local GitHub CLI. Other tools using this CLI account will also be affected. Separately configured GitHub MCP credentials will remain unchanged.',
  },
  logoutFailed: {
    id: 'githubConnections.logoutFailed',
    defaultMessage:
      'Sign-out failed. Refresh the connection and try again. Accounts provided by environment variables must be removed from the launch environment.',
  },
  dismiss: { id: 'githubConnections.dismiss', defaultMessage: 'Cancel' },
  install: { id: 'githubConnections.install', defaultMessage: 'Get GitHub CLI' },
  instructions: {
    id: 'githubConnections.instructions',
    defaultMessage:
      'Copy this one-time code and authorize GitHub CLI in your browser. The account is shared with your local GitHub CLI.',
  },
  copy: { id: 'githubConnections.copy', defaultMessage: 'Copy code' },
  open: { id: 'githubConnections.open', defaultMessage: 'Open GitHub' },
  cancel: { id: 'githubConnections.cancel', defaultMessage: 'Cancel sign-in' },
  waiting: {
    id: 'githubConnections.waiting',
    defaultMessage: 'Waiting for browser authorization…',
  },
  loginFailed: {
    id: 'githubConnections.loginFailed',
    defaultMessage: 'Sign-in was not completed or expired. Check your connection and try again.',
  },
  mcpConnected: {
    id: 'githubConnections.mcpConnected',
    defaultMessage: 'GitHub MCP: connection verified',
  },
  mcpFailed: {
    id: 'githubConnections.mcpFailed',
    defaultMessage: 'GitHub MCP: connection failed. Check its credentials in Toolbox.',
  },
  mcpOff: { id: 'githubConnections.mcpOff', defaultMessage: 'GitHub MCP: disabled' },
  mcpMissing: { id: 'githubConnections.mcpMissing', defaultMessage: 'GitHub MCP: not configured' },
});
// Bound display checks independently of a remote MCP server's tool execution timeout.
function connectionCheck<T>(operation: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Connection check timed out')), 25_000);
    operation.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

type McpState = 'connected' | 'failed' | 'off' | 'missing';
function hasLoginBridge(): boolean {
  return [
    'githubCliStatus',
    'githubCliLoginStart',
    'githubCliLoginPoll',
    'githubCliLoginCancel',
  ].every(
    (method) => typeof window.electron[method as keyof typeof window.electron] === 'function'
  );
}
function isMissingLoginHandler(error: unknown): boolean {
  return (
    error instanceof Error &&
    /No handler registered for ['"]github-cli-(?:status|login-start|login-poll|login-cancel|logout|switch)['"]/.test(
      error.message
    )
  );
}

export default function GitHubConnections({
  allowLogin,
  manageAccounts = false,
  onConnected,
  onBusyChange,
}: {
  allowLogin: boolean;
  manageAccounts?: boolean;
  onConnected?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const intl = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(intl.locale, en, cn, tw);
  const [connectingMcp, setConnectingMcp] = useState(false);
  const [mcpConnectError, setMcpConnectError] = useState<string | null>(null);
  const mcpConnectPending = useRef(false);
  const [status, setStatus] = useState<GitHubCliStatus | null>(null);
  const [mcp, setMcp] = useState<McpState | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingAccount, setCheckingAccount] = useState(false);
  const [starting, setStarting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutAccount, setLogoutAccount] = useState<string | null>(null);
  const [accountError, setAccountError] = useState('');
  const logoutPending = useRef(false);
  const [challenge, setChallenge] = useState<GitHubCliChallenge | null>(null);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  const flow = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    onBusyChange?.(checking || starting || signingOut || connectingMcp || !!challenge);
    return () => onBusyChange?.(false);
  }, [checking, starting, signingOut, connectingMcp, challenge, onBusyChange]);
  const connectAccount = useCallback(
    async (login: string | undefined) => {
      if (mcpConnectPending.current || !login) return;
      mcpConnectPending.current = true;
      setConnectingMcp(true);
      setMcp(null);
      setMcpConnectError(null);
      // Invalidate an older check before its result can replace this action's receipt.
      ++generation.current;
      try {
        const result = await connectGitHubMcp(login);
        if (mounted.current) {
          if (result.success) {
            setMcp('connected');
            onConnected?.();
          } else {
            setMcp('failed');
            setMcpConnectError(result.code ?? 'connection_failed');
          }
        }
      } catch {
        if (mounted.current) {
          setMcp('failed');
          setMcpConnectError('connection_failed');
        }
      } finally {
        mcpConnectPending.current = false;
        if (mounted.current) {
          setConnectingMcp(false);
          setChecking(false);
          setCheckingAccount(false);
        }
      }
    },
    [onConnected]
  );
  const check = useCallback(
    async (forceConnect = false, interactive = false) => {
      const allowed = interactive ? await window.electron.requestNetworkAccess() : await window.electron.getSetting('networkAccessAllowed');
      if (!allowed || !mounted.current) return;
      if (logoutPending.current || mcpConnectPending.current) return;
      const current = ++generation.current;
      setChecking(true);
      setCheckingAccount(true);
      const apply = () => mounted.current && generation.current === current;
      let account: GitHubCliStatus | undefined;
      let reconnect = false;
      await Promise.all([
        (async () => {
          let next: GitHubCliStatus;
          try {
            next = hasLoginBridge()
              ? await connectionCheck(window.electron.githubCliStatus())
              : { state: 'restart_required' };
          } catch (error) {
            next = { state: isMissingLoginHandler(error) ? 'restart_required' : 'check_failed' };
          }
          if (apply()) {
            account = next;
            setStatus(next);
            setCheckingAccount(false);
          }
        })(),
        (async () => {
          let next: McpState;
          try {
            const { extensions } = await connectionCheck(getConfiguredExtensions());
            const github = extensions.find(
              (entry) => entry.configKey === 'github_official' || entry.name === 'github_official'
            );
            reconnect =
              !!github?.enabled &&
              github.type === 'streamable_http' &&
              github.uri === 'https://api.githubcopilot.com/mcp/';
            next = !github
              ? 'missing'
              : !github.enabled
                ? 'off'
                : (await connectionCheck(testConfigExtension(github))).success
                  ? 'connected'
                  : 'failed';
          } catch {
            next = 'failed';
          }
          if (apply()) setMcp(next);
          if (next === 'connected') reconnect = false;
        })(),
      ]);
      if (apply() && allowLogin && (reconnect || forceConnect) && account?.state === 'connected') {
        await connectAccount(account.login);
        return;
      }
      if (apply()) setChecking(false);
    },
    [allowLogin, connectAccount]
  );
  useEffect(() => {
    mounted.current = true;
    void check();
    return () => {
      mounted.current = false;
      if (flow.current)
        void window.electron.githubCliLoginCancel(flow.current).catch(() => undefined);
      flow.current = null;
    };
    // Connections are checked on entry and on explicit refresh.
  }, [check]);
  useEffect(() => {
    if (!challenge) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        if (Date.now() >= challenge.expiresAt) throw new Error('Expired');
        const result = await window.electron.githubCliLoginPoll(challenge.flowId);
        if (disposed || flow.current !== challenge.flowId) return;
        if (result.state === 'pending') {
          timer = setTimeout(() => void poll(), 2000);
          return;
        }
        flow.current = null;
        setChallenge(null);
        if (result.state !== 'connected' || !result.login) {
          setFailed(true);
          return;
        }
        setStatus({ ...result, state: 'connected' });
        if (status?.login && status.login !== result.login) {
          setMcp(null);
          setChecking(true);
          try {
            await disconnectGitHubMcp(status.login);
          } catch {
            if (mounted.current) {
              setChecking(false);
              setAccountError('sync');
            }
            return;
          }
        }
        // This login was explicitly started by Connect GitHub. Finish the same
        // connection flow without requiring a second credentials setup step.
        await connectAccount(result.login);
      } catch {
        if (!disposed && flow.current === challenge.flowId) {
          void window.electron.githubCliLoginCancel(challenge.flowId).catch(() => undefined);
          flow.current = null;
          setChallenge(null);
          setFailed(true);
        }
      }
    };
    timer = setTimeout(() => void poll(), 2000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [challenge, connectAccount, status?.login]);
  const start = async () => {
    if (!hasLoginBridge()) {
      setStatus({ state: 'restart_required' });
      setFailed(false);
      return;
    }
    setAccountError('');
    setStarting(true);
    setFailed(false);
    try {
      if (!await window.electron.requestNetworkAccess()) return;
      const next = await window.electron.githubCliLoginStart();
      if (!mounted.current) {
        await window.electron.githubCliLoginCancel(next.flowId);
        return;
      }
      flow.current = next.flowId;
      setChallenge(next);
      // The official CLI owns the OAuth flow; only the fixed device page is opened here.
      await window.electron.openExternal(GITHUB_VERIFICATION_URI);
    } catch (error) {
      if (mounted.current) {
        if (isMissingLoginHandler(error)) {
          setStatus({ state: 'restart_required' });
          setFailed(false);
        } else setFailed(true);
      }
    } finally {
      if (mounted.current) setStarting(false);
    }
  };
  const cancel = async () => {
    const id = flow.current;
    flow.current = null;
    setChallenge(null);
    if (id)
      await window.electron.githubCliLoginCancel(id).catch(() => {
        if (mounted.current) setFailed(true);
      });
  };
  const changeAccount = async (login: string, target?: string) => {
    if (logoutPending.current || mcpConnectPending.current) return;
    const operation = target ? window.electron.githubCliSwitch : window.electron.githubCliLogout;
    if (typeof operation !== 'function') {
      setStatus({ state: 'restart_required' });
      setLogoutAccount(null);
      return;
    }
    logoutPending.current = true;
    ++generation.current;
    setSigningOut(true);
    setAccountError('');
    let changed = false;
    try {
      const next = target
        ? await window.electron.githubCliSwitch(login, target)
        : await window.electron.githubCliLogout(login);
      changed = true;
      if (mounted.current) {
        setStatus(next);
        setMcpConnectError(null);
      }
      const removed = await disconnectGitHubMcp(login);
      if (mounted.current && removed) setMcp('missing');
      if (target) {
        if (next.state !== 'connected' || next.login !== target) {
          if (mounted.current) setAccountError('switch');
        } else {
          await connectAccount(target);
        }
      }
    } catch (error) {
      if (mounted.current) {
        if (changed) {
          setMcp(null);
          setAccountError('sync');
        } else if (isMissingLoginHandler(error)) setStatus({ state: 'restart_required' });
        else setAccountError(target ? 'switch' : 'logout');
      }
    } finally {
      logoutPending.current = false;
      if (mounted.current) {
        setSigningOut(false);
        setLogoutAccount(null);
      }
    }
  };
  const busy = checking || starting || signingOut || connectingMcp;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 text-sm">
      <div aria-live="polite" className="min-w-0 flex-1 basis-56 break-words">
        {status && (
          <p>
            {intl.formatMessage(
              status.state === 'restart_required'
                ? messages.restartRequired
                : status.state === 'connected'
                  ? messages.connected
                  : status.state === 'unavailable'
                    ? messages.unavailable
                    : status.state === 'disconnected'
                      ? messages.disconnected
                      : messages.failed,
              { login: status.login ?? '' }
            )}
          </p>
        )}
        {checking || connectingMcp ? (
          <p role="status" className="mt-1 text-text-secondary">
            {t('Connecting…', '连接中…', '連線中…')}
          </p>
        ) : (
          mcp &&
          !mcpConnectError &&
          (mcp === 'connected' || status?.state === 'connected') && (
            <p className="mt-1 text-text-secondary">
              {mcp === 'connected'
                ? manageAccounts
                  ? status?.state === 'disconnected'
                    ? t('Chat tools use separate GitHub credentials.', '聊天工具仍通过独立凭据连接 GitHub。', '聊天工具仍透過獨立憑證連線 GitHub。')
                    : t('GitHub chat tools connected', 'GitHub 聊天工具已连接', 'GitHub 聊天工具已連線')
                  : t('GitHub: connected', 'GitHub：已连接', 'GitHub：已連線')
                : mcp === 'off'
                  ? t('GitHub: not connected', 'GitHub：未连接', 'GitHub：未連線')
                  : mcp === 'missing'
                    ? t('GitHub: not connected', 'GitHub：未连接', 'GitHub：未連線')
                    : t(
                        'GitHub: connection failed. Check the network and reconnect.',
                        'GitHub：连接失败，请检查网络后重新连接。',
                        'GitHub：連線失敗，請檢查網路後重新連線。'
                      )}
            </p>
          )
        )}
      </div>
      {allowLogin &&
        status?.state === 'connected' &&
        mcp !== 'connected' &&
        !challenge &&
        !checking &&
        !connectingMcp && (
          <div className="min-w-0 max-w-full space-y-2">
            <Button
              size="sm"
              variant="outline"
              disabled={checking || connectingMcp || signingOut || starting}
              onClick={() => void check(true, true)}
            >
              {connectingMcp
                ? t('Connecting…', '连接中…', '連線中…')
                : t('Connect GitHub', '连接 GitHub', '連線 GitHub')}
            </Button>
            {mcpConnectError && (
              <p role="alert" className="max-w-xs text-sm text-red-700 dark:text-red-300">
                {mcpConnectError === 'account_changed'
                  ? t(
                      'The account changed. Check the connection and try again.',
                      '账号已变化，请检查连接后重试。',
                      '帳號已變更，請檢查連線後重試。'
                    )
                  : mcpConnectError === 'independent_credentials'
                    ? t('Chat uses separate GitHub credentials. Manage them in Toolbox.', '聊天使用独立的 GitHub 凭据，可在工具箱管理。', '聊天使用獨立的 GitHub 憑證，可在工具箱管理。')
                  : mcpConnectError === 'endpoint_changed'
                    ? t(
                        'This extension uses a custom endpoint. Configure it in Toolbox.',
                        '此扩展使用自定义地址，请在工具箱配置。',
                        '此擴充功能使用自訂位址，請在工具箱設定。'
                      )
                    : t(
                        'GitHub connection was not completed. Check network access and account permissions, then retry.',
                        'GitHub 连接未完成，请检查网络和账号权限后重试。',
                        'GitHub 連線未完成，請檢查網路與帳號權限後重試。'
                      )}
              </p>
            )}
          </div>
        )}
      {challenge ? (
        <div className="w-full space-y-3 rounded-lg border border-border-primary bg-background-secondary p-3">
          <p>{intl.formatMessage(messages.instructions)}</p>
          <code className="block select-all font-mono text-lg">{challenge.userCode}</code>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(challenge.userCode).catch(() => setFailed(true))
              }
            >
              <Copy className="h-4 w-4" />
              {intl.formatMessage(messages.copy)}
            </Button>
            <Button
              size="sm"
              onClick={() => void window.electron.openExternal(GITHUB_VERIFICATION_URI)}
            >
              <ExternalLink className="h-4 w-4" />
              {intl.formatMessage(messages.open)}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void cancel()}>
              {intl.formatMessage(messages.cancel)}
            </Button>
          </div>
          <p role="status">{intl.formatMessage(messages.waiting)}</p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {status?.state === 'check_failed' && (
            <Button
              size="sm"
              variant="outline"
              disabled={checking || starting || signingOut || connectingMcp}
              onClick={() => void check(false, true)}
            >
              <RefreshCw className="h-4 w-4" />
              {intl.formatMessage(checking ? messages.checking : messages.check)}
            </Button>
          )}
          {manageAccounts && allowLogin && status?.state === 'connected' && status.login && (
            <>
              {!!status.otherLogins?.length && (
                <select
                  aria-label={t('Switch account', '切换账号', '切換帳號')}
                  className="max-w-48 truncate rounded-lg border border-border-primary bg-transparent px-2 text-sm"
                  disabled={busy}
                  value=""
                  onChange={(event) => void changeAccount(status.login!, event.target.value)}
                >
                  <option disabled value="">{t('Switch account', '切换账号', '切換帳號')}</option>
                  {status.otherLogins.map(login => <option key={login} value={login}>{login}</option>)}
                </select>
              )}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void start()}>
                {t('Add account', '添加账号', '新增帳號')}
              </Button>
            </>
          )}
          {status?.state === 'connected' && status.login && (
            <Button
              size="sm"
              variant="outline"
              disabled={checking || starting || signingOut || connectingMcp}
              onClick={() => {
                setAccountError('');
                setLogoutAccount(status.login!);
              }}
            >
              <LogOut className="h-4 w-4" />
              {intl.formatMessage(messages.logout)}
            </Button>
          )}
          {allowLogin &&
            status?.state !== 'connected' &&
            status?.state !== 'unavailable' &&
            status?.state !== 'restart_required' && (
              <Button
                size="sm"
                disabled={checkingAccount || starting || signingOut || connectingMcp}
                onClick={() => void start()}
              >
                {starting && <Loader2 className="h-4 w-4 animate-spin" />}
                {intl.formatMessage(messages.login)}
              </Button>
            )}
          {allowLogin && status?.state === 'unavailable' && (
            <Button
              size="sm"
              onClick={() => void window.electron.openExternal('https://cli.github.com/')}
            >
              {intl.formatMessage(messages.install)}
            </Button>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="w-full text-red-700 dark:text-red-300">
          {intl.formatMessage(messages.loginFailed)}
        </p>
      )}
      {accountError && (
        <p role="alert" className="w-full text-red-700 dark:text-red-300">
          {accountError === 'switch'
            ? t('Could not switch GitHub accounts. Check the active account.', '切换失败，请核对当前 GitHub 账号。', '切換失敗，請核對目前的 GitHub 帳號。')
            : accountError === 'sync'
              ? t('GitHub account changed. Recheck the chat connection.', 'GitHub 账号已更改，请重新检查聊天连接。', 'GitHub 帳號已變更，請重新檢查聊天連線。')
              : intl.formatMessage(messages.logoutFailed)}
        </p>
      )}
      <ConfirmationModal
        isOpen={logoutAccount !== null}
        title={intl.formatMessage(messages.logoutTitle)}
        message={intl.formatMessage(messages.logoutMessage, { login: logoutAccount ?? '' })}
        confirmLabel={intl.formatMessage(messages.logout)}
        cancelLabel={intl.formatMessage(messages.dismiss)}
        isSubmitting={signingOut}
        onConfirm={() => { if (logoutAccount) void changeAccount(logoutAccount); }}
        onCancel={() => {
          if (!logoutPending.current) setLogoutAccount(null);
        }}
      />
    </div>
  );
}
