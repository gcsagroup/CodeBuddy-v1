import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getAcpControlClient } from '../acp/acpConnection';
import { currentLocale } from '../i18n';
import { selectNativeText } from '../utils/nativeLocalization';
import { WorkspaceMedia } from './WorkspaceMedia';
import type { PanelMedia, PanelScope } from './workspacePanelTypes';
import './WorkspaceGeneration.css';

export const mediaText = (en: string, cn: string, tw: string) =>
  selectNativeText(currentLocale, en, cn, tw);
export interface MediaJob {
  job_id: string;
  kind: 'image' | 'video';
  created_at: string;
  status: string;
  observation_error?: boolean;
  display_name?: string;
  failure_info?: MediaFailureInfo;
  observation_error_info?: MediaFailureInfo;
  workflow?: { id: string; label: string };
  queue_position?: number;
  error?: string | null;
  live: {
    stage?: string;
    connected?: boolean;
    node?: string;
    step?: number;
    total?: number;
    updatedAt?: number;
  };
  images?: { path: string; preview_url?: string }[];
  videos?: { path: string; preview_url?: string }[];
}
export interface MediaFailureInfo {
  stage:
    | 'remote_execution'
    | 'submission'
    | 'query'
    | 'output_retrieval'
    | 'output_validation'
    | 'output_publication';
  source: 'comfyui' | 'provider' | 'host';
  node_type?: string;
  exception_type?: string;
  error_code?: string;
  http_status?: number;
  message?: string;
}
export async function readMediaJobs(sessionId: string): Promise<MediaJob[]> {
  const client = await getAcpControlClient();
  const result = (await client.extMethod('_codebuddy/media/jobs', { sessionId })) as {
    sessionId?: string;
    jobs?: MediaJob[];
  };
  if (result.sessionId !== sessionId || !Array.isArray(result.jobs))
    throw new Error('Invalid media response');
  return result.jobs.filter(
    (job) =>
      typeof job.job_id === 'string' &&
      ['image', 'video'].includes(job.kind) &&
      typeof job.status === 'string' &&
      typeof job.created_at === 'string' &&
      job.live &&
      typeof job.live === 'object'
  );
}
const emptyMediaJobs = { sessionId: '', jobs: [] as MediaJob[], disconnected: false };
const MediaJobsContext = createContext(emptyMediaJobs);
export function MediaJobsProvider({
  sessionId,
  children,
}: {
  sessionId: string;
  children: ReactNode;
}) {
  const snapshot = useMediaJobsObserver(sessionId);
  return <MediaJobsContext.Provider value={snapshot}>{children}</MediaJobsContext.Provider>;
}
export function useMediaJobs(sessionId: string) {
  // React.use lets text-only history skip this subscription entirely.
  if (!sessionId) return emptyMediaJobs;
  const snapshot = use(MediaJobsContext);
  return snapshot.sessionId === sessionId ? snapshot : emptyMediaJobs;
}

