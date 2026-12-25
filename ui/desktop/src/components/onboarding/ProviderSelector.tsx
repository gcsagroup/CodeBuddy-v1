import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Monitor,
  Plug,
} from 'lucide-react';
import { loopApi } from '../../../../../runtime/default-model.json';
import { acpErrorCode, acpErrorData } from '../../acp/errors';
import {
  acpCreateCustomProviderFromRequest,
  acpDiscoverCustomProviderModels,
  acpSaveDefaults,
} from '../../acp/providers';
import { useIntl } from '../../i18n';
import type { UpdateCustomProviderRequest } from '../../types/providers';
import { selectNativeText } from '../../utils/nativeLocalization';
import { NetworkAccessCancelled } from '../../utils/networkAccess';
import { WelcomeOrbit } from '../codepro/WelcomeOrbit';
import {
  connectionMessages,
  connectionNetworkReason,
} from '../settings/providers/connectionMessages';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { SearchableSelect } from '../ui/SearchableSelect';

type Service = 'loop' | 'custom' | 'local';
type Page = Service | 'other';
type Props = { onConfigured: () => void; onSkip?: () => void };
const localAddress = 'http://127.0.0.1:11434';

function useLabels() {
  const { locale } = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  return {
    t,
    other: t('Other model services', '其他模型服务', '其他模型服務'),
    custom: t('Custom connection', '自定义连接', '自訂連線'),
    local: t('Local Ollama', '本地 Ollama', '本機 Ollama'),
    back: t('Back', '返回', '返回'),
  };
}

function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const { back } = useLabels();
  return (
    <Button
      variant="ghost"
      type="button"
      disabled={disabled}
      className="absolute left-4 top-4 gap-1 text-[13px] text-control-muted"
      onClick={onClick}
    >
      <ArrowLeft aria-hidden />
      {back}
    </Button>
  );
}

export default function ProviderSelector({ onConfigured, onSkip }: Props) {
  const [page, setPage] = useState<Page>('loop');
  const labels = useLabels();
  const { t } = labels;
  const choices = [
    {
      id: 'custom',
      icon: Plug,
      hint: t(
        'Use an OpenAI-compatible API',
        '填写兼容 OpenAI 的服务地址和密钥',
        '填寫相容 OpenAI 的服務位址和金鑰'
      ),
    },
    {
      id: 'local',
      icon: Monitor,
      hint: t(
        'Connect to Ollama running on this computer',
        '连接本机已启动的 Ollama 服务',
        '連接本機已啟動的 Ollama 服務'
      ),
    },
  ] as const;

  return (
    <main
      className={`relative flex h-full min-h-0 w-full flex-col overflow-y-auto bg-background-primary bg-[radial-gradient(ellipse_55%_57%_at_50%_-17%,var(--color-choice),transparent)] px-5 text-text-primary ${page === 'loop' ? 'py-8 [@media(max-height:480px)]:py-4' : 'py-16 [@media(max-height:480px)]:pb-5'}`}
    >
      <div className="mx-auto my-auto w-full max-w-[368px] shrink-0">
        <div className="mb-8 flex flex-col items-center text-center [@media(max-height:480px)]:mb-4">
          {page === 'loop' && (
            <div className="mb-5 mt-1 scale-[1.2] [@media(max-height:480px)]:hidden">
              <WelcomeOrbit />
            </div>
          )}
          <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">
            {page === 'loop' ? 'CodeBuddy' : labels[page]}
          </h1>
          {page !== 'other' && (
            <p className="mt-2 text-sm leading-6 text-control-muted">
              {page === 'loop' &&
                t(
                  'Connect a model to get started',
                  '连接模型，开始第一个任务',
                  '連接模型，開始第一個任務'
                )}
              {page === 'custom' &&
                t(
                  'Enter the API details from your provider',
                  '使用服务商提供的 OpenAI 兼容接口',
                  '使用服務商提供的 OpenAI 相容介面'
                )}
              {page === 'local' &&
                t(
                  'Start Ollama and install a model first',
                  '请先启动 Ollama，并确保已下载模型',
                  '請先啟動 Ollama，並確認已下載模型'
                )}
            </p>
          )}
        </div>
        {page === 'other' ? (
          <div className="flex flex-col gap-3">
            <BackButton onClick={() => setPage('loop')} />
            {choices.map(({ id, icon: Icon, hint }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPage(id)}
                className="group flex w-full cursor-pointer items-center gap-3.5 rounded-xl border border-control-border p-4 text-left transition-colors hover:border-action/60 hover:bg-background-secondary focus-visible:ring-2 focus-visible:ring-action"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-action/10 text-choice-text">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold sm:text-[15px]">{labels[id]}</span>
                  <span className="mt-1 block text-[13px] leading-5 text-control-muted">
                    {hint}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-control-muted group-hover:text-choice-text"
                />
              </button>
            ))}
          </div>
        ) : (
          <ConnectionForm
            key={page}
            service={page}
            onOther={() => setPage('other')}
            onConfigured={onConfigured}
            onSkip={onSkip}
          />
        )}
      </div>
    </main>
  );
}

