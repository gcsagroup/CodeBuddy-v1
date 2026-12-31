import { connectionLabels } from '../../ui/ModelName';
import { useEffect, useId, useState } from 'react';
import { Pencil } from 'lucide-react';
import { selectNativeText } from '../../../utils/nativeLocalization';
import { SearchableSelect } from '../../ui/SearchableSelect';
import type { ProviderDetails } from '../../../types/providers';
import { acpReadProviderConfig, acpSaveProviderConfig } from '../../../acp/providers';
import { useIntl } from '../../../i18n';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';

type ContextProfile = {
  configured: number | null;
  contextWindow: number;
  contextSource: string;
};
type OutputProfile = {
  configured: number | null;
  capacityTokens: number | null;
  capacitySource: string;
  defaultTokens: number;
};
type Budget = 'contextWindow' | 'maxTokens';

export default function ModelContextSettings({ providers }: { providers: ProviderDetails[] }) {
  const { locale } = useIntl();
  const t = (en: string, cn: string, tw: string) => selectNativeText(locale, en, cn, tw);
  const fieldId = useId();
  const [selection, setSelection] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [revision, setRevision] = useState(0);
  const [profiles, setProfiles] = useState<{ context?: ContextProfile; output?: OutputProfile }>();
  const groups = providers.map((p) => ({
    id: p.name,
    label: p.metadata.display_name || p.name,
    models: p.metadata.known_models.map((m) => ({
      key: JSON.stringify([p.name, m.name]),
      provider: p.name,
      model: m.name,
    })),
  }));
  const labels = connectionLabels(groups);
  const choices = groups.flatMap((group) => group.models);
  const active = choices.find((c) => c.key === selection);
  const autoLabel = t('Auto-detect', '自动识别', '自動識別');
  const provider = active?.provider;
  const model = active?.model;
  useEffect(() => {
    setResetRequested(false);
    setEditing(null);
    setFeedback('');
  }, [provider, model]);

  useEffect(() => {
    let cancelled = false;
    setProfiles(undefined);
    setError('');
    if (!provider || !model) return;
    void acpReadProviderConfig(provider)
      .then((fields) => {
        if (cancelled) return;
        const read = (key: Budget) => fields.find((f) => f.key === key + ':' + model)?.value;
        const context = read('contextWindow');
        const output = read('maxTokens');
        setProfiles({
          context: context ? JSON.parse(context) : undefined,
          output: output ? JSON.parse(output) : undefined,
        });
      })
      .catch((reason) => {
        if (!cancelled) setError(String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [provider, model, revision]);

  const title = t('Context capacity', '上下文容量', '上下文容量');
  if (!choices.length)
    return (
      <section className="space-y-2">
        <h3 className="runtime-title">{title}</h3>
        <p className="text-sm text-text-secondary">
          {t(
            'Configure a model connection first.',
            '请先在「模型连接」中添加模型。',
            '請先在「模型連線」中新增模型。'
          )}
        </p>
      </section>
    );

  const { context, output } = profiles ?? {};
  const tokenUnit = t('tokens', '词元', '詞元');
  const format = (n: number) => n.toLocaleString(locale) + ' ' + tokenUnit;
  const source = (key: string) => {
    if (key === 'service') return t('Service', '服务端', '服務端');
    if (key === 'catalog') return t('Catalog', '模型目录', '模型目錄');
    if (key === 'configured') return t('Custom', '自定义', '自訂');
    return t('Default', '默认', '預設');
  };

  async function save(kind: Budget, next: string) {
    if (busy || !provider || !model) return;
    const isContext = kind === 'contextWindow';
    const n = Number(next);
    const min = isContext ? 8192 : 1;
    const max = isContext ? 10_000_000 : output?.capacityTokens;
    if (next && (!Number.isSafeInteger(n) || n < min || (max != null && n > max))) {
      const range =
        max == null ? '≥ 1' : min.toLocaleString(locale) + '–' + max.toLocaleString(locale);
      setError(t('Enter an integer', '请输入整数', '請輸入整數') + ' (' + range + ')');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const key = kind + ':' + model;
      await acpSaveProviderConfig(
        provider,
        next ? [{ key, value: String(n) }] : [],
        next ? [] : [key]
      );
      setEditing(null);
      if (resetRequested) {
        setResetRequested(false);
        setSelection('');
      }
      setFeedback(
        t('Saved for the next prompt', '已保存，下次发送时生效', '已儲存，下次傳送時生效')
      );
      // Read back the effective value and source after saving or clearing an override.
      setRevision((v) => v + 1);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  function budgetCard(kind: Budget) {
    const isContext = kind === 'contextWindow';
    const label = isContext
      ? t('Context limit', '上下文上限', '上下文上限')
      : t('Output per response', '单次输出上限', '單次輸出上限');
    const configured = isContext ? context?.configured : output?.configured;
    const current = isContext
      ? context?.contextWindow
      : (output?.configured ?? output?.defaultTokens);
    const origin = isContext
      ? context?.contextSource
      : configured != null
        ? 'configured'
        : output?.capacitySource;
    const expanded = editing === kind;
    const panel = fieldId + '-' + kind;
    const hint = isContext
      ? t(
          'A manual value takes priority. Leave blank to auto-detect. The service may reject requests if history, input and output exceed its actual capacity.',
          '手动设置优先，留空并保存可恢复自动识别。历史消息、输入和输出合计超过服务实际容量时，请求仍可能被拒绝。',
          '手動設定優先，留空並儲存可恢復自動偵測。歷史訊息、輸入和輸出合計超過服務實際容量時，請求仍可能遭拒。'
        )
      : t(
          'Some models count reasoning. Available context may limit output.',
          '部分模型会计入思考用量，实际输出还受剩余上下文限制。',
          '部分模型會計入思考用量，實際輸出還受剩餘上下文限制。'
        );
    return (
      <div
        key={kind}
        className={
          'min-w-0 rounded-xl border transition-colors ' +
          (expanded
            ? 'border-action bg-background-primary'
            : 'border-border-subtle bg-background-secondary/50 hover:border-control-muted')
        }
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panel}
          disabled={busy || current == null}
          className="group block w-full rounded-xl px-5 py-4 text-left enabled:cursor-pointer focus-visible:outline-2 focus-visible:outline-action"
          onClick={() => {
            setEditing(expanded ? null : kind);
            setValue(String(configured ?? ''));
            setFeedback('');
            setError('');
          }}
        >
          <span className="flex items-center gap-2 text-sm">
            <span className="font-medium text-text-primary">{label}</span>
            {current != null && (
              <>
                <span className="text-xs text-control-muted">{source(origin ?? 'unknown')}</span>
                <Pencil
                  aria-hidden
                  className="ml-auto size-3.5 shrink-0 text-control-muted transition-colors group-hover:text-text-primary"
                />
              </>
            )}
          </span>
          <span className="mt-2 flex flex-wrap items-baseline gap-x-2">
            {current == null ? (
              <span className="text-sm text-control-muted">
                {profiles || error ? t('Unavailable', '不可用', '無法使用') : '…'}
              </span>
            ) : (
              <>
                <span className="text-xl leading-8 font-semibold tracking-tight text-text-primary tabular-nums">
                  {current.toLocaleString(locale)}
                </span>
                <span className="text-sm text-control-muted">{tokenUnit}</span>
              </>
            )}
          </span>
        </button>
        <div
          id={panel}
          inert={!expanded}
          aria-hidden={!expanded}
          className={
            'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ' +
            (expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')
          }
        >
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-3 px-5 pb-4">
              <p id={panel + '-hint'} className="text-xs leading-5 text-control-muted">
                {hint}{' '}
                {isContext &&
                  context?.contextSource === 'fallback' &&
                  t(
                    'Service capacity unconfirmed.',
                    '服务端未提供容量，当前使用默认值。',
                    '服務端未提供容量，目前使用預設值。'
                  )}
                {!isContext &&
                  (output?.capacityTokens != null
                    ? t('Output capacity', '已知上限', '已知上限') +
                      ' ' +
                      format(output.capacityTokens)
                    : t('Service limit unknown.', '服务端未提供上限。', '服務端未提供上限。'))}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Input
                  type="number"
                  step={1}
                  min={isContext ? 8192 : 1}
                  max={isContext ? 10000000 : (output?.capacityTokens ?? undefined)}
                  aria-label={
                    isContext
                      ? t('Context capacity tokens', '上下文容量（词元）', '上下文容量（詞元）')
                      : t('Output budget tokens', '单次输出额度（词元）', '單次輸出額度（詞元）')
                  }
                  aria-describedby={panel + '-hint'}
                  className="basis-full [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  value={expanded ? value : String(configured ?? '')}
                  disabled={busy || !expanded}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setError('');
                  }}
                  placeholder={t('Automatic', '自动', '自動')}
                />
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    setError('');
                  }}
                >
                  {t('Cancel', '取消', '取消')}
                </Button>
                {configured != null && (
                  <Button variant="outline" disabled={busy} onClick={() => void save(kind, '')}>
                    {t('Reset to automatic', '恢复自动识别', '恢復自動識別')}
                  </Button>
                )}
                <Button
                  disabled={busy || value === String(configured ?? '')}
                  onClick={() => void save(kind, value)}
                >
                  {t('Save', '保存', '儲存')}
                </Button>
              </div>
              {expanded && error && (
                <p role="alert" className="text-sm text-red-600">
                  {error}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="runtime-sheet @container space-y-4">
      <h3 className="runtime-title">{title}</h3>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={fieldId} className="text-sm font-medium">
          {t('Model', '模型', '模型')}
        </label>
        <div className="min-w-0 basis-56 flex-1">
          <SearchableSelect
            modelGroups
            settingsMenu
            id={fieldId}
            aria-label={t('Context capacity model', '上下文容量模型', '上下文容量模型')}
            value={active?.key ?? 'auto'}
            disabled={busy}
            onValueChange={(next) => {
              if (next === 'auto' && context?.configured != null) {
                setEditing(null);
                setResetRequested(true);
                setError('');
                setFeedback('');
                return;
              }
              setResetRequested(false);
              setSelection(next);
            }}
            className="w-full cbd-field"
          >
            <option value="auto">{autoLabel}</option>
            {groups.map((group) => (
              <optgroup key={group.id} label={labels.get(group.id)}>
                {group.models.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.model}
                  </option>
                ))}
              </optgroup>
            ))}
          </SearchableSelect>
        </div>
      </div>
      {resetRequested && active ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 break-all">
            {t('Reset the context limit for', '恢复此模型的上下文自动识别', '恢復此模型的上下文自動識別')} · {active.model}
          </span>
          <Button variant="ghost" disabled={busy} onClick={() => setResetRequested(false)}>
            {t('Cancel', '取消', '取消')}
          </Button>
          <Button disabled={busy} onClick={() => void save('contextWindow', '')}>{autoLabel}</Button>
        </div>
      ) : !active ? (
        <p className="text-sm text-text-secondary">
          {t('Each model uses its reported capacity unless you set a limit. Select a model to view or reset its limit.',
            '按各模型的服务信息自动识别容量，已手动设置的上限会保留。选择具体模型可查看或恢复自动识别。',
            '依各模型的服務資訊自動識別容量，已手動設定的上限會保留。選取模型可查看或恢復自動識別。')}
        </p>
      ) : (
        <div className="grid items-start gap-3 @min-[34rem]:grid-cols-2">
          {budgetCard('contextWindow')}
          {budgetCard('maxTokens')}
        </div>
      )}
      {feedback && (
        <p role="status" className="text-xs text-control-muted">
          {feedback}
        </p>
      )}
      {!editing && error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
