import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { IntlTestWrapper } from '../../../i18n/test-utils';
import ChatSettingsSection from './ChatSettingsSection';

vi.mock('./GlobalInstructionsSection', () => ({
  GlobalInstructionsSection: () => <textarea aria-label="Rules" />,
}));

describe('ChatSettingsSection', () => {
  it('shows both switches above the rule editor without navigation', async () => {
    render(<ChatSettingsSection />, { wrapper: IntlTestWrapper });
    const switches = await screen.findAllByRole('switch');
    expect(switches).toHaveLength(2);
    expect(switches[0]).toHaveAccessibleName('Add new messages to the current task');
    expect(switches[1]).toHaveAccessibleName('Expand tool details by default');
    expect(switches[1].compareDocumentPosition(screen.getByRole('textbox')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
