import chineseCatalog from '../i18n/messages/zh-CN.json';
import computerUnknown from './fixtures/computer-unknown.json';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isAcpPermissionRequestPending } from '../acp/permissionRequests';
import { OPEN_SUBAGENT_CONVERSATION } from '../workspace-panel/subagentPanel';
import { OPEN_CONVERSATION_CHANGE } from '../workspace-panel/conversationChangePanel';
import userEvent from '@testing-library/user-event';
import ToolCallWithResponse, { resolveToolLoadingStatus } from './ToolCallWithResponse';
import type { ToolRequestMessageContent, ToolResponseMessageContent } from '../types/message';

vi.mock('./McpApps/McpAppRenderer', () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="mcp-app">{JSON.stringify(props)}</div>
  ),
}));
// Permission lifecycle itself is covered with real RPCs in permissionRequests
// and ToolApprovalButtons tests; these cases exercise the resulting presentation.
vi.mock('../acp/permissionRequests', async (original) => ({
  ...(await original<typeof import('../acp/permissionRequests')>()),
  isAcpPermissionRequestPending: vi.fn(() => true),
}));
beforeEach(() => vi.mocked(isAcpPermissionRequestPending).mockReturnValue(true));

const chineseMessages = Object.fromEntries(
  Object.entries(chineseCatalog).map(([id, entry]) => [id, entry.defaultMessage])
);

