export const GITHUB_VERIFICATION_URI = 'https://github.com/login/device';

export type GitHubCliStatus = {
  state: 'connected' | 'disconnected' | 'unavailable' | 'check_failed' | 'restart_required';
  login?: string;
  otherLogins?: string[];
};
export type GitHubCliChallenge = { flowId: string; userCode: string; expiresAt: number };
export type GitHubCliPoll = { state: 'pending' | 'connected' | 'failed'; login?: string; otherLogins?: string[] };
