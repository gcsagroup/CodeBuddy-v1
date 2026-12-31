import { useContext } from 'react';
import { AnimatedPortraits, PresetArtwork, artworkFor } from './PresetArtwork';
import { CodeBuddyMark } from '../CodeBuddyMark';

export function AgentAvatar({
  avatar,
  identity,
  teamId,
  slotId,
  snapshotName,
  className: size = 'size-8',
}: {
  avatar: string;
  identity?: string;
  teamId?: string;
  slotId?: string;
  snapshotName?: string;
  className?: string;
}) {
  const className = useContext(AnimatedPortraits) ? size + ' studio-avatar' : size;
  if (avatar === 'app-logo') return <CodeBuddyMark className={className} />;
  if (avatar.startsWith('data:image/png;base64,'))
    return (
      <img
        src={avatar}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={className + ' rounded-md object-cover'}
      />
    );
  const art = artworkFor(identity, avatar, teamId, slotId, snapshotName);
  if (art) return <PresetArtwork art={art} className={className} />;
  return (
    <span aria-hidden="true" className={className + ' inline-flex items-center justify-center'}>
      {avatar}
    </span>
  );
}

export async function readAvatar(
  file: File,
  messages: { invalid: string; processing: string }
): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error(messages.invalid);
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(messages.processing);
    const side = Math.min(image.width, image.height);
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      128,
      128
    );
    return canvas.toDataURL('image/png');
  } finally {
    image.close();
  }
}
