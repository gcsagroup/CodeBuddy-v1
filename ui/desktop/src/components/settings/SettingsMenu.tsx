import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { defineMessages, useIntl } from '../../i18n';

const messages = defineMessages({
  back: { id: 'settingsMenu.back', defaultMessage: 'Back to menu' },
  unsaved: { id: 'promptsSettings.unsavedChanges', defaultMessage: 'You have unsaved changes' },
});

export default function SettingsMenu({
  items,
  visible = true,
  groups,
}: {
  visible?: boolean;
  groups?: { title: string; ids: string[] }[];
  items: {
    id: string;
    title: string;
    description: string;
    icon: ReactNode;
    content: ReactNode;
    dirty?: boolean;
    keepAlive?: boolean;
    hideBack?: boolean;
  }[];
}) {
  const intl = useIntl();
  const id = useId();
  const [active, setActive] = useState<string | null>(null);
  const [visited, setVisited] = useState<string[]>([]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const headings = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (visible && active) headings.current.get(active)?.focus();
  }, [active, visible]);
  const renderEntry = (item: (typeof items)[number]) => (
    <button
      key={item.id}
      data-entry={item.id}
      ref={(node) => {
        if (node) buttons.current.set(item.id, node);
        else buttons.current.delete(item.id);
      }}
      type="button"
      aria-label={item.title}
      aria-describedby={`${id}-${item.id}`}
      className="settings-entry"
      onClick={() => {
        setVisited((current) => (current.includes(item.id) ? current : [...current, item.id]));
        setActive(item.id);
      }}
    >
      <span aria-hidden className="settings-entry-icon">
        {item.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block min-w-0 text-sm font-semibold text-text-primary">{item.title}</span>
        <span
          id={`${id}-${item.id}`}
          className="settings-entry-description"
        >
          {item.dirty ? intl.formatMessage(messages.unsaved) : item.description}
        </span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-text-secondary"
        aria-hidden
      />
    </button>
  );
  return (
    <div className="@container space-y-4 pb-4">
      {groups ? (
        <div hidden={active !== null} className="runtime-overview">
          {groups.map((group, index) => (
            <section
              key={group.ids[0]}
              className={index === 0 ? 'runtime-feature' : 'runtime-group'}
            >
              <h3>{group.title}</h3>
              <div className="settings-entry-list">
                {group.ids
                  .map((key) => items.find((item) => item.id === key))
                  .filter((item) => item !== undefined)
                  .map(renderEntry)}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div
          hidden={active !== null}
          className="settings-entry-list"
        >
          {items.map(renderEntry)}
        </div>
      )}
      {items
        .filter(
          (item) => (item.keepAlive && visited.includes(item.id)) || (visible && active === item.id)
        )
        .map((item) => (
          // Preserve drafts only where requested. Modal owners unmount when hidden,
          // so late async results cannot open a portal over another settings page.
          <section
            key={item.id}
            hidden={!visible || active !== item.id}
            aria-label={item.title}
            data-detail={item.id}
            className="space-y-4"
          >
            <h3
              className="sr-only"
              tabIndex={-1}
              ref={(node) => {
                if (node) headings.current.set(item.id, node);
                else headings.current.delete(item.id);
              }}
            >
              {item.title}
            </h3>
            {!item.hideBack && (
              <button
                type="button"
                className="settings-back"
                onClick={() => {
                  setActive(null);
                  window.requestAnimationFrame(() => buttons.current.get(item.id)?.focus());
                }}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                {intl.formatMessage(messages.back)}
              </button>
            )}
            {item.content}
          </section>
        ))}
    </div>
  );
}
