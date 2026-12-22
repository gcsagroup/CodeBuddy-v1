import { useCallback } from 'react';
import { defineMessages, useIntl } from '../../i18n';

export const teamMessages = defineMessages({
  enableWorkgroup: { id: 'agentTeams.enableWorkgroup', defaultMessage: 'Enable team collaboration' },
  disableWorkgroup: { id: 'agentTeams.disableWorkgroup', defaultMessage: 'Off (leader delegation)' },
  modePending: { id: 'agentTeams.modePending', defaultMessage: 'Pending' },
  useMode: { id: 'agentTeams.useMode', defaultMessage: 'How to work' },
  modeFor: { id: 'agentTeams.modeFor', defaultMessage: 'Working mode for {name}' },
  workgroupMode: { id: 'agentTeams.workgroupMode', defaultMessage: 'Team collaboration' },
  delegationMode: { id: 'agentTeams.delegationMode', defaultMessage: 'Lead delegation' },
  workgroupHint: { id: 'agentTeams.workgroupHint', defaultMessage: 'Share tasks and review deliveries together. Coordination may take more time and tokens.' },
  delegationHint: { id: 'agentTeams.delegationHint', defaultMessage: 'The lead delegates and summarizes. Member calls still use tokens.' },
  defaultAgent: { id: 'agentCard.defaultTemplate', defaultMessage: 'Default template' },
  personalAgent: { id: 'agentCard.personal', defaultMessage: 'My agent' },
  scopeSummary: {
    id: 'agentTeams.scopeSummary',
    defaultMessage: 'Skills: {skills}; tools: {tools}; MCP: {mcp}',
  },
  viewDetails: { id: 'agentTeams.viewDetails', defaultMessage: 'View details' },
  viewMember: { id: 'agentTeams.viewMember', defaultMessage: 'View member {name}' },
  onlyTeam: { id: 'agentTeams.onlyTeam', defaultMessage: 'Only applies to this team' },
  viewSavedDraft: {
    id: 'agentTeams.viewSavedDraft',
    defaultMessage: 'Showing saved settings. Your unsaved draft is kept.',
  },
  selectedItems: { id: 'agentTeams.selectedItems', defaultMessage: '{count} selected' },
  noneSelected: { id: 'agentTeams.noneSelected', defaultMessage: 'Not used' },
  inheritedScope: {
    id: 'agentTeams.inheritedScope',
    defaultMessage: 'Use conversation settings',
  },
  inheritedThinking: {
    id: 'agentTeams.inheritedThinking',
    defaultMessage: 'Use conversation thinking level',
  },
  capabilitiesHint: {
    id: 'agentTeams.capabilitiesHint',
    defaultMessage: 'These choices do not grant permissions beyond the parent conversation.',
  },
  editMemberAction: { id: 'agentTeams.editMemberAction', defaultMessage: 'Edit member' },
  editItem: { id: 'agentTeams.editItem', defaultMessage: 'Edit' },
  title: {
    id: 'agentTeams.title',
    defaultMessage: 'Agent teams',
  },
  loading: {
    id: 'agentTeams.loading',
    defaultMessage: 'Working…',
  },
  loadFailed: {
    id: 'agentTeams.loadFailed',
    defaultMessage: 'Could not load teams. Please retry.',
  },
  actionFailed: {
    id: 'agentTeams.actionFailed',
    defaultMessage: 'The action failed. Please try again.',
  },
  retry: {
    id: 'agentTeams.retry',
    defaultMessage: 'Retry',
  },
  search: {
    id: 'agentTeams.search',
    defaultMessage: 'Search teams',
  },
  create: {
    id: 'agentTeams.create',
    defaultMessage: 'Create team',
  },
  all: {
    id: 'agentTeams.all',
    defaultMessage: 'All teams',
  },
  mine: {
    id: 'agentTeams.mine',
    defaultMessage: 'My teams',
  },
  defaults: {
    id: 'agentTeams.defaults',
    defaultMessage: 'Default teams',
  },
  default: {
    id: 'agentTeams.default',
    defaultMessage: 'Default team',
  },
  personal: {
    id: 'agentTeams.personal',
    defaultMessage: 'My team',
  },
  leader: {
    id: 'agentTeams.leader',
    defaultMessage: 'Team lead',
  },
  mainAgent: {
    id: 'agentTeams.mainAgent',
    defaultMessage: 'Main agent',
  },
  leaderNamed: {
    id: 'agentTeams.leaderNamed',
    defaultMessage: 'Lead: {name}',
  },
  members: {
    id: 'agentTeams.members',
    defaultMessage: 'Members',
  },
  memberCount: {
    id: 'agentTeams.memberCount',
    defaultMessage: '{count} total incl. lead',
  },
  leadOnly: {
    id: 'agentTeams.leadOnly',
    defaultMessage: 'Lead only',
  },
  view: {
    id: 'agentTeams.view',
    defaultMessage: 'View team {name}',
  },
  use: {
    id: 'agentTeams.use',
    defaultMessage: 'Select team',
  },
  useNamed: {
    id: 'agentTeams.useNamed',
    defaultMessage: 'Select team {name}',
  },
  collapseList: { id: 'agentTeams.collapseList', defaultMessage: 'Collapse' },
  showAll: { id: 'agentTeams.showAll', defaultMessage: 'Show all' },
  moreButton: { id: 'agentTeams.moreButton', defaultMessage: 'More' },
  more: {
    id: 'agentTeams.more',
    defaultMessage: 'More actions for {name}',
  },
  copy: {
    id: 'agentTeams.copy',
    defaultMessage: 'Duplicate team',
  },
  edit: {
    id: 'agentTeams.edit',
    defaultMessage: 'Edit team',
  },
  delete: {
    id: 'agentTeams.delete',
    defaultMessage: 'Delete team',
  },
  confirmDelete: {
    id: 'agentTeams.confirmDelete',
    defaultMessage: 'Delete team',
  },
  cancel: {
    id: 'agentTeams.cancel',
    defaultMessage: 'Cancel',
  },
  deleteHint: {
    id: 'agentTeams.deleteHint',
    defaultMessage: 'Delete this team? Agents and existing conversations will be kept.',
  },
  emptySearch: {
    id: 'agentTeams.emptySearch',
    defaultMessage: 'No matching teams. Try a name or purpose.',
  },
  emptyMine: {
    id: 'agentTeams.emptyMine',
    defaultMessage: 'Create a team or customize a default team.',
  },
  empty: {
    id: 'agentTeams.empty',
    defaultMessage: 'Choose agents to build your first team.',
  },
  libraryHint: {
    id: 'agentTeams.libraryHint',
    defaultMessage: 'Find a team, learn how it works, then describe your task.',
  },
  backList: {
    id: 'agentTeams.backList',
    defaultMessage: 'Back to teams',
  },
  details: {
    id: 'agentTeams.details',
    defaultMessage: 'Team details: {name}',
  },
  defaultHint: {
    id: 'agentTeams.defaultHint',
    defaultMessage: 'Default team',
  },
  useHint: {
    id: 'agentTeams.useHint',
    defaultMessage: 'Returns to chat. Send your task when you are ready.',
  },
  leaderHint: {
    id: 'agentTeams.leaderHint',
    defaultMessage: 'Receives your request, coordinates members and brings the result together.',
  },
  membersHint: {
    id: 'agentTeams.membersHint',
    defaultMessage: 'Members join when needed; simple tasks can be handled directly.',
  },
  noDuty: {
    id: 'agentTeams.noDuty',
    defaultMessage: 'No additional responsibility specified.',
  },
  editMember: {
    id: 'agentTeams.editMember',
    defaultMessage: 'Edit {name} in this team',
  },
  editLead: {
    id: 'agentTeams.editLead',
    defaultMessage: 'Edit lead {name}',
  },
  singleUse: {
    id: 'agentTeams.singleUse',
    defaultMessage: 'Use separately',
  },
  saveAgent: {
    id: 'agentTeams.saveAgent',
    defaultMessage: 'Save as agent',
  },
  customized: {
    id: 'agentTeams.customized',
    defaultMessage: 'Customized for this team',
  },
  roleSettings: {
    id: 'agentTeams.roleSettings',
    defaultMessage: 'Using agent settings',
  },
  sourceDeleted: {
    id: 'agentTeams.sourceDeleted',
    defaultMessage: 'The source agent is unavailable. Choose a replacement before using this team.',
  },
  moreSettings: {
    id: 'agentTeams.moreSettings',
    defaultMessage: 'More configuration',
  },
  collaboration: {
    id: 'agentTeams.collaboration',
    defaultMessage: 'Collaboration instructions',
  },
  noCollaboration: {
    id: 'agentTeams.noCollaboration',
    defaultMessage: 'No additional collaboration instructions.',
  },
  models: {
    id: 'agentTeams.models',
    defaultMessage: 'Configured models and sources',
  },
  inheritedModel: {
    id: 'agentTeams.inheritedModel',
    defaultMessage: 'Use the conversation model',
  },
  roleVersion: {
    id: 'agentTeams.roleVersion',
    defaultMessage: 'Adopted agent version {version}',
  },
  examples: {
    id: 'agentTeams.examples',
    defaultMessage: 'Example tasks',
  },
  exampleHint: {
    id: 'agentTeams.exampleHint',
    defaultMessage: 'Adds the example to your draft; nothing is sent automatically.',
  },
  useExample: {
    id: 'agentTeams.useExample',
    defaultMessage: 'Select team and draft example: {example}',
  },
  exampleAction: {
    id: 'agentTeams.exampleAction',
    defaultMessage: 'Use team and add to draft',
  },
  moreExamples: {
    id: 'agentTeams.moreExamples',
    defaultMessage: 'Show {count} more examples',
  },
  fewerExamples: {
    id: 'agentTeams.fewerExamples',
    defaultMessage: 'Show fewer examples',
  },
  editTitle: {
    id: 'agentTeams.editTitle',
    defaultMessage: 'Edit team',
  },
  createTitle: {
    id: 'agentTeams.createTitle',
    defaultMessage: 'Create team',
  },
  editScope: {
    id: 'agentTeams.editScope',
    defaultMessage: 'Changes affect this team only, not the agent library or running members.',
  },
  teamInfo: {
    id: 'agentTeams.teamInfo',
    defaultMessage: 'Team information',
  },
  editTarget: {
    id: 'agentTeams.editTarget',
    defaultMessage: 'Editing',
  },
  teamName: {
    id: 'agentTeams.teamName',
    defaultMessage: 'Team name',
  },
  description: {
    id: 'agentTeams.description',
    defaultMessage: 'Purpose',
  },
  descriptionHint: {
    id: 'agentTeams.descriptionHint',
    defaultMessage: 'What is this team good at?',
  },
  teamAvatar: {
    id: 'agentTeams.teamAvatar',
    defaultMessage: 'Team avatar',
  },
  avatar: {
    id: 'agentTeams.avatar',
    defaultMessage: 'Avatar',
  },
  changeAvatar: {
    id: 'agentTeams.changeAvatar',
    defaultMessage: 'Change avatar',
  },
  uploadAvatar: {
    id: 'agentTeams.uploadAvatar',
    defaultMessage: 'Upload image',
  },
  avatarFile: {
    id: 'agentTeams.avatarFile',
    defaultMessage: 'Avatar image file',
  },
  moreTeamSettings: {
    id: 'agentTeams.moreTeamSettings',
    defaultMessage: 'More team settings',
  },
  tags: {
    id: 'agentTeams.tags',
    defaultMessage: 'Tags (one per line)',
  },
  tagsLabel: {
    id: 'agentTeams.tagsLabel',
    defaultMessage: 'Team tags',
  },
  examplesLabel: {
    id: 'agentTeams.examplesLabel',
    defaultMessage: 'Examples (one per line)',
  },
  examplesList: {
    id: 'agentTeams.examplesList',
    defaultMessage: 'Team examples',
  },
  collaborationHint: {
    id: 'agentTeams.collaborationHint',
    defaultMessage: 'Optional: describe handoffs and how results should be checked.',
  },
  addMember: {
    id: 'agentTeams.addMember',
    defaultMessage: 'Add member',
  },
  chooseLead: {
    id: 'agentTeams.chooseLead',
    defaultMessage: 'Choose a team lead',
  },
  chooseMember: {
    id: 'agentTeams.chooseMember',
    defaultMessage: 'Choose an agent to add',
  },
  chooseRoleHint: {
    id: 'agentTeams.chooseRoleHint',
    defaultMessage: 'Select an existing agent, then customize its settings for this team.',
  },
  searchRoles: {
    id: 'agentTeams.searchRoles',
    defaultMessage: 'Search agents',
  },
  noRoles: {
    id: 'agentTeams.noRoles',
    defaultMessage: 'No matching agents.',
  },
  selectRole: {
    id: 'agentTeams.selectRole',
    defaultMessage: 'Choose {name}',
  },
  addRole: {
    id: 'agentTeams.addRole',
    defaultMessage: 'Add {name}',
  },
  memberName: {
    id: 'agentTeams.memberName',
    defaultMessage: 'Name in this team',
  },
  duty: {
    id: 'agentTeams.duty',
    defaultMessage: 'Responsibility in this team',
  },
  dutyHint: {
    id: 'agentTeams.dutyHint',
    defaultMessage: 'What should this person handle and deliver?',
  },
  prompt: {
    id: 'agentTeams.prompt',
    defaultMessage: 'Agent instructions',
  },
  promptHint: {
    id: 'agentTeams.promptHint',
    defaultMessage: 'How this agent should work. Editing replaces its instructions in this team.',
  },
  source: {
    id: 'agentTeams.source',
    defaultMessage: 'Source and version',
  },
  sourceRole: {
    id: 'agentTeams.sourceRole',
    defaultMessage: 'Source agent',
  },
  sourceChangeHint: {
    id: 'agentTeams.sourceChangeHint',
    defaultMessage:
      'Changing agents clears this member’s team settings. Adopting a newer version keeps them.',
  },
  replaceRole: {
    id: 'agentTeams.replaceRole',
    defaultMessage: 'Replace agent',
  },
  replaceRoleHint: {
    id: 'agentTeams.replaceRoleHint',
    defaultMessage: 'Replace {name} and clear this member’s team settings?',
  },
  newVersion: {
    id: 'agentTeams.newVersion',
    defaultMessage: 'An updated agent version is available.',
  },
  reviewSource: {
    id: 'agentTeams.reviewSource',
    defaultMessage: 'View source settings',
  },
  restoreField: {
    id: 'agentTeams.restoreField',
    defaultMessage: 'Restore {field}',
  },
  removeMember: {
    id: 'agentTeams.removeMember',
    defaultMessage: 'Remove member',
  },
  removeHint: {
    id: 'agentTeams.removeHint',
    defaultMessage: 'Removed from this team when saved. The original agent and history are kept.',
  },
  save: {
    id: 'agentTeams.save',
    defaultMessage: 'Save',
  },
  saveSelect: {
    id: 'agentTeams.saveSelect',
    defaultMessage: 'Save and select',
  },
  retrySelect: {
    id: 'agentTeams.retrySelect',
    defaultMessage: 'Retry selection',
  },
  backDetails: {
    id: 'agentTeams.backDetails',
    defaultMessage: 'Back to details',
  },
  cancelEdit: {
    id: 'agentTeams.cancelEdit',
    defaultMessage: 'Cancel editing',
  },
  unsaved: {
    id: 'agentTeams.unsaved',
    defaultMessage: 'Unsaved changes',
  },
  draftKept: {
    id: 'agentTeams.draftKept',
    defaultMessage: 'You have a team draft in this window.',
  },
  resumeDraft: {
    id: 'agentTeams.resumeDraft',
    defaultMessage: 'Continue editing',
  },
  discardTitle: {
    id: 'agentTeams.discardTitle',
    defaultMessage: 'Discard unsaved changes?',
  },
  discardHint: {
    id: 'agentTeams.discardHint',
    defaultMessage: 'The team will keep its last saved settings.',
  },
  discard: {
    id: 'agentTeams.discard',
    defaultMessage: 'Discard changes',
  },
  keepEditing: {
    id: 'agentTeams.keepEditing',
    defaultMessage: 'Keep editing',
  },
  unknownSave: {
    id: 'agentTeams.unknownSave',
    defaultMessage: 'Save result not confirmed. Your draft is kept.',
  },
  retrySave: {
    id: 'agentTeams.retrySave',
    defaultMessage: 'Retry the same save',
  },
  saveFrozen: {
    id: 'agentTeams.saveFrozen',
    defaultMessage: 'Confirm the previous save before editing or starting another draft.',
  },
  saved: {
    id: 'agentTeams.saved',
    defaultMessage: 'Team saved. You can select it in chat.',
  },
  savedNotSelected: {
    id: 'agentTeams.savedNotSelected',
    defaultMessage: 'Team saved, but not selected.',
  },
  readChat: {
    id: 'agentTeams.readChat',
    defaultMessage: 'Read the target conversation first. Legacy roles need conversion.',
  },
  required: {
    id: 'agentTeams.required',
    defaultMessage: 'Complete the required name and instructions before saving.',
  },
  missingSource: {
    id: 'agentTeams.missingSource',
    defaultMessage: 'The agent source is missing. Choose it again.',
  },
  savedCopy: {
    id: 'agentTeams.savedCopy',
    defaultMessage: '{name} copy',
  },
  saveHint: {
    id: 'agentTeams.saveHint',
    defaultMessage: 'Saves the whole team without starting a task.',
  },
  roleChanged: {
    id: 'agentTeams.roleChanged',
    defaultMessage: 'Agent settings',
  },
  sourceFilter: {
    id: 'agentTeams.sourceFilter',
    defaultMessage: 'Team source',
  },
  skills: { id: 'agentTeams.skills', defaultMessage: 'Skills' },
  tools: { id: 'agentTeams.tools', defaultMessage: 'Built-in tools' },
  mcpServers: { id: 'agentTeams.mcpServers', defaultMessage: 'MCP servers' },
  mcpTools: { id: 'agentTeams.mcpTools', defaultMessage: 'MCP tools' },
  model: { id: 'agentTeams.model', defaultMessage: 'Agent model' },
  thinking: { id: 'agentTeams.thinking', defaultMessage: 'Agent thinking' },
  inference: { id: 'agentTeams.inference', defaultMessage: 'Model and thinking' },
  delegation: { id: 'agentTeams.delegation', defaultMessage: 'Delegation' },
  capabilities: { id: 'agentTeams.capabilities', defaultMessage: 'Skills and tools' },
  sourceVersion: {
    id: 'agentTeams.sourceVersion',
    defaultMessage: 'Agent version {version}',
  },
});

export function useTeamText() {
  const intl = useIntl();
  return useCallback(
    (key: keyof typeof teamMessages, values?: Record<string, string | number>) =>
      intl.formatMessage(teamMessages[key], values),
    [intl]
  );
}
