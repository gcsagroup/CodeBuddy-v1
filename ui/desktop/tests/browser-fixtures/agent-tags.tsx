import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgentTagsInput } from '../../src/components/custom-agents/AgentTagsInput';
import { AgentRolePicker } from '../../src/components/custom-agents/AgentRolePicker';
import { agentDisplayName } from '../../src/components/custom-agents/presetDisplay';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../src/components/ui/dialog';
import { IntlTestWrapper } from '../../src/i18n/test-utils';
import '../../src/components/custom-agents/agentTeams.css';
import '../../src/components/ui/disclosure.css';

function TagDialog() {
  const [open, setOpen] = useState(true);
  const [tags, setTags] = useState(['全栈开发', '问题排查', '代码质量']);
  const [saved, setSaved] = useState(false);
  return (
    <IntlTestWrapper>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="agent-configuration-dialog"
          onEscapeKeyDown={(event) => {
            if (event.target instanceof window.Element && event.target.matches('input[role="combobox"][aria-expanded="true"]')) event.preventDefault();
          }}
        >
          <DialogTitle className="sr-only">Agent tag settings</DialogTitle>
          <DialogDescription className="sr-only">
            Tag selection in the existing scrollable agent dialog.
          </DialogDescription>
          <form className="agent-configuration-form" onSubmit={(event) => event.preventDefault()}>
            <div className="agent-configuration-body">
              <h2 className="mb-6 text-xl font-semibold">高级开发工程师</h2>
              <div className="agent-config-group">
                <details open className="codepro-disclosure">
                  <summary className="agent-config-row">Basic information</summary>
                  <div className="agent-config-body space-y-4">
                    <label className="block space-y-2 text-sm">
                      Name
                      <input
                        value="高级开发工程师"
                        readOnly
                        className="block w-full rounded-lg border p-2"
                      />
                    </label>
                    <AgentTagsInput
                      value={tags}
                      suggestions={['全栈开发', '问题排查', '代码质量']}
                      onChange={setTags}
                    />
                  </div>
                </details>
                <details className="codepro-disclosure">
                  <summary className="agent-config-row">Instructions</summary>
                  <div className="agent-config-body">Use the existing agent instructions.</div>
                </details>
              </div>
              <div className="mt-6 space-y-4">
                {['Model and thinking', 'Skills', 'MCP services'].map((title) => (
                  <div className="agent-config-group" key={title}>
                    <div className="agent-config-row">{title}</div>
                  </div>
                ))}
              </div>
              <output aria-label="Selected tags">{tags.join(' · ')}</output>
              {saved && <p role="status">Saved</p>}
            </div>
            <div className="agent-configuration-footer">
              <button type="button" onClick={() => setSaved(true)}>
                Save agent
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </IntlTestWrapper>
  );
}

const longInstructions = Array.from(
  { length: 24 },
  (_, index) => `要求 ${index + 1}：核对输入、已有代码和实际结果，清楚说明验证边界。`
).join('\n');
const roles = ['Test reviewer', 'Code analyst', 'Researcher'].map((name, index) => ({
  id: `role-${index}`,
  name,
  avatar: '🤖',
  prompt: longInstructions,
  skills: [],
  tools: [],
  mcpServers: [],
}));

createRoot(document.getElementById('root')!).render(
  window.location.search.includes('roles') ? (
    <IntlTestWrapper>
      <AgentRolePicker
        kind="lead"
        profiles={roles}
        displayName={agentDisplayName(roles, [], 'en')}
        onChoose={() => {}}
        onClose={() => {}}
      />
    </IntlTestWrapper>
  ) : (
    <TagDialog />
  )
);
