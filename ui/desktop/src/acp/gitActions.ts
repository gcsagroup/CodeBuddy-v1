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
  git_conflict_continue: ['Continue', '继续操作', '繼續操作'],
  git_conflict_abort: ['Abort', '中止操作', '中止操作'],
};

export function gitActionName(fullName: string) {
  const name = fullName.startsWith('git__') ? fullName.slice(5) : fullName;
  return Object.prototype.hasOwnProperty.call(gitActions, name) ? name : undefined;
}

export function gitActionLabel(locale: string, fullName: string) {
  const key = gitActionName(fullName);
  return key && selectNativeText(locale, ...gitActions[key]);
}

export function isPanelGitCall(meta: unknown, name?: string | null) {
  return hasDirectToolOrigin(meta) && !!gitActionName(name ?? '');
}
