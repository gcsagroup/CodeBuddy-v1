import type { BrowserControlInput } from './browserControl';
export interface PanelScope {
  workspaceSessionId?: string;
  sessionId: string;
  root: string;
}
export interface PanelLocalSelection {
  scope: PanelScope;
  kind: 'file' | 'directory';
  path: string;
  name: string;
}
export interface PanelEntry {
  name: string;
  path: string;
  kind: 'directory' | 'file' | 'link';
}
export interface PanelDocument {
  reference?: boolean;
  path: string;
  content: string;
  version: string;
  image?: string;
  media?: PanelMedia;
  binary?: boolean;
}
export interface PanelMedia {
  kind: 'image' | 'video';
  mimeType: string;
  url: string;
}
export interface PanelFileInfo {
  reference?: boolean;
  path: string;
  size: number;
  openExternally: boolean;
  media?: PanelMedia;
}
export interface PanelDocumentPreview {
  kind: 'pdf' | 'excel';
  data: Uint8Array;
  missingFonts: readonly string[];
}
export interface PanelBrowserState {
  feedback?: { operation: BrowserControlInput['operation']; phase: 'running' | 'completed' | 'failed' };
  id: string;
  url: string;
  title: string;
  loading: boolean;
  back: boolean;
  forward: boolean;
  error?: string;
}
export type PanelFileAction =
  | 'open-external'
  | 'open-with'
  | 'reveal'
  | 'copy-path'
  | 'copy-image'
  | 'copy-text'
  | 'save-as';
export type PanelFileMenuChoice = PanelFileAction | 'preview' | 'image-tab' | 'add-to-chat';
export type PanelFileMenuLabels = Record<Exclude<PanelFileMenuChoice, 'open-with'>, string> & {
  'open-with'?: string;
  chooseApplication?: string;
  codeEditor?: string;
  chooseCodeEditor?: string;
};
export type PanelTabAction = 'close' | 'close-others' | 'close-right';
export interface PanelTabMenuRequest {
  scope?: PanelScope;
  path?: string;
  reference?: boolean;
  line?: number;
  labels: PanelFileMenuLabels;
  tabs: { labels: Record<PanelTabAction, string>; others: boolean; right: boolean };
}
export type WebLinkMenuChoice = 'preview' | 'open-external' | 'copy-link' | 'save-link';
export interface WebLinkMenuRequest {
  url: string;
  allowPreview: boolean;
  labels: Record<WebLinkMenuChoice, string>;
}
export type PanelRequest = { scope: PanelScope; reference?: boolean; line?: number } & (
  | { action: 'github-link-status' }
  | { action: 'github-publish'; slug: string; mode: 'create' | 'retry' | 'link' | 'discard' | 'local' }
  | ({ action: 'browser-control'; reuseAutomationTab?: boolean } & BrowserControlInput)
  | { action: 'review-git'; range?: GitRange; groupUntracked?: boolean; file?: string; previous?: string; overview?: 'local' | 'github' | 'project' | 'files' | 'branches'; historyBranch?: string; historyBase?: string }
  | { action: 'list'; path: string }
  | { action: 'open-directory'; path: string }
  | { action: 'list-open-targets'; path: string }
  | { action: 'open-target'; path: string; choiceId?: string }
  | { action: 'search'; query: string }
  | { action: 'read'; path: string }
  | { action: 'read-reference'; path: string }
  | { action: 'inspect'; path: string }
  | { action: 'document-preview'; path: string; requestId: string }
  | { action: 'document-preview-cancel'; requestId: string }
  | { action: 'open-external'; path: string }
  | { action: 'open-with'; path: string }
  | { action: 'reveal' | 'copy-path' | 'copy-image' | 'copy-text' | 'save-as'; path: string }
  | {
      action: 'file-menu';
      path: string;
      kind: 'link' | 'image' | 'video';
      labels: PanelFileMenuLabels;
      tabs?: PanelTabMenuRequest['tabs'];
    }
  | { action: 'attach-image'; path: string }
  | { action: 'save'; path: string; content: string; version: string }
  | { action: 'terminal-create' }
  | { action: 'terminal-read'; id: string; offset: number }
  | { action: 'terminal-input'; id: string; data: string }
  | { action: 'terminal-resize'; id: string; cols: number; rows: number }
  | { action: 'terminal-close'; id: string }
  | { action: 'browser-create'; url?: string }
  | { action: 'browser-state'; id: string }
  | { action: 'browser-navigate'; id: string; url: string }
  | { action: 'browser-command'; id: string; command: 'back' | 'forward' | 'reload' | 'stop' }
  | {
      action: 'browser-bounds';
      id: string;
      bounds: { x: number; y: number; width: number; height: number } | null;
    }
  | { action: 'browser-close'; id: string }
);
export type GitRange = { kind: 'uncommitted' | 'unstaged' | 'staged' } | {kind: 'commit'; ref: string} | {kind: 'branch'; ref: string; compare?: 'incoming' | 'tips'};
export interface GitFileStat { path: string; previous?: string; added: number; removed: number; binary?: boolean; untracked?: boolean }
export interface GitCheckout {
  status: Record<string, unknown>;
  conflicts: Record<string, unknown>;
  head: string;
  remote: string;
  branch: string;
  slug?: string;
  tracking: string;
  noRemotes?: boolean;
  separatePushTarget?: boolean;
}
interface GithubListItem {
  number: number;
  title: string;
  author?: { login: string } | null;
  comments?: { totalCount: number };
  updatedAt?: string;
}

export interface GithubOverview {
  nameWithOwner: string;
  defaultBranchRef: { name: string } | null;
  ref: { target: { oid: string; statusCheckRollup: { state: string } | null } } | null;
  pullRequests: { nodes: (GithubListItem & {
    headRefName: string; headRefOid: string; baseRefName: string;
    changedFiles?: number; additions?: number; deletions?: number;
  })[] };
  issues: { nodes: GithubListItem[] };
}
export interface PanelOpenItem {
  id?: string;
  label: string;
  icon?: string;
  kind?: 'editor' | 'folder' | 'other' | 'reveal';
}

export interface PanelReply {
  openItems?: PanelOpenItem[];
  githubLink?: { pending?: string; linked?: boolean; discarded?: boolean; failure?: 'disk' | 'busy' | 'changed' | 'request' };
  projectGit?: { slug: string; branch: string | null };
  checkout?: GitCheckout;
  github?: GithubOverview;
  githubBranch?: string;
  repository?: boolean;
  gitFiles?: GitFileStat[];
  stagedCount?: number;
  unrelatedHistories?: boolean;
  branches?: string[];
  remoteBranches?: { slug: string; remote: string; tips: { name: string; head: string }[] };
  commits?: {id: string; subject: string; author?: string; time?: number; isMerge?: boolean}[];
  outgoing?: string[];

  reference?: { path: string; content: string };
  fileAction?: PanelFileMenuChoice | null;
  tabAction?: PanelTabAction;
  attachment?: { name: string; dataUrl: string };
  result?: Record<string, unknown>;
  entries?: PanelEntry[];
  truncated?: boolean;
  document?: PanelDocument;
  file?: PanelFileInfo;
  documentPreview?: PanelDocumentPreview;
  id?: string;
  data?: string;
  offset?: number;
  reset?: boolean;
  exited?: boolean;
  browser?: PanelBrowserState;
}