describe('tool response completion evidence', () => {
  it('shows one media submission followed by actual polling states, including persisted receipts', () => {
    const rows = [
      { id: 'submit', operation: 'generate', status: 'queued' },
      { id: 'poll-1', operation: 'status', status: 'running' },
      { id: 'poll-2', operation: 'status', status: 'running' },
      { id: 'poll-3', operation: 'status', status: 'completed' },
    ];
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        {rows.map(({ id, operation, status }) => (
          <ToolCallWithResponse
            key={id}
            compact
            isCancelledMessage={false}
            isPendingApproval={false}
            toolRequest={{
              type: 'toolRequest',
              id,
              toolCall: {
                status: 'success',
                value: {
                  name: 'generate_image',
                  arguments: { operation, job_id: 'same-job' },
                },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id,
              toolResult: {
                status: 'success',
                value: {
                  content: [
                    {
                      type: 'text',
                      text: JSON.stringify({ job_id: 'same-job', status, images: [] }),
                    },
                  ],
                },
              },
            }}
          />
        ))}
      </IntlProvider>
    );
    expect(screen.getAllByText('图片生成 · 提交请求: 排队中')).toHaveLength(1);
    expect(screen.getAllByText('图片生成 · 状态查询: 生成中')).toHaveLength(2);
    expect(screen.getAllByText('图片生成 · 状态查询: 已完成')).toHaveLength(1);
    expect(screen.queryByText('已生成图片')).not.toBeInTheDocument();
  });
  it.each([
    ['paused', '电脑操作已暂停'],
    ['stale', '观察已过期，等待重新观察'],
    ['withdrawn', '已退出排队'],
    ['stopped', '电脑控制已停止'],
  ])(
    'shows the host desktop outcome %s without classifying it as execution failure',
    (outcome, label) => {
      render(
        <IntlProvider locale="zh-CN" messages={chineseMessages}>
          <ToolCallWithResponse
            compact
            sessionId="desktop-outcome"
            isCancelledMessage={false}
            isPendingApproval={false}
            toolRequest={{
              type: 'toolRequest',
              id: 'desktop-outcome',
              toolCall: {
                status: 'success',
                value: { name: 'mcp__qwen_computer__get_app_state', arguments: {} },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id: 'desktop-outcome',
              metadata: { desktopOutcome: outcome },
              toolResult: { status: 'error', error: 'Host rejected this observation' },
            }}
          />
        </IntlProvider>
      );
      expect(screen.getByText(label)).toBeVisible();
      expect(screen.queryByText('未成功')).not.toBeInTheDocument();
    }
  );
  it('opens a long saved Git branch receipt without raw tool or preflight data', async () => {
    const branches = Array.from({ length: 83 }, (_, index) => ({
      name: index === 0 ? 'main' : 'origin/qa/' + 'x'.repeat(144) + index,
      current: index === 0,
      commit: 'ab102fc'.padEnd(40, '0'),
    }));
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        <ToolCallWithResponse
          compact
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'saved-branches',
            toolCall: { status: 'success', value: { name: 'git_branches', arguments: {} } },
          }}
          toolResponse={{
            type: 'toolResponse',
            id: 'saved-branches',
            toolResult: {
              status: 'success',
              value: {
                content: [
                  { type: 'text', text: JSON.stringify({ branches, preflight_id: 'internal-only' }) },
                ],
              },
            },
          }}
        />
      </IntlProvider>
    );
    const button = screen.getByRole('button', { name: /查看分支/ });
    await userEvent.click(button);
    const detail = screen.getByTestId('readable-tool-content');
    expect(detail).toHaveTextContent('当前');
    expect(detail).toHaveTextContent(branches[82].name);
    expect(detail).not.toHaveTextContent(/internal-only|git_branches|preflight_id/);
    expect(detail.querySelector('pre')).toHaveTextContent('ab102fc');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('passes a custom module through the actual compact card', () => {
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        <ToolCallWithResponse
          compact
          sessionId="custom-card"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={{
            type: 'toolRequest',
            id: 'custom-card',
            toolCall: { status: 'success', value: { name: 'mcp__custom__search', arguments: {} } },
          }}
          confirmationContent={{
            id: 'custom-card',
            toolName: 'mcp__custom__search',
            arguments: {},
            authorizationScope: 'session',
            authorizationGroup: 'mcp_module',
            authorizationModule: { name: 'custom', displayName: '用户工具' },
            availableActions: ['allow_once', 'always_allow', 'deny_once'],
          }}
        />
      </IntlProvider>
    );
    expect(screen.getByRole('button', { name: '本会话允许使用用户工具 (custom)' })).toBeVisible();
    expect(screen.getByText(/用户工具 \(custom\)当前的工具及资源访问能力/)).toBeVisible();
    expect(screen.getByRole('button', { name: '仅此次允许' })).toBeVisible();
    expect(screen.getByRole('button', { name: '拒绝' })).toBeVisible();
  });
  it('shows the module permission and scope in the actual compact conversation card', () => {
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        <ToolCallWithResponse
          compact
          sessionId="module-card"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={{
            type: 'toolRequest',
            id: 'module-card',
            toolCall: {
              status: 'success',
              value: { name: 'mcp__qwen_computer__list_apps', arguments: {} },
            },
          }}
          confirmationContent={{
            id: 'module-card',
            toolName: 'mcp__qwen_computer__list_apps',
            arguments: {},
            authorizationScope: 'session',
            authorizationGroup: 'computer_control',
            availableActions: ['allow_once', 'always_allow', 'deny_once'],
          }}
        />
      </IntlProvider>
    );
    expect(screen.getByRole('button', { name: '本会话允许电脑控制' })).toBeVisible();
    expect(screen.getByText(/允许本会话使用全部电脑控制工具/)).toBeVisible();
    expect(screen.queryByRole('button', { name: '本会话允许此工具' })).not.toBeInTheDocument();
  });
  it('preserves the business scope from the Mac permission request in a compact card', () => {
    render(
      <IntlProvider locale="zh-CN" messages={chineseMessages}>
        <ToolCallWithResponse
          compact
          sessionId="business-card"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={{
            type: 'toolRequest',
            id: 'business-card',
            toolCall: {
              status: 'success',
              value: { name: 'mcp__qwen_computer__get_app_state', arguments: {} },
            },
          }}
          confirmationContent={{
            id: 'business-card',
            toolName: 'mcp__qwen_computer__get_app_state',
            arguments: {},
            authorizationScope: 'session',
            authorizationTarget: 'mcp__qwen_computer__get_app_state',
            businessApproval: {
              id: 'computer-use',
              tools: [
                'click',
                'drag',
                'get_app_state',
                'list_apps',
                'perform_secondary_action',
                'press_key',
                'scroll',
                'set_value',
                'type_text',
              ],
            },
            availableActions: ['allow_once', 'always_allow', 'deny_once'],
          }}
        />
      </IntlProvider>
    );
    expect(screen.getByRole('button', { name: '本会话允许电脑操作' })).toBeVisible();
    expect(screen.getByTestId('business-approval-scope')).toBeVisible();
    expect(screen.getByRole('button', { name: '仅此次允许' })).toBeVisible();
    expect(screen.getByRole('button', { name: '拒绝' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: '本会话允许使用读取窗口内容' })
    ).not.toBeInTheDocument();
  });
  it.each([
    { live: true, locale: 'en', messages: {}, label: 'Interact with a window control' },
    { live: false, locale: 'en', messages: {}, label: 'Interact with a window control' },
    { live: false, locale: 'zh-CN', messages: chineseMessages, label: '操作界面控件' },
  ])(
    'keeps computer action names readable in live and completed rows (locale=$locale, live=$live)',
    ({ live, locale, messages, label }) => {
      const name = 'mcp__qwen_computer__perform_secondary_action';
      const request: ToolRequestMessageContent = {
        type: 'toolRequest',
        id: 'computer-friendly-name',
        metadata: { title: name },
        toolCall: {
          status: 'success',
          value: {
            name,
            arguments: { app: 'window:2216:15206628', element_index: 89, action: 'Invoke' },
          },
        },
      };
      render(
        <IntlProvider locale={locale} messages={messages}>
          <ToolCallWithResponse
            compact
            isCancelledMessage={false}
            isPendingApproval={false}
            toolRequest={request}
            isStreamingMessage={live}
            toolResponse={
              live
                ? undefined
                : {
                    type: 'toolResponse',
                    id: request.id,
                    toolResult: { status: 'success', value: { content: [], isError: false } },
                  }
            }
          />
        </IntlProvider>
      );
      expect(screen.getByText(new RegExp(label))).toBeVisible();
      expect(screen.queryByText(/mcp__|secondary_action|window:2216/)).not.toBeInTheDocument();
    }
  );

  it('keeps generic compact tool receipts out of diagnostic drawers', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'directory',
            toolCall: {
              status: 'success',
              value: {
                name: 'working_directory',
                arguments: { internalDiagnostic: 'PRIVATE_PARAMETER' },
              },
            },
          }}
          toolResponse={{
            type: 'toolResponse',
            id: 'directory',
            toolResult: {
              status: 'success',
              value: {
                content: [{ type: 'text', text: 'PRIVATE_RAW_RECEIPT' }],
                isError: false,
              },
            },
          }}
        />
      </IntlProvider>
    );
    expect(screen.queryByText('Diagnostic record')).not.toBeInTheDocument();
    expect(screen.queryByText(/PRIVATE_PARAMETER|PRIVATE_RAW_RECEIPT/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { expanded: false })).not.toBeInTheDocument();
  });
  it('opens the file receipt by call identity without toggling the row, including keyboard activation', async () => {
    const user = userEvent.setup(),
      open = vi.fn();
    window.addEventListener(OPEN_CONVERSATION_CHANGE, open);
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          sessionId="file-parent"
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'historical-edit',
            metadata: { extensionName: 'harness' },
            toolCall: {
              status: 'success',
              value: { name: 'edit', arguments: { path: 'stale-argument.ts' } },
            },
          }}
          toolResponse={{
            type: 'toolResponse',
            id: 'historical-edit',
            toolResult: {
              status: 'success',
              value: {
                content: [],
                isError: false,
                structuredContent: { path: 'src/actual.ts', before: 'old\n', after: 'new\n' },
              },
            },
          }}
        />
      </IntlProvider>
    );
    const file = screen.getByRole('button', { name: 'src/actual.ts' });
    const toggle = screen.getByRole('button', { name: /Edited file actual.ts/ });
    expect(toggle.contains(file)).toBe(false);
    await user.click(file);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((open.mock.calls[0][0] as CustomEvent).detail).toEqual({
      sessionId: 'file-parent',
      toolCallId: 'historical-edit',
      filePath: 'src/actual.ts',
    });
    file.focus();
    await user.keyboard('{Enter}');
    expect(open).toHaveBeenCalledTimes(2);
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('-old')).toBeVisible();
    expect(screen.getByText('+new')).toBeVisible();
    window.removeEventListener(OPEN_CONVERSATION_CHANGE, open);
  });

  it.each([true, false])(
    'shows only the real search query and source links in compact=%s',
    (compact) => {
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            compact={compact}
            isCancelledMessage={false}
            isPendingApproval={false}
            toolRequest={{
              type: 'toolRequest',
              id: 'search-sources',
              toolCall: {
                status: 'success',
                value: {
                  name: 'mcp__exa__web_search_exa',
                  arguments: {
                    query: 'SGLang DeepSeek-V3 RadixAttention',
                    objective: 'internal search planning note',
                  },
                },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id: 'search-sources',
              toolResult: {
                status: 'success',
                value: {
                  isError: false,
                  content: [
                    {
                      type: 'text',
                      text: 'Title: [P/D disagg] - support decode side radix cache\nURL: https://github.com/sgl-project/sglang/pull/19746\nPublished: N/A\nHighlights:\nLong source body is not a search action detail.\n\n---\nTitle: Unsafe source\nURL: javascript:alert(1)',
                    },
                  ],
                },
              },
            }}
          />
        </IntlProvider>
      );
      const toggle = screen.getByRole('button', { name: /Searched the web/ });
      if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
      expect(screen.getByText('SGLang DeepSeek-V3 RadixAttention')).toBeVisible();
      expect(
        screen.getByRole('link', { name: '[P/D disagg] - support decode side radix cache' })
      ).toHaveAttribute('href', 'https://github.com/sgl-project/sglang/pull/19746');
      expect(screen.queryByText('Diagnostic record')).not.toBeInTheDocument();
      expect(screen.queryByText(/mcp__exa/)).not.toBeInTheDocument();
      expect(screen.queryByText(/internal search planning/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Long source body/)).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Unsafe source' })).not.toBeInTheDocument();
    }
  );

  it('retains an actual provider notice without treating its prose as a failure status', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'search-notice',
            toolCall: {
              status: 'success',
              value: {
                name: 'mcp__exa__web_search_exa',
                arguments: { query: 'inference frameworks' },
              },
            },
          }}
          toolResponse={{
            type: 'toolResponse',
            id: 'search-notice',
            toolResult: {
              status: 'success',
              value: {
                isError: false,
                content: [
                  {
                    type: 'text',
                    text: "You've hit Exa's free MCP rate limit.\n\nFix: Create API key at https://dashboard.exa.ai/api-keys",
                  },
                ],
              },
            },
          }}
        />
      </IntlProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /Searched the web/ }));
    expect(screen.getByText("You've hit Exa's free MCP rate limit.")).toBeVisible();
    expect(screen.queryByText(/Create API key/)).not.toBeInTheDocument();
    expect(screen.queryByText('Failed')).not.toBeInTheDocument();
  });

  it.each([true, false])(
    'opens a child in the side panel without claiming task completion (activation: %s)',
    (activated) => {
      const open = vi.fn();
      window.addEventListener(OPEN_SUBAGENT_CONVERSATION, open);
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            compact
            sessionId="parent"
            isCancelledMessage={false}
            isPendingApproval={false}
            toolRequest={{
              type: 'toolRequest',
              id: 'spawn',
              toolCall: {
                status: 'success',
                value: {
                  name: 'subagent_reviewer',
                  arguments: { description: 'Review quantities' },
                },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id: 'spawn',
              toolResult: {
                status: 'success',
                value: {
                  content: [],
                  ...(activated ? {} : { _meta: { subagent_session_id: 'child' } }),
                },
              },
              metadata: activated
                ? { rawOutput: { kind: 'activation', subagentId: 'child' } }
                : undefined,
            }}
          />
        </IntlProvider>
      );
      const child = screen.getByRole('button', {
        name: activated ? 'Started Review quantities' : 'Review quantities',
      });
      expect(child.querySelector('[data-subagent-avatar]')).toHaveAttribute(
        'data-subagent-avatar',
        'child'
      );
      expect(child.querySelector('.lucide-bot')).not.toBeNull();
      expect(child.querySelector('.lucide-external-link')).toBeNull();
      fireEvent.click(child);
      expect(open).toHaveBeenCalledTimes(1);
      expect((open.mock.calls[0][0] as CustomEvent).detail).toEqual({
        parentSessionId: 'parent',
        childSessionId: 'child',
        title: 'Review quantities',
      });
      expect(screen.queryByText('Tool call completed')).not.toBeInTheDocument();
      window.removeEventListener(OPEN_SUBAGENT_CONVERSATION, open);
    }
  );
  it('does not render approval controls from an expired historical confirmation', () => {
    vi.mocked(isAcpPermissionRequestPending).mockReturnValue(false);
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          sessionId="parent"
          isCancelledMessage={false}
          isPendingApproval
          isStreamingMessage={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'expired',
            toolCall: { status: 'success', value: { name: 'read', arguments: {} } },
          }}
          confirmationContent={{ id: 'expired', toolName: 'read', arguments: {} }}
        />
      </IntlProvider>
    );
    expect(screen.queryByRole('button', { name: 'Allow Once' })).not.toBeInTheDocument();
    expect(screen.queryByText('Pending')).not.toBeInTheDocument();
    expect(screen.getByText('Unknown status')).toBeVisible();
  });
  it.each([
    ['list_commits', 'read GitHub commit history', { sha: 'topic' }, 'topic'],
    ['get_commit', 'view a GitHub commit', { sha: 'b'.repeat(40) }, 'b'.repeat(40)],
    ['pull_request_read', 'view a GitHub pull request', { pullNumber: 29 }, '#29'],
    ['get_file_contents', 'read a GitHub file', { path: 'src/ui.ts' }, 'src/ui.ts'],
  ] as const)('describes %s separately from the wider GitHub session grant', (tool, action, args, target) => {
    const name = 'mcp__github_official__' + tool;
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse compact sessionId="gh" isCancelledMessage={false} isPendingApproval
          toolRequest={{ type: 'toolRequest', id: 'history', toolCall: { status: 'success', value: { name, arguments: {} } } }}
          confirmationContent={{
            id: 'history', toolName: name, arguments: { owner: 'octo', repo: 'shop', ...args },
            authorizationScope: 'session', authorizationGroup: 'mcp_module',
            authorizationModule: { name: 'github_official', displayName: 'github_official' },
            availableActions: ['allow_once', 'always_allow', 'deny_once'],
          }} />
      </IntlProvider>
    );
    expect(screen.getByText('Allow CodeBuddy to ' + action + '?')).toBeVisible();
    expect(screen.getByText('octo/shop')).toBeVisible();
    expect(screen.getByText(target)).toBeVisible();
    expect(screen.getByRole('button', {name: 'Allow Once'})).toBeVisible();
    const sessionButton = screen.getByRole('button', {name: 'Allow GitHub for this session'});
    expect(sessionButton).toBeVisible();
    expect(sessionButton).not.toHaveAttribute('title');
    expect(screen.queryByText(/other GitHub tools and resources/)).toBeNull();
    expect(screen.queryByText(/github_official/)).toBeNull();
  });

  it.each([
    ['read', { file_path: 'D:\\fixture\\采购清单.txt' }, 'D:\\fixture\\采购清单.txt'],
    [
      'bash',
      { command: 'node --test packages/core.test.mjs' },
      'node --test packages/core.test.mjs',
    ],
  ])(
    'shows the approved %s target before execution, even with an incomplete streamed preview',
    (name, args, expected) => {
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            compact
            sessionId="approval-target"
            isCancelledMessage={false}
            isPendingApproval
            isStreamingMessage
            toolRequest={{
              type: 'toolRequest',
              id: 'target-call',
              toolCall: { status: 'success', value: { name, arguments: {} } },
            }}
            confirmationContent={{
              id: 'target-call',
              toolName: name,
              arguments: args,
              availableActions: ['allow_once', 'deny_once'],
            }}
          />
        </IntlProvider>
      );
      expect(screen.getByText(expected)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Allow Once' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Deny Once' })).toBeVisible();
    }
  );
  it.each([true, false])(
    'renders MCP Apps with the backend identity in compact=%s',
    async (compact) => {
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            compact={compact}
            sessionId="chart-session"
            isCancelledMessage={false}
            isPendingApproval={false}
            isStreamingMessage={false}
            toolRequest={{
              type: 'toolRequest',
              id: 'chart-call',
              toolCall: {
                status: 'success',
                value: { name: 'mcp__chart_server__render_donut', arguments: { data: [2, 3] } },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id: 'chart-call',
              toolResult: {
                status: 'success',
                value: {
                  content: [],
                  structuredContent: { data: [2, 3] },
                  _meta: {
                    ui: { resourceUri: 'ui://charts/donut' },
                    extensionName: 'chart_server',
                    toolName: 'render_donut',
                  },
                },
              },
            }}
          />
        </IntlProvider>
      );
      const app = await screen.findByTestId('mcp-app');
      expect(app).toBeVisible();
      const props = JSON.parse(app.textContent ?? '{}');
      expect(props.extensionName).toBe('chart_server');
      expect(props.toolName).toBe('render_donut');
      expect(props.resourceUri).toBe('ui://charts/donut');
      expect(props.toolResult.structuredContent).toEqual({ data: [2, 3] });
    }
  );

  const response = (value: unknown): ToolResponseMessageContent =>
    ({ type: 'toolResponse', id: 'observe', toolResult: value }) as ToolResponseMessageContent;

  it('keeps an active call running but never assumes success when its stream ends without a result', () => {
    expect(resolveToolLoadingStatus(undefined, true)).toBe('loading');
    expect(resolveToolLoadingStatus(undefined, false)).toBe('unknown');
  });

  it('uses the compact command summary and keeps the exact command in expandable details', async () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={true}
          toolRequest={{
            type: 'toolRequest',
            id: 'shell-title',
            metadata: { title: 'Check the project test result' },
            toolCall: {
              status: 'success',
              value: { name: 'developer__shell', arguments: { command: 'npm.cmd test' } },
            },
          }}
        />
      </IntlProvider>
    );
    const toggle = await screen.findByRole('button', { name: /Run command npm.cmd test/ });
    expect(toggle).toBeVisible();
    fireEvent.click(toggle);
    expect(screen.getByText('npm.cmd test')).toBeVisible();
  });

  it('distinguishes an empty successful result from a malformed or missing result body', () => {
    expect(
      resolveToolLoadingStatus(response({ status: 'success', value: { content: [] } }), false)
    ).toBe('success');
    for (const result of [
      null,
      undefined,
      {},
      { status: 'success' },
      { status: 'success', value: {} },
    ]) {
      expect(resolveToolLoadingStatus(response(result), false)).toBe('unknown');
    }
  });

  it('treats transport errors and MCP isError results as errors', () => {
    expect(
      resolveToolLoadingStatus(response({ status: 'success', value: { isError: true } }), false)
    ).toBe('error');
    expect(
      resolveToolLoadingStatus(response({ status: 'error', error: 'invalid argument' }), false)
    ).toBe('error');
    expect(
      resolveToolLoadingStatus(
        response({ status: 'success', value: { content: [], isError: true } }),
        false
      )
    ).toBe('error');
  });

  it('shows a native foreground command failure even when tool transport succeeded', async () => {
    const request: ToolRequestMessageContent = {
      type: 'toolRequest',
      id: 'native-test-failure',
      metadata: { extensionName: 'harness' },
      toolCall: {
        status: 'success',
        value: { name: 'pwsh', arguments: { command: 'node --test tests/invoice.test.mjs' } },
      },
    };
    const result = response({
      status: 'success',
      value: {
        isError: false,
        content: [{ type: 'text', text: 'tests 3, pass 1, fail 2' }],
        structuredContent: { kind: 'foreground', exitCode: 1 },
      },
    });
    result.id = request.id;
    expect(resolveToolLoadingStatus(result, false, request)).toBe('error');
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          toolRequest={request}
          toolResponse={result}
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
        />
      </IntlProvider>
    );
    expect(await screen.findByRole('button', { name: /node --test.*Unsuccessful/i })).toBeVisible();
  });

  it('does not reinterpret unrelated MCP payloads or unfinished commands as native failures', () => {
    const nativeRequest: ToolRequestMessageContent = {
      type: 'toolRequest',
      id: 'observe',
      metadata: { extensionName: 'harness' },
      toolCall: { status: 'success', value: { name: 'pwsh', arguments: {} } },
    };
    const commandResult = (exitCode: number | null, kind = 'foreground') =>
      response({
        status: 'success',
        value: { content: [], structuredContent: { kind, exitCode } },
      });
    expect(resolveToolLoadingStatus(commandResult(0), false, nativeRequest)).toBe('success');
    expect(resolveToolLoadingStatus(commandResult(null), false, nativeRequest)).toBe('success');
    expect(resolveToolLoadingStatus(commandResult(1, 'background'), false, nativeRequest)).toBe(
      'success'
    );
    expect(
      resolveToolLoadingStatus(commandResult(1), false, {
        ...nativeRequest,
        metadata: { extensionName: 'external-mcp' },
      })
    ).toBe('success');
    expect(resolveToolLoadingStatus(commandResult(1), false)).toBe('success');
  });

  it('shows unknown status without a success indicator after a missing response', async () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'observe',
            toolCall: {
              status: 'success',
              value: { name: 'computer__computer_observe', arguments: {} },
            },
          }}
        />
      </IntlProvider>
    );
    expect(await screen.findByText('Unknown status')).toBeVisible();
    expect(screen.getByLabelText('Tool status: pending')).toBeVisible();
    expect(screen.queryByLabelText('Tool status: success')).toBeNull();
  });

  it('keeps an MCP failure output visible with an error indicator', async () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'observe',
            toolCall: {
              status: 'success',
              value: { name: 'computer__computer_observe', arguments: {} },
            },
          }}
          toolResponse={response({
            status: 'success',
            value: { content: [{ type: 'text', text: 'Window was not found' }], isError: true },
          })}
        />
      </IntlProvider>
    );
    expect(await screen.findByText('Window was not found')).toBeVisible();
    expect(screen.getByLabelText('Tool status: error')).toBeVisible();
    expect(screen.queryByLabelText('Tool status: success')).toBeNull();
  });
});

