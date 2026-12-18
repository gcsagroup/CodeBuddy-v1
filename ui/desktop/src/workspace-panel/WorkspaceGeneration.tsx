import { useIntl, defineMessages } from '../i18n';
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
const stages: Record<string, { id: string; defaultMessage: string }> = defineMessages({
  prepare: { id: 'workspaceGeneration.preparingGeneration', defaultMessage: 'Preparing generation' },
  reference: { id: 'workspaceGeneration.loadingReferenceImages', defaultMessage: 'Loading reference images' },
  encode: { id: 'workspaceGeneration.preparingPromptAndConditioning', defaultMessage: 'Preparing prompt and conditioning' },
  model: { id: 'workspaceGeneration.loadingModel', defaultMessage: 'Loading model' },
  clip: { id: 'workspaceGeneration.loadingTextEncoder', defaultMessage: 'Loading text encoder' },
  sample: { id: 'workspaceGeneration.sampling', defaultMessage: 'Sampling' },
  decode: { id: 'workspaceGeneration.decodingFrames', defaultMessage: 'Decoding frames' },
  audio: { id: 'workspaceGeneration.decodingAudio', defaultMessage: 'Decoding audio' },
  video: { id: 'workspaceGeneration.encodingVideo', defaultMessage: 'Encoding video' },
  download: { id: 'workspaceGeneration.downloadingOutput', defaultMessage: 'Downloading output' },
  save: { id: 'workspaceGeneration.savingOutput', defaultMessage: 'Saving output' },
});
const statuses: Record<string, { id: string; defaultMessage: string }> = defineMessages({
  preparing: { id: 'workspaceGeneration.preparing', defaultMessage: 'Preparing' },
  queued: { id: 'workspaceGeneration.queued', defaultMessage: 'Queued' },
  running: { id: 'workspaceGeneration.generating', defaultMessage: 'Generating' },
  completed: { id: 'workspaceGeneration.completed', defaultMessage: 'Completed' },
  failed: { id: 'workspaceGeneration.failed', defaultMessage: 'Failed' },
  cancelled: { id: 'workspaceGeneration.cancelled', defaultMessage: 'Cancelled' },
  unavailable: { id: 'workspaceGeneration.statusUnavailable', defaultMessage: 'Status unavailable' },
  submission_unknown: { id: 'workspaceGeneration.confirmingSubmission', defaultMessage: 'Confirming submission' },
});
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
  const intl = useIntl();
  const [media, setMedia] = useState<PanelMedia>();
  const [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNotice, setCancelNotice] = useState('');
  const terminal = ['completed', 'failed', 'cancelled'].includes(job.status);
  const cancelledNotice = intl.formatMessage({ id: 'workspaceGeneration.generationCancelledThisServiceCannotResumeFrom', defaultMessage: 'Generation cancelled. This service cannot resume from an intermediate frame; generating again starts a new job.' });
  const completedNotice = intl.formatMessage({ id: 'workspaceGeneration.alreadyCompletedTheSavedResultIsKept', defaultMessage: 'Already completed; the saved result is kept.' });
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
              ? intl.formatMessage({ id: 'workspaceGeneration.video', defaultMessage: 'Video' })
              : intl.formatMessage({ id: 'workspaceGeneration.image', defaultMessage: 'Image' }))}
        </strong>
        <span role="status">
          {job.status === 'completed' ? '✓ ' : ''}
          {status ? intl.formatMessage(status) : job.status}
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
                  : intl.formatMessage({ id: 'workspaceGeneration.cancellationIsNotConfirmedTheServiceMay', defaultMessage: 'Cancellation is not confirmed. The service may still be generating; continue checking this task instead of submitting another one.' }));
            } catch {
              setCancelNotice(intl.formatMessage({ id: 'workspaceGeneration.couldNotConfirmCancellationKeepThisTask', defaultMessage: 'Could not confirm cancellation. Keep this task and check its status again.' }));
            } finally { setCancelling(false); }
          }}>{cancelling ? intl.formatMessage({ id: 'workspaceGeneration.cancelling', defaultMessage: 'Cancelling…' }) : intl.formatMessage({ id: 'workspaceGeneration.cancelGeneration', defaultMessage: 'Cancel generation' })}</button>
          <span>{intl.formatMessage({ id: 'workspaceGeneration.thisPanelKeepsCheckingSubmittedJobsContinue', defaultMessage: 'This panel keeps checking submitted jobs. Continue here to retrieve the same result.' })}</span>
        </div>
      )}
      {currentCancelNotice && <p role="status" className="mb-3 text-sm text-text-secondary">{currentCancelNotice}</p>}
      {active && (
        <p className="mb-3 text-xs text-text-secondary">
          {intl.formatMessage({ id: 'workspaceGeneration.elapsed', defaultMessage: 'Elapsed' })} {elapsedText(now - Date.parse(job.created_at))}
          {typeof job.queue_position === 'number' &&
            ` · ${intl.formatMessage({ id: 'workspaceGeneration.queuePosition', defaultMessage: 'Queue position' })} ${job.queue_position}`}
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
              ? intl.formatMessage({ id: 'workspaceGeneration.previewFileUnavailable', defaultMessage: 'Preview file unavailable' })
              : intl.formatMessage({ id: 'workspaceGeneration.loadingPreview', defaultMessage: 'Loading preview…' })}
          </p>
        )
      ) : (
        <>
          {active && (
            <>
              {stage && <p className="mb-3 text-sm text-text-secondary">{intl.formatMessage(stage)}</p>}
              <div
                className="generation-wait bg-background-secondary"
                data-testid="generation-wait"
                aria-label={intl.formatMessage({ id: 'workspaceGeneration.waitingForGeneration', defaultMessage: 'Waiting for generation' })}
              >
                <div className="generation-wait-dots" aria-hidden="true" />
                <div className="generation-wait-sweep" aria-hidden="true" />
                <span
                  className="generation-wait-badge bg-background-primary text-text-primary"
                  role={progress === undefined ? undefined : 'progressbar'}
                  aria-label={
                    progress === undefined
                      ? undefined
                      : intl.formatMessage({ id: 'workspaceGeneration.currentNodeProgress', defaultMessage: 'Current node progress' })
                  }
                  aria-valuemin={progress === undefined ? undefined : 0}
                  aria-valuemax={progress === undefined ? undefined : 100}
                  aria-valuenow={progress}
                >
                  {progress === undefined
                    ? intl.formatMessage({ id: 'workspaceGeneration.pleaseWait', defaultMessage: 'Please wait' })
                    : `${progress}%`}
                </span>
              </div>
              {progress !== undefined && (
                <p className="mt-2 text-xs text-text-secondary">
                  {intl.formatMessage({ id: 'workspaceGeneration.currentStage', defaultMessage: 'Current stage' })} · {live.step} / {live.total}
                </p>
              )}
              {quiet && (
                <div
                  className="mt-3 rounded-lg border border-border-primary bg-background-secondary p-3 text-xs text-text-secondary"
                  data-testid="generation-quiet"
                >
                  <p className="font-medium text-text-primary">
                    {intl.formatMessage({ id: 'workspaceGeneration.noNewProgressFor', defaultMessage: 'No new progress for' })}{' '}
                    {elapsedText(progressAge)}
                  </p>
                  <p className="mt-1">
                    {intl.formatMessage({ id: 'workspaceGeneration.theServerStillListsThisJobAs', defaultMessage: 'The server still lists this job as running. This may be slow computation or a stall; the connection alone cannot distinguish them. Check server logs and resource usage before retrying.' })}
                  </p>
                </div>
              )}
            </>
          )}
          {(!live.connected || job.observation_error) &&
            !['failed', 'cancelled'].includes(job.status) && (
              <p className="mt-2 text-xs text-text-secondary">
                {intl.formatMessage({ id: 'workspaceGeneration.reconnectingToProgressUpdatesTheJobIs', defaultMessage: 'Reconnecting to progress updates; the job is not resubmitted.' })}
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
  const intl = useIntl();
  const visibleJobs = selectedJobId ? jobs.filter(job => job.job_id === selectedJobId) : jobs;
  return (
    <section
      className="min-h-0 flex-1 space-y-4 overflow-auto p-4"
      aria-label={intl.formatMessage({ id: 'workspaceGeneration.generationPreview', defaultMessage: 'Generation preview' })}
    >
      {disconnected && (
        <p role="status">
          {intl.formatMessage({ id: 'workspaceGeneration.taskStatusIsUnconfirmedWaitingForAn', defaultMessage: 'Task status is unconfirmed. Waiting for an update…' })}
        </p>
      )}
      {selectedJobId && (
        <button type="button" className="text-sm underline" onClick={onShowAll}>
          {intl.formatMessage({ id: 'workspaceGeneration.allGenerationJobs', defaultMessage: 'All generation jobs' })}
        </button>
      )}
      {selectedJobId && !visibleJobs.length && !disconnected && (
        <p role="status">{intl.formatMessage({ id: 'workspaceGeneration.waitingForJobStatus', defaultMessage: 'Waiting for job status…' })}</p>
      )}
      {visibleJobs.map((job) => (
        <MediaJobPreview key={job.job_id} scope={scope} job={job} disconnected={disconnected} />
      ))}
    </section>
  );
}
