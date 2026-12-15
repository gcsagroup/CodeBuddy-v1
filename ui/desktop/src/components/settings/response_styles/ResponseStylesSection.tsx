import { Wrench } from 'lucide-react';
import { AppEvents } from '../../../constants/events';
import { useEffect, useState } from 'react';
import { defineMessages, useIntl } from '../../../i18n';
import { ChatPreferenceSwitch } from '../chat/ChatPreferenceSwitch';

const i18n = defineMessages({
  expanded: { id: 'chatSettings.expanded', defaultMessage: 'Expanded' },
  collapsed: { id: 'chatSettings.collapsed', defaultMessage: 'Collapsed' },
  title: { id: 'chatSettings.responseStylesTitle', defaultMessage: 'Expand tool details by default' },
  description: {
    id: 'chatSettings.responseStylesDescription',
    defaultMessage: 'When off, tool details stay collapsed until you open them.',
  },
  loadError: { id: 'chatSettings.loadError', defaultMessage: 'Could not load the display preference.' },
  saveError: {
    id: 'codeProModels.saveError',
    defaultMessage: 'Failed to save. Try again later.',
  },
});

export const ResponseStylesSection = () => {
  const intl = useIntl();
  const [currentStyle, setCurrentStyle] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadError = intl.formatMessage(i18n.loadError);
  useEffect(() => {
    async function loadResponseStyle() {
      try {
        const savedStyle = await window.electron.getSetting('responseStyle');
        setCurrentStyle(savedStyle ?? 'concise');
      } catch {
        setError(loadError);
      }
    }
    void loadResponseStyle();
  }, [loadError]);

  const handleStyleChange = async (newStyle: string) => {
    if (isSaving || newStyle === currentStyle) return;

    setIsSaving(true);
    setError(null);
    try {
      await window.electron.setSetting('responseStyle', newStyle);
      setCurrentStyle(newStyle);
      window.dispatchEvent(new CustomEvent(AppEvents.RESPONSE_STYLE_CHANGED));
    } catch (saveError) {
      console.error('Error saving response style:', saveError);
      setError(intl.formatMessage(i18n.saveError));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <ChatPreferenceSwitch
        icon={Wrench}
        status={currentStyle === null ? undefined : intl.formatMessage(currentStyle === 'detailed' ? i18n.expanded : i18n.collapsed)}
        title={intl.formatMessage(i18n.title)}
        description={intl.formatMessage(i18n.description)}
        checked={currentStyle === 'detailed'}
        disabled={currentStyle === null}
        busy={isSaving}
        onChange={(checked) => void handleStyleChange(checked ? 'detailed' : 'concise')}
      />
      {error && (
        <p role="alert" className="text-xs text-red-500 px-2 pt-1">
          {error}
        </p>
      )}
    </div>
  );
};
