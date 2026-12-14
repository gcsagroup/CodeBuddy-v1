import { vi } from 'vitest';
import type { DraftRequest } from '../drafts/types';

export function mockAgentRecoveryStorage() {
  const records = new Map<string, string>();
  window.electron.newTaskDraft = vi.fn(async (input: DraftRequest) => {
    if (!input.key) return {};
    if (input.action === 'read') return { [input.key]: { text: records.get(input.key) } };
    records.set(input.key, input.action === 'clear' ? '' : (input.patch.text ?? ''));
    return {};
  });
  return records;
}