function ConnectionForm({
  service,
  onConfigured,
  onSkip,
  onOther,
}: Props & { service: Service; onOther: () => void }) {
  const intl = useIntl();
  const { t, custom, local } = useLabels();
  const isLoop = service === 'loop';
  const isLocal = service === 'local';
  const [address, setAddress] = useState(isLoop ? loopApi.apiUrl : isLocal ? localAddress : '');
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const modelField = useRef<HTMLDivElement>(null);
  const [models, setModels] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [created, setCreated] = useState<{ provider: string; model: string }>();
  const disabled = busy || Boolean(created);

  function resetDiscovery() {
    setModels([]);
    setSelected('');
    setError('');
  }

  function explain(cause: unknown) {
    if (cause instanceof NetworkAccessCancelled) return cause.message;
    const data = acpErrorData(cause);
    const status = data?.httpStatus;
    const diagnostic = data?.diagnostic;
    const codes =
      diagnostic && typeof diagnostic === 'object' && 'transportCodes' in diagnostic
        ? diagnostic.transportCodes
        : undefined;
    const transport = Array.isArray(codes) ? codes[0] : data?.networkCode;
    if (transport === 'ETIMEDOUT' || status === 408 || status === 504) {
      return isLocal
        ? t(
            'Ollama timed out. Check that the model has finished loading, then try again.',
            'Ollama 响应超时。请确认模型已加载完成，再重试。',
            'Ollama 回應逾時。請確認模型已載入完成，再重試。'
          )
        : t(
            'Request timed out. Check your network and retry.',
            '请求超时，请检查网络后重试。',
            '請求逾時，請檢查網路後重試。'
          );
    }
    const reason = connectionNetworkReason(transport, intl.locale);
    if (reason) return reason;
    if (status === 429) return intl.formatMessage(connectionMessages.rateLimited);
    if (status === 401) return intl.formatMessage(connectionMessages.invalidCredentials);
    if (status === 403) return intl.formatMessage(connectionMessages.permissionDenied);
    if (typeof status === 'number' && status >= 500)
      return intl.formatMessage(connectionMessages.serviceUnavailable);
    switch (acpErrorCode(cause)) {
      case 'custom_provider_api_key_required':
        return intl.formatMessage(connectionMessages.apiKeyRequiredForConnection);
      case 'custom_provider_invalid_credentials':
        return intl.formatMessage(connectionMessages.invalidCredentials);
      case 'custom_provider_permission_denied':
        return intl.formatMessage(connectionMessages.permissionDenied);
      case 'custom_provider_endpoint_unreachable':
        return intl.formatMessage(connectionMessages.endpointUnreachable);
      case 'custom_provider_model_list_unavailable':
        return intl.formatMessage(connectionMessages.modelListUnavailable);
      case 'custom_provider_no_models':
        return intl.formatMessage(connectionMessages.noModels);
      case 'custom_provider_invalid_url':
        return t(
          'Check the HTTP or HTTPS address. Remove credentials and query parameters.',
          '请填写完整的 HTTP 或 HTTPS 地址，不要包含密钥或查询参数。',
          '請填寫完整的 HTTP 或 HTTPS 位址，不要包含金鑰或查詢參數。'
        );
      case 'custom_provider_tools_unsupported':
      case 'custom_provider_model_unavailable':
        return t(
          'This model cannot run the test. Try another model.',
          '该模型未通过调用测试，请换一个模型。',
          '此模型未通過呼叫測試，請換一個模型。'
        );
      case 'custom_provider_credentials_not_verified':
        return t(
          'This address does not require a key. Check the address before continuing.',
          '该地址无需密钥也能访问，请核对服务地址。',
          '該位址無需金鑰也能存取，請核對服務位址。'
        );
      default:
        return t(
          'Connection failed. Check the service and try again.',
          '连接失败，请检查服务状态后重试。',
          '連線失敗，請檢查服務狀態後重試。'
        );
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || (!created && (!address.trim() || (isLoop && !key.trim())))) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    let connection = created;
    try {
      if (!connection) {
        const request: UpdateCustomProviderRequest = {
          engine: isLocal ? 'ollama_compatible' : 'openai_compatible',
          display_name: isLoop ? 'Loop API' : isLocal ? local : custom,
          api_url: address.trim(),
          api_key: key.trim(),
          requires_auth: Boolean(key.trim()),
          supports_streaming: true,
          auto_append_api_version: true,
          base_path: isLocal ? '/v1' : undefined,
          headers: {},
          models: [],
        };
        const available = models.length
          ? models
          : [
              ...new Set(
                (await acpDiscoverCustomProviderModels(request))
                  .map((id) => id.trim())
                  .filter(Boolean)
              ),
            ];
        if (!available.length) {
          setError(intl.formatMessage(connectionMessages.noModels));
          return;
        }
        if (!selected && available.length > 1) {
          setModels(available);
          setSelected(available[0]);
          return;
        }
        const model = selected || available[0];
        const result = await acpCreateCustomProviderFromRequest({
          ...request,
          models: [model, ...available.filter((id) => id !== model)],
        });
        connection = { provider: result.provider_name, model };
        setCreated(connection);
        setKey('');
      }
      await acpSaveDefaults(connection.provider, connection.model);
      onConfigured();
    } catch (cause) {
      setError(
        connection
          ? t(
              'Connection saved. Retry setting the default model.',
              '连接已保存，设置默认模型失败。请重试。',
              '連線已儲存，設定預設模型失敗。請重試。'
            )
          : explain(cause)
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const visibility = show
    ? t('Hide key', '隐藏密钥', '隱藏金鑰')
    : t('Show key', '显示密钥', '顯示金鑰');
  return (
    <form aria-busy={busy} onSubmit={submit} className="flex flex-col gap-4">
      {!isLoop && !created && <BackButton onClick={onOther} disabled={busy} />}
      {onSkip && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onSkip}
          className="absolute right-4 top-4 text-[13px] text-control-muted hover:text-text-primary"
        >
          {t('Set up later', '稍后设置', '稍後設定')}
        </Button>
      )}
      {!isLoop && (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="setup-address">
            {t('API address', '服务地址', '服務位址')}
          </label>
          <Input
            id="setup-address"
            type="url"
            autoComplete="off"
            spellCheck={false}
            className="h-[46px] rounded-[10px]"
            value={address}
            disabled={disabled}
            placeholder={isLocal ? localAddress : 'https://api.example.com/v1'}
            onChange={(e) => {
              setAddress(e.target.value);
              resetDiscovery();
            }}
          />
        </div>
      )}
      {!isLocal && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="setup-key"
              className="flex items-center gap-2 text-sm font-semibold sm:text-[15px]"
            >
              {isLoop
                ? t('Loop API key', 'Loop API 密钥', 'Loop API 金鑰')
                : t('API key (optional)', 'API 密钥（可选）', 'API 金鑰（選填）')}
              {isLoop && (
                <span className="rounded-md bg-action/10 px-1.5 py-0.5 text-[11px] font-medium text-choice-text">
                  {t('Recommended', '推荐', '推薦')}
                </span>
              )}
            </label>
            {isLoop && (
              <Button
                variant="link"
                type="button"
                disabled={disabled}
                onClick={() => void window.electron.openExternal(loopApi.keysUrl)}
                className="h-6 gap-1 px-0 text-[13px] sm:text-sm has-[>svg]:px-0"
              >
                {t('Get API key', '获取密钥', '取得金鑰')}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
          <div className="relative">
            <KeyRound
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-control-muted"
            />
            <Input
              id="setup-key"
              type={show ? 'text' : 'password'}
              disabled={disabled}
              value={key}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="off"
              aria-describedby="setup-note"
              placeholder={
                isLoop
                  ? t('Paste your Loop API key', '粘贴你的密钥', '貼上你的金鑰')
                  : t('Leave blank if not required', '服务无需密钥时可留空', '服務無需金鑰時可留空')
              }
              className="h-[46px] rounded-[10px] pl-10 pr-12 [&::-ms-reveal]:hidden"
              onChange={(e) => {
                setKey(e.target.value);
                resetDiscovery();
              }}
            />
            <Button
              type="button"
              variant="ghost"
              shape="round"
              disabled={disabled}
              aria-label={visibility}
              title={visibility}
              onClick={() => setShow(!show)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-control-muted"
            >
              {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </Button>
          </div>
        </div>
      )}
      {models.length > 1 && (
        <div ref={modelField} className="min-w-0 scroll-mt-[216px] scroll-mb-3 space-y-2">
          <label className="block text-sm font-medium" htmlFor="setup-model">
            {t('Choose a default model', '选择默认模型', '選擇預設模型')}
          </label>
          <SearchableSelect
            id="setup-model"
            settingsMenu
            menuHeight={216}
            menuPlacement="top"
            onMenuOpenChange={(open) => {
              if (open) modelField.current?.scrollIntoView?.({ block: 'nearest' });
            }}
            disabled={disabled}
            value={selected}
            menuPortalTarget={document.body}
            className="h-11 w-full rounded-xl border border-control-border bg-background-primary px-3 text-sm"
            onValueChange={(id) => {
              setSelected(id);
              setError('');
            }}
          >
            {models.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </SearchableSelect>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-text-danger/20 bg-text-danger/5 px-3 py-2.5 text-[13px] leading-5 text-text-danger"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}
      <Button
        type="submit"
        className="mt-1 h-[45px] w-full rounded-[10px] bg-linear-to-b from-white/5 to-black/5 text-sm font-semibold shadow-sm sm:text-[15px]"
        disabled={busy || (!created && (!address.trim() || (isLoop && !key.trim())))}
      >
        {busy ? (
          <>
            <LoaderCircle aria-hidden className="animate-spin" />
            {isLocal
              ? t('Checking Ollama…', '正在验证本地模型…', '正在驗證本機模型…')
              : t('Connecting…', '正在连接…', '正在連線…')}
          </>
        ) : (
          <>
            {created
              ? t('Retry', '重试', '重試')
              : t('Verify and enter', '验证并进入', '驗證並進入')}
            <ArrowRight aria-hidden />
          </>
        )}
      </Button>
      <p
        id="setup-note"
        className="flex justify-center gap-1.5 text-xs leading-5 sm:text-[13px] text-control-muted/90"
      >
        <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {isLoop
          ? t(
              'Your key is stored on this device. Verification may incur a charge.',
              '密钥存于本机，验证可能产生费用。',
              '金鑰存於本機，驗證可能產生費用。'
            )
          : isLocal
            ? t(
                'A test request will be sent to this address. The first load may take a moment.',
                '将向此地址发送测试请求，首次加载可能较慢。',
                '將向此位址傳送測試請求，首次載入可能較慢。'
              )
            : t(
                'Only use a trusted address. Verification sends your key to this service and may incur a small charge.',
                '请确认地址可信。验证会发送已填密钥，可能产生费用。',
                '請確認位址可信。驗證會傳送已填金鑰，可能產生費用。'
              )}
      </p>
      {isLoop && !created && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onOther}
          className="-mt-1 self-center text-sm text-control-muted hover:text-text-primary"
        >
          {t('Use another model service', '使用其他模型服务', '使用其他模型服務')}
        </Button>
      )}
    </form>
  );
}