describe('internal task check presentation', () => {
  it.each([
    ['inspect', 'View task requirements'],
    ['revise', 'Update task requirements'],
    ['propose_coverage', 'Check delivery evidence'],
  ])(
    'keeps the rejected %s receipt readable without calling the task a failure',
    (operation, title) => {
      const error =
        'coverage rejected at revision 2; no coverage was committed: duplicate requirement coverage';
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            compact
            isCancelledMessage={false}
            isPendingApproval={false}
            isStreamingMessage={false}
            toolRequest={{
              type: 'toolRequest',
              id: `check-${operation}`,
              toolCall: {
                status: 'success',
                value: { name: 'task_contract', arguments: { operation } },
              },
            }}
            toolResponse={{
              type: 'toolResponse',
              id: `check-${operation}`,
              toolResult: {
                status: 'error',
                error,
              },
            }}
          />
        </IntlProvider>
      );
      const toggle = screen.getByRole('button', {
        name: new RegExp(`${title}\\s*Not accepted, view details`),
      });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Failed')).not.toBeInTheDocument();
      fireEvent.click(toggle);
      expect(
        within(screen.getByRole('region', { name: 'Execution result' })).getByText(error)
      ).toBeVisible();
      expect(screen.getByText(/not the overall task result/)).toBeVisible();
    }
  );

  it.each([
    ['unknown', 'Unknown status'],
    ['cancelled', 'Cancelled'],
    ['pending', 'Pending'],
  ])('does not relabel %s as a rejected check', (state, label) => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          sessionId="check-state"
          isCancelledMessage={state === 'cancelled'}
          isPendingApproval={state === 'pending'}
          isStreamingMessage={false}
          toolRequest={{
            type: 'toolRequest',
            id: `check-${state}`,
            toolCall: {
              status: 'success',
              value: { name: 'task_contract', arguments: { operation: 'propose_coverage' } },
            },
          }}
        />
      </IntlProvider>
    );
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByText('Not accepted, view details')).not.toBeInTheDocument();
  });
});