// Resolve only acknowledged output aliases in this session. An arbitrary URL,
// a matching filename or an assistant's claimed path cannot grant file access.
export function resolveMediaOutput(jobs: MediaJob[], href: string) {
  const normalized = href.replace(/\\/g, '/');
  for (const job of jobs) {
    if (job.status !== 'completed') continue;
    for (const output of job.videos ?? job.images ?? []) {
      if (output.path.replace(/\\/g, '/') === normalized || output.preview_url === href)
        return { path: output.path, title: job.display_name };
    }
  }
  return undefined;
}
// Chat and preview observe the same runtime job store through one request at a time.
function useMediaJobsObserver(sessionId: string) {
  const [owner, setOwner] = useState(sessionId);
  const [jobs, setJobs] = useState<MediaJob[]>([]);
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    setOwner(sessionId);
    setJobs([]);
    setDisconnected(false);
    if (!sessionId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let staleTimer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      // Expire display evidence without aborting work or stacking another RPC.
      staleTimer = setTimeout(() => {
        if (!disposed) setDisconnected(true);
      }, 10_000);
      try {
        const next = await readMediaJobs(sessionId);
        if (!disposed) {
          setJobs((previous) =>
            JSON.stringify(previous) === JSON.stringify(next) ? previous : next
          );
          setDisconnected(false);
        }
      } catch {
        if (!disposed) setDisconnected(true);
      } finally {
        clearTimeout(staleTimer);
      }
      if (!disposed) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(staleTimer);
    };
  }, [sessionId]);
  return useMemo(
    () => (owner === sessionId ? { sessionId, jobs, disconnected } : emptyMediaJobs),
    [owner, sessionId, jobs, disconnected]
  );
}
const stages: Record<string, [string, string, string]> = {
  prepare: ['Preparing generation', '准备生成', '準備生成'],
  reference: ['Loading reference images', '加载参考图片', '載入參考圖片'],
  encode: ['Preparing prompt and conditioning', '准备提示词和画面条件', '準備提示詞與畫面條件'],
  model: ['Loading model', '加载模型', '載入模型'],
  clip: ['Loading text encoder', '加载文本编码器', '載入文字編碼器'],
  sample: ['Sampling', '采样生成', '取樣生成'],
  decode: ['Decoding frames', '解码画面', '解碼畫面'],
  audio: ['Decoding audio', '解码音频', '解碼音訊'],
  video: ['Encoding video', '合成视频', '合成影片'],
  download: ['Downloading output', '下载生成结果', '下載生成結果'],
  save: ['Saving output', '保存生成结果', '儲存生成結果'],
};
const statuses: Record<string, [string, string, string]> = {
  preparing: ['Preparing', '准备中', '準備中'],
  queued: ['Queued', '排队中', '排隊中'],
  running: ['Generating', '生成中', '生成中'],
  completed: ['Completed', '已完成', '已完成'],
  failed: ['Failed', '生成失败', '生成失敗'],
  cancelled: ['Cancelled', '已取消', '已取消'],
  unavailable: ['Status unavailable', '暂未取得任务状态', '暫未取得任務狀態'],
  submission_unknown: ['Confirming submission', '正在确认提交结果', '正在確認提交結果'],
};
function elapsedText(milliseconds: number) {
  if (!Number.isFinite(milliseconds)) return '—';
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours)
    return `${hours} ${mediaText('h', '小时', '小時')} ${minutes % 60} ${mediaText('min', '分', '分')}`;
  if (minutes)
    return `${minutes} ${mediaText('min', '分', '分')} ${seconds % 60} ${mediaText('s', '秒', '秒')}`;
  return `${seconds} ${mediaText('s', '秒', '秒')}`;
}
function MediaJobPreview({
  job,
  scope,
  disconnected,
}: {
  job: MediaJob;
  scope: PanelScope;
  disconnected: boolean;
}) {
  const [media, setMedia] = useState<PanelMedia>();
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNotice, setCancelNotice] = useState('');
  const terminal = ['completed', 'failed', 'cancelled'].includes(job.status);
  const cancelledNotice = mediaText('Generation cancelled. This service cannot resume from an intermediate frame; generating again starts a new job.', '生成已取消。当前服务不支持从中间进度恢复；再次生成会创建新任务。', '生成已取消。目前服務不支援從中間進度恢復；再次生成會建立新任務。');
  const completedNotice = mediaText('Already completed; the saved result is kept.', '任务已经完成，已保留结果。', '任務已經完成，已保留結果。');
  // A later server receipt supersedes the immediate cancellation response.
  const currentCancelNotice = job.status === 'cancelled' ? cancelledNotice
    : job.status === 'completed' ? (cancelNotice ? completedNotice : '')
      : job.status === 'failed' ? '' : cancelNotice;
  const statusName =
    !terminal && (disconnected || job.observation_error) ? 'unavailable' : job.status;
  const active = ['preparing', 'queued', 'running'].includes(statusName);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const file = (job.videos ?? job.images)?.[0]?.path;
  useEffect(() => {
    if (job.status !== 'completed' || !file) return;
    let disposed = false;
    void window.electron
      .workspacePanel({ scope, action: 'read', path: file })
      .then((reply) => {
        if (!disposed) {
          setMedia(reply.document?.media);
          setError(!reply.document?.media);
        }
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
    };
  }, [job.status, file, scope]);
  const live = job.live;
  const progress =
    typeof live.step === 'number' && typeof live.total === 'number' && live.total > 0
      ? Math.min(100, Math.max(0, Math.round((live.step / live.total) * 100)))
      : undefined;
  const status = statuses[statusName];
  const stage = stages[live.stage ?? live.node ?? ''];
  const progressAge =
    typeof live.updatedAt === 'number' && Number.isFinite(live.updatedAt)
      ? Math.max(0, now - live.updatedAt)
      : undefined;
  const quiet =
    job.status === 'running' &&
    live.connected &&
    !job.observation_error &&
    !disconnected &&
    progressAge !== undefined &&
    progressAge >= 120_000;
  return (
    <article className="rounded-xl border border-border-primary p-4" data-job-id={job.job_id}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <strong>
          {job.display_name ??
            (job.kind === 'video'
              ? mediaText('Video', '视频', '影片')
              : mediaText('Image', '图片', '圖片'))}
        </strong>
        <span role="status">
          {job.status === 'completed' ? '✓ ' : ''}
          {status ? mediaText(...status) : job.status}
        </span>
      </div>
      {job.workflow && <p className="mb-2 text-xs text-text-secondary">{job.workflow.label}</p>}
      {!terminal && (
        <div className="mb-3 flex flex-col items-start gap-2 text-xs text-text-secondary">
          <button type="button" disabled={cancelling} className="rounded-md border border-border-primary px-3 py-1.5" onClick={async () => {
            setCancelling(true);
            try {
              const client = await getAcpControlClient();
              const receipt = await client.extMethod('_codebuddy/media/jobs', {
                sessionId: scope.sessionId, operation: 'cancel', kind: job.kind, job_id: job.job_id,
              }) as { status?: string; cancellation_confirmed?: boolean };
              setCancelNotice(receipt.status === 'completed'
                ? completedNotice
                : receipt.cancellation_confirmed
                  ? cancelledNotice
                  : mediaText('Cancellation is not confirmed. The service may still be generating; continue checking this task instead of submitting another one.', '尚未确认服务端停止，任务可能仍在生成。请继续查看此任务，不要重复提交。', '尚未確認服務端停止，任務可能仍在生成。請繼續查看此任務，不要重複提交。'));
            } catch {
              setCancelNotice(mediaText('Could not confirm cancellation. Keep this task and check its status again.', '未能确认取消，请保留此任务并稍后查看状态。', '未能確認取消，請保留此任務並稍後查看狀態。'));
            } finally { setCancelling(false); }
          }}>{cancelling ? mediaText('Cancelling…', '正在取消…', '正在取消…') : mediaText('Cancel generation', '取消生成', '取消生成')}</button>
          <span>{mediaText('This panel keeps checking submitted jobs. Continue here to retrieve the same result.', '此面板持续跟踪已提交任务，继续查看即可取回原任务结果。', '此面板持續追蹤已提交任務，繼續查看即可取回原任務結果。')}</span>
        </div>
      )}
      {currentCancelNotice && <p role="status" className="mb-3 text-sm text-text-secondary">{currentCancelNotice}</p>}
      {active && (
        <p className="mb-3 text-xs text-text-secondary">
          {mediaText('Elapsed', '已等待', '已等待')} {elapsedText(now - Date.parse(job.created_at))}
          {typeof job.queue_position === 'number' &&
            ` · ${mediaText('Queue position', '队列位置', '佇列位置')} ${job.queue_position}`}
        </p>
      )}
      {job.status === 'completed' ? (
        media ? (
          <WorkspaceMedia
            media={media}
            title={job.display_name ?? file ?? job.job_id}
            target={file ? { sessionId: scope.sessionId, filePath: file } : undefined}
          />
        ) : (
          <p>
            {error
              ? mediaText('Preview file unavailable', '预览文件暂不可用', '預覽檔案暫不可用')
              : mediaText('Loading preview…', '加载预览…', '載入預覽…')}
          </p>
        )
      ) : (
        <>
          {active && (
            <>
              {stage && <p className="mb-3 text-sm text-text-secondary">{mediaText(...stage)}</p>}
              <div
                className="generation-wait bg-background-secondary"
                data-testid="generation-wait"
                aria-label={mediaText('Waiting for generation', '等待生成结果', '等待生成結果')}
              >
                <div className="generation-wait-dots" aria-hidden="true" />
                <div className="generation-wait-sweep" aria-hidden="true" />
                <span
                  className="generation-wait-badge bg-background-primary text-text-primary"
                  role={progress === undefined ? undefined : 'progressbar'}
                  aria-label={
                    progress === undefined
                      ? undefined
                      : mediaText('Current node progress', '当前阶段进度', '目前階段進度')
                  }
                  aria-valuemin={progress === undefined ? undefined : 0}
                  aria-valuemax={progress === undefined ? undefined : 100}
                  aria-valuenow={progress}
                >
                  {progress === undefined
                    ? mediaText('Please wait', '请稍候', '請稍候')
                    : `${progress}%`}
                </span>
              </div>
              {progress !== undefined && (
                <p className="mt-2 text-xs text-text-secondary">
                  {mediaText('Current stage', '当前阶段', '目前階段')} · {live.step} / {live.total}
                </p>
              )}
              {quiet && (
                <div
                  className="mt-3 rounded-lg border border-border-primary bg-background-secondary p-3 text-xs text-text-secondary"
                  data-testid="generation-quiet"
                >
                  <p className="font-medium text-text-primary">
                    {mediaText('No new progress for', '进度未更新', '進度未更新')}{' '}
                    {elapsedText(progressAge)}
                  </p>
                  <p className="mt-1">
                    {mediaText(
                      'The server still lists this job as running. This may be slow computation or a stall; the connection alone cannot distinguish them. Check server logs and resource usage before retrying.',
                      '服务端仍列为运行中。可能是计算缓慢，也可能停滞，仅凭连接正常尚不能区分。重试前请检查服务端日志与资源占用。',
                      '伺服器仍列為執行中。可能是計算緩慢，也可能停滯，僅憑連線正常尚不能區分。重試前請檢查伺服器日誌與資源用量。'
                    )}
                  </p>
                </div>
              )}
            </>
          )}
          {(!live.connected || job.observation_error) &&
            !['failed', 'cancelled'].includes(job.status) && (
              <p className="mt-2 text-xs text-text-secondary">
                {mediaText(
                  'Reconnecting to progress updates; the job is not resubmitted.',
                  '正在恢复进度连接，任务不会重复提交。',
                  '正在恢復進度連線，任務不會重複提交。'
                )}
              </p>
            )}
        </>
      )}
      {job.error && (
        <p role="alert" className="mt-2 break-words text-sm">
          {job.error}
        </p>
      )}
      <p className="mt-2 text-xs text-text-secondary">
        {new Date(job.created_at).toLocaleString()}
      </p>
    </article>
  );
}
export function WorkspaceGeneration({
  scope,
  jobs,
  disconnected,
  selectedJobId,
  onShowAll,
}: {
  scope: PanelScope;
  jobs: MediaJob[];
  disconnected: boolean;
  selectedJobId?: string;
  onShowAll?: () => void;
}) {
  const visibleJobs = selectedJobId ? jobs.filter(job => job.job_id === selectedJobId) : jobs;
  return (
    <section
      className="min-h-0 flex-1 space-y-4 overflow-auto p-4"
      aria-label={mediaText('Generation preview', '生成预览', '生成預覽')}
    >
      {disconnected && (
        <p role="status">
          {mediaText(
            'Task status is unconfirmed. Waiting for an update…',
            '任务状态待确认，正在等待更新…',
            '任務狀態待確認，正在等待更新…'
          )}
        </p>
      )}
      {selectedJobId && (
        <button type="button" className="text-sm underline" onClick={onShowAll}>
          {mediaText('All generation jobs', '查看全部生成任务', '查看全部生成任務')}
        </button>
      )}
      {selectedJobId && !visibleJobs.length && !disconnected && (
        <p role="status">{mediaText('Waiting for job status…', '等待读取任务状态…', '等候讀取任務狀態…')}</p>
      )}
      {visibleJobs.map((job) => (
        <MediaJobPreview key={job.job_id} scope={scope} job={job} disconnected={disconnected} />
      ))}
    </section>
  );
}
