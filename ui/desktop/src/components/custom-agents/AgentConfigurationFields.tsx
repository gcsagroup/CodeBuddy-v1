import { SkillIcon } from '../ui/SkillIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/Tooltip';
import { SearchableSelect } from '../ui/SearchableSelect';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RecipeModelSelector } from '../recipes/shared/RecipeModelSelector';
import type { AgentProfile, AgentCatalog, AgentChoice, AgentEffort } from './agentApi';
import { acpReadModelThinkingSettings } from '../../acp/providers';
import { ChevronDown, Search } from 'lucide-react';
import { useIntl } from '../../i18n';
import { agentEffortMessages, useAgentText } from './agentMessages';
import { useTeamText } from './teamMessages';
import '../ui/disclosure.css';

export const agentFieldClass = 'w-full min-w-0 cbd-field';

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

export function AgentChoices({
  title,
  choices,
  selected,
  onChange,
  compact = false,
  skillRows = false,
}: {
  title: string;
  choices: AgentChoice[];
  selected: string[];
  onChange: (values: string[]) => void;
  compact?: boolean;
  skillRows?: boolean;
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
  const checked = new Set(selected);
  entries.sort((a, b) => Number(checked.has(b.name)) - Number(checked.has(a.name)));
  const visible = entries.filter((entry) =>
    `${entry.title ?? ''} ${entry.name} ${entry.description ?? ''}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / 6) - 1));
  const displayed = visible.slice(currentPage * 6, currentPage * 6 + 6);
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
      {(!compact || entries.length > 8) && (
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
              onClick={() => onChange([])}
            >
              {t('clear')}
            </button>
          </div>
        </div>
      )}
      <div className="agent-choice-list">
        {!entries.length && <p className="text-sm text-text-secondary">{t('emptyOptions')}</p>}
        {entries.length > 0 && !visible.length && (
          <p className="px-2 py-4 text-sm text-text-primary/80">{t('emptyChoices')}</p>
        )}
        {displayed.map((c) => {
          const hint =
            skillRows && !c.disabled && choices.some((item) => item.name === c.name)
              ? c.description
              : undefined;
          const row = (
            <label
              key={c.name}
              className={`agent-choice-item ${skillRows ? 'draft-skill' : ''} ${selected.includes(c.name) ? 'is-selected' : ''}`}
            >
              <input
                type="checkbox"
                aria-label={c.title ?? c.name}
                aria-description={hint}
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
                  {c.source && (
                    <span>
                      {t(
                        c.source === 'toolbox'
                          ? 'toolboxSource'
                          : c.source === 'bundled-role'
                            ? 'roleSource'
                            : 'builtinSource'
                      )}
                    </span>
                  )}
                  {c.availability && c.availability !== 'bundled' && (
                    <span>
                      {t(
                        c.availability === 'configured'
                          ? 'configuredState'
                          : c.availability === 'disabled'
                            ? 'disabledState'
                            : 'enabledState'
                      )}
                    </span>
                  )}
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
      {visible.length > 6 && (
        <div className="agent-choice-pagination">
          <span>
            {t('choicesPage', {
              start: currentPage * 6 + 1,
              end: Math.min(visible.length, currentPage * 6 + 6),
              count: visible.length,
            })}
          </span>
          <div>
            <button
              type="button"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              {t('previousPage')}
            </button>
            <button
              type="button"
              disabled={(currentPage + 1) * 6 >= visible.length}
              onClick={() => setPage(currentPage + 1)}
            >
              {t('nextPage')}
            </button>
          </div>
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
      <div className="draft-control">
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
  const modeFor = (key: 'skills' | 'tools' | 'mcpServers') =>
    profile.capabilityModes?.[key] ?? (profile.capabilities === 'inherit' ? 'inherit' : 'selected');
  const inheritLabel = t(member ? 'inheritParent' : 'inheritConversation');
  const roleSkills = catalog.skills.filter((skill) => skill.roleOnly);
  const legacyTools = modeFor('tools') === 'selected' || profile.tools.length > 0;
  const hasLegacyScope =
    legacyTools || profile.mcpTools !== undefined || profile.delegation !== undefined;
  const inference = profile.inference;
  const provider = inference?.model?.providerId,
    model = inference?.model?.modelId;
  const [modelOpen, setModelOpen] = useState(false);
  const [thinking, setThinking] = useState<{
    identity: string;
    options: AgentEffort[];
    failed?: boolean;
  }>();
  const modelIdentity = JSON.stringify([provider, model]);
  useEffect(() => {
    let active = true;
    if (modelOpen && provider && model)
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
  }, [modelOpen, provider, model, modelIdentity]);
  const effortName = (value: AgentEffort) => intl.formatMessage(agentEffortMessages[value]);
  const options: AgentEffort[] =
    provider && model
      ? thinking?.identity === modelIdentity
        ? thinking.options
        : []
      : (Object.keys(agentEffortMessages) as AgentEffort[]);
  const selected = inference?.thinkingEffort;
  const bundledNames = roleSkills
    .filter((skill) => profile.skills.includes(skill.name))
    .map((skill) => skill.title ?? skill.name)
    .join('、');
  const scopeSummary = (key: 'skills' | 'mcpServers') => {
    if (modeFor(key) === 'selected')
      return teamText('selectedItems', { count: profile[key].length });
    return key === 'skills' && bundledNames
      ? bundledNames
      : menuTarget
        ? inheritLabel
        : t('automatic');
  };
  const scopeControl = (key: 'skills' | 'tools' | 'mcpServers') => {
    const label = t('scopeLabel', { kind: teamText(key) });
    const select = (value: 'inherit' | 'selected') =>
      onChange({ capabilityModes: { [key]: value } });
    if (menuTarget)
      return (
        <div className="draft-control">
          <span>{label}</span>
          <div className="draft-modes" role="group" aria-label={label}>
            {(['inherit', 'selected'] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                aria-pressed={modeFor(key) === mode}
                onClick={() => select(mode)}
              >
                {mode === 'inherit' ? inheritLabel : t('selectedOnly')}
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
        <option value="inherit">{inheritLabel}</option>
        <option value="selected">{t('selectedOnly')}</option>
      </ConfigSelect>
    );
  };
  const summary = (label: string, value: string) => (
    <summary className="agent-config-row">
      <span>{label}</span>
      <span className="agent-config-value" title={value}>
        {value}
      </span>
      <ChevronDown className="size-4 shrink-0 text-text-secondary" aria-hidden="true" />
    </summary>
  );
  const fields = (
    <>
      <details className="codepro-disclosure" onToggle={(e) => setModelOpen(e.currentTarget.open)}>
        {summary(
          t('modelThinking'),
          model
            ? `${model}${selected ? ` · ${effortName(selected)}` : ''}`
            : selected
              ? effortName(selected)
              : t('automatic')
        )}
        {modelOpen && (
          <div className="agent-config-body space-y-4">
            <RecipeModelSelector
              appearance="agent"
              inheritLabel={t('inheritCaller')}
              selectedProvider={provider}
              selectedModel={model}
              onProviderChange={() => {}}
              onModelChange={(value) => {
                if (inference?.model)
                  onChange({ inference: { model: { ...inference.model, modelId: value ?? '' } } });
              }}
              onSelectionChange={(connection, value) => {
                if (connection || inference)
                  onChange({
                    inference: {
                      model: connection ? { providerId: connection, modelId: value ?? '' } : null,
                    },
                  });
              }}
            />
            <ConfigSelect
              menuTarget={menuTarget}
              label={t('thinkingLevel')}
              value={selected ?? 'inherit'}
              onValueChange={(value) => {
                if (inference || value !== 'inherit')
                  onChange({
                    inference: {
                      thinkingEffort: value === 'inherit' ? null : (value as AgentEffort),
                    },
                  });
              }}
            >
              <option value="inherit">{t('inheritCaller')}</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {effortName(option)}
                </option>
              ))}
              {selected && !options.includes(selected) && (
                <option value={selected}>{effortName(selected)}</option>
              )}
            </ConfigSelect>
            {provider && model && thinking?.identity === modelIdentity && thinking.failed && (
              <p role="status" className="text-xs text-text-secondary">
                {t('thinkingFailed')}
              </p>
            )}
            {!teamPosition && inference && (
              <button
                type="button"
                className="text-xs text-text-secondary underline underline-offset-4"
                onClick={() => onChange({ inference: undefined })}
              >
                {t('inheritConversation')}
              </button>
            )}
          </div>
        )}
      </details>
      <details className="codepro-disclosure">
        {summary(
          teamText('skills'),
          publicOnly
            ? teamText('selectedItems', { count: profile.skills.length })
            : scopeSummary('skills')
        )}
        <div className="agent-config-body space-y-4">
          {!publicOnly && scopeControl('skills')}
          {!menuTarget && !publicOnly && modeFor('skills') === 'inherit' && (
            <p className="agent-scope-hint">{t('inheritSkillsHint')}</p>
          )}
          {publicOnly || modeFor('skills') === 'selected' ? (
            <AgentChoices
              compact
              title={teamText('skills')}
              skillRows={Boolean(menuTarget)}
              choices={catalog.skills}
              selected={profile.skills}
              onChange={(skills) => onChange({ skills })}
            />
          ) : (
            roleSkills.length > 0 && (
              <details
                className={
                  menuTarget ? 'agent-bundled-skills codepro-disclosure' : 'agent-bundled-skills'
                }
              >
                {menuTarget ? (
                  summary(t('roleSource'), bundledNames)
                ) : (
                  <summary>{t('roleSource')}</summary>
                )}
                <p className="agent-scope-hint">{t('roleSkillsHint')}</p>
                <AgentChoices
                  compact
                  title={t('supportingSkills')}
                  skillRows={Boolean(menuTarget)}
                  choices={roleSkills}
                  selected={profile.skills.filter((name) =>
                    roleSkills.some((skill) => skill.name === name)
                  )}
                  onChange={(values) =>
                    onChange({
                      skills: [
                        ...profile.skills.filter(
                          (name) => !roleSkills.some((skill) => skill.name === name)
                        ),
                        ...values,
                      ],
                    })
                  }
                />
              </details>
            )
          )}
        </div>
      </details>
      {!publicOnly && (
        <details className="codepro-disclosure">
          {summary(teamText('mcpServers'), scopeSummary('mcpServers'))}
          <div className="agent-config-body space-y-4">
            {scopeControl('mcpServers')}
            {modeFor('mcpServers') === 'selected' && (
              <AgentChoices
                compact
                title={teamText('mcpServers')}
                choices={catalog.mcpServers}
                selected={profile.mcpServers}
                onChange={(mcpServers) => onChange({ mcpServers })}
              />
            )}
            {profile.mcpTools !== undefined && (
              <p className="text-xs text-text-secondary">{t('mcpExactRetained')}</p>
            )}
          </div>
        </details>
      )}
      {!publicOnly && hasLegacyScope && (
        <details className="codepro-disclosure">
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
