import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AgentChoices } from './AgentConfigurationFields';

it('searching capability choices keeps selection and selecting all preserves unavailable saved choices', () => {
  const onChange = vi.fn();
  render(<AgentChoices title="技能" choices={[{ name: 'review', title: '代码审查' }]} selected={['missing-saved-skill']} onChange={onChange} />);
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索技能' }), { target: { value: '代码' } });
  expect(screen.getByRole('checkbox', { name: '代码审查' })).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '全选' }));
  expect(onChange).toHaveBeenLastCalledWith(['missing-saved-skill', 'review']);
});
