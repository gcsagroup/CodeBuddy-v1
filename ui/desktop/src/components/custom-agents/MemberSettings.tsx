import { useRef, useState } from 'react';
import { ConfirmationModal } from '../ui/ConfirmationModal';
import { SearchableSelect } from '../ui/SearchableSelect';
import { SlidersHorizontal } from 'lucide-react';
import { useIntl } from '../../i18n';
import { useTeamText } from './teamMessages';
import { agentDisplayName } from './presetDisplay';
import { buttonVariants } from '../ui/button';
import {
  AgentConfigurationFields,
  agentFieldClass,
  mergeAgentProfileChange,
} from './AgentConfigurationFields';
import type { AgentProfile, AgentCatalog, TeamSlotDraft } from './agentApi';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '../ui/dialog';
const buttonClass = buttonVariants({ variant: 'outline', size: 'sm' });

export function MemberRolePicker({
  slot, profiles, catalog, currentName, disabled, confirmChange, onReplace,
}: {
  slot: TeamSlotDraft;
  profiles: AgentProfile[];
  catalog: AgentCatalog;
  currentName: string;
  disabled: boolean;
  confirmChange: boolean;
  onReplace: (profile: AgentProfile) => void;
}) {
  const t = useTeamText();
  const displayName = agentDisplayName(profiles, catalog.presets, useIntl().locale);
  const trigger = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<AgentProfile>();
  return (
    <div className="min-w-0 flex-1" ref={trigger}>
      <SearchableSelect
        settingsMenu
        menuPortalTarget={document.body}
        disabled={disabled}
        aria-label={t('sourceRole')}
        triggerLabel={t('replaceRole')}
        value={slot.role.id}
        onValueChange={(id) => {
          if (id === slot.role.id) return;
          const next = profiles.find(profile => profile.id === id);
          if (!next?.id || !next.revision) return;
          if (confirmChange) setPending(next);
          else onReplace(next);
        }}
      >
        <option value={slot.role.id}>{displayName({ id: slot.role.id, name: currentName })}</option>
        {profiles.filter(profile => profile.id !== slot.role.id).map(profile => (
          <option key={profile.id} value={profile.id}>{displayName(profile)}</option>
        ))}
      </SearchableSelect>
      <ConfirmationModal
        isOpen={Boolean(pending)}
        title={t('replaceRole')}
        message={t('replaceRoleHint', { name: pending ? displayName(pending) : '' })}
        confirmLabel={t('replaceRole')}
        cancelLabel={t('cancel')}
        onCancel={() => setPending(undefined)}
        onConfirm={() => {
          if (pending && !disabled) onReplace(pending);
          setPending(undefined);
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}

export function MemberSettings({
  source,
  slot,
  catalog,
  main,
  disabled,
  onConfirm,
}: {
  source: AgentProfile;
  slot: TeamSlotDraft;
  catalog: AgentCatalog;
  main: boolean;
  disabled: boolean;
  onConfirm: (value: TeamSlotDraft['overrides']) => void;
}) {
  const intl = useIntl(),
    t = useTeamText();
  const [discard, setDiscard] = useState(false);
  const [open, setOpen] = useState(false);
  const [menuTarget, setMenuTarget] = useState<HTMLElement>();
  const [edits, setEdits] = useState(slot.overrides);
  const title = intl.formatMessage({
    id: 'agentDrafts.memberSettings',
    defaultMessage: 'Member settings',
  });
  const effective = mergeAgentProfileChange(source, edits);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setEdits(slot.overrides);
        if (!next && JSON.stringify(effective) !== JSON.stringify(mergeAgentProfileChange(source, slot.overrides))) {
          setDiscard(true);
          return;
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <button type="button" className={buttonClass} data-focus-field="prompt" disabled={disabled}>
          <SlidersHorizontal size={15} />
          {title}
        </button>
      </DialogTrigger>
      <DialogContent
        className="draft-settings sm:max-w-3xl grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0"
        onEscapeKeyDown={(event) => {
          // Radix handles Escape in capture, before the open select sees it.
          if (event.isComposing || event.repeat || (event.target instanceof globalThis.Element &&
              event.target.matches('input[role="combobox"][aria-expanded="true"]')))
            event.preventDefault();
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const dialog = e.currentTarget as HTMLElement;
          setMenuTarget(dialog);
          dialog.focus();
        }}
      >
        <DialogHeader className="px-6 py-4 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="flex flex-wrap gap-x-3 text-xs">
            <span className="font-medium text-text-primary [overflow-wrap:anywhere]">
              {effective.name}
            </span>
            <span>{t('onlyTeam')}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="draft-settings-scroll min-h-0 min-w-0 overflow-y-auto overscroll-contain">
          <label className="block space-y-2 text-sm">
            {intl.formatMessage({
              id: 'agentDrafts.roleInstructionsForThisTeam',
              defaultMessage: 'Role instructions for this team',
            })}
            <textarea
              required
              className={agentFieldClass}
              rows={4}
              maxLength={32000}
              value={effective.prompt}
              onChange={(event) => setEdits({ ...edits, prompt: event.target.value })}
            />
          </label>
          <AgentConfigurationFields
            profile={effective}
            catalog={catalog}
            member={!main}
            embedded
            menuTarget={menuTarget}
            teamPosition
            onChange={(change) => {
              const overrides = mergeAgentProfileChange(edits as AgentProfile, change);
              if (
                Object.prototype.hasOwnProperty.call(change, 'inference') &&
                change.inference === undefined
              )
                delete overrides.inference;
              if (
                Object.prototype.hasOwnProperty.call(change, 'mcpTools') &&
                change.mcpTools === undefined
              )
                delete overrides.mcpTools;
              setEdits(overrides);
            }}
          />
        </div>
        <DialogFooter className="flex-row justify-end border-t border-border-primary px-6 py-4">
          <DialogClose asChild>
            <button type="button" className={buttonClass}>
              {t('cancel')}
            </button>
          </DialogClose>
          <button
            type="button"
            disabled={disabled || !effective.prompt.trim()}
            className={buttonVariants({ size: 'sm' })}
            onClick={() => {
              onConfirm(edits);
              setOpen(false);
            }}
          >
            {intl.formatMessage({ id: 'extensionInstallModal.ok', defaultMessage: 'OK' })}
          </button>
        </DialogFooter>
        <ConfirmationModal
          isOpen={discard}
          title={t('discardTitle')}
          message={effective.name}
          cancelLabel={t('keepEditing')}
          confirmLabel={t('discard')}
          onCancel={() => setDiscard(false)}
          onConfirm={() => {
            setDiscard(false);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
