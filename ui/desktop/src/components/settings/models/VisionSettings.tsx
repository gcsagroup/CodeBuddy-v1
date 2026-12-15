import { connectionLabels } from '../../ui/ModelName';
import { SearchableSelect } from '../../ui/SearchableSelect';
import { useEffect, useId, useState } from 'react';
import { Button } from '../../ui/button';
import distribution from '../../../../../../runtime/default-model.json';
import {
  readCodeProModelRouting,
  saveCodeProModelRouting,
  DISABLED_CODEPRO_MODEL_ROUTING,
  type CodeProVisionRoute,
} from '../../../acp/codeproModelRouting';
import type { ProviderDetails } from '../../../types/providers';
import { t } from './mediaServices';

const defaultVisionModel =
  'visionModelId' in distribution && typeof distribution.visionModelId === 'string'
    ? distribution.visionModelId
    : distribution.modelId;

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

export default function VisionSettings({ providers }: { providers: ProviderDetails[] }) {
  const [saved, setSaved] = useState<CodeProVisionRoute>();
  const [draft, setDraft] = useState<CodeProVisionRoute>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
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
      .catch((cause) => {
        if (current) setError(String(cause.message ?? cause));
      });
    return () => {
      current = false;
    };
  }, [attempt]);

  const groups = providers.map((p) => {
    const ids = new Set(p.metadata.known_models?.map((m) => m.name));
    if (p.name === distribution.providerId) ids.add(defaultVisionModel);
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
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const latest = await readCodeProModelRouting();
      await saveCodeProModelRouting({
        ...(latest ?? DISABLED_CODEPRO_MODEL_ROUTING),
        visionRoute: draft,
      });
      setSaved(draft);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const dirty =
    saved &&
    draft &&
    (saved.enabled !== draft.enabled ||
      saved.mode !== draft.mode ||
      modelKey(saved) !== modelKey(draft));
  const fieldId = useId();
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
                          const builtin = models.find(
                            (m) =>
                              m.providerId === distribution.providerId &&
                              m.modelId === defaultVisionModel
                          );
                          setDraft({
                            providerId: draft.providerId ?? builtin?.providerId,
                            modelId: draft.modelId ?? builtin?.modelId,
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
                                const model = modelsByKey.get(nextValue);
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
          {dirty && (
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setDraft(saved);
                  setError('');
                }}
              >
                {t('Cancel', '取消', '取消')}
              </Button>
              <Button disabled={busy || (draft.enabled && !chosen)} onClick={() => void save()}>
                {busy
                  ? t('Saving…', '保存中…', '儲存中…')
                  : t('Save settings', '保存设置', '儲存設定')}
              </Button>
            </div>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error}</p>
          {!saved && (
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              {t('Retry', '重试', '重試')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