describe('tool audit presentation', () => {
  it('renders the safe audit summary from tool response metadata', async () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'tool-audit',
            toolCall: {
              status: 'success',
              value: { name: 'developer__shell', arguments: {} },
            },
          }}
          toolResponse={{
            type: 'toolResponse',
            id: 'tool-audit',
            toolResult: {
              status: 'success',
              value: { content: [], isError: false },
            },
            metadata: {
              toolAudit: {
                schemaVersion: 1,
                auditId: '0198f083-3f9f-7e4a-bd71-b8ec3cab37be',
                actor: 'codepro_coder',
                effectiveModel: 'openai/gpt-5.6-codex',
                extensionSource: 'platform',
                toolName: 'developer::shell',
                permissionClass: 'workspace_write',
                authorization: 'user_confirmed',
                outcome: 'success',
                taskScoped: true,
                startedAt: '2026-08-04T09:20:30.100Z',
                completedAt: '2026-08-04T09:20:30.142Z',
                durationMs: 42,
              },
            },
          }}
        />
      </IntlProvider>
    );

    expect(
      await screen.findByText('Safety check: Changes limited to this project · Tool call succeeded')
    ).toBeInTheDocument();
  });
});

describe('computer business outcome', () => {
  it('shows the captured unknown receipt without claiming success', async () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={computerUnknown.request as never}
          toolResponse={computerUnknown.response as never}
        />
      </IntlProvider>
    );
    expect(await screen.findByText(/Operation result unconfirmed/)).toBeVisible();
    expect(screen.getByLabelText('Tool status: warning')).toBeVisible();
    expect(screen.queryByLabelText('Tool status: success')).toBeNull();
    expect(screen.queryByText(/Tool call succeeded/)).toBeNull();
  });
});

