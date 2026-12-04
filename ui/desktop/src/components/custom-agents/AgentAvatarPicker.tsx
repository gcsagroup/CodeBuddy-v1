import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { defineMessages, useIntl } from '../../i18n';
import { buttonVariants } from '../ui/button';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AgentAvatar } from './AgentAvatar';
import avatarLicense from '../../assets/agent-avatars/LICENSE-MICROSOFT.txt?raw';
import {
  agentAvatarCatalog,
  agentAvatarCategories,
  type AgentAvatarCategory,
  type CatalogAvatar,
} from './agentAvatarCatalog';

export const agentAvatarMessages = defineMessages({
  title: { id: 'agentAvatar.title', defaultMessage: 'Choose an avatar' },
  description: {
    id: 'agentAvatar.description',
    defaultMessage: 'Choose from 120 avatars, or keep a current or saved avatar.',
  },
  search: { id: 'agentAvatar.search', defaultMessage: 'Search avatars' },
  all: { id: 'agentAvatar.all', defaultMessage: 'All' },
  categories: { id: 'agentAvatar.categories', defaultMessage: 'Avatar categories' },
  library: { id: 'agentAvatar.library', defaultMessage: 'Avatar library' },
  saved: { id: 'agentAvatar.saved', defaultMessage: 'Current and saved avatars' },
  savedAvatar: { id: 'agentAvatar.savedAvatar', defaultMessage: 'Saved avatar {number}' },
  customImage: { id: 'agentAvatar.customImage', defaultMessage: 'Custom image {number}' },
  appLogo: { id: 'agentAvatar.appLogo', defaultMessage: 'CodeBuddy logo' },
  resultCount: { id: 'agentAvatar.resultCount', defaultMessage: '{count} matching avatars' },
  empty: {
    id: 'agentAvatar.empty',
    defaultMessage: 'No matching avatars. Try another search or category.',
  },
  cancel: { id: 'agentAvatar.cancel', defaultMessage: 'Cancel' },
  confirm: { id: 'agentAvatar.confirm', defaultMessage: 'Use this avatar' },
  attribution: {
    id: 'agentAvatar.attribution',
    defaultMessage: 'Microsoft Fluent Emoji · MIT license',
  },
  loading: { id: 'agentAvatar.loading', defaultMessage: 'Preparing avatar…' },
  loadFailed: {
    id: 'agentAvatar.loadFailed',
    defaultMessage:
      'Could not load this avatar. Choose it again to retry, or choose another avatar.',
  },
});

type Selection =
  | { kind: 'saved'; value: string; label: string }
  | { kind: 'library'; avatar: CatalogAvatar; label: string };

const categories = [
  'all',
  'people',
  'animals',
  'technology',
  'work',
  'nature',
  'expressions',
] as const;

