export interface DiscoveredRuleFile {
  source: 'Codex' | 'Claude';
  path: string;
  text: string;
  error?: 'unreadable' | 'too-large' | 'invalid-text';
}