describe('computer outcome rendering and history', () => {
  it.each([
    ['worked', 'Operation verified', 'success'],
    ['didnt', 'Operation failed', 'error'],
    ['rejected', 'Operation rejected', 'error'],
  ])('renders %s with its own wording', async (outcome, label, indicator) => {
    const response = globalThis.structuredClone(computerUnknown.response);
    const body = JSON.parse(response.toolResult.value.content[0].text);
    body.outcome = outcome;
    body.verification.matched = outcome === 'worked';
    response.toolResult.value.content[0].text = JSON.stringify(body);
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={computerUnknown.request as never}
          toolResponse={response as never}
        />
      </IntlProvider>
    );
    expect(await screen.findByText(new RegExp(label))).toBeVisible();
    expect(screen.getByLabelText(`Tool status: ${indicator}`)).toBeVisible();
  });
  it('preserves unknown on historical remount and keeps the original audit in details', async () => {
    const card = () => (
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={computerUnknown.request as never}
          toolResponse={JSON.parse(JSON.stringify(computerUnknown.response))}
        />
      </IntlProvider>
    );
    const first = render(card());
    expect(await screen.findByText(/Operation result unconfirmed/)).toBeVisible();
    first.unmount();
    render(card());
    expect(await screen.findByText(/Operation result unconfirmed/)).toBeVisible();
    expect(screen.getByLabelText('Tool status: warning')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Technical audit details' }));
    expect(screen.getByText('Tool call outcome')).toBeVisible();
    expect(screen.getByText('Tool call succeeded')).toBeVisible();
  });
  it('keeps an active physical action loading until its response arrives', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={true}
          toolRequest={computerUnknown.request as never}
        />
      </IntlProvider>
    );
    expect(screen.getByLabelText('Tool status: loading')).toBeVisible();
    expect(screen.queryByLabelText('Tool status: error')).toBeNull();
    expect(screen.queryByText(/Operation result unconfirmed/)).toBeNull();
  });
});

