import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Bug,
  ChevronDown,
  FileCheck,
  FlaskConical,
  MessagesSquare,
  Network,
  Package,
  Palette,
  PawPrint,
  PlugZap,
  Search,
  Users,
  PanelsTopLeft,
} from 'lucide-react';
import { getAcpControlClient } from '../../acp/acpConnection';
import '../ui/disclosure.css';
import { buttonVariants } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { field, t } from './models/mediaServices';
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
function importDetail(detail?: string) {
  const messages: Record<string, string> = {
    'Mac Keychain access unavailable': t(
      'Could not save the connection securely. Open CodeBuddy from your signed-in Mac desktop and retry when Keychain is available.',
      '无法安全保存连接。请从已登录的 Mac 桌面打开 CodeBuddy，待钥匙串可用后重试。',
      '無法安全儲存連線。請從已登入的 Mac 桌面開啟 CodeBuddy，待鑰匙圈可用後重試。'
    ),
    'Import failed; check source and destination access': t(
      'Check read and write permissions for the source and destination.',
      '请检查来源和目标位置的读写权限。',
      '請檢查來源和目的位置的讀寫權限。'
    ),
    'Disabled at source': t('Disabled in the source configuration.', '来源配置已停用。', '來源設定已停用。'),
    'MCP working directory missing': t('Working directory not found. Check the source configuration.', '找不到工作目录，请检查来源配置。', '找不到工作目錄，請檢查來源設定。'),
    'MCP executable missing or not executable': t('The configured program is missing or cannot run. Check the executable path.', '指定的程序不存在或无法执行，请核对启动路径。', '指定的程式不存在或無法執行，請核對啟動路徑。'),
    'Codex plugin skills require their host': t('Codex plugin instructions. A standalone tool connection is required to use them outside Codex.', '这是 Codex 插件的技能说明。单独复制说明无法连接插件工具。', '這是 Codex 外掛的技能說明。單獨複製說明無法連線外掛工具。'),
    'Codex plugin requires host integration': t('This plugin uses settings or permissions specific to Codex. Use a standalone MCP configuration.', '此插件依赖 Codex 专用设置或权限，请使用可独立运行的 MCP 配置。', '此外掛依賴 Codex 專用設定或權限，請使用可獨立執行的 MCP 設定。'),
  };
  return detail?.split('; ').map(part => Object.prototype.hasOwnProperty.call(messages, part) ? messages[part] : part).join(' ');
}

const skillIcons = new Map([
  ['architecture-designer', Network],
  ['code-review-and-quality', FileCheck],
  ['diagnosing-bugs', Bug],
  ['frontend-design', Palette],
  ['grill-me', MessagesSquare],
  ['grilling', MessagesSquare],
  ['hatch-pet', PawPrint],
  ['jtbd-usability-testing', Users],
  ['source-driven-development', BookOpen],
  ['test-driven-development', FlaskConical],
  ['web-design-guidelines', PanelsTopLeft],
]);

