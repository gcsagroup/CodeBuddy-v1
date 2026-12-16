import {
  ChartColumn, Compass, CodeXml, FilePenLine, GitBranch, Layers3, PanelsTopLeft,
  PenTool, ScanSearch, ShieldCheck, UsersRound, GitPullRequest, Cable, Gauge, BookOpen,
  PanelsLeftBottom, ClipboardCheck, type LucideIcon,
} from 'lucide-react';

type Artwork = { avatar: string; icon: LucideIcon; ink: string; mist: string; team?: boolean };

// Match the shipped identity AND its original avatar. Never reinterpret a user's emoji.
export const presetArtwork = new Map<string, Artwork>([
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de1', { avatar: '🤖', icon: CodeXml, ink: '#3156cc', mist: '#dce8ff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de2', { avatar: '🦊', icon: PanelsTopLeft, ink: '#06736e', mist: '#c7f3eb' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de3', { avatar: '🎨', icon: PenTool, ink: '#8f3bb7', mist: '#f1dfff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de4', { avatar: '🌱', icon: Layers3, ink: '#b44f13', mist: '#ffe7cb' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de5', { avatar: '🔬', icon: ChartColumn, ink: '#096b9d', mist: '#d2edff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de6', { avatar: '📚', icon: FilePenLine, ink: '#ab3761', mist: '#ffdeea' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de7', { avatar: '🧭', icon: Compass, ink: '#4e48b9', mist: '#e4e2ff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de8', { avatar: '🧠', icon: GitBranch, ink: '#795330', mist: '#f6e7ce' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2de9', { avatar: '🔬', icon: ShieldCheck, ink: '#147453', mist: '#cef1da' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dea', { avatar: '🦉', icon: GitPullRequest, ink: '#6535ad', mist: '#ebdfff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2deb', { avatar: '🌍', icon: Cable, ink: '#056c93', mist: '#cbf0ff' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2dec', { avatar: '📊', icon: Gauge, ink: '#aa4711', mist: '#ffe3cc' }],
  ['99e4f2a0-20aa-4ed6-b5c1-44405f0b2ded', { avatar: '🧑‍🏫', icon: BookOpen, ink: '#0b7164', mist: '#d3f3e5' }],
  ['842317d0-686a-4aae-969d-606d22000001', { avatar: '🛠️', icon: UsersRound, ink: '#364cc0', mist: '#dae4ff', team: true }],
  ['842317d0-686a-4aae-969d-606d22000002', { avatar: '🔬', icon: ScanSearch, ink: '#096e67', mist: '#c4f0e4', team: true }],
  ['842317d0-686a-4aae-969d-606d22000003', { avatar: '🧑‍🎨', icon: PanelsLeftBottom, ink: '#964088', mist: '#f7ddf6', team: true }],
  ['842317d0-686a-4aae-969d-606d22000004', { avatar: '🎯', icon: ClipboardCheck, ink: '#346044', mist: '#d7f2d4', team: true }],
]);

export function PresetArtwork({ art, className }: { art: Artwork; className: string }) {
  const Icon = art.icon;
  return (
    <svg aria-hidden="true" focusable="false" className={className + ' agent-artwork'} viewBox="0 0 48 48">
      <rect width="48" height="48" rx="14" fill={art.mist} />
      {art.team && (
        <>
          <rect x="7" y="10" width="32" height="30" rx="9" fill={art.ink} opacity=".34" transform="rotate(-12 23 25)" />
          <rect x="9" y="9" width="31" height="31" rx="9" fill={art.ink} />
        </>
      )}
      <Icon x={art.team ? 13 : 11} y={art.team ? 13 : 11} size={art.team ? 23 : 26} strokeWidth={1.9} color={art.team ? '#fff' : art.ink} />
    </svg>
  );
}
