import { useRevealDisclosure, revealSection } from './revealAgentSection';
import { SkillIcon } from '../ui/SkillIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/Tooltip';
import { SearchableSelect } from '../ui/SearchableSelect';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RecipeModelSelector } from '../recipes/shared/RecipeModelSelector';
import type { AgentProfile, AgentCatalog, AgentChoice, AgentEffort } from './agentApi';
import { acpReadModelThinkingSettings } from '../../acp/providers';
import { ChevronDown, Search } from 'lucide-react';
import { useIntl } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { agentEffortMessages, useAgentText } from './agentMessages';
import { useTeamText } from './teamMessages';
import '../ui/disclosure.css';

export const agentFieldClass = 'w-full min-w-0 cbd-field';

const nameSegments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Leave room for the translated affix without splitting an emoji or combining mark.
export function agentNamePrefix(name: string, affixLength: number) {
  let prefix = '';
  for (const { segment } of nameSegments.segment(name)) {
    if (prefix.length + segment.length > 80 - affixLength) break;
    prefix += segment;
  }
  return prefix;
}

export function AgentStringList({
  value,
  onChange,
  label,
  maxLength = 20000,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  label: string;
  maxLength?: number;
}) {
  const [text, setText] = useState(value.join('\n'));
  const last = useRef(JSON.stringify(value));
  useEffect(() => {
    const next = JSON.stringify(value);
    if (next !== last.current) {
      last.current = next;
      setText(value.join('\n'));
    }
  }, [value]);
  return (
    <textarea
      aria-label={label}
      maxLength={maxLength}
      rows={3}
      className={agentFieldClass}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = event.target.value
          .split('\n')
          .map((name) => name.trim())
          .filter(Boolean);
        last.current = JSON.stringify(parsed);
        onChange(parsed);
      }}
    />
  );
}

export function mergeAgentProfileChange(
  profile: AgentProfile,
  change: Partial<AgentProfile>
): AgentProfile {
  return {
    ...profile,
    ...change,
    ...(change.inference ? { inference: { ...profile.inference, ...change.inference } } : {}),
    ...(change.capabilityModes
      ? { capabilityModes: { ...profile.capabilityModes, ...change.capabilityModes } }
      : {}),
  };
}

const choicesPerPage = 6;

