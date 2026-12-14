import {
  ChartColumn, Compass, CodeXml, FilePenLine, GitBranch, Layers3, PanelsTopLeft,
  PenTool, ScanSearch, ShieldCheck, UsersRound, type LucideIcon,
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
  ['842317d0-686a-4aae-969d-606d22000001', { avatar: '🛠️', icon: UsersRound, ink: '#364cc0', mist: '#dae4ff', team: true }],
  ['842317d0-686a-4aae-969d-606d22000002', { avatar: '🔬', icon: ScanSearch, ink: '#096e67', mist: '#c4f0e4', team: true }],
]);

export function PresetArtwork({ art, className }: { art: Artwork; className: string }) {
  const Icon = art.icon;
  return (
    <svg aria-hidden="true" focusable="false" className={className + ' agent-artwork'} viewBox="0 0 48 48">
      <rect width="48" height="48" rx="14" fill={art.mist} />
      <path d="M3 35 Q21 45 46 17 V33 Q46 46 33 46 H15 Q5 46 3 35" fill={art.ink} opacity=".1" />
      {art.team && <rect x="7" y="10" width="32" height="30" rx="9" fill={art.ink} opacity=".34" transform="rotate(-12 23 25)" />}
      <rect x="9" y="9" width="31" height="31" rx="9" fill={art.team ? art.ink : '#fff'} />
      <Icon x="13" y="13" size={23} strokeWidth={2.15} color={art.team ? '#fff' : art.ink} />
    </svg>
  );
}
