import type { ReactElement } from 'react';
import { IntlProvider } from 'react-intl';
import zh from '../../i18n/messages/zh-CN.json';
import { fireEvent, render as baseRender, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentChoices, AgentConfigurationFields } from './AgentConfigurationFields';
import type { AgentProfile } from './agentApi';

const messages = Object.fromEntries(
  Object.entries(zh).map(([id, message]) => [id, message.defaultMessage])
);
const render = (ui: ReactElement) =>
  baseRender(ui, {
    wrapper: ({ children }) => (
      <IntlProvider locale="zh-CN" messages={messages}>
        {children}
      </IntlProvider>
    ),
  });

it('searching capability choices keeps selection and selecting all preserves unavailable saved choices', () => {
  const onChange = vi.fn();
  render(
    <AgentChoices
      title="技能"
      choices={[{ name: 'review', title: '代码审查' }]}
      selected={['missing-saved-skill']}
      onChange={onChange}
    />
  );
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索技能' }), {
    target: { value: '代码' },
  });
  expect(screen.getByRole('checkbox', { name: '代码审查' })).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '全选' }));
  expect(onChange).toHaveBeenLastCalledWith(['missing-saved-skill', 'review']);
});

const profile: AgentProfile = {
  name: 'Reviewer',
  avatar: 'app-logo',
  prompt: 'Review changes.',
  skills: [],
  tools: [],
  mcpServers: [],
  capabilities: 'inherit',
  delegation: false,
};
const catalog = { skills: [], tools: [], mcpServers: [] };

it('lets a team member edit delegation while preserving an explicit disabled setting until changed', () => {
  const onChange = vi.fn();
  const view = render(
    <AgentConfigurationFields
      profile={profile}
      catalog={catalog}
      member
      teamPosition
      onChange={onChange}
    />
  );
  fireEvent.click(screen.getByText('原有范围设置'));
  const checkbox = screen.getByRole('checkbox', { name: '允许委派成员任务' });
  expect(checkbox).not.toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(checkbox);
  expect(onChange).toHaveBeenLastCalledWith({ delegation: true });
  view.rerender(
    <AgentConfigurationFields
      profile={{ ...profile, delegation: true }}
      catalog={catalog}
      member
      teamPosition
      onChange={onChange}
    />
  );
  fireEvent.click(checkbox);
  expect(onChange).toHaveBeenLastCalledWith({ delegation: false });
});

it('changes configuration labels with the locale without changing saved values', () => {
  const onChange = vi.fn();
  const fields = (
    <AgentConfigurationFields
      profile={profile}
      catalog={catalog}
      member
      teamPosition
      onChange={onChange}
    />
  );
  const view = baseRender(
    <IntlProvider locale="zh-CN" messages={messages}>
      {fields}
    </IntlProvider>
  );
  expect(screen.getByText('技能', { selector: 'summary span' })).toBeVisible();
  view.rerender(
    <IntlProvider locale="en" messages={{}}>
      {fields}
    </IntlProvider>
  );
  fireEvent.click(screen.getByText('Skills', { selector: 'summary span' }));
  fireEvent.click(screen.getByText('Existing scope settings'));
  expect(screen.getByRole('checkbox', { name: 'Allow task delegation' })).not.toBeChecked();
  expect(screen.getByRole('combobox', { name: 'Skills scope' })).toHaveValue('inherit');
  expect(onChange).not.toHaveBeenCalled();
});

it('does not cancel Enter used to finish an input method composition', () => {
  render(<AgentChoices title="技能" choices={[]} selected={[]} onChange={vi.fn()} />);
  const search = screen.getByRole('searchbox', { name: '搜索技能' });
  expect(fireEvent.keyDown(search, { key: 'Enter', isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(search, { key: 'Enter', isComposing: false })).toBe(false);
});

it('edits only supporting methods in inherited mode and preserves managed and unknown skills', () => {
  const onChange = vi.fn();
  render(
    <AgentConfigurationFields
      profile={{ ...profile, skills: ['method', 'managed', 'unknown'] }}
      catalog={{
        ...catalog,
        skills: [{ name: 'method', title: '专业方法', roleOnly: true }, { name: 'managed' }],
      }}
      onChange={onChange}
    />
  );
  fireEvent.click(screen.getByText('技能', { selector: 'summary span' }));
  expect(screen.queryByRole('checkbox', { name: 'managed' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '专业方法' }));
  expect(onChange).toHaveBeenLastCalledWith({ skills: ['managed', 'unknown'] });
});

it('switches service scope without erasing either saved servers or exact MCP tool restrictions', () => {
  const onChange = vi.fn();
  render(
    <AgentConfigurationFields
      profile={{ ...profile, mcpServers: ['offline'], mcpTools: [] }}
      catalog={catalog}
      onChange={onChange}
    />
  );
  fireEvent.click(screen.getByText('MCP 服务', { selector: 'summary span' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'MCP 服务范围' }), {
    target: { value: 'selected' },
  });
  expect(onChange).toHaveBeenLastCalledWith({ capabilityModes: { mcpServers: 'selected' } });
  fireEvent.click(screen.getByText('原有范围设置', { selector: 'summary span' }));
  expect(screen.getByRole('textbox', { name: 'MCP 工具清单' })).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: '只允许列出的工具' })).toBeChecked();
});
