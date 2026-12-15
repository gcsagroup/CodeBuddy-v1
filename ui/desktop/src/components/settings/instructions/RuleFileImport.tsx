import { ChevronRight, FileText, FolderOpen, Import } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog';
import { Button } from '../../ui/button';
import { currentLocale } from '../../../i18n';
import { selectNativeText } from '../../../utils/nativeLocalization';
import type { DiscoveredRuleFile } from '../../../types/ruleImport';

const t = (en: string, cn: string, tw: string) => selectNativeText(currentLocale, en, cn, tw);

interface ImportProps {
  currentText: string;
  onApply: (draft: string) => void;
}

const title = t('Import rules', '导入规则', '匯入規則');

export function RuleFileImport({ disabled, ...props }: ImportProps & { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled}>
          <Import aria-hidden />
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[80vh] overflow-y-auto sm:max-w-xl"
        overlayClassName="z-50 bg-black/20"
      >
        <ImportPanel
          currentText={props.currentText}
          onApply={(draft) => {
            props.onApply(draft);
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function ImportPanel({ currentText, onApply }: ImportProps) {
  const [replace, setReplace] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [preview, setPreview] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [sources, setSources] = useState<DiscoveredRuleFile[]>([]);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState(false);
  const scanGeneration = useRef({ value: 0 });
  async function scan() {
    const id = ++scanGeneration.current.value;
    setScanning(true);
    try {
      const files = await window.electron.discoverRuleFiles();
      if (id === scanGeneration.current.value) {
        setSources(files);
        setScanError(false);
      }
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

  const duplicate =
    preview &&
    currentText.replace(/\r\n/g, '\n').includes(preview.text.replace(/\r\n/g, '\n').trim());
  const hasDraft = Boolean(currentText.trim());
  const previewTitle = t('Rule preview', '规则预览', '規則預覽');

  if (preview) {
    const separator = currentText.endsWith('\n') ? '\n' : '\n\n';
    return (
      <>
        <DialogHeader>
          <DialogTitle>{previewTitle}</DialogTitle>
          <p className="break-all text-sm text-text-secondary">{preview.name}</p>
        </DialogHeader>
        <pre
          tabIndex={0}
          aria-label={t('Rule content', '规则内容', '規則內容')}
          className="max-h-[34vh] min-w-0 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-background-secondary p-4 text-sm leading-relaxed"
        >
          {preview.text}
        </pre>
        {hasDraft && (
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="rule-mode"
                className="accent-action"
                checked={!replace}
                onChange={() => setReplace(false)}
              />
              {t('Append', '追加到末尾', '附加至末尾')}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="rule-mode"
                className="accent-action"
                checked={replace}
                onChange={() => setReplace(true)}
              />
              {t('Replace draft', '替换当前内容', '取代目前內容')}
            </label>
          </div>
        )}
        <p role="status" className="text-sm text-text-secondary">
          {replace
            ? t(
                'This replaces all text in the editor, including unsaved changes.',
                '将替换编辑框中的全部内容，包括未保存的修改。',
                '將取代編輯區中的全部內容，包括未儲存的修改。'
              )
            : duplicate
              ? t(
                  'These rules are already in the editor.',
                  '编辑框中已有这些规则，无需重复追加。',
                  '編輯區已有這些規則，無需重複附加。'
                )
              : t(
                  'Review in the editor, then save to apply to new chats.',
                  '先放入编辑框，保存后对新对话生效。',
                  '先放入編輯區，儲存後對新對話生效。'
                )}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              setPreview(null);
              setReplace(false);
            }}
          >
            {t('Back', '返回', '返回')}
          </Button>
          <DialogClose asChild>
            <Button variant="outline">{t('Cancel', '取消', '取消')}</Button>
          </DialogClose>
          <Button
            disabled={!replace && !!duplicate}
            onClick={() =>
              onApply(replace || !hasDraft ? preview.text : currentText + separator + preview.text)
            }
          >
            {replace
              ? t('Replace in editor', '替换编辑框内容', '取代編輯區內容')
              : t('Append to editor', '放入编辑框', '放入編輯區')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between text-sm text-text-secondary">
          {t('On this computer', '本机规则', '本機規則')}
          <Button
            size="sm"
            variant="outline"
            className="text-text-primary active:bg-background-tertiary active:duration-0"
            aria-busy={scanning}
            aria-disabled={scanning || reading}
            onClick={() => {
              if (!scanning && !reading) void scan();
            }}
          >
            <span className="grid">
              <span
                aria-hidden={scanning}
                className={scanning ? 'invisible col-start-1 row-start-1' : ''}
              >
                {t('Rescan', '重新扫描', '重新掃描')}
              </span>
              {scanning && (
                <span className="col-start-1 row-start-1">
                  {t('Scanning…', '扫描中…', '掃描中…')}
                </span>
              )}
            </span>
          </Button>
        </div>
        <div className="h-24 overflow-y-auto" aria-busy={scanning}>
          {scanError && (
            <p role="alert" className="text-sm text-text-danger">
              {t(
                'Could not scan. Retry or choose a file.',
                '扫描失败，请重试或选择文件。',
                '掃描失敗，請重試或選擇檔案。'
              )}
            </p>
          )}
          {!scanning && !scanError && !sources.length && (
            <p className="text-sm text-text-secondary">
              {t(
                'No Codex or Claude rules found.',
                '未找到 Codex 或 Claude 规则。',
                '未找到 Codex 或 Claude 規則。'
              )}
            </p>
          )}
          {!scanError &&
            sources.map((file) => {
              const name = file.path.split(/[\\/]/).pop();
              const issue =
                file.error === 'too-large'
                  ? t('File exceeds 256 KB.', '超过 256 KB', '超過 256 KB')
                  : file.error || !file.text.trim()
                    ? t('Unreadable or empty file', '文件为空或无法读取', '檔案為空或無法讀取')
                    : null;
              return (
                <button
                  key={file.path}
                  type="button"
                  title={file.path}
                  aria-disabled={scanning || reading || !!issue}
                  disabled={!!issue}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg p-3 text-left text-sm hover:bg-background-secondary disabled:opacity-60"
                  onClick={() =>
                    !scanning &&
                    !reading &&
                    setPreview({ name: `${file.source} · ${name}`, text: file.text })
                  }
                >
                  <FileText className="size-4 shrink-0 text-control-muted" aria-hidden />
                  <span className="font-medium">{file.source}</span>
                  <span className="truncate text-text-secondary">{name}</span>
                  {issue ? (
                    <span className="ml-auto">{issue}</span>
                  ) : (
                    <ChevronRight className="ml-auto size-4" aria-hidden />
                  )}
                </button>
              );
            })}
        </div>
        <Button
          variant="outline"
          className="w-full"
          disabled={reading}
          onClick={() => input.current?.click()}
        >
          <FolderOpen aria-hidden />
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
        {error && (
          <p role="alert" className="text-sm text-text-danger">
            {error}
          </p>
        )}
      </div>
    </>
  );
}