describe('malformed computer transport payload', () => {
  it.each([null, 'invalid receipt', []])(
    'shows unconfirmed instead of successful audit for %j',
    async (value) => {
      const response = { ...computerUnknown.response, toolResult: { status: 'success', value } };
      render(
        <IntlProvider locale="en" messages={{}}>
          <ToolCallWithResponse
            isCancelledMessage={false}
            isPendingApproval={false}
            isStreamingMessage={false}
            toolRequest={computerUnknown.request as never}
            toolResponse={response as never}
          />
        </IntlProvider>
      );
      expect(await screen.findByText(/Operation result unconfirmed/)).toBeVisible();
      expect(screen.getByLabelText('Tool status: warning')).toBeVisible();
      expect(screen.queryByText(/Tool call succeeded/)).toBeNull();
      expect(screen.queryByLabelText('Tool status: success')).toBeNull();
    }
  );
  it('preserves a transport error indicator', () => {
    const response = {
      ...computerUnknown.response,
      toolResult: { status: 'error', error: 'transport failed' },
    };
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          isCancelledMessage={false}
          isPendingApproval={false}
          isStreamingMessage={false}
          toolRequest={computerUnknown.request as never}
          toolResponse={response as never}
        />
      </IntlProvider>
    );
    expect(screen.getByLabelText('Tool status: error')).toBeVisible();
    expect(screen.queryByLabelText('Tool status: warning')).toBeNull();
  });
});

