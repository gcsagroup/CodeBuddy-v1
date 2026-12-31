import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Search } from 'lucide-react';
import { defineMessages, useIntl } from '../../i18n';
import { buttonVariants } from '../ui/button';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AgentAvatar, readAvatar } from './AgentAvatar';
import { useTeamText } from './teamMessages';
import { useAgentText } from './agentMessages';
import {
  agentAvatarCatalog,
  agentAvatarCategories,
  type AgentAvatarCategory,
  type CatalogAvatar,
} from './agentAvatarCatalog';

import { selectNativeText } from '../../utils/nativeLocalization';
import { presetArtwork } from './PresetArtwork';
import { portraitURL } from './partnerPortrait';

export const agentAvatarMessages = defineMessages({
  title: { id: 'agentAvatar.title', defaultMessage: 'Choose an avatar' },
  description: {
    id: 'agentAvatar.description',
    defaultMessage: 'Choose from {count} avatars, or keep a current or saved avatar.',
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
  loading: { id: 'agentAvatar.loading', defaultMessage: 'Preparing avatar…' },
  loadFailed: {
    id: 'agentAvatar.loadFailed',
    defaultMessage:
      'Could not load this avatar. Choose it again to retry, or choose another avatar.',
  },
});

type Partner = { id: string; category: 'partners'; number: number; url: string };
const partners = [...presetArtwork.values()].map<Partner>(({ icon }) => ({
  id: 'partner-' + icon, category: 'partners', number: icon+1, url: portraitURL(icon),
}));
const gallery = [...partners, ...agentAvatarCatalog];

type Selection =
  | { kind: 'saved'; value: string; label: string }
  | { kind: 'library'; avatar: CatalogAvatar | Partner; label: string };

const categories = [
  'all',
  'partners',
  'professional',
  'bots',
  'portraits',
  'animals',
  'abstract',
] as const;

export function AgentAvatarPicker({
  identity, teamId, slotId,
  value,
  avatars,
  onChange,
  onUpload,
  onClose,
}: {
  identity?: string;
  teamId?: string;
  slotId?: string;
  value: string;
  avatars: string[];
  onChange: (avatar: string) => void;
  onUpload: (file: File) => void;
  onClose: () => void;
}) {
  const intl = useIntl();
  const savedAvatars = [...new Set([value, ...avatars])];
  const [showSaved, setShowSaved] = useState(savedAvatars.length <= 6);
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
  const [category, setCategory] = useState<AgentAvatarCategory | 'partners' | 'all'>('all');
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

  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [category, query]);
  const normalized = query.trim().toLocaleLowerCase(intl.locale);
  const categoryName = (key: typeof categories[number]) => key === 'partners'
    ? selectNativeText(intl.locale, 'Partners', '伙伴头像', '夥伴頭像')
    : intl.formatMessage(key === 'all' ? agentAvatarMessages.all : agentAvatarCategories[key]);
  const avatarName = (avatar: CatalogAvatar | Partner) =>
    avatar.category === 'partners'
      ? selectNativeText(intl.locale, 'Partner ', '伙伴 ', '夥伴 ') + avatar.number
      : intl.formatMessage(avatar.name, { number: avatar.number });
  const visible = gallery.filter((avatar) => {
    const label = avatarName(avatar);
    return (
      (category === 'all' || avatar.category === category) &&
      (!normalized ||
        `${label} ${avatar.category==='partners'?'':avatar.name.defaultMessage} ${categoryName(avatar.category)}`
          .toLocaleLowerCase(intl.locale)
          .includes(normalized))
    );
  });
  const team = useTeamText();
  const agent = useAgentText();
  const upload = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [uploadState, setUploadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const ready = uploadState === 'idle' && (selection.kind === 'saved' || prepared?.selection === selection);
  const choose = (next: Selection) => {
    request.current++;
    setUploadState('idle');
    setLoadFailed(false);
    setSelection(next);
  };
  const previewFile = async (file: File) => {
    const id = ++request.current;
    setUploadState('loading');
    try {
      const value = await readAvatar(file, {
        invalid: agent('avatarHint'),
        processing: agent('actionFailed'),
      });
      if (id === request.current) choose({ kind: 'saved', value, label: team('uploadAvatar') });
    } catch {
      if (id === request.current) setUploadState('error');
    }
  };
  const avatarGrid = 'grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-0.5';
  const choiceClass = (selected: boolean) =>
    `studio-avatar-choice flex aspect-square min-w-0 items-center justify-center rounded-xl border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${selected ? 'border-blue-500 bg-blue-500/10' : 'border-transparent hover:bg-background-secondary'}`;

  return (
    <DialogContent className="flex h-[min(34rem,90dvh)] min-h-0 flex-col gap-3 p-4 sm:max-w-[46rem] sm:p-6">
      <DialogHeader className="mb-0 shrink-0 pr-6 text-left">
        <DialogTitle>{intl.formatMessage(agentAvatarMessages.title)}</DialogTitle>
        <DialogDescription>{intl.formatMessage(agentAvatarMessages.description, { count: gallery.length })}</DialogDescription>
      </DialogHeader>
      <div className="flex shrink-0 items-stretch gap-3">
        <label className="relative block min-w-0 flex-1">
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
        <button
          type="button"
          className={buttonVariants({ variant: 'outline', className: 'h-auto shrink-0' })}
          aria-label={team('uploadAvatar')}
          onClick={() => upload.current?.click()}
        >
          <ImagePlus aria-hidden="true" />
          <span className="hidden sm:inline">{team('uploadAvatar')}</span>
        </button>
        <input
          ref={upload}
          type="file"
          hidden
          aria-label={team('avatarFile')}
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void previewFile(file);
          }}
        />
      </div>
      <div
        className="flex max-h-24 shrink-0 flex-wrap gap-1.5 overflow-y-auto p-1"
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
            {categoryName(key)}
          </button>
        ))}
      </div>
      <p role="status" className="shrink-0 text-xs text-text-secondary">
        {intl.formatMessage(agentAvatarMessages.resultCount, { count: visible.length })}
      </p>
      <div ref={results} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-1 [scrollbar-gutter:stable]">
        {!normalized && category === 'all' && (
          <div role="group" aria-label={intl.formatMessage(agentAvatarMessages.saved)}>
            <button
              type="button"
              aria-expanded={showSaved}
              className="mb-2 flex items-center gap-1 rounded-md px-1 py-1 text-xs text-text-secondary hover:bg-background-secondary"
              onClick={() => setShowSaved((shown) => !shown)}
            >
              {intl.formatMessage(agentAvatarMessages.saved)}
              <ChevronDown aria-hidden className={showSaved ? 'size-4 rotate-180' : 'size-4'} />
            </button>
            <div className={showSaved ? avatarGrid : 'hidden'}>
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
                    <AgentAvatar identity={avatar === value ? identity : undefined} teamId={teamId} slotId={slotId} avatar={avatar} className="size-12 text-4xl" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div
          role="group"
          aria-label={intl.formatMessage(agentAvatarMessages.library)}
          className={avatarGrid}
        >
          {visible.map((avatar) => {
            const label = avatarName(avatar);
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
                  className="size-12 object-contain"
                />
              </button>
            );
          })}
        </div>
        {!visible.length && (
          <p className="py-6 text-center text-sm text-text-secondary">
            {intl.formatMessage(agentAvatarMessages.empty)}
          </p>
        )}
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
            <AgentAvatar identity={selection.value === value ? identity : undefined} teamId={teamId} slotId={slotId} avatar={selection.value} className="size-8 text-2xl" />
          )}
          <span className="sr-only" aria-live="polite">{selection.label}</span>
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
        {uploadState !== 'idle' ? (
          <p role={uploadState === 'error' ? 'alert' : 'status'} className="w-full text-xs text-text-secondary">
            {uploadState === 'error' ? agent('avatarHint') : intl.formatMessage(agentAvatarMessages.loading)}
          </p>
        ) : selection.kind === 'library' && !ready && (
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