function ImportItemIcon({ item }: { item: Item }) {
  const Icon = item.kind === 'mcp' ? PlugZap : (skillIcons.get(item.name) ?? Package);
  const tone =
    item.kind === 'mcp'
      ? 'bg-[#f4eff8] text-[#8d6ba9] dark:bg-[#362b43] dark:text-[#c7aadf]'
      : 'bg-[#edf6f2] text-[#428276] dark:bg-[#213b34] dark:text-[#95cabb]';
  return (
    <span
      aria-hidden
      className={`flex size-9 shrink-0 items-center justify-center rounded-[11px] ${tone}`}
    >
      <Icon className="size-4" />
    </span>
  );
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

export default function CapabilityImportSettings({ footer }: { footer?: HTMLDivElement | null }) {
  const [codexHome, setCodexHome] = useState('');
  const [claudeHome, setClaudeHome] = useState('');
  const [projectDir, setProjectDir] = useState('');
  const [directories, setDirectories] = useState<string[]>([]);
  const [scan, setScan] = useState<Scan>();
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState('copy');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [pending, setPending] = useState<'scan' | 'import' | null>(null);
  const busy = pending !== null;
  const [error, setError] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [receiptId, setReceiptId] = useState(0);
  const reduceMotion = useReducedMotion();
  const [showLocations, setShowLocations] = useState(false);
  const [detailTab, setDetailTab] = useState('locations');
  const actionButton = buttonVariants({ variant: 'outline', size: 'sm' });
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
    imported: t('Imported', '已导入', '已匯入'),
    skipped: t('Already added', '已添加，跳过', '已新增，略過'),
    failed: t('Import failed', '导入失败', '匯入失敗'),
  };
  async function discover() {
    setPending('scan');
    setError('');
    let nextScan: Scan | undefined;
    try {
      nextScan = await request<Scan>('scan', {
        codexHome: codexHome || undefined,
        claudeHome: claudeHome || undefined,
        projectDir: projectDir || undefined,
        directories,
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setScan(nextScan);
      setSelected([]);
      setResults([]);
      setKind('all');
      setQuery('');
      setDetailTab('locations');
      setPending(null);
    }
  }
  async function apply() {
    if (!scan || !selected.length) return;
    setPending('import');
    setError('');
    try {
      const response = await request<{ results: Result[] }>('import', {
        token: scan.token,
        items: selected.map((id) => ({ id, mode })),
      });
      setReceiptId((id) => id + 1);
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
      setPending(null);
    }
  }
  const items = scan?.items ?? [];
  const candidates = items.filter((item) => item.status === 'ready' || item.status === 'conflict');
  const matches = (item: Item) =>
    (kind === 'all' || item.kind === kind) &&
    `${item.name} ${item.source} ${item.path}`.toLowerCase().includes(query.trim().toLowerCase());
  const visible = candidates.filter(matches);
  const incompatible = items.filter(item => item.status === 'unsupported' && matches(item));
  const selectable = (item: Item) =>
    item.status === 'ready' || (item.status === 'conflict' && mode === 'share');
  const selectedItems = candidates.filter((item) => selected.includes(item.id));
  const selectedSkills = selectedItems.some((item) => item.kind === 'skill');
  const selectedMcp = selectedItems.some((item) => item.kind === 'mcp');
  const hasConflicts = visible.some((item) => item.status === 'conflict');
  const copyLabel = t('Copy', '复制导入', '複製匯入');
  const shareLabel = t('Share directory', '共享原目录', '共用原目錄');
  const availableIds = visible.filter(selectable).map((item) => item.id);
  const allVisibleSelected =
    availableIds.length > 0 && availableIds.every((id) => selected.includes(id));

  const imported = results.filter((r) => r.status === 'imported');
  const failed = results.filter((r) => r.status === 'failed');
  const skipped = results.filter((r) => r.status === 'skipped');
  const importedKinds = imported.map((result) => items.find((item) => item.id === result.id)?.kind);
  const skills = importedKinds.filter((kind) => kind === 'skill').length;
  const services = importedKinds.filter((kind) => kind === 'mcp').length;
  const counts = [
    skills &&
      t(`${skills} skill${skills === 1 ? '' : 's'}`, `${skills} 个技能`, `${skills} 個技能`),
    services &&
      t(
        `${services} MCP service${services === 1 ? '' : 's'}`,
        `${services} 个 MCP 服务`,
        `${services} 個 MCP 服務`
      ),
  ]
    .filter(Boolean)
    .join(t(' and ', '、', '、'));
  const resultLabels = [
    failed.length && t(`${failed.length} failed`, `失败 ${failed.length}`, `失敗 ${failed.length}`),
    imported.length &&
      (skills + services === imported.length
        ? t(`Imported ${counts}`, `已导入 ${counts}`, `已匯入 ${counts}`)
        : t(
            `${imported.length} imported`,
            `已导入 ${imported.length} 项`,
            `已匯入 ${imported.length} 項`
          )),
    skipped.length &&
      t(`${skipped.length} skipped`, `已跳过 ${skipped.length}`, `已略過 ${skipped.length}`),
  ]
    .filter(Boolean)
    .join(' · ');
  const sourceName = (source: string) =>
    ({
      codex: 'Codex',
      claude: 'Claude Code',
      shared: t('Shared directory', '共享目录', '共用目錄'),
      custom: t('Custom directory', '自定义目录', '自訂目錄'),
    })[source] ?? source;

  const detailCounts = {
    locations: scan?.locations.length ?? 0,

    registered: items.filter((i) => i.status === 'registered').length,
    skipped: items.filter((i) => !selectable(i) && i.status !== 'registered').length,
  };
  const importActions = selected.length > 0 && (
    <div className="border-t border-border-subtle bg-background-primary">
      <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-3 text-sm sm:px-7">
        <span className="min-w-0 text-xs leading-5 text-text-secondary">
          {selectedSkills && (mode === 'copy' ? copyLabel : shareLabel)}
          {selectedSkills && <span aria-hidden> · </span>}
          {t('Enable in Toolbox after import.', '导入后需在工具箱启用', '匯入後需在工具箱啟用')}
        </span>
        <button
          type="button"
          disabled={busy}
          className={buttonVariants({ size: 'sm' })}
          onClick={() => void apply()}
        >
          {pending === 'import'
            ? t('Importing…', '导入中…', '匯入中…')
            : t('Import selected', '导入所选', '匯入所選')}{' '}
          ({selected.length})
        </button>
      </div>
    </div>
  );
  return (
    <section className="space-y-4 text-sm">
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div className="space-y-2">
              <h3 className="text-base font-medium">
                {t('Import from other apps', '从其他应用导入', '從其他應用程式匯入')}
              </h3>
              {!scan && (
                <p className="text-xs text-text-secondary">
                  {t(
                    'Scan for skills and MCP connections.',
                    '查找本机已有的技能和 MCP 连接。',
                    '尋找本機已有的技能和 MCP 連線。'
                  )}
                </p>
              )}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                aria-expanded={showLocations}
                onClick={() => setShowLocations(!showLocations)}
              >
                {t('Add directory', '添加目录', '新增目錄')}
              </button>
              <button
                className={actionButton}
                onClick={() => void discover()}
                aria-busy={pending === 'scan'}
              >
                <span className="grid">
                  <span
                    aria-hidden={pending === 'scan'}
                    className={pending === 'scan' ? 'invisible col-start-1 row-start-1' : ''}
                  >
                    {scan
                      ? t('Rescan', '重新扫描', '重新掃描')
                      : t('Scan this computer', '扫描这台电脑', '掃描這台電腦')}
                  </span>
                  {pending === 'scan' && (
                    <span className="col-start-1 row-start-1">
                      {t('Scanning…', '扫描中…', '掃描中…')}
                    </span>
                  )}
                </span>
              </button>
            </div>
          </div>
          {error && (
            <p role="alert" className="break-words">
              {error}
            </p>
          )}
          <details
            open={showLocations}
            hidden={!showLocations}
            onToggle={(e) => setShowLocations(e.currentTarget.open)}
            className="codepro-disclosure rounded-xl bg-background-secondary p-4"
          >
            <summary className="cursor-pointer text-text-secondary">
              {t('Scan locations', '扫描位置', '掃描位置')}
              <ChevronDown aria-hidden className="size-4 shrink-0" />
            </summary>
            <div className="mt-3 grid gap-3">
              <label>
                {t('Codex Home', 'Codex 配置目录', 'Codex 設定目錄')}
                <input
                  className={field}
                  value={codexHome}
                  placeholder={t('Auto-detect', '自动发现', '自動探索')}
                  onChange={(e) => setCodexHome(e.target.value)}
                />
              </label>
              <label>
                {t('Claude Code Home', 'Claude Code 配置目录', 'Claude Code 設定目錄')}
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
          {scan && !candidates.length && !results.length && (
            <p className="py-3 text-text-secondary">
              {t('No new content to import', '没有可导入的新内容', '沒有可匯入的新內容')}
            </p>
          )}
          {!!results.length && (
            <details key={receiptId} open={failed.length > 0} className="codepro-disclosure">
              <summary className="cursor-pointer select-none py-3 font-semibold">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>{t('Import results', '导入结果', '匯入結果')}</span>
                  <span role="status" className="text-xs font-normal text-text-secondary">
                    {resultLabels}
                    {imported.length > 0 &&
                      t(' · Enable in Toolbox', ' · 可在工具箱启用', ' · 可在工具箱啟用')}
                  </span>
                </span>
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              </summary>
              <div className="space-y-2 pb-3">
                {services > 0 && (
                  <p className="text-xs text-text-secondary">
                    {t('Configuration saved. Test the connection in Toolbox before enabling.', '已保存配置，尚未验证连接。请先在工具箱测试，再启用。', '已儲存設定，尚未驗證連線。請先在工具箱測試，再啟用。')}
                  </p>
                )}
                <ul className="max-h-60 overflow-y-auto pr-2">
                  {[...failed, ...skipped, ...imported].map((result) => {
                    const item = items.find((item) => item.id === result.id);
                    return (
                      <li key={result.id} className="flex items-center gap-3 px-2 py-2">
                        {item && <ImportItemIcon item={item} />}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 break-all font-medium" title={item?.path}>
                              {item?.name ?? result.id}
                            </span>
                            {result.status !== 'imported' && (
                              <span
                                className={
                                  result.status === 'failed'
                                    ? 'shrink-0 text-xs text-red-600 dark:text-red-400'
                                    : 'shrink-0 text-xs text-text-secondary'
                                }
                              >
                                {labels[result.status]}
                              </span>
                            )}
                          </div>
                          {result.detail && (
                            <p className="mt-1 break-words text-xs text-text-secondary">
                              {importDetail(result.detail)}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>
          )}
          {scan && (candidates.length > 0 || items.some(item => item.status === 'unsupported')) && (
            <details open className="codepro-disclosure">
              <summary className="cursor-pointer py-3 font-medium">
                <span className="flex items-baseline gap-2">
                  <span className="font-semibold">
                    {t('Available to import', '可导入内容', '可匯入內容')}
                  </span>
                  <span className="text-xs font-normal tabular-nums text-text-secondary">
                    {visible.length}
                  </span>
                </span>
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              </summary>
              <div className="space-y-3 pb-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="relative flex min-w-0 flex-[1_1_14rem] items-center">
                    <Search
                      size={16}
                      aria-hidden
                      className="pointer-events-none absolute left-3 text-text-secondary"
                    />
                    <input
                      type="search"
                      className="cbd-field h-9 w-full min-w-0 pl-9"
                      aria-label={t('Search imports', '搜索导入项', '搜尋匯入項')}
                      placeholder={t('Search name or source', '搜索名称或来源', '搜尋名稱或來源')}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <div
                    role="group"
                    aria-label={t('Import category', '导入类别', '匯入類別')}
                    className="flex items-center rounded-lg bg-background-secondary p-1"
                  >
                    {['all', 'skill', 'mcp'].map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        aria-pressed={kind === filter}
                        className="min-h-7 cursor-pointer rounded-md px-3 text-xs text-text-secondary hover:text-text-primary aria-pressed:bg-background-primary aria-pressed:text-text-primary aria-pressed:shadow-sm"
                        onClick={() => setKind(filter)}
                      >
                        {filter === 'all'
                          ? t('All', '全部', '全部')
                          : filter === 'skill'
                            ? t('Skills', '技能', '技能')
                            : 'MCP'}
                      </button>
                    ))}
                  </div>
                  {availableIds.length > 0 && (
                    <button
                      type="button"
                      className="ml-auto cursor-pointer rounded-md px-2 py-2 text-xs font-medium text-choice-text hover:bg-background-secondary"
                      onClick={() =>
                        setSelected(
                          allVisibleSelected
                            ? selected.filter((id) => !availableIds.includes(id))
                            : [...new Set([...selected, ...availableIds])]
                        )
                      }
                    >
                      {allVisibleSelected
                        ? t('Deselect results', '取消当前全选', '取消目前全選')
                        : t('Select available results', '全选可导入项', '全選可匯入項')}
                    </button>
                  )}
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {!visible.length && !(query.trim() && incompatible.length) && (
                    <p className="py-4 text-center text-sm text-text-secondary">
                      {query
                        ? t('No matches', '没有匹配的内容', '沒有符合的內容')
                        : kind === 'mcp'
                          ? t(
                              'No MCP connections to import',
                              '没有可导入的 MCP 连接',
                              '沒有可匯入的 MCP 連線'
                            )
                          : t('No skills to import', '没有可导入的技能', '沒有可匯入的技能')}
                    </p>
                  )}
                  {visible.map((item) => (
                    <label
                      key={item.id}
                      title={item.path}
                      className={
                        selectable(item)
                          ? 'flex cursor-pointer items-center gap-3 px-2 py-3 hover:text-choice-text'
                          : 'flex items-center gap-3 px-2 py-3 text-text-secondary'
                      }
                    >
                      <ImportItemIcon item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="break-all font-semibold">{item.name}</span>
                          {item.status !== 'ready' && (
                            <span className="ml-auto text-xs">
                              {labels[item.status] ?? item.status}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-text-secondary">
                          {item.kind === 'skill' ? t('Skill', '技能', '技能') : 'MCP'} ·{' '}
                          {sourceName(item.source)}
                        </span>
                        {item.status === 'conflict' && (
                          <span className="block text-xs text-text-secondary">
                            {t(
                              'Copying will not overwrite existing files. Sharing keeps source priority.',
                              '复制不会覆盖同名文件，共享时保留原来源优先级。',
                              '複製不會覆蓋同名檔案，共用時保留原來源優先順序。'
                            )}
                          </span>
                        )}
                        {item.detail === 'Disabled at source' && (
                          <span className="block text-xs text-text-secondary">{importDetail(item.detail)}</span>
                        )}
                        {!!item.requiredVariables?.length && (
                          <span className="block text-xs">
                            {t('Configure variables', '需配置变量', '需設定變數')}:{' '}
                            {item.requiredVariables.join(', ')}
                          </span>
                        )}
                      </span>
                      <input
                        type="checkbox"
                        className="mr-1 size-4 shrink-0 cursor-pointer accent-action disabled:cursor-default"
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
                    </label>
                  ))}
                </div>
                {incompatible.length > 0 && (
                  <details className="codepro-disclosure border-t border-border-subtle" open={Boolean(query.trim())}>
                    <summary className="flex cursor-pointer items-center justify-between gap-2 py-3 text-sm">
                      <span>{t('Needs adaptation', '需要适配', '需要適配')} · {incompatible.length}</span>
                      <ChevronDown aria-hidden className="size-4 shrink-0" />
                    </summary>
                    <ul className="max-h-60 overflow-auto pb-2">
                      {incompatible.map(item => (
                        <li key={item.id} className="break-words py-2 text-sm">
                          <span className="break-all font-medium">{item.name}</span>
                          <span className="ml-2 text-xs text-text-secondary">
                            {sourceName(item.source)} · {item.kind === 'mcp' ? 'MCP' : t('Skill', '技能', '技能')}
                          </span>
                          <p className="mt-1 text-xs leading-5 text-text-secondary">{importDetail(item.detail)}</p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {(selectedSkills || hasConflicts) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                    <div className="min-w-0 flex-[1_1_14rem]">
                      <p>{t('Skill import mode', '技能导入方式', '技能匯入方式')}</p>
                      <p className="mt-1 text-xs leading-5 text-text-secondary">
                        {mode === 'copy'
                          ? t(
                              'CodeBuddy manages a separate copy.',
                              '由 CodeBuddy 独立管理，不影响原文件。',
                              '由 CodeBuddy 獨立管理，不影響原始檔。'
                            )
                          : t(
                              'Changes to the original files apply here.',
                              '原目录中的修改会同步生效。',
                              '原目錄中的修改會同步生效。'
                            )}
                      </p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        disabled={busy}
                        aria-label={t('Skill import mode', '技能导入方式', '技能匯入方式')}
                        className="cbd-field settings-picker ml-auto flex items-center justify-between gap-3"
                      >
                        {mode === 'copy' ? copyLabel : shareLabel}
                        <ChevronDown className="size-4" aria-hidden />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="settings-picker-menu">
                        <DropdownMenuRadioGroup
                          value={mode}
                          onValueChange={(value) => {
                            if (value === mode) return;
                            setMode(value);
                            if (value === 'copy') {
                              const allowed = new Set(
                                items
                                  .filter((item) => item.status === 'ready')
                                  .map((item) => item.id)
                              );
                              setSelected((current) => current.filter((id) => allowed.has(id)));
                            }
                          }}
                        >
                          <DropdownMenuRadioItem value="copy">{copyLabel}</DropdownMenuRadioItem>
                          <DropdownMenuRadioItem value="share">{shareLabel}</DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
                {selectedMcp && (
                  <p className="text-xs leading-5 text-text-secondary">
                    {t(
                      'MCP connections start disabled. Check commands, addresses and credentials in Toolbox before enabling. Login sessions and built-in tools are excluded.',
                      'MCP 连接导入后默认关闭。启用前请到工具箱核对命令、地址和凭据。不会导入登录状态或内置工具。',
                      'MCP 連線匯入後預設停用。啟用前請到工具箱核對指令、位址和憑證。不會匯入登入狀態或內建工具。'
                    )}
                  </p>
                )}
              </div>
            </details>
          )}
          {scan && (
            <motion.details
              layout={reduceMotion ? false : 'position'}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="codepro-disclosure"
            >
              <summary className="cursor-pointer py-3 text-sm text-text-secondary">
                <span>{t('Scan details', '扫描详情', '掃描詳情')}</span>
                <ChevronDown aria-hidden className="size-4 shrink-0" />
              </summary>

              <div
                role="tablist"
                aria-label={t('Scan results', '扫描结果', '掃描結果')}
                className="mb-3 flex flex-wrap gap-1"
              >
                {(['locations', 'registered', 'skipped'] as const).map((tab) => (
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
                className="max-h-80 overflow-y-auto "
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
                        detailTab === 'registered'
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
                          {item.status === 'unsupported' && item.detail && (
                            <p className="mt-1 break-words text-xs text-text-secondary">
                              {importDetail(item.detail)}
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
            </motion.details>
          )}
        </div>
      </fieldset>
      <motion.div
        layout={reduceMotion ? false : 'position'}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        <CapabilityExportSettings />
      </motion.div>
      {footer ? createPortal(importActions, footer) : importActions}
    </section>
  );
}
