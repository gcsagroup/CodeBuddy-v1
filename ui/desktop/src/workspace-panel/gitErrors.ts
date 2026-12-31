type Translate = (en: string, zh: string, tw: string) => string;

const extraStaged = /^Unrelated staged changes outside the conflict\. Stop and preserve them before continuing or aborting: ([\s\S]+)$/;
const splitPush = /^Push blocked: diverged (\d+)\/(\d+)$/;
const splitPull = /^Fast-forward failed: diverged (\d+)\/(\d+)$/;
const notFastForward = 'Push would not fast-forward the remote; reconcile the branches first';
const fetchFirst = 'Remote changed; fetch or pull before reviewing the push';

export function gitRecovery(message: string) {
  const reason = message.replace(/^(?:Error: )+/, '');
  const extra = extraStaged.exec(reason);
  if (extra) return { page: 'work' as const, path: extra[1] };
  if (splitPull.test(reason)) return { page: 'history' as const, diverged: true };
  if (splitPush.test(reason) || reason === notFastForward || reason === fetchFirst)
    return { page: 'history' as const };
  return undefined;
}

// Only display recognized host diagnostics in chat. Raw CLI output can include secrets.
export function gitFailure(message: string, t: Translate) {
  const reason = message.replace(/^(?:Error: )+/, '');
  const protectedFile = /^Preserve staged content before resolving the conflict: ([\s\S]+)$/.exec(reason);
  if (protectedFile) return t(
    'Staged copy protected. Compare it with the working file first: ',
    '已保留暂存版，请先核对工作区文件和暂存版：',
    '已保留暫存版，請先核對工作區檔案和暫存版：') + protectedFile[1];
  const extra = extraStaged.exec(reason);
  if (extra) return t(
    'Unrelated staged files: ' + extra[1] + '. Compare the staged and working copies before unstaging. Keep any staged-only changes.',
    '发现与冲突无关的暂存文件：' + extra[1] + '。请先核对暂存内容与磁盘文件，保留需要的版本后再取消暂存。',
    '發現與衝突無關的暫存檔案：' + extra[1] + '。請先核對暫存內容與磁碟檔案，保留需要的版本後再取消暫存。');
  const push = splitPush.exec(reason);
  if (push) return t(
    'Not pushed. ' + push[1] + ' local and ' + push[2] + ' remote commits. Integrate remote updates first.',
    '本地有 ' + push[1] + ' 个新提交，远端有 ' + push[2] + ' 个。本次未推送，请先整合远端更新。',
    '本機有 ' + push[1] + ' 個新提交，遠端有 ' + push[2] + ' 個。本次未推送，請先整合遠端更新。');
  if (reason === notFastForward || reason === fetchFirst)
    return t('Not pushed. Review remote changes and pull first.', '本次未推送。请先核对并拉取远端更新。', '本次未推送。請先核對並拉取遠端更新。');
  if (reason === 'Invalid Git branch name')
    return t('Invalid branch name. Try feature/login.', '分支名格式有误，试试 feature/login。', '分支名稱格式有誤，試試 feature/login。');
  if (reason === 'Staging area or branch changed. Review git_status again before committing.')
    return t('Staged changes or branch changed. Nothing committed. Review staged files again.',
      '暂存内容或分支已变化，本次未提交。请重新核对已暂存的文件。', '暫存內容或分支已變更，本次未提交。請重新核對已暫存的檔案。');
  if (reason === 'Git status changed after approval; review conflict resolution again')
    return t('Git status changed. Review the conflict resolution again.',
      '仓库状态已变化，请重新核对冲突处理结果。', '倉庫狀態已變更，請重新核對衝突處理結果。');
  if (reason.startsWith('Git cannot determine the commit identity.'))
    return t('Set your Git user name and email, then try again.',
      '请先设置 Git 用户名和邮箱，再重试。', '請先設定 Git 使用者名稱和電子郵件，再重試。');
  if (reason.startsWith('Merge commits require a mainline choice'))
    return t('Reverting a merge requires choosing which parent to keep. Use Git to choose it.',
      '撤销合并需要指定保留哪条分支的历史，请在 Git 中操作。', '復原合併需要指定保留哪條分支的歷史，請在 Git 中操作。');
  if (reason === 'Remote branch not found; refresh the branch list and try again')
    return t('Remote branch not found. Refresh the branch list.',
      '找不到远端分支，请刷新分支列表。', '找不到遠端分支，請重新整理分支清單。');
  if (reason === 'Remote branch changed; refresh the branch list and try again' ||
      reason === 'The upstream branch changed; refresh the repository and try again' ||
      reason === 'Checkout or remote changed after approval; review the pull again' ||
      reason === 'Checkout or remote changed during fetch; refresh the repository and try again')
    return t('The local or remote branch changed. Refresh and review both branches before retrying.',
      '本地或远端分支已变化，请刷新并核对分支后重试。', '本機或遠端分支已變更，請重新整理並核對分支後重試。');
  if (reason === 'Commit or restore local changes before pulling')
    return t('Commit or stash local changes before pulling.',
      '请先提交或储藏本地修改，再拉取。', '請先提交或貯藏本機變更，再拉取。');
  if (reason === 'An untracked or ignored path overlaps this merge')
    return t('A local untracked or ignored file would be overwritten. Move it to a safe location before merging.',
      '合并可能覆盖未跟踪或已忽略的文件，请先将这些文件移到安全位置。', '合併可能覆寫未追蹤或已忽略的檔案，請先將這些檔案移到安全位置。');
  if (reason.startsWith('Custom merge drivers require the original Git workflow') ||
      reason.startsWith('Branch mergeOptions require the original Git workflow'))
    return t('This branch uses custom merge settings. Use the repository’s usual Git workflow.',
      '此分支有自定义合并配置，请用仓库原有的 Git 流程操作。', '此分支有自訂合併設定，請用儲存庫原有的 Git 流程操作。');
  if (reason.startsWith('Use the configured commit-signing workflow'))
    return t('Use the repository’s configured commit signing workflow.',
      '此仓库已启用提交签名，请使用原有的签名流程。', '此儲存庫已啟用提交簽章，請使用原有的簽章流程。');
  const diverged = splitPull.exec(reason);
  if (diverged) {
    const [, local, remote] = diverged;
    return t('Both branches have new commits. Review the timeline before choosing Merge.',
      '本地有 ' + local + ' 个新提交，远端有 ' + remote + ' 个。核对时间线后可选择“合并”。',
      '本機有 ' + local + ' 個新提交，遠端有 ' + remote + ' 個。核對時間軸後可選擇「合併」。');
  }
  const overwrite = /^Git switch failed: would overwrite (.+)$/.exec(reason);
  if (overwrite) return t('Commit or stash these files before switching: ',
    '切换会覆盖以下文件，请先提交或储藏修改：', '切換會覆蓋以下檔案，請先提交或貯藏修改：') + overwrite[1];
  const markers = /^Staged conflict markers: (.+)$/.exec(reason);
  if (markers) return t('Resolve conflict markers and stage again: ',
    '暂存内容仍有冲突标记，请处理后重新暂存：', '暫存內容仍有衝突標記，請處理後重新暫存：') + markers[1];
  if (reason === 'git merge failed (128)' || reason === 'git merge failed (1)' || reason === 'git switch failed (1)')
    return t('Git stopped the operation. Check local changes and branch status.',
      '操作未完成，请检查本地修改和分支状态。', '操作未完成，請檢查本機修改和分支狀態。');
  return undefined;
}

// Node attaches a code, while Electron IPC and ACP can forward only the message.
export function isDiskFull(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOSPC') ||
    /(?:^|:\s*)ENOSPC(?:\s*:|$)/i.test(message);
}
