type Translate = (en: string, zh: string, tw: string) => string;

// Only display recognized host diagnostics in chat. Raw CLI output can include secrets.
export function gitFailure(message: string, t: Translate) {
  const reason = message.replace(/^(?:Error: )+/, '');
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