export function AgentChoices({
  title,
  choices,
  selected,
  onChange,
  compact = false,
  skillRows = false,
  serviceRows = false,
}: {
  title: string;
  choices: AgentChoice[];
  selected: string[];
  onChange: (values: string[]) => void;
  compact?: boolean;
  skillRows?: boolean;
  serviceRows?: boolean;
}) {
  const t = useAgentText(),
    intl = useIntl();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [query]);
  const entries: AgentChoice[] = [
    ...choices,
    ...selected
      .filter((name) => !choices.some((c) => c.name === name))
      .map((name) => ({ name, description: t('unavailableOption') })),
  ];
  // Put saved choices first without moving rows under the pointer during edits.
  const [checked] = useState(() => new Set(selected));
  const inactive = (item: AgentChoice) => item.disabled || item.availability === 'disabled';
  entries.sort((a, b) =>
    Number(inactive(a)) - Number(inactive(b)) ||
    Number(checked.has(b.name)) - Number(checked.has(a.name))
  );
  const visible = entries.filter((entry) =>
    `${entry.title ?? ''} ${entry.name} ${entry.description ?? ''}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  );
  const pageCount = Math.ceil(visible.length / choicesPerPage);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const displayed = visible.slice(currentPage * choicesPerPage, (currentPage + 1) * choicesPerPage);
  return (
    <fieldset
      className={
        compact
          ? 'min-w-0 space-y-2'
          : 'min-w-0 space-y-3 rounded-lg border border-border-primary p-3'
      }
    >
      <legend className={compact ? 'sr-only' : 'px-1 text-sm font-medium'}>
        {title} ({intl.formatNumber(selected.length)})
      </legend>
      {(!compact || entries.length > choicesPerPage || query) && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-36 flex-1">
            <span className="sr-only">{t('searchChoices', { title })}</span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-primary/80"
              aria-hidden="true"
            />
            <input
              type="search"
              className={`${agentFieldClass} py-1.5 pl-8`}
              placeholder={t('searchChoices', { title })}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
              }}
            />
          </label>
          <div className="flex shrink-0 gap-3 text-xs">
            <button
              type="button"
              className="rounded px-1 py-1 hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-text-primary"
              onClick={() =>
                onChange([
                  ...new Set([
                    ...selected,
                    ...visible.filter((c) => !c.disabled && choices.includes(c)).map((c) => c.name),
                  ]),
                ])
              }
            >
              {t('selectAll')}
            </button>
            <button
              type="button"
              className="rounded px-1 py-1 hover:bg-background-secondary focus-visible:outline-2 focus-visible:outline-text-primary"
              onClick={() => {
                const matches = new Set(visible.map(option => option.name));
                onChange(selected.filter(name => !matches.has(name)));
              }}
            >
              {t('clear')}
            </button>
          </div>
        </div>
      )}
      <div className={serviceRows ? 'agent-choice-list agent-service-list' : 'agent-choice-list'}>
        {!entries.length && <p className="text-sm text-text-secondary">{t('emptyOptions')}</p>}
        {entries.length > 0 && !visible.length && (
          <p className="px-2 py-4 text-sm text-text-primary/80">{t('emptyChoices')}</p>
        )}
        {displayed.map((c) => {
          const hint =
            skillRows && !c.disabled && choices.some((item) => item.name === c.name)
              ? c.description
              : undefined;
          const status = c.availability === 'configured' ? t('configuredState')
            : c.availability === 'disabled' ? t('disabledState') : undefined;
          const row = (
            <label
              key={c.name}
              title={status}
              className={`agent-choice-item text-left ${skillRows ? 'draft-skill' : ''} ${selected.includes(c.name) ? 'is-selected' : ''}`}
            >
              <input
                type="checkbox"
                aria-label={c.title ?? c.name}
                aria-description={[hint, status].filter(Boolean).join(' · ') || undefined}
                disabled={c.disabled && !selected.includes(c.name)}
                className="mt-0.5 size-4 shrink-0 accent-current"
                checked={selected.includes(c.name)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...selected, c.name] : selected.filter((n) => n !== c.name)
                  )
                }
              />
              {skillRows && <SkillIcon small name={c.name} />}
              <span className="agent-choice-copy min-w-0">
                <span className="block break-words text-sm">{c.title ?? c.name}</span>
                {c.description && !hint && (
                  <span
                    className="line-clamp-2 text-xs leading-5 text-text-primary/80"
                    title={c.description}
                  >
                    {c.description}
                  </span>
                )}
                <span className="agent-choice-meta">
                  {c.availability === 'disabled' ? (
                    <span>{intl.formatMessage({ id: 'toolbox.statusDisabled', defaultMessage: 'Disabled' })}</span>
                  ) : c.source && c.source !== 'toolbox' ? (
                    <span>{t(c.source === 'bundled-role' ? 'roleSource' : 'builtinSource')}</span>
                  ) : null}
                </span>
              </span>
            </label>
          );
          return hint ? (
            <Tooltip key={c.name} delayDuration={500}>
              <TooltipTrigger asChild>{row}</TooltipTrigger>
              <TooltipContent
                sideOffset={4}
                className="max-w-sm leading-relaxed [overflow-wrap:anywhere]"
              >
                {hint}
              </TooltipContent>
            </Tooltip>
          ) : (
            row
          );
        })}
      </div>
      {pageCount > 1 && (
        <div className="agent-choice-pagination">
          <button
            type="button"
            disabled={currentPage === 0}
            onClick={() => setPage(currentPage - 1)}
          >
            {t('previousPage')}
          </button>
          <span role="status" className="tabular-nums">
            {t('choicesPage', { page: currentPage + 1, pages: pageCount })}
          </span>
          <button
            type="button"
            disabled={currentPage + 1 >= pageCount}
            onClick={() => setPage(currentPage + 1)}
          >
            {t('nextPage')}
          </button>
        </div>
      )}
    </fieldset>
  );
}

function ConfigSelect({
  label,
  value,
  onValueChange,
  menuTarget,
  children,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  menuTarget?: HTMLElement;
  children: ReactNode;
}) {
  if (menuTarget)
    return (
      <div className="draft-control" onFocusCapture={e => revealSection(e.currentTarget)}>
        <span>{label}</span>
        <SearchableSelect
          aria-label={label}
          className={agentFieldClass}
          settingsMenu
          menuPortalTarget={menuTarget}
          value={value}
          onValueChange={onValueChange}
        >
          {children}
        </SearchableSelect>
      </div>
    );
  return (
    <label className="grid min-w-0 grid-cols-1 items-center gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(10rem,15rem)]">
      <span>{label}</span>
      <select
        className={agentFieldClass}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      >
        {children}
      </select>
    </label>
  );
}

export function AgentConfigurationFields({
  profile,
  catalog,
  onChange,
  member = false,
  teamPosition = false,
  menuTarget,
  embedded = false,
  publicOnly = false,
}: {
  profile: AgentProfile;
  catalog: AgentCatalog;
  onChange: (change: Partial<AgentProfile>) => void;
  member?: boolean;
  teamPosition?: boolean;
  menuTarget?: HTMLElement;
  embedded?: boolean;
  publicOnly?: boolean;
}) {
  const t = useAgentText(),
    teamText = useTeamText(),
    intl = useIntl();
  const revealOpenSection = useRevealDisclosure();
  const modeFor = (key: 'skills' | 'tools' | 'mcpServers') =>
    profile.capabilityModes?.[key] ?? (profile.capabilities === 'inherit' ? 'inherit' : 'selected');
  const inheritLabel = t(member ? 'inheritParent' : 'inheritConversation');
  const modelLabel = t(member ? 'parentModel' : 'conversationModel');
  const legacyTools = modeFor('tools') === 'selected' || profile.tools.length > 0;
  const hasLegacyScope =
    legacyTools || profile.mcpTools !== undefined || profile.delegation !== undefined;
  const inference = profile.inference;
  const provider = inference?.model?.providerId,
    model = inference?.model?.modelId;
  const [modelMounted, setModelMounted] = useState(false);
  const [retryThinking, setRetryThinking] = useState(0);
  const [thinking, setThinking] = useState<{
    identity: string;
    options: AgentEffort[];
    failed?: boolean;
  }>();
  const modelIdentity = JSON.stringify([provider, model]);
  useEffect(() => {
    let active = true;
    if (provider && model)
      void acpReadModelThinkingSettings(provider, model)
        .then((settings) => {
          if (active)
            setThinking({
              identity: modelIdentity,
              options: settings.options.map((option) => (option === 'off' ? 'none' : option)),
            });
        })
        .catch(() => {
          if (active) setThinking({ identity: modelIdentity, options: [], failed: true });
        });
    return () => {
      active = false;
    };
  }, [provider, model, modelIdentity, retryThinking]);
  const effortName = (value: AgentEffort) => intl.formatMessage(agentEffortMessages[value]);
  const selected = inference?.thinkingEffort;
  const options = provider && model && thinking?.identity === modelIdentity
    ? thinking.options.filter(option => option !== 'default')
    : [];
  const selectModel = (connection?: string, value?: string) => {
    if (connection === provider && value === model && (connection || selected == null)) return;
    if (!connection && !teamPosition) {
      onChange({ inference: undefined });
      return;
    }
    onChange({
      inference: {
        model: connection ? { providerId: connection, modelId: value ?? '' } : null,
        thinkingEffort: connection ? 'default' : null,
      },
    });
  };
  const inheritsSkills = modeFor('skills') === 'inherit';
  const disabledSkills = profile.disabledSkills ?? [];
  const selectedSkills = inheritsSkills
    ? catalog.skills.filter(skill => !skill.disabled && (skill.roleOnly
        ? profile.skills.includes(skill.name)
        : !disabledSkills.includes(skill.name))).map(skill => skill.name)
    : profile.skills;
  const selectedServers = modeFor('mcpServers') === 'inherit'
    ? catalog.mcpServers.filter(server => !server.disabled).map(server => server.name)
    : profile.mcpServers;
  const selectionCount = (items: string[]) =>
    items.length ? teamText('selectedItems', { count: items.length }) : teamText('noneSelected');
  const skillCount = inheritsSkills && selectedSkills.some(name => !profile.skills.includes(name))
    ? selectNativeText(intl.locale, `${selectedSkills.length} available incl. inherited`,
        `可用 ${selectedSkills.length} 项（含继承）`, `可用 ${selectedSkills.length} 項（含繼承）`)
    : selectionCount(selectedSkills);

  function changeSkills(next: string[]) {
    if (!inheritsSkills) return onChange({ skills: next });

    // Patch only the visible changes. Preserve unknown entries and inherited future skills.
    const before = new Set(selectedSkills);
    const after = new Set(next);
    const bundled = new Set(profile.skills);
    const excluded = new Set(disabledSkills);
    const change: Partial<AgentProfile> = {};
    for (const skill of catalog.skills) {
      const name = skill.name;
      if (skill.disabled || before.has(name) === after.has(name)) continue;
      if (skill.roleOnly) {
        if (after.has(name)) bundled.add(name);
        else bundled.delete(name);
        change.skills = [...bundled];
      } else {
        if (after.has(name)) excluded.delete(name);
        else excluded.add(name);
        change.disabledSkills = [...excluded];
      }
    }
    if (Object.keys(change).length) onChange(change);
  }
  const scopeControl = (key: 'tools') => {
    const label = t('scopeLabel', { kind: teamText(key) });
    const select = (value: 'inherit' | 'selected') => {
      if (value !== modeFor(key)) onChange({ capabilityModes: { [key]: value } });
    };
    if (menuTarget)
      return (
        <div className="draft-control" onFocusCapture={e => revealSection(e.currentTarget)}>
          <span>{label}</span>
          <div className="draft-modes" role="group" aria-label={label}>
            {(['inherit', 'selected'] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                aria-pressed={modeFor(key) === mode}
                onClick={() => select(mode)}
              >
                {mode === 'inherit' ? t('inheritScope') : t('selectedOnly')}
              </button>
            ))}
          </div>
        </div>
      );
    return (
      <ConfigSelect
        label={label}
        value={modeFor(key)}
        onValueChange={(value) => select(value as 'inherit' | 'selected')}
      >
        <option value="inherit">{t('inheritScope')}</option>
        <option value="selected">{t('selectedOnly')}</option>
      </ConfigSelect>
    );
  };
  const summary = (label: string, value: string, onOpen?: () => void) => (
    <summary className="agent-config-row" onClick={onOpen && (e => { if (!e.currentTarget.parentElement?.hasAttribute('open')) onOpen(); })}>
      <span>{label}</span>
      <span className="agent-config-value" title={value}>
        {value}
      </span>
      <ChevronDown className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
    </summary>
  );
  const fields = (
    <>
      <details className="codepro-disclosure" onToggle={(e) => {
        if (e.currentTarget.open) setModelMounted(true);
        revealOpenSection(e);
      }}>
        {summary(
          t('modelThinking'),
          [model || modelLabel, selected && selected !== 'default' ? effortName(selected) : '']
            .filter(Boolean).join(' · '),
          () => {
            setModelMounted(true);
            if (thinking?.identity === modelIdentity && thinking.failed) setRetryThinking(n => n + 1);
          }
        )}
        {modelMounted && (
          <div className="agent-config-body space-y-4">
            <RecipeModelSelector
              appearance="agent"
              inheritLabel={modelLabel}
              selectedProvider={provider}
              selectedModel={model}
              onProviderChange={() => {}}
              onModelChange={(value) => selectModel(provider, value)}
              onSelectionChange={selectModel}
            />
            {provider && model && thinking?.identity !== modelIdentity && (
              <div className="draft-control" aria-busy="true">
                <span>{t('thinkingLevel')}</span>
                <div className="cbd-field flex min-h-10 items-center text-text-secondary">
                  {selected && selected !== 'default' ? effortName(selected) : '…'}
                </div>
              </div>
            )}
            {options.length > 0 && (
              <ConfigSelect
                menuTarget={menuTarget}
                label={t('thinkingLevel')}
                value={selected ?? (member && selected === null ? 'inherit' : 'default')}
                onValueChange={(value) =>
                  onChange({ inference: { thinkingEffort: value as AgentEffort } })
                }
              >
                {member && selected === null && (
                  <option value="inherit" disabled>{inheritLabel}</option>
                )}
                <option value="default">{effortName('default')}</option>
                {options.map((option) => (
                  <option key={option} value={option}>{effortName(option)}</option>
                ))}
                {selected && selected !== 'default' && !options.includes(selected) && (
                  <option disabled value={selected}>{effortName(selected)}</option>
                )}
              </ConfigSelect>
            )}
            {provider && model && thinking?.identity === modelIdentity && thinking.failed && (
              <p role="status" className="text-xs text-text-secondary">
                {t('thinkingFailed')}
              </p>
            )}
            {!model && selected && (
              <button
                type="button"
                className="text-xs text-text-secondary underline underline-offset-4"
                onClick={() => selectModel()}
              >
                {modelLabel}
              </button>
            )}
          </div>
        )}
      </details>
      <details className="codepro-disclosure" onToggle={revealOpenSection}>
        {summary(teamText('skills'), skillCount)}
        <div className="agent-config-body space-y-4">
          <AgentChoices
            compact
            title={teamText('skills')}
            skillRows={Boolean(menuTarget)}
            choices={catalog.skills}
            selected={selectedSkills}
            onChange={changeSkills}
          />
        </div>
      </details>
      <details className="codepro-disclosure" onToggle={revealOpenSection}>
        {summary(teamText('mcpServers'), selectionCount(selectedServers))}
        <div className="agent-config-body space-y-4">
          <AgentChoices
            compact
            title={teamText('mcpServers')}
            serviceRows
            choices={catalog.mcpServers}
            selected={selectedServers}
            onChange={(mcpServers) => {
              if (mcpServers.length === selectedServers.length &&
                  mcpServers.every(name => selectedServers.includes(name))) return;
              onChange({ mcpServers, capabilityModes: { mcpServers: 'selected' } });
            }}
          />
          {profile.mcpTools !== undefined && (
            <p className="text-xs text-text-secondary">{t('mcpExactRetained')}</p>
          )}
        </div>
      </details>
      {!publicOnly && hasLegacyScope && (
        <details className="codepro-disclosure" onToggle={revealOpenSection}>
          {summary(t('legacyScope'), t('restrictedAgent'))}
          <div className="agent-config-body space-y-4">
            <p className="text-xs leading-5 text-text-secondary">{t('legacyCapabilities')}</p>
            {legacyTools && (
              <>
                {scopeControl('tools')}
                {modeFor('tools') === 'selected' && (
                  <AgentChoices
                    compact
                    title={teamText('tools')}
                    choices={catalog.tools.map(({ name, title }) => ({ name, title }))}
                    selected={profile.tools}
                    onChange={(tools) => onChange({ tools })}
                  />
                )}
              </>
            )}
            {profile.mcpTools !== undefined && (
              <div className="space-y-2">
                {teamPosition && (
                  <p className="text-xs text-text-secondary">{t('teamMcpRestore')}</p>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => onChange({ mcpTools: undefined })}
                  />
                  {t('mcpListedOnly')}
                </label>
                <p className="text-xs leading-5 text-text-secondary">{t('mcpListHint')}</p>
                <AgentStringList
                  label={t('mcpToolList')}
                  value={profile.mcpTools}
                  onChange={(mcpTools) => onChange({ mcpTools })}
                />
              </div>
            )}
            {profile.delegation !== undefined && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={profile.delegation !== false}
                  onChange={(e) => onChange({ delegation: e.target.checked })}
                />
                {t('allowDelegation')}
              </label>
            )}
          </div>
        </details>
      )}
    </>
  );
  return embedded ? fields : <div className="agent-config-group">{fields}</div>;
}
