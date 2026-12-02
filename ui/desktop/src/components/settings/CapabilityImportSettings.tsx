import { useState } from 'react';
import { AlertCircle, Check, Sparkles, Wrench } from 'lucide-react';
import { Switch } from '../ui/switch';
import { getAcpControlClient } from '../../acp/acpConnection';
import type { View } from '../../utils/navigationUtils';
import { button, field, primary, t } from './models/mediaServices';
import CapabilityExportSettings from './CapabilityExportSettings';

interface Item {
  id: string;
  kind: 'skill' | 'mcp';
  source: string;
  name: string;
  path: string;
  description?: string;
  detail?: string;
  requiredVariables?: string[];
  status: string;
}
interface Scan {
  token: string;
  items: Item[];
  locations: { source: string; path: string; status: string }[];
}
interface Result {
  id: string;
  status: string;
  detail?: string;
}
async function request<T>(operation: string, input: Record<string, unknown>): Promise<T> {
  const client = await getAcpControlClient();
  return (await client.extMethod('_codebuddy/capabilities/' + operation, input)) as T;
}

export default function CapabilityImportSettings({ onManage }: { onManage: (view: View) => void }) {
  const [codexHome, setCodexHome] = useState('');
  const [claudeHome, setClaudeHome] = useState('');
  const [projectDir, setProjectDir] = useState('');
  const [directories, setDirectories] = useState<string[]>([]);
  const [scan, setScan] = useState<Scan>();
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState('copy');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [showLocations, setShowLocations] = useState(false);
  const [detailTab, setDetailTab] = useState('locations');
  const labels: Record<string, string> = {
    ready: t('Ready', '可导入', '可匯入'),
    registered: t('Registered', '已添加', '已新增'),
    conflict: t('Name conflict', '名称冲突', '名稱衝突'),
    unsupported: t('Needs adaptation', '需要适配', '需要適配'),
    scanned: t('Scanned', '已扫描', '已掃描'),
    'not-found': t('Not found', '未找到', '找不到'),
    duplicate: t('Duplicate path', '重复路径', '重複路徑'),
    limited: t('Scan limit reached', '达到扫描上限', '達到掃描上限'),
    error: t('Cannot read', '读取失败', '讀取失敗'),
    imported: t('Added; enable in management', '已添加，请到管理页启用', '已新增，請到管理頁啟用'),
    skipped: t('Already added', '已添加，跳过', '已新增，略過'),
    failed: t('Import failed', '导入失败', '匯入失敗'),
  };
  async function discover() {
    setBusy(true);
    setError('');
    setSelected([]);
    setResults([]);
    setScan(undefined);
    try {
      setScan(
        await request<Scan>('scan', {
          codexHome: codexHome || undefined,
          claudeHome: claudeHome || undefined,
          projectDir: projectDir || undefined,
          directories,
        })
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!scan || !selected.length) return;
    setBusy(true);
    setError('');
    try {
      const response = await request<{ results: Result[] }>('import', {
        token: scan.token,
        items: selected.map((id) => ({ id, mode })),
      });
      setResults(response.results);
      const added = new Set(response.results.filter((r) => r.status !== 'failed').map((r) => r.id));
      setScan({
        ...scan,
        items: scan.items.map((item) =>
          added.has(item.id) ? { ...item, status: 'registered' } : item
        ),
      });
      setSelected(selected.filter((id) => !added.has(id)));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const visible =
    scan?.items.filter(
      (item) =>
        (kind === 'all' || item.kind === kind) &&
        `${item.name} ${item.source} ${item.path}`.toLowerCase().includes(query.toLowerCase())
    ) ?? [];
  const selectable = (item: Item) =>
    item.status === 'ready' || (item.status === 'conflict' && mode === 'share');
  const items = scan?.items ?? [];
  const eligible = items.filter(selectable);
  const imported = results.filter((r) => r.status === 'imported');
  const failed = results.filter((r) => r.status === 'failed');
  const sourceName = (source: string) =>
    ({
      codex: 'Codex',
      claude: 'Claude Code',
      shared: t('Shared directory', '共享目录', '共用目錄'),
      custom: t('Custom directory', '自定义目录', '自訂目錄'),
    })[source] ?? source;
  const categories = [
    { kind: 'skill', name: t('Skills', '技能', '技能'), Icon: Sparkles },
    { kind: 'mcp', name: t('Tools', '工具', '工具'), Icon: Wrench },
  ] as const;
  const detailCounts = {
    locations: scan?.locations.length ?? 0,
    ready: eligible.length,
    registered: items.filter((i) => i.status === 'registered').length,
    skipped: items.filter((i) => !selectable(i) && i.status !== 'registered').length,
  };
  return (
    <section className="max-w-3xl space-y-5 text-sm">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="overflow-hidden rounded-2xl border border-border-subtle">
          <div className="flex items-center justify-between gap-5 px-5 py-5">
            <div className="space-y-2">
              <h3 className="text-base font-medium">
                {t('Import from other apps', '从其他应用导入', '從其他應用程式匯入')}
              </h3>
              <p className="text-xs leading-relaxed text-text-secondary">
                {t(
                  'Find skills and MCP tools from Codex and Claude Code.',
                  '查找 Codex、Claude Code 的技能与 MCP 工具。',
                  '尋找 Codex、Claude Code 的技能與 MCP 工具。'
                )}
              </p>
            </div>
            <button className={primary + ' shrink-0 rounded-full'} onClick={() => void discover()}>
              {scan
                ? t('Rescan', '重新扫描', '重新掃描')
                : t('Scan this computer', '扫描这台电脑', '掃描這台電腦')}
            </button>
          </div>
          <div className="px-5 py-1">
            {scan && !eligible.length && !results.length && (
              <p className="mb-4 flex items-center gap-2 text-xs text-text-secondary">
                <Check size={15} />
                {t('No new content to import', '没有可导入的新内容', '沒有可匯入的新內容')}
              </p>
            )}
            {scan &&
              categories.map(({ kind: category, name, Icon }) => {
                const found = items.filter((i) => i.kind === category);
                const available = found.filter(selectable);
                if (scan && !available.length) return null;
                const checked =
                  available.length > 0 && available.every((i) => selected.includes(i.id));
                const selectedCount = available.filter((i) => selected.includes(i.id)).length;
                return (
                  <div key={category} className="flex items-center gap-3 py-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-background-secondary text-text-secondary">
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{name}</div>
                      <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                        {scan
                          ? `${found.length} ${category === 'skill' ? t('skills', '个技能', '個技能') : t('MCP servers', '个 MCP 服务器', '個 MCP 伺服器')} · ${[...new Set(found.map((i) => sourceName(i.source)))].join('、') || t('No sources found', '未发现来源', '未發現來源')}`
                          : 'Codex · Claude Code'}
                      </p>
                      {scan && (
                        <p className="mt-1 text-xs text-text-secondary">
                          {t('Selected', '已选择', '已選取')} {selectedCount} / {available.length}{' '}
                          {t('available', '个可导入项', '個可匯入項')}
                        </p>
                      )}
                    </div>
                    <Switch
                      variant="mono"
                      aria-label={
                        category === 'skill'
                          ? t('Select all skills', '选择全部技能', '選取全部技能')
                          : t('Select all tools', '选择全部工具', '選取全部工具')
                      }
                      disabled={!available.length}
                      checked={checked}
                      onCheckedChange={(next) =>
                        setSelected(
                          next
                            ? [...new Set([...selected, ...available.map((i) => i.id)])]
                            : selected.filter((id) => !found.some((i) => i.id === id))
                        )
                      }
                    />
                  </div>
                );
              })}
          </div>
          {!!results.length && (
            <div role="status" className="mx-5 mb-4 rounded-xl bg-background-secondary p-4">
              <div className="flex items-start gap-2">
                {failed.length ? (
                  <AlertCircle size={18} className="mt-0.5 shrink-0" />
                ) : (
                  <Check size={18} className="mt-0.5 shrink-0 text-green-600 dark:text-green-400" />
                )}
                <div>
                  <p className="font-medium">
                    {t('Added', '已添加', '已新增')}{' '}
                    {
                      imported.filter((r) => items.find((i) => i.id === r.id)?.kind === 'skill')
                        .length
                    }{' '}
                    {t('skills and', '个技能和', '個技能和')}{' '}
                    {
                      imported.filter((r) => items.find((i) => i.id === r.id)?.kind === 'mcp')
                        .length
                    }{' '}
                    {t('tools', '个工具', '個工具')}
                  </p>
                  <p className="mt-1 text-xs text-text-secondary">
                    {t(
                      'Enable imported items in skill or MCP management.',
                      '导入内容保持关闭，请到技能或 MCP 管理页启用。',
                      '匯入內容保持關閉，請到技能或 MCP 管理頁啟用。'
                    )}
                  </p>
                  {!!failed.length && (
                    <p className="mt-2 font-medium">
                      {failed.length}{' '}
                      {t(
                        'failed; selections kept for retry',
                        '项导入失败，已保留选择，可重试',
                        '項匯入失敗，已保留選取，可重試'
                      )}
                    </p>
                  )}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs">
                      {t('View import results', '查看导入结果', '查看匯入結果')}
                    </summary>
                    <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto break-words text-xs">
                      {results.map((result) => (
                        <li key={result.id}>
                          {items.find((i) => i.id === result.id)?.name}:{' '}
                          {labels[result.status] ?? result.status}
                          {result.detail ? ` — ${result.detail}` : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              </div>
            </div>
          )}
          {scan && items.some((i) => i.status === 'ready' || i.status === 'conflict') && (
            <details className="mx-5 mb-4">
              <summary className="cursor-pointer text-xs text-text-secondary">
                {t(
                  'Choose items and import mode',
                  '选择具体内容与导入方式',
                  '選取個別內容與匯入方式'
                )}
              </summary>
              <div className="mt-4 space-y-3">
                <label>
                  {t('Skill import mode', '技能导入方式', '技能匯入方式')}
                  <select
                    className={field}
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value);
                      setSelected([]);
                    }}
                  >
                    <option value="copy">
                      {t(
                        'Copy — managed independently',
                        '复制导入，由 CodeBuddy 独立管理',
                        '複製匯入，由 CodeBuddy 獨立管理'
                      )}
                    </option>
                    <option value="share">
                      {t(
                        'Share original directory — source changes apply',
                        '共享原目录，源文件更新会生效',
                        '共用原目錄，來源更新會生效'
                      )}
                    </option>
                  </select>
                </label>
                <p className="text-text-secondary">
                  {t(
                    'MCP is copied as a disabled connection. Review commands, addresses and credentials in MCP management before enabling. Login sessions and built-in tools are not imported.',
                    'MCP 复制为关闭的连接；启用前到工具管理检查命令、地址和凭据。不会导入登录状态或应用内置工具。',
                    'MCP 複製為停用連線；啟用前到工具管理檢查命令、位址與憑證。不匯入登入狀態或應用程式內建工具。'
                  )}
                </p>
                <div className="flex gap-2">
                  <input
                    className={field}
                    aria-label={t('Search imports', '搜索导入项', '搜尋匯入項')}
                    placeholder={t('Search name or source', '搜索名称或来源', '搜尋名稱或來源')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <select
                    className={field}
                    aria-label={t('Import category', '导入类别', '匯入類別')}
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    <option value="all">{t('All', '全部', '全部')}</option>
                    <option value="skill">{t('Skills', '技能', '技能')}</option>
                    <option value="mcp">MCP</option>
                  </select>
                </div>
                <button
                  className={button}
                  onClick={() =>
                    setSelected([
                      ...new Set([...selected, ...visible.filter(selectable).map((i) => i.id)]),
                    ])
                  }
                >
                  {t('Select available results', '选择当前可导入项', '選取目前可匯入項')}
                </button>
                <div className="max-h-96 overflow-y-auto divide-y divide-border-subtle rounded-lg border border-border-subtle">
                  {!visible.length && (
                    <p className="p-3">
                      {t('No matching items', '没有匹配的内容', '沒有符合的內容')}
                    </p>
                  )}
                  {visible.map((item) => (
                    <label key={item.id} className="flex items-start gap-3 p-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        disabled={!selectable(item)}
                        checked={selected.includes(item.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id)
                          )
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <strong>{item.name}</strong> · {item.source} ·{' '}
                        {item.kind === 'skill' ? t('Skill', '技能', '技能') : 'MCP'}
                        <span className="block text-text-secondary">
                          {labels[item.status] ?? item.status}
                        </span>
                        <span className="block break-all text-xs">{item.path}</span>
                        {item.detail && (
                          <span className="block text-xs text-text-secondary">{item.detail}</span>
                        )}
                        {!!item.requiredVariables?.length && (
                          <span className="block text-xs">
                            {t('Configure variables', '需配置变量', '需設定變數')}:{' '}
                            {item.requiredVariables.join(', ')}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 pt-2">
            <div className="flex flex-wrap gap-3 text-xs text-text-secondary">
              <button className="hover:underline" onClick={() => onManage('skills')}>
                {t('Manage skills', '管理技能', '管理技能')}
              </button>
              <button className="hover:underline" onClick={() => onManage('extensions')}>
                {t('Manage MCP tools', '管理 MCP 工具', '管理 MCP 工具')}
              </button>
            </div>
            {scan && eligible.length > 0 && (
              <button
                className={primary + ' rounded-full'}
                disabled={!selected.length}
                onClick={() => void apply()}
              >
                {t('Import selected', '导入所选内容', '匯入所選內容')} ({selected.length})
              </button>
            )}
          </div>
        </div>
        <details className="px-1 text-xs text-text-secondary">
          <summary className="cursor-pointer py-1">
            {t('Scan locations and details', '扫描位置与详情', '掃描位置與詳情')}
          </summary>
          <div className="mt-4 space-y-4">
            <details
              open={showLocations}
              onToggle={(e) => setShowLocations(e.currentTarget.open)}
              className="rounded-xl bg-background-secondary p-4"
            >
              <summary className="cursor-pointer text-text-secondary">
                {t('Scan locations', '扫描位置', '掃描位置')}
              </summary>
              <div className="mt-3 grid gap-3">
                <label>
                  Codex Home
                  <input
                    className={field}
                    value={codexHome}
                    placeholder={t('Auto-detect', '自动发现', '自動探索')}
                    onChange={(e) => setCodexHome(e.target.value)}
                  />
                </label>
                <label>
                  Claude Code Home
                  <input
                    className={field}
                    value={claudeHome}
                    placeholder={t('Auto-detect', '自动发现', '自動探索')}
                    onChange={(e) => setClaudeHome(e.target.value)}
                  />
                </label>
                <label>
                  {t('Project directory (optional)', '项目目录（可选）', '專案目錄（選填）')}
                  <input
                    className={field}
                    value={projectDir}
                    onChange={(e) => setProjectDir(e.target.value)}
                  />
                </label>
                <label>
                  {t(
                    'Additional skill directories, one per line',
                    '额外技能目录，每行一个',
                    '額外技能目錄，每行一個'
                  )}
                  <textarea
                    className={field}
                    value={directories.join('\n')}
                    onChange={(e) => setDirectories(e.target.value.split('\n').filter(Boolean))}
                  />
                </label>
              </div>
            </details>
            {scan ? (
              <>
                <div
                  role="tablist"
                  aria-label={t('Scan results', '扫描结果', '掃描結果')}
                  className="flex flex-wrap gap-1"
                >
                  {(['locations', 'ready', 'registered', 'skipped'] as const).map((tab) => (
                    <button
                      role="tab"
                      key={tab}
                      aria-selected={detailTab === tab}
                      className={`rounded-lg px-3 py-2 text-xs ${detailTab === tab ? 'bg-background-secondary text-text-primary' : 'text-text-secondary hover:bg-background-secondary'}`}
                      onClick={() => setDetailTab(tab)}
                    >
                      {
                        {
                          locations: t('Locations', '扫描位置', '掃描位置'),
                          ready: t('Available', '可导入', '可匯入'),
                          registered: t('Added', '已添加', '已新增'),
                          skipped: t('Unavailable', '不可导入', '不可匯入'),
                        }[tab]
                      }{' '}
                      · {detailCounts[tab]}
                    </button>
                  ))}
                </div>
                <div
                  role="tabpanel"
                  aria-label={t('Scan details', '扫描详情', '掃描詳情')}
                  className="max-h-64 overflow-y-auto divide-y divide-border-subtle rounded-xl border border-border-subtle"
                >
                  {detailTab === 'locations' ? (
                    scan.locations.map((location, index) => (
                      <div key={index} className="flex items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="break-all">{location.path}</p>
                          <p className="mt-1 text-xs text-text-secondary">
                            {sourceName(location.source)}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-text-secondary">
                          {labels[location.status] ?? location.status}
                        </span>
                      </div>
                    ))
                  ) : (
                    <>
                      {items
                        .filter((i) =>
                          detailTab === 'ready'
                            ? selectable(i)
                            : detailTab === 'registered'
                              ? i.status === 'registered'
                              : !selectable(i) && i.status !== 'registered'
                        )
                        .map((item) => (
                          <div key={item.id} className="px-4 py-3">
                            <div className="flex items-start justify-between gap-3">
                              <span className="min-w-0 break-words font-medium">{item.name}</span>
                              <span className="shrink-0 text-xs text-text-secondary">
                                {labels[item.status] ?? item.status}
                              </span>
                            </div>
                            <p className="mt-1 break-all text-xs text-text-secondary">
                              {sourceName(item.source)} · {item.path}
                            </p>
                            {item.detail && (
                              <p className="mt-1 break-words text-xs text-text-secondary">
                                {item.detail}
                              </p>
                            )}
                          </div>
                        ))}
                      {!detailCounts[detailTab as keyof typeof detailCounts] && (
                        <p className="p-4 text-text-secondary">
                          {t('No items in this category', '此分类暂无内容', '此分類尚無內容')}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="py-3 text-text-secondary">
                {t(
                  'Scan to see available items and source locations.',
                  '扫描后会显示可导入内容和来源位置。',
                  '掃描後會顯示可匯入內容與來源位置。'
                )}
              </p>
            )}
          </div>
        </details>
      </fieldset>
      <CapabilityExportSettings />
      {busy && <p role="status">{t('Processing…', '处理中…', '處理中…')}</p>}
      {error && (
        <p role="alert" className="break-words">
          {error}
        </p>
      )}
    </section>
  );
}
