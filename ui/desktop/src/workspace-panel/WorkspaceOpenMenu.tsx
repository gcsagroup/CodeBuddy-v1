import { useRef, useState } from 'react';
import { AppWindow, ChevronDown, Code2, Ellipsis, FolderOpen, FolderSearch, LoaderCircle } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { useIntl } from '../i18n';
import { panelMessages as m } from './workspacePanelMessages';
import type { PanelOpenItem, PanelScope } from './workspacePanelTypes';

interface OpenProps {
  scope: PanelScope;
  path: string;
  reference?: boolean;
  line?: number;
}

export function WorkspaceOpenMenu(props: OpenProps) {
  const { scope, path, reference, line } = props;
  return <OpenMenu key={JSON.stringify([scope.sessionId, scope.root, path, reference, line])} {...props} />;
}

const icons = { editor: Code2, folder: FolderOpen, other: Ellipsis, reveal: FolderSearch };

function OpenMenu({ scope, path, reference, line }: OpenProps) {
  const intl = useIntl();
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<PanelOpenItem[]>();
  const [error, setError] = useState('');
  const generation = useRef(0);

  async function onOpenChange(visible: boolean) {
    const current = ++generation.current;
    if (!visible) return;
    setError('');
    setItems(undefined);
    try {
      const reply = await window.electron.workspacePanel({
        scope, action: 'list-open-targets', path, reference,
      });
      if (current === generation.current) setItems(reply.openItems ?? []);
    } catch (reason) {
      if (current === generation.current) setItems([{ label: String(reason) }]);
    }
  }

  async function open(choiceId?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await window.electron.workspacePanel({
        scope, action: 'open-target', path, reference, line, choiceId,
      });
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wb-target-open">
      <div className="wb-open-button">
        <button
          disabled={busy}
          title={intl.formatMessage(m.openDocument)}
          aria-label={intl.formatMessage(m.openDocument)}
          onClick={() => void open()}
        >
          {busy ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <FolderOpen size={16} />}
        </button>
        <DropdownMenu modal={false} onOpenChange={onOpenChange}>
          <DropdownMenuTrigger asChild>
            <button
              disabled={busy}
              title={intl.formatMessage(m.openWith)}
              aria-label={intl.formatMessage(m.openWith)}
            >
              <ChevronDown size={12} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="wb-open-menu" align="end" collisionPadding={8}>
            {!items && (
              <div role="status" className="flex items-center gap-2 px-2.5 py-2 text-xs text-text-secondary">
                <LoaderCircle size={16} className="motion-safe:animate-spin" />
                {intl.formatMessage(m.loading)}
              </div>
            )}
            {items?.map(({ id, label, icon, kind }) => {
              const Icon = kind ? icons[kind] : AppWindow;
              return (
                <div key={id ?? label}>
                  {kind === 'reveal' && <DropdownMenuSeparator />}
                  <DropdownMenuItem disabled={!id} onSelect={() => id && void open(id)}>
                    {icon?.startsWith('data:image/png;base64,') ? (
                      <img src={icon} alt="" className="size-4 shrink-0" />
                    ) : (
                      <Icon size={16} />
                    )}
                    <span className="truncate" title={label}>{label}</span>
                  </DropdownMenuItem>
                </div>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error && (
        <div className="wb-open-error" role="alert">
          {error}
          <button onClick={() => setError('')} aria-label={intl.formatMessage(m.close)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
