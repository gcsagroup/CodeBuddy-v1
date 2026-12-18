import { useState, useEffect, useRef } from 'react';
import { ChevronRight, MessageSquare, Pencil, Plus, X, ImagePlus } from 'lucide-react';
import { useIntl } from '../../i18n';
import { buttonVariants } from '../ui/button';
import { Dialog, DialogTrigger } from '../ui/dialog';
import { AgentAvatar } from './AgentAvatar';
import { AgentAvatarPicker, agentAvatarMessages } from './AgentAvatarPicker';
import { AgentTagsInput } from './AgentTagsInput';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import { AgentConfigurationFields, agentFieldClass } from './AgentConfigurationFields';
import type { AgentTeamDraft, AgentProfile, AgentCatalog } from './agentApi';
import { agentStarterMessages } from './agentPresetPresentation';
import './agentDrafts.css';

export function useTopicExamples(tags: string[], name = '') {
  const intl = useIntl();
  const topics = tags.map((tag) => tag.trim()).filter(Boolean);
  const topic = topics[0] || name.trim();
  return topic
    ? [
        intl.formatMessage(agentStarterMessages.tagPlan, { topic }),
        intl.formatMessage(agentStarterMessages.tagReview, { topic: topics[1] || topic }),
      ]
    : [];
}

