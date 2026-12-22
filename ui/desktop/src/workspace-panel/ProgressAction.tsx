import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { useRef, useLayoutEffect } from 'react';
import { useIntl } from '../i18n';
import { selectNativeText } from '../utils/nativeLocalization';
import { toolFilePath } from '../components/toolActionPresentation';
import { openConversationChange } from './conversationChangePanel';
import { fileChangeReceipt } from '../components/codepro/CodeProFileChange';
import { elapsed, type Action } from './progressTimeline';

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
function website(raw: unknown) {
  if (typeof raw !== 'string') return;
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return url.hostname;
    return url.hostname + (url.pathname === '/' ? '' : url.pathname);
  } catch {
    return;
  }
}

export function ProgressAction({
  action,
  now,
  open,
  onInspect,
  sessionId,
}: {
  action: Action;
  now: number;
  open: boolean;
  onInspect: () => void;
  sessionId?: string;
}) {
  const { locale } = useIntl();
  const t = (en: string, zh: string, tw: string) => selectNativeText(locale, en, zh, tw);
  const previous = useRef(open);
  const row = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (open && !previous.current) row.current?.scrollIntoView?.({ block: 'nearest' });
    previous.current = open;
  }, [open]);
  const { name, args, page, state, response, request } = action;
  const browser = name === 'browser_control';
  const path = toolFilePath(name, args);
  const url = browser ? website(page?.url ?? args.url) : undefined;
  const target = text(page?.element);
  const title = text(page?.title);
  const key = browser && args.operation === 'key' ? text(args.key) : '';
  const command = ['shell', 'pwsh', 'bash'].includes(name);
  const purpose = command && args.description !== args.command ? text(args.description) : '';
  const summary = target || key || title || url || purpose || action.label;
  const status =
    state === 'done'
      ? t('Succeeded', '成功', '成功')
      : state === 'running'
        ? t('In progress', '进行中', '進行中')
        : state === 'failed'
          ? t('Unsuccessful', '未成功', '未成功')
          : t('No result', '暂无结果', '暫無結果');
  const result = response?.toolResult;
  const value = result?.status === 'success' && record(result.value) ? result.value : undefined;
  const data = value?.structuredContent;
  const exit = command && record(data) ? (data.exitCode ?? data.exit_code) : undefined;
  const output =
    command && record(data) && record(data.stdout) && typeof data.stdout.text === 'string'
      ? data.stdout.text.trim().slice(0, 1200)
      : '';
  const image =
    open && browser && args.operation === 'screenshot' && Array.isArray(value?.content)
      ? value.content.find(
          (part) =>
            record(part) &&
            part.type === 'image' &&
            typeof part.data === 'string' &&
            ['image/png', 'image/jpeg', 'image/webp'].includes(String(part.mimeType)) &&
            (part.annotations === undefined ||
              (record(part.annotations) &&
                (part.annotations.audience === undefined ||
                  (Array.isArray(part.annotations.audience) &&
                    part.annotations.audience.includes('user')))))
        )
      : undefined;
  const isChange = name === 'edit' || name === 'write';
  const canNavigate =
    sessionId &&
    state === 'done' &&
    path &&
    (isChange || name === 'read' || name === 'read_document');
  const navigate = canNavigate && !open;
  const jump = () => {
    if (!sessionId || !path) return;
    const change = isChange ? fileChangeReceipt(response, request) : undefined;
    openConversationChange({ sessionId, toolCallId: action.id, filePath: change?.path ?? path });
  };
  const clock = (time: number) =>
    new Date(time * 1000).toLocaleTimeString(locale, { hour12: false });
  const button = (
    <button
      className="wp-action"
      aria-expanded={navigate ? undefined : open}
      title={
        navigate
          ? isChange
            ? t('View changes', '查看变更', '查看變更')
            : t('Open file', '打开文件', '開啟檔案')
          : undefined
      }
      onClick={navigate ? jump : onInspect}
    >
      <i data-state={state} />
      <span>
        <span className="wp-summary">{summary}</span>
        <small data-state={state}>{status}</small>
      </span>
      <time>
        {action.end !== undefined || state === 'running'
          ? elapsed((action.end ?? now) - action.start)
          : '—'}
      </time>
      {navigate ? <ArrowUpRight size={14} /> : <ChevronRight size={13} />}
    </button>
  );
  return (
    <li ref={row}>
      {button}
      {!navigate && open && (
        <div className="wp-info">
          <div className="wp-clock">
            {clock(action.start)}
            {action.end !== undefined ? ' – ' + clock(action.end) : ''}
          </div>
          {title && summary !== title && <p>{title}</p>}
          {url && (
            <p className="wp-address" title={url}>
              {url}
            </p>
          )}
          {path && <p>{path.split(/[\\/]/).filter(Boolean).slice(-2).join('/')}</p>}
          {canNavigate && (
            <button
              type="button"
              onClick={jump}
              className="inline-flex items-center gap-1 underline"
            >
              {isChange
                ? t('View changes', '查看变更', '查看變更')
                : t('Open file', '打开文件', '開啟檔案')}
              <ArrowUpRight size={14} />
            </button>
          )}
          {typeof exit === 'number' && (
            <p>
              <b>{t('Exit code', '退出码', '結束碼')}</b>
              {exit}
            </p>
          )}
          {output && state === 'done' && !/^[{[]/.test(output) && <pre>{output}</pre>}
          {image && (
            <img alt={action.label} src={'data:' + image.mimeType + ';base64,' + image.data} />
          )}
        </div>
      )}
    </li>
  );
}