describe('inline project memory approval', () => {
  const memoryToolRequest = {
    type: 'toolRequest' as const,
    id: 'memory-approval',
    toolCall: {
      status: 'success',
      value: {
        name: 'project_memory_remember',
        arguments: {
          kind: 'preference',
          subject: 'response.style',
          content: 'Keep answers compact.',
          confidence: 'high',
          reason: 'The user requested this preference.',
        },
      },
    },
  };

  it('shows the host-bound memory payload and preserves its permission actions', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          sessionId="memory-session"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={memoryToolRequest}
          confirmationContent={{
            id: 'memory-approval',
            toolName: 'project_memory_remember',
            arguments: memoryToolRequest.toolCall.value.arguments,
            permissionClass: 'workspace_write',
            extensionSource: 'platform',
            authorizationScope: 'task',
            availableActions: ['allow_once', 'deny_once'],
          }}
        />
      </IntlProvider>
    );

    expect(screen.getByText('Review memory before saving')).toBeInTheDocument();
    expect(screen.getByText('response.style')).toBeInTheDocument();
    expect(screen.getByText('Keep answers compact.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Once' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deny Once' })).toBeInTheDocument();
  });

  it('preserves deny actions but removes allow actions for malformed memory input', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          sessionId="invalid-memory-session"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={memoryToolRequest}
          confirmationContent={{
            id: 'memory-approval',
            toolName: 'project_memory_remember',
            arguments: {
              ...memoryToolRequest.toolCall.value.arguments,
              source: 'user_explicit',
            },
            permissionClass: 'workspace_write',
            extensionSource: 'platform',
            authorizationScope: 'task',
            availableActions: ['allow_once', 'always_allow', 'deny_once', 'always_deny'],
          }}
        />
      </IntlProvider>
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/malformed/i);
    expect(screen.queryByRole('button', { name: 'Allow Once' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Allow for this task/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deny Once' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deny for this task' })).toBeInTheDocument();
  });

  it('does not trust a legacy or external same-name tool as platform memory', () => {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          sessionId="external-memory-session"
          isCancelledMessage={false}
          isPendingApproval
          toolRequest={memoryToolRequest}
          confirmationContent={{
            id: 'memory-approval',
            toolName: 'project_memory_remember',
            arguments: memoryToolRequest.toolCall.value.arguments,
            permissionClass: 'external_write',
            extensionSource: 'external_stdio',
            authorizationScope: 'task',
            availableActions: ['allow_once', 'deny_once'],
          }}
        />
      </IntlProvider>
    );

    expect(screen.queryByText('Review memory before saving')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Allow Once' })).toBeInTheDocument();
  });
});