export function AgentAvatarPicker({
  value,
  avatars,
  onChange,
  onUpload,
  onClose,
}: {
  value: string;
  avatars: string[];
  onChange: (avatar: string) => void;
  onUpload: (file: File) => void;
  onClose: () => void;
}) {
  const intl = useIntl();
  const savedAvatars = [...new Set([value, ...avatars])];
  const savedLabel = (avatar: string, index: number) =>
    avatar === 'app-logo'
      ? intl.formatMessage(agentAvatarMessages.appLogo)
      : intl.formatMessage(
          avatar.startsWith('data:image/')
            ? agentAvatarMessages.customImage
            : agentAvatarMessages.savedAvatar,
          { number: index + 1 }
        );
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AgentAvatarCategory | 'all'>('all');
  const [selection, setSelection] = useState<Selection>(() => ({
    kind: 'saved',
    value,
    label: savedLabel(value, 0),
  }));
  const [prepared, setPrepared] = useState<{ selection: Selection; file: File }>();
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (selection.kind !== 'library') return;
    let cancelled = false;
    const { avatar } = selection;
    // Prepare before confirmation: the existing editor owner guard must capture
    // the team/member when the user confirms, rather than after an asset fetch.
    const image = new window.Image();
    image.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(image, 0, 0);
        canvas.toBlob((blob) => {
          if (cancelled) return;
          if (blob)
            setPrepared({
              selection,
              file: new File([blob], `${avatar.id}.png`, { type: 'image/png' }),
            });
          else setLoadFailed(true);
        }, 'image/png');
      } catch {
        if (!cancelled) setLoadFailed(true);
      }
    };
    image.onerror = () => {
      if (!cancelled) setLoadFailed(true);
    };
    image.src = avatar.url;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, [selection]);

  const normalized = query.trim().toLocaleLowerCase(intl.locale);
  const visible = agentAvatarCatalog.filter((avatar) => {
    const label = intl.formatMessage(avatar.name);
    return (
      (category === 'all' || avatar.category === category) &&
      (!normalized ||
        `${label} ${avatar.name.defaultMessage} ${intl.formatMessage(agentAvatarCategories[avatar.category])}`
          .toLocaleLowerCase(intl.locale)
          .includes(normalized))
    );
  });
  const ready = selection.kind === 'saved' || prepared?.selection === selection;
  const choose = (next: Selection) => {
    setLoadFailed(false);
    setSelection(next);
  };
  const choiceClass = (selected: boolean) =>
    `flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-center text-xs leading-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-primary ${selected ? 'border-text-primary bg-background-secondary' : 'border-transparent bg-background-secondary/60 hover:border-border-primary'}`;

  return (
    <DialogContent className="flex max-h-[min(44rem,90dvh)] min-h-0 flex-col gap-3 p-4 sm:max-w-[46rem] sm:p-6">
      <DialogHeader className="mb-0 shrink-0 pr-6 text-left">
        <DialogTitle>{intl.formatMessage(agentAvatarMessages.title)}</DialogTitle>
        <DialogDescription>{intl.formatMessage(agentAvatarMessages.description)}</DialogDescription>
      </DialogHeader>
      <label className="relative block shrink-0">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label={intl.formatMessage(agentAvatarMessages.search)}
          placeholder={intl.formatMessage(agentAvatarMessages.search)}
          className="w-full min-w-0 rounded-lg border border-border-primary bg-background-primary py-2 pr-3 pl-9 text-sm focus:outline-none focus:ring-2 focus:ring-border-tertiary"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div
        className="flex shrink-0 gap-2 overflow-x-auto p-1"
        role="group"
        aria-label={intl.formatMessage(agentAvatarMessages.categories)}
      >
        {categories.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={category === key}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-text-primary ${category === key ? 'border-text-primary bg-background-secondary' : 'border-border-primary hover:bg-background-secondary'}`}
            onClick={() => setCategory(key)}
          >
            {intl.formatMessage(
              key === 'all' ? agentAvatarMessages.all : agentAvatarCategories[key]
            )}
          </button>
        ))}
      </div>
      <p role="status" className="shrink-0 text-xs text-text-secondary">
        {intl.formatMessage(agentAvatarMessages.resultCount, { count: visible.length })}
      </p>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1">
        {!normalized && category === 'all' && (
          <div role="group" aria-label={intl.formatMessage(agentAvatarMessages.saved)}>
            <p className="mb-2 text-xs text-text-secondary">
              {intl.formatMessage(agentAvatarMessages.saved)}
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-2">
              {savedAvatars.map((avatar, index) => {
                const label = savedLabel(avatar, index);
                return (
                  <button
                    key={avatar}
                    type="button"
                    aria-label={label}
                    aria-pressed={selection.kind === 'saved' && selection.value === avatar}
                    className={choiceClass(
                      selection.kind === 'saved' && selection.value === avatar
                    )}
                    onClick={() => choose({ kind: 'saved', value: avatar, label })}
                  >
                    <AgentAvatar avatar={avatar} className="size-9 text-3xl" />
                    <span className="line-clamp-2 break-words">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div
          role="group"
          aria-label={intl.formatMessage(agentAvatarMessages.library)}
          className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-2"
        >
          {visible.map((avatar) => {
            const label = intl.formatMessage(avatar.name);
            const selected = selection.kind === 'library' && selection.avatar.id === avatar.id;
            return (
              <button
                key={avatar.id}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                className={choiceClass(selected)}
                onClick={() => choose({ kind: 'library', avatar, label })}
              >
                <img
                  src={avatar.url}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  loading="lazy"
                  className="size-9 object-contain"
                />
                <span className="line-clamp-2 break-words">{label}</span>
              </button>
            );
          })}
        </div>
        {!visible.length && (
          <p className="py-6 text-center text-sm text-text-secondary">
            {intl.formatMessage(agentAvatarMessages.empty)}
          </p>
        )}
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-text-primary">
            {intl.formatMessage(agentAvatarMessages.attribution)}
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-sans leading-5">
            {avatarLicense}
          </pre>
        </details>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border-primary pt-3">
        <div className="flex min-w-0 items-center gap-2">
          {selection.kind === 'library' ? (
            <img
              src={selection.avatar.url}
              alt=""
              aria-hidden="true"
              className="size-8 object-contain"
            />
          ) : (
            <AgentAvatar avatar={selection.value} className="size-8 text-2xl" />
          )}
          <span className="text-xs text-text-secondary">{selection.label}</span>
        </div>
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            onClick={onClose}
          >
            {intl.formatMessage(agentAvatarMessages.cancel)}
          </button>
          <button
            type="button"
            className={buttonVariants({ variant: 'default', size: 'sm' })}
            disabled={!ready}
            onClick={() => {
              if (selection.kind === 'saved') onChange(selection.value);
              else if (prepared?.selection === selection) onUpload(prepared.file);
              else return;
              onClose();
            }}
          >
            {intl.formatMessage(agentAvatarMessages.confirm)}
          </button>
        </div>
        {selection.kind === 'library' && !ready && (
          <p role={loadFailed ? 'alert' : 'status'} className="w-full text-xs text-text-secondary">
            {intl.formatMessage(
              loadFailed ? agentAvatarMessages.loadFailed : agentAvatarMessages.loading
            )}
          </p>
        )}
      </div>
    </DialogContent>
  );
}
