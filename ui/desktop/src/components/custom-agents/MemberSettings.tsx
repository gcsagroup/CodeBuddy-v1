import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useIntl } from '../../i18n';
import { useAgentText } from './agentMessages';
import { useTeamText } from './teamMessages';
import { buttonVariants } from '../ui/button';
import {
  AgentConfigurationFields,
  agentFieldClass,
  mergeAgentProfileChange,
} from './AgentConfigurationFields';
import type { AgentProfile, AgentOverrides, AgentCatalog, TeamSlotDraft } from './agentApi';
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
  const [open, setOpen] = useState(false);
  const [menuTarget, setMenuTarget] = useState<HTMLElement>();
  const [edits, setEdits] = useState(slot.overrides);
  const title = intl.formatMessage({
    id: 'agentDrafts.memberSettings',
    defaultMessage: 'Member settings',
  });
  const agentText = useAgentText();
  const restore = (key: keyof AgentOverrides) => {
    const overrides = { ...edits };
    delete overrides[key];
    if (key === 'skills' || key === 'tools' || key === 'mcpServers') {
      const modes = { ...overrides.capabilityModes };
      delete modes[key];
      if (Object.keys(modes).length) overrides.capabilityModes = modes;
      else delete overrides.capabilityModes;
      if (key === 'mcpServers') delete overrides.mcpTools;
    }
    setEdits(overrides);
  };
  const changedFields = [
    ...new Set([
      ...Object.keys(edits).filter((key) => key !== 'capabilityModes'),
      ...Object.keys(edits.capabilityModes ?? {}),
    ]),
  ] as (keyof AgentOverrides)[];
  const fieldNames: Partial<Record<keyof AgentOverrides, string>> = {
    name: t('memberName'),
    avatar: t('avatar'),
    prompt: t('prompt'),
    inference: t('models'),
    skills: t('skills'),
    tools: t('tools'),
    mcpServers: t('mcpServers'),
    mcpTools: t('mcpTools'),
    capabilities: t('capabilities'),
    capabilityModes: t('capabilities'),
    delegation: t('delegation'),
  };
  const effective = mergeAgentProfileChange(source, edits);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setEdits(slot.overrides);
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
          {changedFields.length > 0 && (
            <div className="space-y-3 border-t border-border-primary pt-4">
              <p className="text-xs text-text-secondary">{t('customized')}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {changedFields.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="underline underline-offset-4"
                    onClick={() => restore(key)}
                  >
                    {key === 'mcpServers'
                      ? agentText('restoreMcpScope')
                      : t('restoreField', { field: fieldNames[key] ?? t('roleChanged') })}
                  </button>
                ))}
              </div>
              {edits.inference && (
                <div className="flex flex-wrap gap-4 text-xs">
                  {(['model', 'thinkingEffort'] as const)
                    .filter((key) =>
                      Object.prototype.hasOwnProperty.call(edits.inference, key)
                    )
                    .map((key) => (
                      <button
                        type="button"
                        key={key}
                        className="underline underline-offset-4"
                        onClick={() => {
                          const inference = { ...edits.inference };
                          delete inference[key];
                          setEdits({ ...edits, inference });
                        }}
                      >
                        {t('restoreField', { field: t(key === 'model' ? 'model' : 'thinking') })}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}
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
      </DialogContent>
    </Dialog>
  );
}
