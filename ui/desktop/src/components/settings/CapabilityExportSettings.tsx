import { ChevronDown } from 'lucide-react';
import { buttonVariants } from '../ui/button';
import { useState } from 'react';
import { getAcpControlClient } from '../../acp/acpConnection';
import { t } from './models/mediaServices';

export default function CapabilityExportSettings() {
  const [skills, setSkills] = useState(true);
  const [tools, setTools] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function exportFile() {
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const destination = await window.electron.showSaveDialog({
        defaultPath: 'codebuddy-capabilities.zip',
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      });
      if (destination.canceled || !destination.filePath) return;
      const client = await getAcpControlClient();
      const result = (await client.extMethod('_codebuddy/capabilities/export', {
        skills,
        tools,
      })) as {
        data: string;
        skills: number;
        tools: number;
      };
      const data = Uint8Array.from(window.atob(result.data), (character) =>
        character.charCodeAt(0)
      );
      if (!(await window.electron.writeFile(destination.filePath, data))) {
        throw Error(t('Could not save the export file', '无法保存导出文件', '無法儲存匯出檔案'));
      }
      setSaved(
        `${t('Exported', '已导出', '已匯出')} ${result.skills} ${t('skills and', '个技能和', '個技能和')} ${result.tools} ${t('MCP tools', '个 MCP 工具', '個 MCP 工具')} · ${destination.filePath}`
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t('Export content', '导出内容', '匯出內容')}>
      <div className="border-t border-border-primary pt-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <h3 className="text-base font-medium">
              {t('Export to a file', '导出到文件', '匯出至檔案')}
            </h3>
            <p className="text-xs leading-relaxed text-text-secondary">
              {t(
                'Save skills and MCP configuration as a ZIP for reuse.',
                '将技能与 MCP 配置保存为 ZIP，方便迁移和复用。',
                '將技能與 MCP 設定儲存為 ZIP，方便遷移與重用。'
              )}
            </p>
          </div>
          <button
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            disabled={busy || (!skills && !tools)}
            onClick={() => void exportFile()}
          >
            {busy ? t('Exporting…', '正在导出…', '正在匯出…') : t('Export…', '导出…', '匯出…')}
          </button>
        </div>
        <details className="codepro-disclosure mt-3 text-xs text-text-secondary">
          <summary className="cursor-pointer">
            {t('Choose content and learn more', '选择内容与了解更多', '選擇內容與瞭解更多')}
            <ChevronDown aria-hidden className="size-4 shrink-0" />
          </summary>
          <fieldset disabled={busy} className="mt-3 flex gap-5">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={skills}
                onChange={(e) => setSkills(e.target.checked)}
              />
              {t('Export skills', '导出技能', '匯出技能')}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={tools} onChange={(e) => setTools(e.target.checked)} />
              {t('Export MCP configuration', '导出 MCP 配置', '匯出 MCP 設定')}
            </label>
          </fieldset>
          <p className="mt-3 leading-relaxed">
            {t(
              'Environment and header values are replaced with placeholders. Commands, arguments and skill files remain verbatim: review sensitive content before sharing. ZIP is not encrypted. No chats or login sessions are included.',
              '环境变量、请求头值替换为待填写项。命令、参数和技能文件保留原文，分享前请检查敏感内容。ZIP 未加密，不包含对话或登录状态。',
              '環境變數、標頭值替換為待填項。命令、參數和技能檔案保留原文，分享前請檢查敏感內容。ZIP 未加密，不包含對話或登入狀態。'
            )}
          </p>
          <p className="mt-2 leading-relaxed">
            {t(
              'To import again, extract the ZIP and set Codex Home under Scan locations to the extracted folder. Review paths and fill credentials before enabling imported tools.',
              '重新导入时先解压 ZIP，将“扫描位置”中的 Codex Home 设为解压目录。导入后检查路径、填写凭据，再启用工具。',
              '重新匯入時先解壓縮 ZIP，將「掃描位置」中的 Codex Home 設為解壓縮目錄。匯入後檢查路徑、填寫憑證，再啟用工具。'
            )}
          </p>
        </details>
        {saved && (
          <p role="status" className="mt-3 break-all text-xs text-text-secondary">
            {saved}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-3 break-words text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
