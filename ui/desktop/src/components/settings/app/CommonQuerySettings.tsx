import { CityPicker, ZonePicker } from './CommonQueryPickers';
import { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Info, LoaderCircle } from 'lucide-react';
import { Button } from '../../ui/button';
import { Switch } from '../../ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import { useConfig } from '../../ConfigContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { defineMessages, useIntl } from '../../../i18n';

export const COMMON_QUERY_CONFIG_KEY = 'CODEBUDDY_COMMON_QUERIES';
const messages = defineMessages({
  title: { id: 'commonQueries.title', defaultMessage: 'Time and weather' },
  description: {
    id: 'commonQueries.description',
    defaultMessage: 'Read the device clock and look up weather for a chosen city.',
  },
  network: { id: 'commonQueries.network', defaultMessage: 'Allow online city and weather queries' },
  city: { id: 'commonQueries.city', defaultMessage: 'Default city' },
  timezone: {
    id: 'commonQueries.timezone',
    defaultMessage: 'Display time zone',
  },
  units: { id: 'commonQueries.units', defaultMessage: 'Temperature unit' },
  privacy: {
    id: 'commonQueries.privacy',
    defaultMessage:
      'The default city is a preference, not detected location. Queries send the place name or coordinates to Open-Meteo. Precise device location is not collected.',
  },
  terms: {
    id: 'commonQueries.terms',
    defaultMessage:
      'Provider: Open-Meteo. This free endpoint is for non-commercial use. Weather model data is attributed to Open-Meteo (CC BY 4.0).',
  },
  save: { id: 'commonQueries.save', defaultMessage: 'Save query settings' },
  saved: { id: 'commonQueries.saved', defaultMessage: 'Saved. Applies to the next query.' },
  error: {
    id: 'commonQueries.error',
    defaultMessage: 'Could not load or save settings. Check the city and time zone.',
  },
});

type QuerySettings = {
  network_enabled: boolean;
  default_city: string;
  country_code: string;
  timezone: string;
  units: 'metric' | 'imperial';
};
const defaults: QuerySettings = {
  network_enabled: true,
  default_city: '',
  country_code: '',
  timezone: '',
  units: 'metric',
};

export default function CommonQuerySettings() {
  const intl = useIntl();
  const { read, upsert } = useConfig();
  const [settings, setSettings] = useState<QuerySettings>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<'saved' | 'error' | null>(null);
  useEffect(() => {
    let active = true;
    read(COMMON_QUERY_CONFIG_KEY, false, { throwOnError: true })
      .then((value) => {
        if (active && value && typeof value === 'object') setSettings({ ...defaults, ...value });
      })
      .catch(() => {
        if (active) setNotice('error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [read]);
  useEffect(() => {
    if (notice !== 'saved') return;
    const timer = window.setTimeout(() => setNotice(null), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function update<K extends keyof QuerySettings>(key: K, value: QuerySettings[K]) {
    setSettings((previous) => ({ ...previous, [key]: value }));
    setNotice(null);
  }
  async function save() {
    setSaving(true);
    setNotice(null);
    try {
      const normalized = {
        ...settings,
        default_city: settings.default_city.trim(),
        country_code: settings.country_code.trim().toUpperCase(),
        timezone: settings.timezone.trim(),
      };
      if (normalized.country_code && !/^[A-Z]{2}$/.test(normalized.country_code))
        throw new Error('country');
      if (normalized.timezone)
        new Intl.DateTimeFormat('en', { timeZone: normalized.timezone }).format();
      await upsert(COMMON_QUERY_CONFIG_KEY, normalized, false);
      setSettings(normalized);
      setNotice('saved');
    } catch {
      setNotice('error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="rounded-lg">
      <CardHeader className="pb-0">
        <CardTitle>{intl.formatMessage(messages.title)}</CardTitle>
        <CardDescription>{intl.formatMessage(messages.description)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-4 px-4">
        <fieldset disabled={loading || saving} className="min-w-0 space-y-4">
          <div className="flex items-center gap-2 text-sm">
            <span>{intl.formatMessage(messages.network)}</span>
            <Popover.Root>
              <Popover.Trigger
                type="button"
                aria-label={intl.formatMessage(messages.title) + ' · Open-Meteo'}
                className="grid size-6 place-items-center rounded-md text-text-secondary hover:bg-background-secondary focus-visible:ring-2 focus-visible:ring-action"
              >
                <Info size={15} aria-hidden />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  sideOffset={6}
                  collisionPadding={12}
                  aria-label={intl.formatMessage(messages.title) + ' · Open-Meteo'}
                  className="z-50 w-80 max-w-[calc(100vw-24px)] space-y-2 rounded-xl border border-border-primary bg-background-primary p-4 text-xs leading-relaxed text-text-secondary shadow-default"
                >
                  <p>{intl.formatMessage(messages.privacy)}</p>
                  <p>{intl.formatMessage(messages.terms)}</p>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <Switch
              className="ml-auto"
              aria-label={intl.formatMessage(messages.network)}
              checked={settings.network_enabled}
              busy={saving}
              onCheckedChange={(enabled) => update('network_enabled', enabled)}
            />
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-4 @min-[32rem]:grid-cols-[minmax(0,1fr)_8rem]">
            <div className="col-span-full min-w-0 space-y-1.5">
              <div className="text-xs text-text-secondary">{intl.formatMessage(messages.city)}</div>
              <CityPicker
                city={settings}
                disabled={loading || saving || !settings.network_enabled}
                onChange={(city) => {
                  setSettings((previous) => ({ ...previous, ...city }));
                  setNotice(null);
                }}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="text-xs text-text-secondary">
                {intl.formatMessage(messages.timezone)}
              </div>
              <ZonePicker
                value={settings.timezone}
                disabled={loading || saving}
                onChange={(zone) => update('timezone', zone)}
              />
            </div>
            <div className="text-xs text-text-secondary">
              {intl.formatMessage(messages.units)}
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={intl.formatMessage(messages.units)}
                  className="cbd-field settings-picker mt-1.5 flex w-full items-center justify-between"
                >
                  {settings.units === 'imperial' ? '°F' : '°C'}
                  <ChevronDown className="size-4 shrink-0" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="settings-picker-menu general-picker-menu"
                >
                  <DropdownMenuRadioGroup
                    value={settings.units}
                    onValueChange={(value) => update('units', value as QuerySettings['units'])}
                  >
                    <DropdownMenuRadioItem value="metric">°C</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="imperial">°F</DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="flex items-center justify-end gap-3">
            {notice === 'saved' && (
              <span
                role="status"
                className="query-saved flex items-center gap-1.5 text-xs text-control-muted"
              >
                <Check aria-hidden className="size-4 shrink-0 text-choice-text" />
                {intl.formatMessage(messages.saved)}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={intl.formatMessage(messages.save)}
              aria-busy={saving}
              className="relative shrink-0"
              onClick={save}
            >
              <span className={saving ? 'opacity-0' : undefined}>
                {intl.formatMessage(messages.save)}
              </span>
              {saving && (
                <LoaderCircle aria-hidden className="absolute size-4 motion-safe:animate-spin" />
              )}
            </Button>
          </div>
        </fieldset>
        {notice === 'error' && (
          <p role="alert" className="text-sm text-text-danger">
            {intl.formatMessage(messages.error)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
