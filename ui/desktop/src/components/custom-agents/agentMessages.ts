import { useCallback } from 'react';
import { defineMessages, useIntl } from '../../i18n';

export const agentMessages = defineMessages({
  agentQuestion: { id: 'agentConfiguration.agentQuestion', defaultMessage: 'What would you like your agent to help with?' },
  teamQuestion: { id: 'agentConfiguration.teamQuestion', defaultMessage: 'What should your team accomplish together?' },
  agentRequest: { id: 'agentConfiguration.agentRequest', defaultMessage: 'Help me create a custom agent.\n{request}' },
  teamRequest: { id: 'agentConfiguration.teamRequest', defaultMessage: 'Help me create a reusable team. Choose the members and assign their roles.\n{request}' },
  agentExample: { id: 'agentConfiguration.agentExample', defaultMessage: 'Check my changes before each commit and flag files I should leave out.' },
  teamExample: { id: 'agentConfiguration.teamExample', defaultMessage: 'Plan a book club event for my bookstore, from choosing a book to running the event.' },
  tryExample: { id: 'agentConfiguration.tryExample', defaultMessage: 'Try an example' },
  toolboxSource: { id: 'agentConfiguration.toolboxSource', defaultMessage: 'Toolbox' },
  builtinSource: { id: 'agentConfiguration.builtinSource', defaultMessage: 'Built into CodeBuddy' },
  roleSource: { id: 'agentConfiguration.roleSource', defaultMessage: 'Bundled role skill' },
  enabledState: { id: 'agentConfiguration.enabledState', defaultMessage: 'Enabled' },
  disabledState: { id: 'agentConfiguration.disabledState', defaultMessage: 'Disabled in toolbox' },
  configuredState: {
    id: 'agentConfiguration.configuredState',
    defaultMessage: 'Configured · connection not checked',
  },
  inheritSkillsHint: {
    id: 'agentConfiguration.inheritSkillsHint',
    defaultMessage:
      'Skills available to the conversation are inherited at use. Choose a separate scope to select skills from your toolbox.',
  },
  inheritMcpHint: {
    id: 'agentConfiguration.inheritMcpHint',
    defaultMessage:
      'Service configurations come from the toolbox. Enabled does not mean connected; check connection status in the conversation toolbox.',
  },
  roleSkillsHint: {
    id: 'agentConfiguration.roleSkillsHint',
    defaultMessage:
      'Optional skills shipped with CodeBuddy, separate from skills installed in your toolbox.',
  },
  previousPage: { id: 'agentConfiguration.previousPage', defaultMessage: 'Previous' },
  nextPage: { id: 'agentConfiguration.nextPage', defaultMessage: 'Next' },
  choicesPage: { id: 'agentConfiguration.choicesPage', defaultMessage: 'Page {page} of {pages}' },
  editorHeading: { id: 'agentConfiguration.editorHeading', defaultMessage: 'Agent configuration' },
  useForm: { id: 'agentConfiguration.useForm', defaultMessage: 'Use a template' },
  templateRole: { id: 'agentConfiguration.templateRole', defaultMessage: 'Role' },
  specialty: { id: 'agentConfiguration.specialty', defaultMessage: 'Specialty' },
  abilitySummary: { id: 'agentConfiguration.abilitySummary', defaultMessage: 'Capability summary' },
  abilityHint: { id: 'agentConfiguration.abilityHint', defaultMessage: 'What can this agent deliver?' },
  profilePreview: { id: 'agentConfiguration.profilePreview', defaultMessage: 'Preview' },
  roleExample: { id: 'agentConfiguration.roleExample', defaultMessage: 'e.g. Code reviewer' },
  specialtyExample: { id: 'agentConfiguration.specialtyExample', defaultMessage: 'e.g. Frontend performance' },
  manualSetup: { id: 'agentConfiguration.manualSetup', defaultMessage: 'Manual setup' },
  descriptionLabel: { id: 'agentConfiguration.descriptionLabel', defaultMessage: 'What should your agent help you with?' },
  descriptionExample: { id: 'agentConfiguration.descriptionExample', defaultMessage: 'For example, a code reviewer focused on logic and performance.' },
  descriptionHelp: { id: 'agentConfiguration.descriptionHelp', defaultMessage: 'A new chat will generate the draft. Review it before saving.' },
  generateDraft: { id: 'agentConfiguration.generateDraft', defaultMessage: 'Generate draft' },
  draftStatusUnavailable: { id: 'agentConfiguration.draftStatusUnavailable', defaultMessage: 'Unable to check the latest status. Reconnect and refresh.' },
  refreshDraftStatus: { id: 'agentConfiguration.refreshDraftStatus', defaultMessage: 'Refresh status' },
  viewSavedDraft: { id: 'agentConfiguration.viewSavedDraft', defaultMessage: 'View saved configuration' },
  draftEditorHint: { id: 'agentConfiguration.draftEditorHint', defaultMessage: 'Changes are kept on this device for recovery. Save adds the agent to your library without applying or running it.' },
  draftRecoveryFailed: { id: 'agentConfiguration.draftRecoveryFailed', defaultMessage: 'Could not preserve or restore your local changes. Nothing new was submitted. Keep this window open and retry.' },
  draftRecovered: { id: 'agentConfiguration.draftRecovered', defaultMessage: 'Your unfinished changes were restored. Review them before saving.' },
  draftPreserving: { id: 'agentConfiguration.draftPreserving', defaultMessage: 'Keeping changes on this device…' },
  draftPreserved: { id: 'agentConfiguration.draftPreserved', defaultMessage: 'Changes kept on this device' },
  draftCleanupFailed: { id: 'agentConfiguration.draftCleanupFailed', defaultMessage: 'Saved successfully. The local recovery copy could not be cleared; reopening will check the saved result without creating another agent.' },
  draftReadRetry: { id: 'agentConfiguration.draftReadRetry', defaultMessage: 'Read draft again' },
  draftTerminalUnknown: {
    id: 'agentConfiguration.draftTerminalUnknown',
    defaultMessage:
      'The draft has ended, but there is no matching receipt for your original operation. Its submitted content is kept read-only; it cannot be retried or copied automatically.',
  },
  createThroughChat: {
    id: 'agentConfiguration.createThroughChat',
    defaultMessage: 'Create through chat',
  },
  createChatPrompt: {
    id: 'agentConfiguration.createChatPrompt',
    defaultMessage: 'Create a custom agent for me: ',
  },
  continueDraftPrompt: {
    id: 'agentConfiguration.continueDraftPrompt',
    defaultMessage:
      'Continue adjusting agent draft {id}. Read its latest configuration before making changes. ',
  },
  continueInChat: { id: 'agentConfiguration.continueInChat', defaultMessage: 'Continue in chat' },
  saveDraft: { id: 'agentConfiguration.saveDraft', defaultMessage: 'Save agent draft' },
  viewDraft: { id: 'agentConfiguration.viewDraft', defaultMessage: 'View and adjust' },
  draftLoading: { id: 'agentConfiguration.draftLoading', defaultMessage: 'Loading agent draft…' },
  draftApplied: {
    id: 'agentConfiguration.draftApplied',
    defaultMessage: 'This draft was saved. Saving does not apply or run the agent.',
  },
  draftDiscarded: {
    id: 'agentConfiguration.draftDiscarded',
    defaultMessage: 'This draft was discarded.',
  },
  draftTeamReadOnly: {
    id: 'agentConfiguration.draftTeamReadOnly',
    defaultMessage:
      'This earlier team draft is read-only here. Its members cannot be saved separately.',
  },
  draftUnknown: {
    id: 'agentConfiguration.draftUnknown',
    defaultMessage:
      'The result is not confirmed. Your original operation is kept; retry it before editing.',
  },
  draftRetry: { id: 'agentConfiguration.draftRetry', defaultMessage: 'Confirm original operation' },
  draftPending: {
    id: 'agentConfiguration.draftPending',
    defaultMessage: 'Agent configuration draft',
  },
  draftUpdateConfirmed: {
    id: 'agentConfiguration.draftUpdateConfirmed',
    defaultMessage:
      'Your previous changes were saved to draft revision {revision}. The form shows the latest draft.',
  },
  draftSourceMismatch: {
    id: 'agentConfiguration.draftSourceMismatch',
    defaultMessage: 'This draft does not belong to the source conversation.',
  },
  draftUnavailable: {
    id: 'agentConfiguration.draftUnavailable',
    defaultMessage:
      'This draft changed or is unavailable. Keep any unsaved changes, then cancel and reopen it from the chat.',
  },
  title: { id: 'agentConfiguration.title', defaultMessage: 'Agents and teams' },
  description: {
    id: 'agentConfiguration.description',
    defaultMessage:
      'Use an agent on its own or combine agents into a team. Members participate as needed.',
  },
  applyShort: { id: 'agentConfiguration.applyShort', defaultMessage: 'Apply' },
  applyCurrent: {
    id: 'agentConfiguration.applyCurrent',
    defaultMessage: 'Apply to this conversation',
  },
  applyNow: { id: 'agentConfiguration.applyNow', defaultMessage: 'Use now' },
  loadFailed: {
    id: 'agentConfiguration.loadFailed',
    defaultMessage: 'Could not load agents. Please retry.',
  },
  actionFailed: {
    id: 'agentConfiguration.actionFailed',
    defaultMessage: 'The action failed. Please retry.',
  },
  noTarget: {
    id: 'agentConfiguration.noTarget',
    defaultMessage: 'The target conversation has not loaded. Reload and try again.',
  },
  savedNotApplied: {
    id: 'agentConfiguration.savedNotApplied',
    defaultMessage: 'Agent saved but not applied.',
  },
  saveUnknown: {
    id: 'agentConfiguration.saveUnknown',
    defaultMessage:
      'The save result is unknown. Your draft is kept. Check the agent list before creating another copy.',
  },
  checkLibrary: { id: 'agentConfiguration.checkLibrary', defaultMessage: 'Check agent list' },
  returnDraft: { id: 'agentConfiguration.returnDraft', defaultMessage: 'Return to draft' },
  discardDraft: { id: 'agentConfiguration.discardDraft', defaultMessage: 'Discard this draft' },
  retryApply: { id: 'agentConfiguration.retryApply', defaultMessage: 'Apply saved agent' },
  savedHint: {
    id: 'agentConfiguration.savedHint',
    defaultMessage: 'Agent saved. You can select it in a conversation.',
  },
  backChat: { id: 'agentConfiguration.backChat', defaultMessage: 'Back to conversation' },
  backNewChat: { id: 'agentConfiguration.backNewChat', defaultMessage: 'Back to new conversation' },
  createAgent: { id: 'agentConfiguration.createAgent', defaultMessage: 'New agent' },
  categories: { id: 'agentConfiguration.categories', defaultMessage: 'Configuration categories' },
  agents: { id: 'agentConfiguration.agents', defaultMessage: 'Agents' },
  reload: { id: 'agentConfiguration.reload', defaultMessage: 'Reload' },
  legacyHint: {
    id: 'agentConfiguration.legacyHint',
    defaultMessage:
      'This is a legacy workspace role. Return to the conversation and convert it in the agent menu before applying. Existing capability restrictions will be preserved.',
  },
  copyScopeHint: {
    id: 'agentConfiguration.copyScopeHint',
    defaultMessage:
      "This is a separate copy of this team's settings. Saving will not change the original agent or team.",
  },
  editAgent: { id: 'agentConfiguration.editAgent', defaultMessage: 'Edit agent' },
  viewAgent: { id: 'agentConfiguration.viewAgent', defaultMessage: 'View agent {name}' },
  createTitle: { id: 'agentConfiguration.createTitle', defaultMessage: 'Create agent' },
  avatarLabel: { id: 'agentConfiguration.avatarLabel', defaultMessage: 'Avatar {name}' },
  appLogo: { id: 'agentConfiguration.appLogo', defaultMessage: 'App logo' },
  avatarHint: {
    id: 'agentConfiguration.avatarHint',
    defaultMessage:
      'Upload a PNG, JPEG or WebP image up to 5 MB. It will be center-cropped to a square.',
  },
  customImage: { id: 'agentConfiguration.customImage', defaultMessage: 'Custom image' },
  collapseAvatars: {
    id: 'agentConfiguration.collapseAvatars',
    defaultMessage: 'Show fewer avatars',
  },
  moreAvatars: { id: 'agentConfiguration.moreAvatars', defaultMessage: 'More avatars ({count})' },
  name: { id: 'agentConfiguration.name', defaultMessage: 'Name' },
  tagsLabel: { id: 'agentConfiguration.tagsLabel', defaultMessage: 'Tags' },
  removeTag: { id: 'agentConfiguration.removeTag', defaultMessage: 'Remove tag {tag}' },
  tagPlaceholder: {
    id: 'agentConfiguration.tagPlaceholder',
    defaultMessage: 'Select or create tags…',
  },
  createTag: { id: 'agentConfiguration.createTag', defaultMessage: 'Create “{tag}”' },
  tagResults: { id: 'agentConfiguration.tagResults', defaultMessage: '{count} tags available' },
  tagCoding: { id: 'agentConfiguration.tagCoding', defaultMessage: 'Software development' },
  tagReview: { id: 'agentConfiguration.tagReview', defaultMessage: 'Code review' },
  tagTesting: { id: 'agentConfiguration.tagTesting', defaultMessage: 'Software testing' },
  tagResearch: { id: 'agentConfiguration.tagResearch', defaultMessage: 'Research' },
  tagData: { id: 'agentConfiguration.tagData', defaultMessage: 'Data analysis' },
  tagDesign: { id: 'agentConfiguration.tagDesign', defaultMessage: 'UI design' },
  tagWriting: { id: 'agentConfiguration.tagWriting', defaultMessage: 'Writing' },
  tagPlanning: { id: 'agentConfiguration.tagPlanning', defaultMessage: 'Planning' },
  tagLimit: { id: 'agentConfiguration.tagLimit', defaultMessage: 'Up to {count} tags' },
  basicInfo: { id: 'agentConfiguration.basicInfo', defaultMessage: 'Basic information' },
  viewAndAdjust: { id: 'agentConfiguration.viewAndAdjust', defaultMessage: 'View and customize' },
  overview: { id: 'agentConfiguration.overview', defaultMessage: 'Overview' },
  starterTitle: { id: 'agentConfiguration.starterTitle', defaultMessage: 'Start with a task' },
  useExample: {
    id: 'agentConfiguration.useExample',
    defaultMessage: 'Apply agent and draft: {example}',
  },
  workingStyle: { id: 'agentConfiguration.workingStyle', defaultMessage: 'How this agent works' },
  moreInstructions: {
    id: 'agentConfiguration.moreInstructions',
    defaultMessage: 'Read full instructions',
  },
  lessInstructions: { id: 'agentConfiguration.lessInstructions', defaultMessage: 'Show less' },
  nameHint: { id: 'agentConfiguration.nameHint', defaultMessage: 'For example: Writing partner' },
  personaPrompt: { id: 'agentConfiguration.personaPrompt', defaultMessage: 'Agent instructions' },
  promptHint: {
    id: 'agentConfiguration.promptHint',
    defaultMessage: "Describe the agent's role, communication style, expertise and rules.",
  },
  supportingSkills: {
    id: 'agentConfiguration.supportingSkills',
    defaultMessage: 'Supporting skills',
  },
  legacyCapabilities: {
    id: 'agentConfiguration.legacyCapabilities',
    defaultMessage:
      'Existing restrictions are preserved. Changing a scope does not change conversation permissions.',
  },
  saveHint: {
    id: 'agentConfiguration.saveHint',
    defaultMessage:
      'Saving alone does not change existing conversations. Save and apply returns to the source conversation.',
  },
  saveAsCopy: { id: 'agentConfiguration.saveAsCopy', defaultMessage: 'Save as copy' },
  saveOnly: { id: 'agentConfiguration.saveOnly', defaultMessage: 'Save' },
  saveApply: { id: 'agentConfiguration.saveApply', defaultMessage: 'Save and apply' },
  searchAgents: { id: 'agentConfiguration.searchAgents', defaultMessage: 'Search agents' },
  searchHint: {
    id: 'agentConfiguration.searchHint',
    defaultMessage: 'Search names, purposes or tags',
  },
  templates: { id: 'agentConfiguration.templates', defaultMessage: 'Default templates' },
  templatesHint: {
    id: 'agentConfiguration.templatesHint',
    defaultMessage:
      "Use a template directly or customize and save it. Skills load as needed. When no model is specified, use the current conversation's model. Permissions remain subject to that conversation's limits.",
  },
  customize: { id: 'agentConfiguration.customize', defaultMessage: 'Customize' },
  customizeNamed: { id: 'agentConfiguration.customizeNamed', defaultMessage: 'Customize {name}' },
  emptyTitle: { id: 'agentConfiguration.emptyTitle', defaultMessage: 'Create your first agent' },
  emptyHint: {
    id: 'agentConfiguration.emptyHint',
    defaultMessage: 'Create a partner for writing, research, design or development.',
  },
  emptySearch: {
    id: 'agentConfiguration.emptySearch',
    defaultMessage: 'No matching agents. Try another search.',
  },
  myAgents: { id: 'agentConfiguration.myAgents', defaultMessage: 'My agents' },
  customAgent: { id: 'agentConfiguration.customAgent', defaultMessage: 'Custom agent' },
  restrictedAgent: {
    id: 'agentConfiguration.restrictedAgent',
    defaultMessage: 'Existing capability restrictions preserved',
  },
  deleteHint: {
    id: 'agentConfiguration.deleteHint',
    defaultMessage:
      'Delete this agent? Existing conversations and selected agent versions will be kept.',
  },
  confirmDelete: { id: 'agentConfiguration.confirmDelete', defaultMessage: 'Confirm deletion' },
  cancelDelete: { id: 'agentConfiguration.cancelDelete', defaultMessage: 'Cancel deletion' },
  deleteNamed: { id: 'agentConfiguration.deleteNamed', defaultMessage: 'Delete {name}' },
  copyName: { id: 'agentConfiguration.copyName', defaultMessage: '{name} copy' },
  copyAgent: { id: 'agentConfiguration.copyAgent', defaultMessage: 'Duplicate agent' },
  unavailableOption: {
    id: 'agentConfiguration.unavailableOption',
    defaultMessage: 'Not in the current list. The saved selection is kept.',
  },
  searchChoices: { id: 'agentConfiguration.searchChoices', defaultMessage: 'Search {title}' },
  selectAll: { id: 'agentConfiguration.selectAll', defaultMessage: 'Select all' },
  clear: { id: 'agentConfiguration.clear', defaultMessage: 'Clear' },
  emptyOptions: {
    id: 'agentConfiguration.emptyOptions',
    defaultMessage: 'No items in this list. View configured items in the toolbox.',
  },
  emptyChoices: {
    id: 'agentConfiguration.emptyChoices',
    defaultMessage: 'No matches. Your selections are kept.',
  },
  modelThinking: { id: 'agentConfiguration.modelThinking', defaultMessage: 'Model and thinking' },
  conversationModel: { id: 'agentConfiguration.conversationModel', defaultMessage: 'Use the current chat model' },
  parentModel: { id: 'agentConfiguration.parentModel', defaultMessage: 'Use the parent agent’s model' },
  inheritCaller: { id: 'agentConfiguration.inheritCaller', defaultMessage: 'Use caller settings' },
  inheritConversation: {
    id: 'agentConfiguration.inheritConversation',
    defaultMessage: 'Use current conversation settings',
  },
  inheritParent: {
    id: 'agentConfiguration.inheritParent',
    defaultMessage: 'Use parent conversation settings',
  },
  independentInference: {
    id: 'agentConfiguration.independentInference',
    defaultMessage: 'Configure model and thinking separately',
  },
  inferenceHint: {
    id: 'agentConfiguration.inferenceHint',
    defaultMessage:
      'Leave blank to use caller settings. A fixed model requires both a connection and model. These settings grant no extra permissions; model capabilities are checked at use.',
  },
  thinkingLevel: { id: 'agentConfiguration.thinkingLevel', defaultMessage: 'Thinking level' },
  automatic: {
    id: 'agentConfiguration.automatic',
    defaultMessage: 'Automatic (not specified separately)',
  },
  unconfirmedEffort: {
    id: 'agentConfiguration.unconfirmedEffort',
    defaultMessage: '{level} (unavailable or unconfirmed)',
  },
  thinkingFailed: {
    id: 'agentConfiguration.thinkingFailed',
    defaultMessage:
      "Could not read this model's thinking levels. Saved settings are kept; you can use caller settings for now.",
  },
  thinkingUnknown: {
    id: 'agentConfiguration.thinkingUnknown',
    defaultMessage:
      "This model's thinking levels are not confirmed. Saved settings will not be replaced automatically.",
  },
  capabilityScope: {
    id: 'agentConfiguration.capabilityScope',
    defaultMessage: 'Skills and external services',
  },
  baseTools: { id: 'agentConfiguration.baseTools', defaultMessage: 'Base tools' },
  systemTools: {
    id: 'agentConfiguration.systemTools',
    defaultMessage: 'Managed by the system, within conversation permissions',
  },
  legacyScope: { id: 'agentConfiguration.legacyScope', defaultMessage: 'Existing scope settings' },
  mcpExactRetained: {
    id: 'agentConfiguration.mcpExactRetained',
    defaultMessage:
      'An existing per-tool restriction is also kept. Changing the server scope does not remove it.',
  },
  teamMcpRestore: {
    id: 'agentConfiguration.teamMcpRestore',
    defaultMessage: 'Removing a team-specific tool restriction restores the source agent setting.',
  },
  restoreMcpScope: {
    id: 'agentConfiguration.restoreMcpScope',
    defaultMessage: 'Restore source MCP settings (servers and per-tool scope)',
  },
  scopeHint: {
    id: 'agentConfiguration.scopeHint',
    defaultMessage:
      'Available capabilities: {inherit}. Base tools are managed by the system. Skills and services can be selected separately; selections do not start services or change approvals.',
  },
  inheritScope: { id: 'agentConfiguration.inheritScope', defaultMessage: 'Inherit by default' },
  extraSkills: { id: 'agentConfiguration.extraSkills', defaultMessage: 'Additional built-in skills' },
  skillsDisabled: { id: 'agentConfiguration.skillsDisabled', defaultMessage: '{count} disabled' },
  disabledSkills: { id: 'agentConfiguration.disabledSkills', defaultMessage: 'Disable inherited skills' },
  disableSkill: { id: 'agentConfiguration.disableSkill', defaultMessage: 'Disable' },
  restoreSkill: { id: 'agentConfiguration.restoreSkill', defaultMessage: 'Restore' },
  scopeLabel: { id: 'agentConfiguration.scopeLabel', defaultMessage: '{kind} scope' },
  selectedOnly: { id: 'agentConfiguration.selectedOnly', defaultMessage: 'Selected only' },
  mcpFurther: {
    id: 'agentConfiguration.mcpFurther',
    defaultMessage: 'Further restrict tools within MCP servers',
  },
  mcpListedOnly: {
    id: 'agentConfiguration.mcpListedOnly',
    defaultMessage: 'Allow only listed tools',
  },
  mcpListHint: {
    id: 'agentConfiguration.mcpListHint',
    defaultMessage:
      'Existing exact tool names, one per line. An empty list blocks MCP tool calls. Saving does not check whether remote tools exist or start their services.',
  },
  mcpToolList: { id: 'agentConfiguration.mcpToolList', defaultMessage: 'MCP tool list' },
  allowDelegation: {
    id: 'agentConfiguration.allowDelegation',
    defaultMessage: 'Allow task delegation',
  },
  delegationLimits: {
    id: 'agentConfiguration.delegationLimits',
    defaultMessage: 'Parent conversation permissions, concurrency and nesting limits still apply.',
  },
  unspecified: { id: 'agentConfiguration.unspecified', defaultMessage: 'Not specified separately' },
  emptyList: { id: 'agentConfiguration.emptyList', defaultMessage: 'Empty list' },
  selectedScope: { id: 'agentConfiguration.selectedScope', defaultMessage: 'Selected scope only' },
  inferenceDisabled: {
    id: 'agentConfiguration.inferenceDisabled',
    defaultMessage: 'Separate settings disabled',
  },
  inferenceEnabled: {
    id: 'agentConfiguration.inferenceEnabled',
    defaultMessage: 'Separate settings enabled',
  },
  defaultPolicy: { id: 'agentConfiguration.defaultPolicy', defaultMessage: 'Use default policy' },
  delegationAllowed: {
    id: 'agentConfiguration.delegationAllowed',
    defaultMessage: 'Allowed, within conversation limits',
  },
  off: { id: 'agentConfiguration.off', defaultMessage: 'Off' },
  versionChanges: {
    id: 'agentConfiguration.versionChanges',
    defaultMessage: 'View changes from version {from} to {to}',
  },
  versionRegion: {
    id: 'agentConfiguration.versionRegion',
    defaultMessage: 'Agent version differences: {name}',
  },
  versionHint: {
    id: 'agentConfiguration.versionHint',
    defaultMessage:
      'Only shared agent versions are compared. Team overrides are kept and take precedence. Save the team after adopting a version to apply it.',
  },
  adoptedVersion: {
    id: 'agentConfiguration.adoptedVersion',
    defaultMessage: 'Adopted version {version}',
  },
  newVersion: { id: 'agentConfiguration.newVersion', defaultMessage: 'New version {version}' },
  unchangedVersion: {
    id: 'agentConfiguration.unchangedVersion',
    defaultMessage: 'The agent version changed, but visible settings are unchanged.',
  },
  adoptVersion: {
    id: 'agentConfiguration.adoptVersion',
    defaultMessage: 'Adopt version {version}',
  },
});

export const agentEffortMessages = defineMessages({
  default: { id: 'thinkingEffortPicker.default', defaultMessage: 'Service default' },
  none: { id: 'thinkingEffortPicker.off', defaultMessage: 'Off' },
  minimal: { id: 'thinkingEffortPicker.minimal', defaultMessage: 'Minimal' },
  low: { id: 'thinkingEffortPicker.low', defaultMessage: 'Low' },
  medium: { id: 'thinkingEffortPicker.medium', defaultMessage: 'Medium' },
  high: { id: 'thinkingEffortPicker.high', defaultMessage: 'High' },
  xhigh: { id: 'thinkingEffortPicker.xhigh', defaultMessage: 'Extra high' },
  max: { id: 'thinkingEffortPicker.max', defaultMessage: 'Maximum' },
});

export function useAgentText() {
  const intl = useIntl();
  return useCallback(
    (key: keyof typeof agentMessages, values?: Record<string, string | number>) =>
      intl.formatMessage(agentMessages[key], values),
    [intl]
  );
}
