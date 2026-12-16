import { connectionLabels } from '../../ui/ModelName';
import { SearchableSelect } from '../../ui/SearchableSelect';
import { useEffect, useId, useRef, useState } from 'react';
import { ScanEye, CheckCircle2, CircleAlert, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { acpErrorData } from '../../../utils/conversionUtils';
import { checkImageInput, type ImageCheckState } from '../../../acp/modelCapabilities';
import {
  readCodeProModelRouting,
  saveCodeProModelRouting,
  DISABLED_CODEPRO_MODEL_ROUTING,
  type CodeProVisionRoute,
} from '../../../acp/codeproModelRouting';
import type { ProviderDetails } from '../../../types/providers';
import { t } from './mediaServices';

const modes = ['auto', 'always', 'disabled'] as const;
const modeLabel = (mode: CodeProVisionRoute['mode']) =>
  ({
    always: t('Dedicated model', '专用模型识图', '專用模型識圖'),
    auto: t('Main model first', '主模型优先', '主模型優先'),
    disabled: t('Main model only', '仅用主模型', '僅用主模型'),
  })[mode];
const modeDescription = (mode: CodeProVisionRoute['mode']) =>
  ({
    auto: t(
      'Use a backup if image support is unconfirmed.',
      '主模型未确认支持识图时，使用备用模型。',
      '主模型未確認支援識圖時，使用備用模型。'
    ),
    always: t(
      'A dedicated model reads images for the main model.',
      '专用模型识别图片，主模型根据结果回答。',
      '專用模型辨識圖片，主模型根據結果回答。'
    ),
    disabled: t(
      'Never send images to a backup model.',
      '仅由主模型识图，不使用备用模型。',
      '僅由主模型識圖，不使用備用模型。'
    ),
  })[mode];
const modelKey = (route: Pick<CodeProVisionRoute, 'providerId' | 'modelId'>) =>
  JSON.stringify([route.providerId, route.modelId]);

function checkLabel(state: ImageCheckState | 'checking' | 'reading') {
  switch (state) {
    case 'reading': return t('Checking saved result…', '正在读取验证记录…', '正在讀取驗證記錄…');
    case 'checking': return t('Checking the test image…', '正在验证测试图片…', '正在驗證測試圖片…');
    case 'verified': return t('Image input verified', '识图能力已验证', '識圖能力已驗證');
    case 'unchecked': return t('Image input not verified', '尚未验证识图能力', '尚未驗證識圖能力');
    case 'unconfirmed': return t('The answer did not match. Check that this model can read images or choose another model.', '未能确认模型读到了测试图。请检查当前服务是否支持图片，或换用其他识图模型。', '無法確認模型是否讀到測試圖。請檢查目前服務是否支援圖片，或改用其他識圖模型。');
    case 'unsupported': return t('Choose a model that accepts images. Retrying this one will not help.', '请换用支持图片的模型。当前模型仍可用于文字对话。', '請改用支援圖片的模型。目前的模型仍可用於文字對話。');
    case 'disabled': return t('Image input is disabled for this model.', '此模型已停用图片输入。', '此模型已停用圖片輸入。');
    case 'unavailable': return t('Connection or model unavailable. Refresh the model list.', '连接或模型不可用，请刷新模型列表。', '連線或模型無法使用，請重新整理模型清單。');
    case 'credentials': return t('Check the API key and model access.', '请检查 API 密钥和模型访问权限。', '請檢查 API 金鑰和模型存取權限。');
    case 'quota': return t('Check your quota or rate limit.', '请检查账户额度或请求频率限制。', '請檢查帳戶額度或請求頻率限制。');
    case 'permission': return t('Network permission is required.', '需要联网权限才能验证。', '需要連網權限才能驗證。');
    case 'unreachable': return t('Cannot reach the model service. Check the endpoint.', '无法连接模型服务，请检查服务地址。', '無法連線模型服務，請檢查服務位址。');
    case 'timeout': return t('Verification timed out. Try again.', '验证超时，请稍后重试。', '驗證逾時，請稍後重試。');
    case 'changed': return t('Connection changed. Verify again.', '连接或能力设置已更改，请重新验证。', '連線或能力設定已變更，請重新驗證。');
    case 'failed': return t('Verification failed. Check the service and retry.', '验证未完成，请检查服务或接口格式后重试。', '驗證未完成，請檢查服務或介面格式後重試。');
  }
}

export default function VisionSettings({ providers }: { providers: ProviderDetails[] }) {
  const [saved, setSaved] = useState<CodeProVisionRoute>();
  const [draft, setDraft] = useState<CodeProVisionRoute>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setError('');
    readCodeProModelRouting()
      .then((config) => {
        if (!current) return;
        const route = config?.visionRoute ?? DISABLED_CODEPRO_MODEL_ROUTING.visionRoute;
        setSaved(route);
        setDraft(route);
      })
      .catch(() => {
        if (current) setError(t('Could not load image settings.', '暂时无法读取识图设置。', '暫時無法讀取識圖設定。'));
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  const groups = providers.map((p) => {
    const ids = new Set(p.metadata.known_models?.map((m) => m.name));
    if (saved?.providerId === p.name && saved.modelId) ids.add(saved.modelId);
    return {
      id: p.name,
      label: p.metadata.display_name || p.name,
      models: [...ids].map((modelId) => ({
        providerId: p.name,
        modelId,
      })),
    };
  });
  const labels = connectionLabels(groups);
  const models = groups.flatMap((group) => group.models);
  const modelsByKey = new Map(models.map((model) => [modelKey(model), model]));
  const chosen = draft && modelsByKey.get(modelKey(draft));
  const providerId = draft?.enabled ? chosen?.providerId : undefined;
  const modelId = draft?.enabled ? chosen?.modelId : undefined;
  const [check, setCheck] = useState<ImageCheckState | 'reading' | 'checking'>('reading');
  const inFlight = useRef<symbol | null>(null);
  useEffect(() => {
    inFlight.current = null;
    setBusy(false);
    if (!providerId || !modelId) return;
    let active = true;
    setCheck('reading');
    void checkImageInput(providerId, modelId, false)
      .then(status => { if (active) setCheck(status); })
      .catch(() => { if (active) setCheck('failed'); });
    return () => { active = false; inFlight.current = null; };
  }, [providerId, modelId]);

  const dirty = Boolean(saved && draft && (saved.enabled !== draft.enabled ||
    saved.mode !== draft.mode || modelKey(saved) !== modelKey(draft)));
  const needsProbe = draft?.enabled && check !== 'verified';
  const blocked = draft?.enabled && (!chosen || check === 'reading' || check === 'disabled' || check === 'unsupported');
  const save = async () => {
    if (!draft || inFlight.current || blocked) return;
    const request = Symbol();
    inFlight.current = request;
    setBusy(true);
    setJustSaved(false);
    setError('');
    try {
      if (draft.enabled && chosen && (needsProbe || !dirty)) {
        setCheck('checking');
        const result = await checkImageInput(chosen.providerId, chosen.modelId, true).catch(() => 'failed' as const);
        if (inFlight.current !== request) return;
        setCheck(result);
        if (result !== 'verified') return;
      }
      if (!dirty) return;
      const latest = await readCodeProModelRouting();
      if (inFlight.current !== request) return;
      await saveCodeProModelRouting({
        ...(latest ?? DISABLED_CODEPRO_MODEL_ROUTING),
        visionRoute: draft,
      }, draft.enabled);
      if (inFlight.current !== request) return;
      setSaved(draft);
      setJustSaved(true);
    } catch (cause) {
      if (inFlight.current !== request) return;
      const data = acpErrorData(cause);
      if (data && typeof data === 'object' && 'reason' in data &&
          ['verification_required', 'configuration_changed', 'image_not_supported'].includes(String(data.reason))) {
        setCheck('changed');
      } else {
        setError(t('Could not save. Check the connection and retry.', '保存失败，请检查连接后重试。', '儲存失敗，請檢查連線後重試。'));
      }
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  };
  const fieldId = useId();
  const checking = draft?.enabled && check === 'checking';
  const reading = draft?.enabled && check === 'reading';
  const failed = draft?.enabled && chosen && !['reading', 'checking', 'verified', 'unchecked'].includes(check);
  const success = justSaved || (!busy && draft?.enabled && check === 'verified');
  const recheck = t('Verify again', '重新验证', '重新驗證');
  const Icon = busy || reading ? Loader2 : error || failed ? CircleAlert : success ? CheckCircle2 : ScanEye;
  const tone = error || failed
    ? 'border border-red-500/20 bg-red-500/5 p-3 text-red-700 dark:text-red-300'
    : success ? 'border border-emerald-500/20 bg-emerald-500/5 p-3 text-emerald-700 dark:text-emerald-300'
    : 'py-1 text-control-muted';
  const title = error || (failed && check === 'unsupported'
    ? t('This model does not accept images on this connection', '当前连接下，这个模型不支持图片输入', '目前連線下，這個模型不支援圖片輸入')
    : failed ? (dirty ? t('Settings not saved', '未保存，原设置仍然有效', '未儲存，原設定仍然有效')
    : t('Verification unsuccessful', '验证未通过', '驗證未通過'))
    : justSaved ? (draft?.enabled ? t('Verified and saved', '识图验证通过，设置已保存', '識圖驗證通過，設定已儲存')
      : t('Settings saved', '设置已保存', '設定已儲存'))
    : success ? checkLabel('verified') : '');
  const detail = error || justSaved ? '' : failed || reading || checking ? checkLabel(check)
    : !busy && draft?.enabled && check === 'unchecked'
      ? t('Verification sends a generated test image to this model and may use tokens.',
        '验证仅发送随机生成的测试图，可能消耗少量 Token。', '驗證僅傳送隨機產生的測試圖，可能消耗少量 Token。')
      : busy ? t('Saving settings…', '正在保存设置…', '正在儲存設定…') : '';
  return (
    <section className="runtime-sheet w-full space-y-2 text-text-primary">
      <h3 className="runtime-title">{t('Image understanding', '图像理解', '圖像理解')}</h3>
      {draft && (
        <>
          <fieldset disabled={busy} className="min-w-0">
            <legend className="sr-only">{t('How to read images', '识图方式', '識圖方式')}</legend>
            <div className="divide-y divide-border-subtle">
              {modes.map((mode) => {
                const selected = draft.mode === mode;
                const expanded = selected && draft.enabled;
                const modelLabel =
                  mode === 'auto'
                    ? t('Backup image model', '备用识图模型', '備用識圖模型')
                    : t('Vision model', '识图模型', '識圖模型');
                return (
                  <div
                    key={mode}
                    className="grid items-center gap-x-5 @min-[42rem]:grid-cols-[minmax(0,1fr)_40%]"
                  >
                    <label className="flex cursor-pointer items-start gap-3 py-4">
                      <input
                        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-action"
                        type="radio"
                        name={fieldId}
                        aria-labelledby={fieldId + mode}
                        aria-describedby={fieldId + mode + '-description'}
                        value={mode}
                        checked={draft.mode === mode}
                        onChange={() => {
                          setJustSaved(false);
                          setDraft({
                            providerId: draft.providerId,
                            modelId: draft.modelId,
                            enabled: mode !== 'disabled',
                            mode,
                          });
                          setError('');
                        }}
                      />
                      <span className="grid gap-1">
                        <span id={fieldId + mode} className="text-sm font-medium">
                          {modeLabel(mode)}
                        </span>
                        <span
                          id={fieldId + mode + '-description'}
                          className="text-[0.8125rem] leading-relaxed text-control-muted"
                        >
                          {modeDescription(mode)}
                        </span>
                      </span>
                    </label>
                    {mode !== 'disabled' && (
                      <div
                        inert={!expanded}
                        aria-hidden={!expanded}
                        className={
                          'grid min-w-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ' +
                          (expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')
                        }
                      >
                        <div className="min-h-0 overflow-clip has-[[role=listbox]]:overflow-visible focus-within:overflow-visible">
                          <div className="pb-4 pl-7 @min-[42rem]:p-0">
                            <SearchableSelect
                              modelGroups
                              settingsMenu
                              id={fieldId + mode + '-model'}
                              aria-label={modelLabel}
                              disabled={busy || !expanded}
                              className="w-full cbd-field"
                              value={expanded && chosen ? modelKey(draft) : ''}
                              onValueChange={(nextValue) => {
                                setJustSaved(false);
                                const model = modelsByKey.get(nextValue);
                                if (model && nextValue !== modelKey(draft)) setCheck('reading');
                                if (model)
                                  setDraft({
                                    ...draft,
                                    providerId: model.providerId,
                                    modelId: model.modelId,
                                  });
                                setError('');
                              }}
                            >
                              {(!expanded || !chosen) && (
                                <option value="">
                                  {mode === 'auto'
                                    ? t('Choose a backup model', '选择备用模型', '選擇備用模型')
                                    : t('Choose a vision model', '选择识图模型', '選擇識圖模型')}
                                </option>
                              )}
                              {groups.map((group) => (
                                <optgroup key={group.id} label={labels.get(group.id)}>
                                  {group.models.map((m) => (
                                    <option key={modelKey(m)} value={modelKey(m)}>
                                      {m.modelId}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </SearchableSelect>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </fieldset>
          {(dirty || justSaved || (draft.enabled && chosen)) && (
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-3 pt-3">
              {(error || failed || justSaved || (draft.enabled && chosen)) && (
                <div role={failed || error ? 'alert' : 'status'} aria-atomic="true"
                  id={fieldId + '-feedback'}
                  className={`flex min-w-0 flex-1 basis-64 items-start gap-2.5 rounded-xl text-[0.8125rem] leading-5 ${tone}`}>
                  <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${busy || reading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                  <div className="min-w-0">
                    {title && <p className="font-medium">{title}</p>}
                    {detail && <p className={title ? 'mt-0.5 text-control-muted' : ''}>{detail}</p>}
                  </div>
                  {!dirty && draft.enabled && !justSaved && (
                    <Button variant="ghost" size="sm" type="button"
                      className="ml-auto shrink-0 px-2" aria-label={recheck} title={recheck}
                      disabled={busy || blocked} onClick={() => void save()}>
                      <RefreshCw aria-hidden className="size-4" />
                    </Button>
                  )}
                </div>
              )}
              {dirty && (
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <Button variant="outline" disabled={busy} onClick={() => {
                    setDraft(saved);
                    setError('');
                  }}>
                    {t('Cancel', '取消', '取消')}
                  </Button>
                  <Button disabled={busy || blocked} aria-busy={busy}
                    aria-describedby={draft.enabled && chosen ? fieldId + '-feedback' : undefined}
                    onClick={() => void save()}>
                    {busy ? (checking ? t('Verifying…', '验证中…', '驗證中…') : t('Saving…', '保存中…', '儲存中…'))
                      : needsProbe ? t('Verify and save', '验证并保存', '驗證並儲存')
                      : t('Save settings', '保存设置', '儲存設定')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {error && !saved && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          <CircleAlert aria-hidden className="size-4" />
          {error}
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            {t('Retry', '重试', '重試')}
          </Button>
        </div>
      )}
    </section>
  );
}
