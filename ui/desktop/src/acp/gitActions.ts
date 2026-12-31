import { selectNativeText } from '../utils/nativeLocalization';
import { hasDirectToolOrigin } from './adapter/shared';

const gitActions: Record<string, [string, string, string]> = {
  git_publish_private: ['Create private repository', '创建私有仓库', '建立私人儲存庫'],
  git_clone: ['Clone repository', '克隆仓库', '複製儲存庫'],
  git_status: ['Check working tree', '查看工作区状态', '查看工作區狀態'],
  git_branches: ['List branches', '查看分支', '查看分支'],
  git_push_preview: ['Check remote branch', '核对远端分支', '核對遠端分支'],
  git_conflicts: ['Check conflicts', '检查冲突', '檢查衝突'],
  git_diff: ['Review changes', '查看文件差异', '查看檔案差異'],
  git_restore_preview: ['Review files to discard', '核对要丢弃的修改', '核對要捨棄的修改'],
  git_revert_preview: ['Review commit to revert', '核对要撤销的提交', '核對要復原的提交'],
  git_conflict_abort_preview: ['Review cancellation', '核对中止操作的影响', '核對中止操作的影響'],
  git_push: ['Push commits', '推送', '推送'],
  git_pull: ['Pull updates', '拉取更新', '拉取更新'],
  git_branch_create: ['Create a branch', '新建分支', '新增分支'],
  git_branch_switch: ['Switch branches', '切换分支', '切換分支'],
  git_stage: ['Stage changes', '暂存修改', '暫存修改'],
  git_unstage: ['Unstage changes', '取消暂存', '取消暫存'],
  git_commit: ['Commit changes', '本地提交', '本機提交'],
  git_restore: ['Discard changes', '丢弃修改', '捨棄修改'],
  git_revert: ['Revert a commit', '撤销提交', '復原提交'],
  git_conflict_continue: ['Continue after resolving conflicts', '继续处理冲突', '繼續處理衝突'],
  git_conflict_abort: ['Abort', '中止操作', '中止操作'],
};

const gitRunningActions: Record<string, [string, string, string]> = {
  git_publish_private: ['Creating a private repository', '正在创建私有仓库', '正在建立私人儲存庫'],
  git_clone: ['Cloning repository', '正在克隆', '正在複製儲存庫'],
  git_status: ['Checking working tree', '正在查看工作区状态', '正在查看工作區狀態'],
  git_branches: ['Listing branches', '正在查看分支', '正在查看分支'],
  git_push_preview: ['Checking remote branch', '正在核对远端分支', '正在核對遠端分支'],
  git_conflicts: ['Checking for conflicts', '正在检查冲突', '正在檢查衝突'],
  git_diff: ['Reviewing changes', '正在查看文件差异', '正在查看檔案差異'],
  git_restore_preview: ['Reviewing files to discard', '正在核对要丢弃的修改', '正在核對要捨棄的修改'],
  git_revert_preview: ['Reviewing commit to revert', '正在核对要撤销的提交', '正在核對要復原的提交'],
  git_conflict_abort_preview: ['Reviewing cancellation', '正在核对中止操作的影响', '正在核對中止操作的影響'],
  git_push: ['Pushing commits', '正在推送', '正在推送'],
  git_pull: ['Pulling updates', '正在拉取', '正在拉取'],
  git_branch_create: ['Creating a branch', '正在新建分支', '正在新增分支'],
  git_branch_switch: ['Switching branches', '正在切换分支', '正在切換分支'],
  git_stage: ['Staging changes', '正在暂存修改', '正在暫存修改'],
  git_unstage: ['Unstaging changes', '正在取消暂存', '正在取消暫存'],
  git_commit: ['Committing changes', '正在提交', '正在提交'],
  git_restore: ['Discarding changes', '正在丢弃修改', '正在捨棄修改'],
  git_revert: ['Reverting a commit', '正在撤销提交', '正在復原提交'],
  git_conflict_continue: ['Continuing after conflict resolution', '正在继续处理冲突', '正在繼續處理衝突'],
  git_conflict_abort: ['Aborting', '正在中止操作', '正在中止操作'],
};

const gitReceiptLabels = {
  current: ['Current', '当前', '目前'],
  noBranches: ['No branches', '暂无分支', '暫無分支'],
  local: ['Local', '本地提交', '本機提交'],
  unpublished: ['Branch not published', '远端尚无此分支', '遠端尚無此分支'],
  remote: ['Remote', '远端提交', '遠端提交'],
  clean: ['No uncommitted changes', '没有未提交的修改', '沒有未提交的修改'],
  conflict: ['Conflicts need resolution', '有冲突需要解决', '有衝突需要解決'],
  noConflicts: ['No conflicts', '没有冲突', '沒有衝突'],
  partial: ['Partial results', '仅显示部分结果', '僅顯示部分結果'],
  branch: ['branch', '个分支', '個分支'],
  branches: ['branches', '个分支', '個分支'],
  file: ['file', '个文件', '個檔案'],
  files: ['files', '个文件', '個檔案'],
  noResult: ['No result returned', '未返回操作结果', '未傳回操作結果'],
  empty: ['No result available', '暂无可显示的结果', '暫無可顯示的結果'],
  success: ['Success', '成功', '成功'],
  failed: ['Unsuccessful', '未成功', '未成功'],
} satisfies Record<string, [string, string, string]>;

export function gitReceiptText(locale: string) {
  return (key: keyof typeof gitReceiptLabels) => selectNativeText(locale, ...gitReceiptLabels[key]);
}

export function gitActionName(fullName: string) {
  const name = fullName.startsWith('git__') ? fullName.slice(5) : fullName;
  return Object.prototype.hasOwnProperty.call(gitActions, name) ? name : undefined;
}

export function gitActionLabel(locale: string, fullName: string, running = false, args?: Record<string, unknown>) {
  const key = gitActionName(fullName);
  if (!key) return;
  if (key === 'git_pull' && args?.strategy === 'merge') {
    return running
      ? selectNativeText(locale, 'Merging branch', '正在合并分支', '正在合併分支')
      : selectNativeText(locale, 'Merge branch', '合并分支', '合併分支');
  }
  const label = running ? gitRunningActions[key] ?? gitActions[key] : gitActions[key];
  return selectNativeText(locale, ...label);
}

export function isPanelGitCall(meta: unknown, name?: string | null) {
  return hasDirectToolOrigin(meta) && !!gitActionName(name ?? '');
}