function TeamExamples({
  suggestions,
  value,
  onChange,
}: {
  suggestions: string[];
  value: string[];
  onChange: (examples: string[]) => void;
}) {
  const intl = useIntl();
  const t = useTeamText();
  const [rows, setRows] = useState(value);
  const [showSuggestions, setShowSuggestions] = useState(!value.length);
  const last = useRef(value);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (last.current !== value) {
      last.current = value;
      setRows(value);
    }
  }, [value]);
  function edit(next: string[]) {
    setRows(next);
    last.current = next.map((v) => v.trim()).filter(Boolean);
    onChange(last.current);
  }
  function add() {
    setShowSuggestions(false);
    const blank = rows.findIndex((v) => !v.trim());
    if (blank < 0) setRows([...rows, '']);
    requestAnimationFrame(() =>
      list.current?.querySelectorAll('textarea')[blank < 0 ? rows.length : blank]?.focus()
    );
  }
  const remove = intl.formatMessage({ id: 'agentSelector.remove', defaultMessage: 'Remove' });
  return (
    <div ref={list} className="draft-examples pb-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          {t('examples')}
        </h3>
        {rows.length < 8 && (
          <button type="button" className="draft-link" onClick={add}>
            <Plus size={15} />
            {intl.formatMessage({ id: 'customProviderForm.add', defaultMessage: 'Add' })}
          </button>
        )}
      </div>
      {showSuggestions &&
        rows.length < 8 &&
        suggestions
          .filter((example) => !value.includes(example))
          .map((example) => (
            <button
              key={example}
              type="button"
              className="draft-example w-full text-start text-text-secondary hover:text-text-primary"
              onClick={() => edit([...rows.filter((row) => row.trim()), example])}
            >
              <MessageSquare size={15} aria-hidden />
              <span className="flex-1">{example}</span>
              <Plus size={15} aria-hidden />
            </button>
          ))}
      {rows.map((row, i) => (
        <div className="draft-example" key={i}>
          <MessageSquare size={15} aria-hidden />
          <textarea
            rows={1}
            maxLength={200}
            aria-label={t('examples') + ' ' + (i + 1)}
            value={row}
            onChange={(event) => {
              setShowSuggestions(false);
              edit(rows.map((v, j) => (j === i ? event.target.value : v)));
            }}
          />
          <button
            type="button"
            aria-label={remove + ' ' + t('examples') + ' ' + (i + 1)}
            onClick={() => edit(rows.filter((_, j) => i !== j))}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function DraftAvatar({
  label,
  value,
  avatars,
  onPick,
}: {
  label: string;
  value: string;
  avatars: string[];
  onPick: (value: string | File) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" title={label} aria-label={label} className="draft-avatar">
          <AgentAvatar avatar={value} className="size-8 text-2xl" />
          <Pencil aria-hidden size={15} />
        </button>
      </DialogTrigger>
      {open && (
        <AgentAvatarPicker
          value={value}
          avatars={avatars}
          onChange={onPick}
          onUpload={onPick}
          onClose={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

type IdentityProps = {
  value: Pick<AgentTeamDraft, 'avatar' | 'name' | 'description' | 'tags'>;
  team?: boolean;
  locked: boolean;
  avatars: string[];
  suggestions: string[];
  onAvatar: (value: string | File) => void;
  onName: (name: string) => void;
  onDescription: (description: string) => void;
  onTags: (tags: string[]) => void;
};
export function EditorIdentity({
  value,
  team = false,
  locked,
  avatars,
  suggestions,
  onAvatar,
  onName,
  onDescription,
  onTags,
}: IdentityProps) {
  const intl = useIntl(),
    t = useTeamText(),
    text = useAgentText();
  const upload = useRef<HTMLInputElement>(null);
  return (
    <div className="editor-identity space-y-4">
      <div className="flex items-end gap-3">
        <DraftAvatar
          label={
            team
              ? intl.formatMessage({ id: 'agentDrafts.teamAvatar', defaultMessage: 'Team avatar' })
              : intl.formatMessage(agentAvatarMessages.title)
          }
          value={value.avatar}
          avatars={avatars}
          onPick={onAvatar}
        />
        <label className="min-w-0 flex-1 text-sm">
          {team
            ? intl.formatMessage({ id: 'agentDrafts.teamName', defaultMessage: 'Team name' })
            : text('name')}
          <input
            name={team ? undefined : 'agent-name'}
            data-focus-field="name"
            required
            maxLength={80}
            className={agentFieldClass}
            value={value.name}
            placeholder={team ? undefined : text('nameHint')}
            onChange={(e) => onName(e.target.value)}
          />
        </label>
        <button
          type="button"
          title={t('uploadAvatar')}
          aria-label={t('uploadAvatar')}
          className={buttonVariants({ variant: 'ghost', shape: 'round' })}
          onClick={() => upload.current?.click()}
        >
          <ImagePlus />
        </button>
        <input
          type="file"
          hidden
          ref={upload}
          aria-label={t('avatarFile')}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onAvatar(file);
          }}
        />
      </div>
      <label className="block text-sm">
        {team
          ? intl.formatMessage({
              id: 'agentDrafts.teamDescription',
              defaultMessage: 'Team description',
            })
          : text('abilitySummary')}
        <textarea
          className={agentFieldClass}
          rows={2}
          maxLength={team ? 512 : 180}
          value={value.description}
          placeholder={team ? t('descriptionHint') : text('abilityHint')}
          onChange={(e) => onDescription(e.target.value)}
        />
      </label>
      <div className="draft-tags">
        <AgentTagsInput
          disabled={locked}
          suggestions={suggestions}
          value={value.tags}
          onChange={onTags}
        />
      </div>
    </div>
  );
}

export function ProfileEditorFields({
  profile,
  catalog,
  locked,
  avatars,
  suggestions,
  onAvatar,
  onChange,
  menuTarget,
  publicOnly,
  instructionsOpen = true,
  onToggle,
}: Pick<IdentityProps, 'locked' | 'avatars' | 'suggestions' | 'onAvatar'> & {
  profile: AgentProfile;
  catalog: AgentCatalog;
  menuTarget?: HTMLElement;
  publicOnly?: boolean;
  onChange: (change: Partial<AgentProfile>) => void;
  instructionsOpen?: boolean;
  onToggle?: (open: boolean) => void;
}) {
  const text = useAgentText();
  return (
    <>
      <EditorIdentity
        value={{ ...profile, description: profile.description ?? '', tags: profile.tags ?? [] }}
        locked={locked}
        avatars={avatars}
        suggestions={suggestions}
        onAvatar={onAvatar}
        onName={(name) => onChange({ name })}
        onDescription={(description) => onChange({ description })}
        onTags={(tags) => onChange({ tags })}
      />
      <div className="agent-config-group agent-editor-options draft-team-fields draft-settings mt-4">
        <details
          className="draft-fold"
          open={instructionsOpen}
          onToggle={(e) => onToggle?.(e.currentTarget.open)}
        >
          <summary>
            <span>{text('personaPrompt')}</span>
            <ChevronRight />
          </summary>
          <div className="pb-4">
            <textarea
              required
              maxLength={32000}
              rows={10}
              className={agentFieldClass}
              aria-label={text('personaPrompt')}
              value={profile.prompt}
              onChange={(e) => onChange({ prompt: e.target.value })}
              placeholder={text('promptHint')}
            />
          </div>
        </details>
        <AgentConfigurationFields
          embedded
          profile={profile}
          catalog={catalog}
          publicOnly={publicOnly}
          menuTarget={menuTarget}
          onChange={onChange}
        />
      </div>
    </>
  );
}

export function TeamInstructions({
  team,
  onChange,
}: {
  team: AgentTeamDraft;
  onChange: (change: Partial<AgentTeamDraft>) => void;
}) {
  const intl = useIntl();
  const suggestions = useTopicExamples(team.tags, team.name);
  return (
    <div className="draft-team-fields draft-team-instructions mt-4">
      <details open className="draft-fold">
        <summary>
          <span>
            {intl.formatMessage({
              id: 'agentDrafts.collaborationInstructions',
              defaultMessage: 'Collaboration instructions',
            })}
          </span>
          <ChevronRight />
        </summary>
        <div className="space-y-3 pb-4">
          <textarea
            aria-label={intl.formatMessage({
              id: 'agentDrafts.collaborationInstructions',
              defaultMessage: 'Collaboration instructions',
            })}
            className={agentFieldClass}
            rows={10}
            maxLength={16000}
            value={team.instructions}
            onChange={(event) => onChange({ instructions: event.target.value })}
          />
        </div>
      </details>
      <TeamExamples
        suggestions={suggestions}
        value={team.examples}
        onChange={(examples) => onChange({ examples })}
      />
    </div>
  );
}
