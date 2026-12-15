import React, { useState } from 'react';
import { Check, Moon, Sliders, Sun } from 'lucide-react';
import { Button } from '../ui/button';
import { useTheme } from '../../contexts/ThemeContext';
import { defineMessages, useIntl } from '../../i18n';

const i18n = defineMessages({
  theme: { id: 'themeSelector.theme', defaultMessage: 'Theme' },
  light: { id: 'themeSelector.light', defaultMessage: 'Light' },
  dark: { id: 'themeSelector.dark', defaultMessage: 'Dark' },
  system: { id: 'themeSelector.system', defaultMessage: 'System' },
  accent: { id: 'themeSelector.accent', defaultMessage: 'Accent color' },
  black: { id: 'themeSelector.black', defaultMessage: 'Black' },
  blue: { id: 'themeSelector.blue', defaultMessage: 'Blue' },
  saveError: {
    id: 'themeSelector.saveError',
    defaultMessage: 'Could not save the accent color. Try again.',
  },
});

interface ThemeSelectorProps {
  className?: string;
  hideTitle?: boolean;
  horizontal?: boolean;
}

const modes = { light: Sun, dark: Moon, system: Sliders };

const ThemeSelector: React.FC<ThemeSelectorProps> = ({
  className = '',
  hideTitle = false,
  horizontal = false,
}) => {
  const intl = useIntl();
  const { userThemePreference, setUserThemePreference, accentColor } = useTheme();
  const [failed, setFailed] = useState(false);
  const group = React.useId();

  return (
    <div className={`${!horizontal ? 'px-1 py-2 space-y-2' : ''} ${className}`}>
      {!hideTitle && (
        <div className="text-xs text-text-primary px-3">{intl.formatMessage(i18n.theme)}</div>
      )}
      <div className={`${horizontal ? 'flex' : 'grid grid-cols-3 px-3'} gap-1`}>
        {(['light', 'dark', 'system'] as const).map((mode) => {
          const Icon = modes[mode];
          const selected = mode === userThemePreference;
          return (
            <Button
              key={mode}
              type="button"
              data-testid={`${mode}-mode-button`}
              aria-pressed={selected}
              onClick={() => setUserThemePreference(mode)}
              className={`gap-1 px-2 has-[>svg]:px-2 text-sm ${selected ? 'border-transparent' : 'text-control-muted'}`}
              variant={selected ? 'default' : 'outline'}
              size="sm"
            >
              <Icon aria-hidden className="size-3.5" />
              {intl.formatMessage(i18n[mode])}
            </Button>
          );
        })}
      </div>
      <div
        role="radiogroup"
        aria-labelledby={group}
        className="mt-3 flex flex-wrap items-center gap-2 text-sm"
      >
        <span id={group} className="mr-1 text-control-muted">
          {intl.formatMessage(i18n.accent)}
        </span>
        {(['black', 'blue'] as const).map((color) => (
          <label key={color} className="relative cursor-pointer">
            <input
              type="radio"
              name={group}
              className="peer sr-only"
              checked={color === accentColor}
              onChange={async () => {
                setFailed(false);
                try {
                  await window.electron.setSetting('accentColor', color);
                } catch {
                  setFailed(true);
                }
              }}
            />
            <span className="flex h-8 items-center gap-1.5 rounded-lg border border-transparent px-2 text-text-primary hover:bg-background-secondary peer-checked:border-control-border peer-checked:bg-choice peer-focus-visible:ring-2 peer-focus-visible:ring-action">
              <span
                aria-hidden
                className={`grid size-4 place-items-center rounded-full text-white ring-1 ring-control-border ${color === 'black' ? 'bg-[#24262b]' : 'bg-[#4059c4]'}`}
              >
                {color === accentColor && <Check className="size-3" strokeWidth={3} />}
              </span>
              {intl.formatMessage(i18n[color])}
            </span>
          </label>
        ))}
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-text-danger">
          {intl.formatMessage(i18n.saveError)}
        </p>
      )}
    </div>
  );
};

export default ThemeSelector;
