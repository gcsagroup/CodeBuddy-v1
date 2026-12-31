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
  fireEvent.click(screen.getByRole('button', { name: '清空' }));
  expect(onChange).toHaveBeenLastCalledWith(['missing-saved-skill']);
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

it('candidate editing offers installed skills without internal tool or capability controls', () => {
  const onChange = vi.fn();
  render(
    <AgentConfigurationFields
      profile={profile}
      catalog={{ ...catalog, skills: [{ name: 'review', title: '代码审查', roleOnly: true }], mcpServers: [{ name: 'charts' }] }}
      publicOnly
      onChange={onChange}
    />
  );
  fireEvent.click(screen.getByText('MCP 服务', { selector: 'summary span' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'charts' }));
  expect(onChange).toHaveBeenLastCalledWith({ mcpServers: [], capabilityModes: { mcpServers: 'selected' } });
  expect(screen.queryByText('原有范围设置')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('技能', { selector: 'summary span' }));
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '代码审查' }));
  expect(onChange).toHaveBeenLastCalledWith({ skills: ['review'] });
});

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
  expect(screen.queryByRole('combobox', { name: 'Skills scope' })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it('does not cancel Enter used to finish an input method composition', () => {
  render(<AgentChoices title="技能" choices={[]} selected={[]} onChange={vi.fn()} />);
  const search = screen.getByRole('searchbox', { name: '搜索技能' });
  expect(fireEvent.keyDown(search, { key: 'Enter', isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(search, { key: 'Enter', isComposing: false })).toBe(false);
});

it('edits bundled and inherited skills in one list and preserves managed and unknown skills', () => {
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
  expect(screen.getByRole('checkbox', { name: 'managed' })).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: '专业方法' }));
  expect(onChange).toHaveBeenLastCalledWith({ skills: ['managed', 'unknown'] });
});

it('shows real source and configuration status without calling a configured MCP connected', () => {
  const onChange = vi.fn();
  render(
    <AgentChoices
      title="MCP"
      choices={[
        { name: 'disabled-service', source: 'toolbox', availability: 'disabled', disabled: true },
        {
          name: 'enabled-service',
          description: 'Actual configured service',
          source: 'toolbox',
          availability: 'configured',
        },
      ]}
      selected={[]}
      onChange={onChange}
    />
  );
  expect(screen.getByRole('checkbox', {name: 'enabled-service'})).toHaveAccessibleDescription('已配置 · 未检查连接');
  expect(screen.queryByText('工具箱')).toBeNull();
  expect(screen.getByText('已停用')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'disabled-service' })).toBeDisabled();
  expect(screen.getAllByRole('checkbox')[1]).toHaveAccessibleName('disabled-service');
  fireEvent.click(screen.getByRole('button', { name: '全选' }));
  expect(onChange).toHaveBeenLastCalledWith(['enabled-service']);
});

it('paginates a long live list and searches beyond the current page', () => {
  render(
    <AgentChoices
      title="技能"
      choices={Array.from({ length: 15 }, (_, i) => ({
        name: `installed-${i}`,
        description: `Real skill ${i}`,
      }))}
      selected={['installed-14']}
      onChange={vi.fn()}
    />
  );
  expect(screen.getAllByRole('checkbox')).toHaveLength(6);
  expect(screen.getByText('第 1 / 3 页')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '下一页' }));
  expect(screen.getByText('第 2 / 3 页')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'installed-6' })).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'installed-14' } });
  expect(screen.getByRole('checkbox', { name: 'installed-14' })).toBeChecked();
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
});

it('edits MCP directly without granting disabled services or changing tool restrictions', () => {
  const onChange = vi.fn();
  render(
    <AgentConfigurationFields
      profile={{ ...profile, mcpServers: ['offline'], mcpTools: [] }}
      catalog={{ ...catalog, mcpServers: [{ name: 'first' }, { name: 'second' }, { name: 'offline', disabled: true }] }}
      onChange={onChange}
    />
  );
  fireEvent.click(screen.getByText('MCP 服务', { selector: 'summary span' }));
  expect(screen.queryByText('仅限所选')).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'offline' })).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: 'second' })).toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'first' }));
  expect(onChange).toHaveBeenLastCalledWith({ mcpServers: ['second'], capabilityModes: { mcpServers: 'selected' } });
  fireEvent.click(screen.getByText('原有范围设置', { selector: 'summary span' }));
  expect(screen.getByRole('textbox', { name: 'MCP 工具清单' })).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: '只允许列出的工具' })).toBeChecked();
});

it('shows selected skills on the first page without changing the catalog', () => {
  const choices = Array.from({ length: 9 }, (_, index) => ({ name: 'skill-' + index }));
  render(<AgentChoices title="技能" choices={choices} selected={['skill-8', 'skill-7']} onChange={vi.fn()} />);
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes[0]).toBeChecked();
  expect(boxes[1]).toBeChecked();
  expect(boxes[2]).not.toBeChecked();
  expect(choices[0].name).toBe('skill-0');
});

it('lets a role opt out of inherited skills without changing the bundled selection', () => {
  const onChange = vi.fn();
  render(<AgentConfigurationFields profile={{ ...profile, skills: ['debug'], disabledSkills: ['old'] }}
    catalog={{ ...catalog, skills: [{ name: 'debug', roleOnly: true }, { name: 'review' }] }}
    onChange={onChange} />);
  expect(screen.getByText('可用 2 项（含继承）')).toBeVisible();
  fireEvent.click(screen.getByText('技能', { selector: 'summary span' }));
  expect(screen.getByRole('checkbox', {name: 'debug'})).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', {name: 'review'}));
  expect(onChange).toHaveBeenLastCalledWith({ disabledSkills: ['old', 'review'] });
});