it('keeps the complete capability range and category label in inline approval cards', () => {
  render(
    <IntlProvider locale="en" messages={{}}>
      <ToolCallWithResponse
        compact
        isCancelledMessage={false}
        isPendingApproval
        sessionId="future-scope-inline"
        toolRequest={{
          type: 'toolRequest',
          id: 'future-scope-inline-call',
          toolCall: {
            status: 'success',
            value: {
              name: 'export_report',
              arguments: {},
            },
          },
        }}
        confirmationContent={{
          id: 'future-scope-inline-call',
          toolName: 'export_report',
          arguments: {},
          authorizationScope: 'session',
          availableActions: ['allow_once', 'always_allow', 'deny_once'],
          businessApproval: {
            version: 2,
            id: 'report-export',
            name: 'Report export',
            description: 'Only the configured report workspace',
            tools: ['export_report', 'inspect_report'],
            details: [{ label: 'Workspace', value: 'isolated fixture' }],
          },
        }}
      />
    </IntlProvider>
  );
  expect(screen.getByTestId('business-approval-scope')).toHaveTextContent(
    'Only the configured report workspace'
  );
  expect(
    screen.getByRole('button', { name: 'Allow Report export for this session' })
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Allow this tool for this session' })
  ).not.toBeInTheDocument();
});

it('applies detailed and concise preferences to real compact command details', async () => {
  let style = 'detailed';
  const mock = vi.spyOn(window.electron, 'getSetting').mockImplementation(async () => style);
  try {
    render(
      <IntlProvider locale="en" messages={{}}>
        <ToolCallWithResponse
          compact
          isCancelledMessage={false}
          isPendingApproval={false}
          toolRequest={{
            type: 'toolRequest',
            id: 'display-preference-command',
            toolCall: {
              status: 'success',
              value: { name: 'developer__shell', arguments: { command: 'npm.cmd test' } },
            },
          }}
        />
      </IntlProvider>
    );
    const toggle = await screen.findByRole('button', { name: /Run command npm.cmd test/ });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'true'));
    expect(screen.getByText('npm.cmd test')).toBeVisible();
    style = 'concise';
    fireEvent(window, new Event('responseStyleChanged'));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'false'));
    fireEvent.click(toggle);
    expect(screen.getByText('npm.cmd test')).toBeVisible();
  } finally {
    mock.mockRestore();
    window.sessionStorage.removeItem('codepro-operation:display-preference-command');
  }
});
