type Translate = (en: string, zh: string, tw: string) => string;

const extraStaged = /^Unrelated staged changes outside the conflict\. Stop and preserve them before continuing or aborting: ([\s\S]+)$/;
const splitPush = /^Push blocked: diverged (\d+)\/(\d+)$/;
const notFastForward = 'Push would not fast-forward the remote; reconcile the branches first';
const fetchFirst = 'Remote changed; fetch or pull before reviewing the push';

export function gitRecovery(message: string) {
  const reason = message.replace(/^(?:Error: )+/, '');
  const extra = extraStaged.exec(reason);
  if (extra) return { page: 'work' as const, path: extra[1] };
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
  const diverged = /^Fast-forward failed: diverged (\d+)\/(\d+)$/.exec(reason);
  if (diverged) {
    const [, local, remote] = diverged;
    return t('Commits on both sides. Review history before merging.',
      '本地有 ' + local + ' 个新提交，远端有 ' + remote + ' 个。本次未合并，请先查看时间线。',
      '本機有 ' + local + ' 個新提交，遠端有 ' + remote + ' 個。本次未合併，請先檢視時間軸。');
  }
  const overwrite = /^Git switch failed: would overwrite (.+)$/.exec(reason);
  if (overwrite) return t('Commit or stash these files before switching: ',
    '切换会覆盖以下文件，请先提交或储藏修改：', '切換會覆蓋以下檔案，請先提交或貯藏修改：') + overwrite[1];
  const markers = /^Staged conflict markers: (.+)$/.exec(reason);
  if (markers) return t('Resolve conflict markers and stage again: ',
    '暂存内容仍有冲突标记，请处理后重新暂存：', '暫存內容仍有衝突標記，請處理後重新暫存：') + markers[1];
  if (reason === 'git merge failed (128)' || reason === 'git switch failed (1)')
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
