import { useState } from 'react';
import { ChevronDown, Minus, Plus, RotateCcw } from 'lucide-react';
import { defineMessages, useIntl } from '../../../i18n';
import { useTypography } from '../../../contexts/TypographyContext';
import type { Settings } from '../../../utils/settings';
import {
  codeSizeRange,
  defaultTypography,
  zoomRange,
  textSizeRange,
  type Typography,
} from '../../../utils/typography';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';

const messages = defineMessages({
  title: { id: 'typography.title', defaultMessage: 'Typography' },
  zoom: { id: 'typography.zoom', defaultMessage: 'Window zoom' },
  zoomHint: {
    id: 'typography.zoomHint',
    defaultMessage: 'Scale chat, the sidebar, and controls together.',
  },
  text: { id: 'typography.text', defaultMessage: 'Interface text size' },
  textHint: { id: 'typography.textHint', defaultMessage: 'Change chat text, the message box and interface labels.' },
  sample: { id: 'typography.sample', defaultMessage: 'Your messages will look like this.' },
  size: { id: 'typography.size', defaultMessage: 'Code font size' },
  sizeHint: {
    id: 'typography.sizeHint',
    defaultMessage: 'Applies to code blocks, the file editor, and diffs.',
  },
  font: { id: 'typography.font', defaultMessage: 'Interface font' },
  default: { id: 'typography.default', defaultMessage: 'CodeBuddy default' },
  system: { id: 'typography.system', defaultMessage: 'System font' },
  serif: { id: 'typography.serif', defaultMessage: 'Serif' },
  less: { id: 'typography.less', defaultMessage: 'Decrease {setting}' },
  more: { id: 'typography.more', defaultMessage: 'Increase {setting}' },
  reset: { id: 'typography.reset', defaultMessage: 'Reset {setting}' },
  failed: { id: 'typography.failed', defaultMessage: 'Could not save your display preference.' },
});

export function TypographySettings() {
  const intl = useIntl();
  const preferences = useTypography();
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<{ key: keyof Typography; text: string }>();
  async function save<K extends keyof Typography>(key: K, value: Settings[K]) {
    setSaving(true);
    setError(false);
    try {
      await window.electron.setSetting(key, value);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const iconButton =
    'inline-flex size-8 items-center justify-center rounded-md text-text-secondary hover:bg-background-tertiary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30';
  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>{intl.formatMessage(messages.title)}</CardTitle>
      </CardHeader>
      <CardContent className="divide-y divide-border-primary px-4">
        {(['textSize', 'codeFontSize', 'windowZoom'] as const).map((key) => {
          const zoom = key === 'windowZoom';
          const { min, max, step } = zoom ? zoomRange : key === 'textSize' ? textSizeRange : codeSizeRange;
          const value = preferences[key];
          const draft = edit?.key === key ? edit.text : undefined;
          const unit = zoom ? '%' : 'px';
          const range = zoom ? `${min}–${max}% (±${step}%)` : `${min}–${max} px`;
          const number = Number(draft);
          const valid = draft !== undefined && /^\d+$/.test(draft) &&
            number >= min && number <= max && (number - min) % step === 0;
          const current = valid ? number : value;
          function apply(next: number) {
            setEdit(undefined);
            if (next !== value) void save(key, next);
          }
          const setting = intl.formatMessage(zoom ? messages.zoom : key === 'textSize' ? messages.text : messages.size);
          return (
            <div
              key={key}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0"
            >
              <div className="min-w-32 flex-1">
                <h3 className="text-sm font-medium">{setting}</h3>
                <p className="text-xs text-text-secondary">
                  {intl.formatMessage(zoom ? messages.zoomHint : key === 'textSize' ? messages.textHint : messages.sizeHint)}
                </p>
                {key === 'textSize' && <p className="mt-2 text-sm leading-normal">{intl.formatMessage(messages.sample)}</p>}
                {key === 'codeFontSize' && <code className="mt-2 block leading-normal" style={{ fontSize: 'var(--code-font-size)' }}>const ready = true;</code>}
              </div>
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label={setting}
                onMouseDown={(event) => {
                  // Let +/- apply the draft in one write, without committing on blur first.
                  if (draft !== undefined && event.target instanceof window.Element && event.target.closest('button')) {
                    event.preventDefault();
                  }
                }}
              >
                {draft !== undefined && !valid && (
                  <span className="text-xs text-text-secondary">{range}</span>
                )}
                {value !== defaultTypography[key] && (
                  <button
                    type="button"
                    className={iconButton}
                    disabled={saving}
                    aria-label={intl.formatMessage(messages.reset, { setting })}
                    onClick={() => apply(defaultTypography[key])}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <div className="flex items-center rounded-lg border border-border-primary">
                  <button
                    type="button"
                    className={iconButton}
                    disabled={saving || current <= min}
                    aria-label={intl.formatMessage(messages.less, { setting })}
                    onClick={() => apply(current - step)}
                  >
                    <Minus size={15} />
                  </button>
                  <label className="flex h-8 w-14 items-center justify-center rounded-md text-sm tabular-nums hover:bg-background-secondary focus-within:bg-background-secondary">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={setting}
                      data-number-draft={draft !== undefined ? '' : undefined}
                      title={range}
                      aria-invalid={draft !== undefined && draft !== '' && !valid}
                      className="min-w-0 bg-transparent text-right outline-none! aria-invalid:text-red-600"
                      style={{ width: zoom ? '3.25ch' : '2.25ch' }}
                      readOnly={saving}
                      value={draft ?? String(value)}
                      onChange={(event) => {
                        const text = event.target.value;
                        if (/^\d*$/.test(text)) setEdit({ key, text });
                      }}
                      onBlur={() => {
                        if (draft !== undefined) apply(current);
                      }}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        if (event.key === 'Escape') {
                          event.stopPropagation();
                          event.preventDefault();
                          setEdit(undefined);
                        } else if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                    />
                    <span className={zoom ? 'select-none' : 'ml-1 select-none'}>{unit}</span>
                  </label>
                  <button
                    type="button"
                    className={iconButton}
                    disabled={saving || current >= max}
                    aria-label={intl.formatMessage(messages.more, { setting })}
                    onClick={() => apply(current + step)}
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 text-sm">
          <span className="font-medium">{intl.formatMessage(messages.font)}</span>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={intl.formatMessage(messages.font)}
              disabled={saving}
              className="cbd-field settings-picker flex max-w-full items-center justify-between gap-3"
            >
              <span className="truncate">{intl.formatMessage(messages[preferences.uiFont])}</span>
              <ChevronDown className="size-4 shrink-0" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="settings-picker-menu general-picker-menu">
              <DropdownMenuRadioGroup
                value={preferences.uiFont}
                onValueChange={(font) => {
                  if (font !== preferences.uiFont) void save('uiFont', font as Typography['uiFont']);
                }}
              >
                {(['default', 'system', 'serif'] as const).map((font) => (
                  <DropdownMenuRadioItem key={font} value={font}>
                    {intl.formatMessage(messages[font])}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm">
            {intl.formatMessage(messages.failed)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
