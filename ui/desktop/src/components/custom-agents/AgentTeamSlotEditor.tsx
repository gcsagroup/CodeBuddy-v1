import { Trash2 } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { agentFieldClass } from './AgentConfigurationFields';
import { AgentRoleRevisionReview } from './AgentRoleRevisionReview';
import { DraftAvatar } from './AgentEditorFields';
import { MemberRolePicker, MemberSettings } from './MemberSettings';
import { useIntl } from '../../i18n';
import type { AgentCatalog, AgentProfile, TeamSlotDraft } from './agentApi';
import { useTeamText } from './teamMessages';

export function AgentTeamSlotEditor({
  slot,
  displayRole,
  teamId,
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
  displayRole: (profile: AgentProfile) => string;
  teamId?: string;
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
  const latest = profiles.find((profile) => profile.id === slot.role.id);
  const sourceLabel = displayRole(source);
  const changed = Object.keys(slot.overrides).length > 0;
  const updateIdentity = (key: 'avatar' | 'name', value: string) => {
    const overrides = { ...slot.overrides, [key]: value };
    if (value === source[key]) delete overrides[key];
    onUpdate({ overrides });
  };
  return (
    <section
      className="draft-member-fields space-y-4 pb-5"
      aria-label={t(main ? 'editLead' : 'editMember', { name: displayRole(effective) })}
    >
      {!latest && (
        <p role="alert" className="text-sm text-text-danger">
          {t('sourceDeleted')}
        </p>
      )}
      <DraftAvatar
        identity={effective.id} teamId={teamId} slotId={slot.id}
        label={t('avatar')}
        value={effective.avatar}
        avatars={avatars}
        onPick={(value) =>
          typeof value === 'string' ? updateIdentity('avatar', value) : onUpload(value)
        }
      />
      <div className="draft-source grid min-w-0 flex-1 items-end gap-3 text-sm">
        <label className="min-w-0 space-y-2">
          {intl.formatMessage({ id: 'agentDrafts.memberName', defaultMessage: 'Member name' })}
          {effective.name !== sourceLabel && (
            <span className="ml-2 text-xs font-normal text-text-muted [overflow-wrap:anywhere]">
              {t('sourceRole')} {sourceLabel}
            </span>
          )}
          <input
            aria-label={intl.formatMessage({ id: 'agentDrafts.memberName', defaultMessage: 'Member name' })}
            required
            maxLength={80}
            data-editor-heading
            data-focus-field="name"
            className={agentFieldClass}
            value={effective.name}
            onChange={(event) => updateIdentity('name', event.target.value)}
          />
        </label>
        <MemberRolePicker
          slot={slot}
          catalog={catalog}
          profiles={profiles}
          currentName={source.name}
          disabled={busy}
          confirmChange={changed}
          onReplace={onReplace}
        />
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
        {!main && (
          <button
            type="button"
            className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'ms-auto text-text-secondary hover:text-text-danger' })}
            aria-description={t('removeHint')}
            title={t('removeHint')}
            onClick={onRemove}
          >
            <Trash2 className="size-4" />
            {t('removeMember')}
          </button>
        )}
      </div>
      {latest && latest.revision !== slot.role.revision && (
        <AgentRoleRevisionReview
          adopted={source}
          latest={latest}
          busy={busy}
          onAdopt={() => onAdopt(latest)}
        />
      )}
    </section>
  );
}
