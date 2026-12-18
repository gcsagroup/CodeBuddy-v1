import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { agentFieldClass } from './AgentConfigurationFields';
import { AgentRoleRevisionReview } from './AgentRoleRevisionReview';
import { DraftAvatar } from './AgentEditorFields';
import { SearchableSelect } from '../ui/SearchableSelect';
import { MemberSettings } from './MemberSettings';
import { useIntl } from '../../i18n';
import type { AgentCatalog, AgentProfile, TeamSlotDraft } from './agentApi';
import { useTeamText } from './teamMessages';

export function AgentTeamSlotEditor({
  slot,
  source,
  effective,
  profiles,
  avatars,
  catalog,
  main,
  busy,
  onUpdate,
  onReplace,
  onAdopt,
  onUpload,
  onRemove,
}: {
  slot: TeamSlotDraft;
  source: AgentProfile;
  effective: AgentProfile;
  profiles: AgentProfile[];
  avatars: string[];
  catalog: AgentCatalog;
  main: boolean;
  busy: boolean;
  onUpdate: (change: Partial<TeamSlotDraft>) => void;
  onReplace: (profile: AgentProfile) => void;
  onAdopt: (profile: AgentProfile) => void;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const t = useTeamText();
  const intl = useIntl();
  const [replacement, setReplacement] = useState<AgentProfile>();
  const latest = profiles.find((profile) => profile.id === slot.role.id);
  const changed = Object.keys(slot.overrides).length > 0;
  const updateIdentity = (key: 'avatar' | 'name', value: string) => {
    const overrides = { ...slot.overrides, [key]: value };
    if (value === source[key]) delete overrides[key];
    onUpdate({ overrides });
  };
  return (
    <section
      className="space-y-3 pb-4"
      aria-label={t(main ? 'editLead' : 'editMember', { name: effective.name })}
    >
      {!latest && (
        <p role="alert" className="text-sm text-text-danger">
          {t('sourceDeleted')}
        </p>
      )}
      <div className="flex items-end gap-3">
        <DraftAvatar
          label={t('avatar')}
          value={effective.avatar}
          avatars={avatars}
          onPick={(value) =>
            typeof value === 'string' ? updateIdentity('avatar', value) : onUpload(value)
          }
        />
        <div className="draft-source grid min-w-0 flex-1 items-end gap-3 text-sm">
          <label className="min-w-0">
            {intl.formatMessage({ id: 'agentDrafts.memberName', defaultMessage: 'Member name' })}
            <input
              required
              maxLength={80}
              data-editor-heading
              data-focus-field="name"
              className={agentFieldClass}
              value={effective.name}
              onChange={(event) => updateIdentity('name', event.target.value)}
            />
          </label>
          <div className="min-w-0">
            <div className="mb-1.5">{t('sourceRole')}</div>
            <SearchableSelect
              settingsMenu
              menuPortalTarget={document.body}
              disabled={busy}
              aria-label={t('sourceRole')}
              value={slot.role.id}
              onValueChange={(id) => {
                const next = profiles.find((profile) => profile.id === id);
                if (!next || next.id === slot.role.id) return;
                if (changed) {
                  setReplacement(next);
                } else onReplace(next);
              }}
            >
              {!latest && <option value={slot.role.id}>{source.name}</option>}
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
        </div>
      </div>
      <label className="block space-y-2 text-sm">
        {intl.formatMessage({
          id: 'agentDrafts.teamResponsibilities',
          defaultMessage: 'Team responsibilities',
        })}
        <textarea
          rows={2}
          maxLength={4000}
          className={agentFieldClass}
          value={slot.duty}
          placeholder={t('dutyHint')}
          onChange={(event) => onUpdate({ duty: event.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <MemberSettings
          source={source}
          slot={slot}
          catalog={catalog}
          main={main}
          disabled={busy}
          onConfirm={(overrides) => onUpdate({ overrides })}
        />
      </div>
      {(replacement || (latest && latest.revision !== slot.role.revision)) && (
        <div className="mt-4 space-y-4">
          {replacement && (
            <div
              className="space-y-3 rounded-lg bg-background-secondary p-3"
              role="group"
              aria-label={t('replaceRole')}
            >
              <p className="text-sm">{t('replaceRoleHint', { name: replacement.name })}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  onClick={() => {
                    onReplace(replacement);
                    setReplacement(undefined);
                  }}
                >
                  {t('replaceRole')}
                </button>
                <button
                  type="button"
                  className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                  onClick={() => setReplacement(undefined)}
                >
                  {t('cancel')}
                </button>
              </div>
            </div>
          )}
          {latest && latest.revision !== slot.role.revision && (
            <AgentRoleRevisionReview
              adopted={source}
              latest={latest}
              busy={busy}
              onAdopt={() => onAdopt(latest)}
            />
          )}
        </div>
      )}
      {!main && (
        <div className="space-y-2 border-t border-border-primary pt-5">
          <button
            type="button"
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            onClick={onRemove}
          >
            <Trash2 className="size-4" />
            {t('removeMember')}
          </button>
          <p className="text-xs leading-5 text-text-secondary">{t('removeHint')}</p>
        </div>
      )}
    </section>
  );
}
