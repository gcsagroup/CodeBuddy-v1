import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { currentLocale } from '../../../i18n';
import { selectNativeText } from '../../../utils/nativeLocalization';
import type { DiscoveredRuleFile } from '../../../types/ruleImport';

const t = (en: string, cn: string, tw: string) => selectNativeText(currentLocale, en, cn, tw);

export function RuleFileImport({
  onAppend,
  disabled,
  onImport,
  currentText,
}: {
  onAppend: (text: string) => void;
  disabled: boolean;
  onImport: (text: string) => Promise<boolean>;
  currentText: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [preview, setPreview] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [sources, setSources] = useState<DiscoveredRuleFile[]>([]);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState(false);
  const [imported, setImported] = useState('');
  const scanGeneration = useRef({ value: 0 });
  async function scan() {
    const id = ++scanGeneration.current.value;
    setScanning(true);
    setScanError(false);
    try {
      const files = await window.electron.discoverRuleFiles();
      if (id === scanGeneration.current.value) setSources(files);
    } catch {
      if (id === scanGeneration.current.value) setScanError(true);
    } finally {
      if (id === scanGeneration.current.value) setScanning(false);
    }
  }
  useEffect(() => {
    const counter = scanGeneration.current;
    void scan();
    return () => {
      counter.value++;
    };
  }, []);
  useEffect(
    () => () => {
      generation.current++;
    },
    []
  );

  async function read(file?: File) {
    if (!file) return;
    const current = ++generation.current;
    setPreview(null);
    setError('');
    setReading(true);
    try {
      if (!['agents.md', 'agents.override.md', 'claude.md'].includes(file.name.toLowerCase()))
        throw Error(
          t(
            'Choose AGENTS.md, AGENTS.override.md or CLAUDE.md.',
            '请选择 AGENTS.md、AGENTS.override.md 或 CLAUDE.md。',
            '請選擇 AGENTS.md、AGENTS.override.md 或 CLAUDE.md。'
          )
        );
      if (file.size > 256 * 1024)
        throw Error(
          t(
            'The rule file exceeds 256 KB. Import a smaller file.',
            '规则文件超过 256 KB，请选择较小的文件。',
            '規則檔案超過 256 KB，請選擇較小的檔案。'
          )
        );
      const text = (await file.text()).replace(/^\uFEFF/, '');
      if (!text.trim())
        throw Error(t('This rule file is empty.', '规则文件为空。', '規則檔案為空。'));
      if (text.includes('\0'))
        throw Error(
          t('Choose a UTF-8 text file.', '请选择 UTF-8 文本文件。', '請選擇 UTF-8 文字檔案。')
        );
      if (current === generation.current) setPreview({ name: file.name, text });
    } catch (cause) {
      if (current === generation.current)
        setError(
          cause instanceof Error
            ? cause.message
            : t('Could not read the rule file.', '无法读取规则文件。', '無法讀取規則檔案。')
        );
    } finally {
      if (current === generation.current) setReading(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border-primary p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {t('Import Codex / Claude rules', '导入 Codex / Claude 规则', '匯入 Codex / Claude 規則')}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || reading}
          onClick={() => input.current?.click()}
        >
          {reading
            ? t('Reading…', '正在读取…', '正在讀取…')
            : t('Choose rule file', '选择规则文件', '選擇規則檔案')}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".md"
          className="hidden"
          aria-label={t('Rule file', '规则文件', '規則檔案')}
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>
      <p className="text-xs leading-relaxed text-text-secondary">
        {t(
          'User-level rules are discovered automatically. Import and enable saves them with your current rules and draft for new chats. Source files stay unchanged; @file references are not expanded.',
          '自动查找本机的用户级规则。“导入并启用”会保留当前规则和草稿并一起保存，对新会话生效。源文件不变；@文件引用不会自动展开。',
          '自動尋找本機的使用者層級規則。「匯入並啟用」會保留目前規則和草稿並一起儲存，對新對話生效。來源檔案不變；@檔案引用不會自動展開。'
        )}
      </p>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-text-secondary">
          <span>
            {scanning
              ? t('Scanning…', '正在查找…', '正在尋找…')
              : t('On this computer', '本机规则', '本機規則')}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={scanning || disabled}
            onClick={() => void scan()}
          >
            {t('Rescan', '重新扫描', '重新掃描')}
          </Button>
        </div>
        {scanError && (
          <p role="alert" className="text-xs text-red-600">
            {t(
              'Could not scan. Retry or choose a file.',
              '扫描失败，请重试或手动选择文件。',
              '掃描失敗，請重試或手動選擇檔案。'
            )}
          </p>
        )}
        {!scanning && !scanError && !sources.length && (
          <p className="text-xs text-text-secondary">
            {t(
              'No user rules found in Codex or Claude configuration directories. You can choose a file above.',
              '未在 Codex／Claude 配置目录找到用户规则，可手动选择文件。',
              '未在 Codex／Claude 設定目錄找到使用者規則，可手動選擇檔案。'
            )}
          </p>
        )}
        {!scanning &&
          !scanError &&
          sources.map((file) => {
            const included =
              Boolean(file.text.trim()) &&
              currentText.replace(/\r\n/g, '\n').includes(file.text.replace(/\r\n/g, '\n').trim());
            return (
              <div
                key={file.path}
                className="rounded-md border border-border-primary p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{file.source}</p>
                    <p className="break-all text-xs text-text-secondary">{file.path}</p>
                  </div>
                  <Button
                    size="sm"
                    disabled={disabled || Boolean(file.error)}
                    onClick={async () => {
                      setImported('');
                      if (await onImport(file.text)) setImported(file.path);
                    }}
                  >
                    {t('Import and enable', '导入并启用', '匯入並啟用')}
                  </Button>
                </div>
                {file.error ? (
                  <p role="alert" className="text-xs text-red-600">
                    {file.error === 'too-large'
                      ? t('File exceeds 256 KB.', '文件超过 256 KB。', '檔案超過 256 KB。')
                      : file.error === 'invalid-text'
                        ? t(
                            'Not valid UTF-8 text.',
                            '不是有效的 UTF-8 文本。',
                            '不是有效的 UTF-8 文字。'
                          )
                        : t(
                            'File cannot be read. Check access permissions.',
                            '无法读取文件，请检查访问权限。',
                            '無法讀取檔案，請檢查存取權限。'
                          )}
                  </p>
                ) : (
                  <details>
                    <summary className="cursor-pointer text-xs text-text-secondary">
                      {t('Preview rules', '预览规则', '預覽規則')}
                    </summary>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words pt-2 text-xs">
                      {file.text}
                    </pre>
                  </details>
                )}
                {included && (
                  <p className="text-xs text-text-secondary">
                    {t(
                      'Already in the editor; importing will not duplicate it.',
                      '编辑区已包含该内容，导入不会重复追加。',
                      '編輯區已包含此內容，匯入不會重複附加。'
                    )}
                  </p>
                )}
                {imported === file.path && (
                  <p role="status" className="text-xs text-green-600">
                    {t(
                      'Saved. Start a new chat to use these rules.',
                      '已保存，新建会话即可使用。',
                      '已儲存，新增對話即可使用。'
                    )}
                  </p>
                )}
              </div>
            );
          })}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {preview && (
        <div className="space-y-2">
          <p className="break-all text-xs font-medium">{preview.name}</p>
          <pre
            aria-label={t('Rule preview', '规则预览', '規則預覽')}
            className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-background-secondary p-2 text-xs"
          >
            {preview.text}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => {
                onAppend(preview.text);
                setPreview(null);
              }}
            >
              {t('Append to editor', '追加到编辑区', '附加至編輯區')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
              {t('Cancel', '取消', '取消')}
            </Button>
          </div>
          <p className="text-xs text-text-secondary">
            {t(
              'Your existing draft is kept. Review the combined rules, then save.',
              '保留现有草稿。请检查合并后的规则，再点击保存。',
              '保留現有草稿。請檢查合併後的規則，再按儲存。'
            )}
          </p>
        </div>
      )}
    </div>
  );
}
