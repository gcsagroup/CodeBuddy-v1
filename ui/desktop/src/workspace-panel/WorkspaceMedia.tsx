import { chatImageDrag } from './chatImageDrag';
import { useState, useRef, useEffect, type ComponentRef } from 'react';
import { useIntl } from '../i18n';
import { panelMessages as m } from './workspacePanelMessages';
import type { PanelMedia } from './workspacePanelTypes';
import { openWorkspaceFile, type WorkspaceFileTarget } from './workspaceFilePanel';
import { ImageLightbox } from '../components/ImagePreview';
import { Dialog, DialogContent, DialogTitle } from '../components/ui/dialog';
import { Download, ExternalLink, Maximize2, PanelRight } from 'lucide-react';
import '../components/media-cards.css';

export function WorkspaceMedia({
  media,
  title,
  thumbnail = false,
  target,
}: {
  media: PanelMedia;
  title: string;
  thumbnail?: boolean;
  target?: WorkspaceFileTarget;
}) {
  const intl = useIntl();
  const [failedMedia, setFailedMedia] = useState<PanelMedia>();
  const [expandedMedia, setExpandedMedia] = useState<PanelMedia>();
  const video = useRef<ComponentRef<'video'>>(null);
  useEffect(() => {
    const player = video.current;
    return () => {
      player?.pause();
    };
  }, [media.url]);
  const returnFocus = useRef<HTMLElement | null>(null);
  const playhead = useRef(0);
  const actions = target && (
    <span className="media-actions">
      <button
        type="button"
        title={intl.formatMessage({ id: 'workspaceMedia.openInSidePanel', defaultMessage: 'Open in side panel' })}
        aria-label={intl.formatMessage({ id: 'workspaceMedia.openInSidePanel', defaultMessage: 'Open in side panel' })}
        onClick={() => {
          setExpandedMedia(undefined);
          openWorkspaceFile(target);
        }}
      >
        <PanelRight size={16} />
      </button>
      <button
        type="button"
        title={intl.formatMessage({ id: 'workspaceMedia.saveAs', defaultMessage: 'Save as' })}
        aria-label={intl.formatMessage({ id: 'workspaceMedia.saveAs', defaultMessage: 'Save as' })}
        onClick={() => openWorkspaceFile({ ...target, action: 'save-as' })}
      >
        <Download size={16} />
      </button>
      <button
        type="button"
        title={intl.formatMessage({ id: 'workspaceMedia.openExternally', defaultMessage: 'Open externally' })}
        aria-label={intl.formatMessage({ id: 'workspaceMedia.openExternally', defaultMessage: 'Open externally' })}
        onClick={() => openWorkspaceFile({ ...target, action: 'open-external' })}
      >
        <ExternalLink size={16} />
      </button>
    </span>
  );
  if (failedMedia === media) return <span role="status">{intl.formatMessage(m.mediaFailed)}</span>;
  const style = {
    maxWidth: '100%',
    maxHeight: thumbnail ? 180 : '100%',
    objectFit: 'contain' as const,
  };
  return media.kind === 'video' ? (
    <span className="media-view">
      <video
        ref={video}
        key={media.url}
        src={media.url}
        aria-label={title}
        controls={!thumbnail}
        muted={thumbnail}
        playsInline
        preload="metadata"
        style={style}
        onContextMenu={
          target
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                openWorkspaceFile({ ...target, action: 'file-menu', menuKind: 'video' });
              }
            : undefined
        }
        onError={(event) => {
          window.electron?.logInfo?.(
            JSON.stringify({
              tag: 'workspace_media_error',
              kind: media.kind,
              code: event.currentTarget.error?.code,
              message: event.currentTarget.error?.message,
            })
          );
          setFailedMedia(media);
        }}
      />
      {!thumbnail && (
        <span className="media-actions">
          <button
            type="button"
            aria-label={intl.formatMessage({ id: 'workspaceMedia.expandVideo', defaultMessage: 'Expand video' })}
            onClick={() => {
              playhead.current = video.current?.currentTime ?? 0;
              video.current?.pause();
              setExpandedMedia(media);
            }}
          >
            <Maximize2 size={16} />
            {intl.formatMessage({ id: 'workspaceMedia.expand', defaultMessage: 'Expand' })}
          </button>
          {actions}
        </span>
      )}
      <Dialog
        open={expandedMedia === media}
        onOpenChange={(open) => {
          if (!open) setExpandedMedia(undefined);
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          overlayClassName="bg-black/65 backdrop-blur-sm"
          className="flex h-[90vh] w-[94vw] max-w-[94vw] sm:max-w-[94vw] flex-col border-0 p-5 pt-12"
          onOpenAutoFocus={() => {
            returnFocus.current = document.activeElement as HTMLElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus?.({ preventScroll: true });
          }}
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          <video
            src={media.url}
            controls
            playsInline
            className="min-h-0 flex-1 rounded-xl object-contain"
            aria-label={title}
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = playhead.current;
            }}
            onTimeUpdate={(event) => {
              playhead.current = event.currentTarget.currentTime;
            }}
          />
          <span className="mx-auto">{actions}</span>
        </DialogContent>
      </Dialog>
    </span>
  ) : (
    <span className="media-view">
      <img
        {...chatImageDrag(target)}
        src={media.url}
        alt={title}
        loading="lazy"
        style={style}
        tabIndex={0}
        className="cursor-zoom-in rounded focus-visible:outline focus-visible:outline-2"
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            setExpandedMedia(media);
          }
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (target && (event.ctrlKey || event.metaKey))
            openWorkspaceFile({ ...target, action: 'open-external' });
          else {
            event.currentTarget.focus();
            setExpandedMedia(media);
          }
        }}
        onContextMenu={
          target
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                openWorkspaceFile({ ...target, action: 'file-menu', menuKind: 'image' });
              }
            : undefined
        }
        onError={() => setFailedMedia(media)}
      />
      {!thumbnail && actions}
      <ImageLightbox
        src={media.url}
        title={title}
        open={expandedMedia === media}
        actions={actions}
        onOpenChange={(open) => {
          if (!open) setExpandedMedia(undefined);
        }}
        onContextMenu={
          target
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                openWorkspaceFile({ ...target, action: 'file-menu', menuKind: 'image' });
              }
            : undefined
        }
      />
    </span>
  );
}
