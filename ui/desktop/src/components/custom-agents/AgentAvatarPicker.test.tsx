/* global HTMLImageElement, BlobCallback, CanvasRenderingContext2D */
import { IntlProvider } from 'react-intl';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentTeamAvatarEditor } from './AgentTeamAvatarEditor';

let candidates: HTMLImageElement[];
let pendingBlobs: BlobCallback[];
let autoBlob: boolean;
let failNextImage: boolean;
beforeEach(() => {
  candidates = [];
  pendingBlobs = [];
  autoBlob = true;
  failNextImage = false;
  vi.stubGlobal(
    'Image',
    vi.fn(function () {
      const image = document.createElement('img');
      Object.defineProperties(image, {
        naturalWidth: { value: 256 },
        naturalHeight: { value: 256 },
      });
      candidates.push(image);
      const failed = failNextImage;
      failNextImage = false;
      window.queueMicrotask(() => image.dispatchEvent(new Event(failed ? 'error' : 'load')));
      return image;
    })
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
    if (autoBlob) callback(new Blob(['png-bytes'], { type: 'image/png' }));
    else pendingBlobs.push(callback);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount() {
  const onChange = vi.fn();
  const onUpload = vi.fn();
  const view = render(
    <IntlProvider locale="en">
      <AgentTeamAvatarEditor
        value="app-logo"
        avatars={['app-logo', '🦊', 'data:image/png;base64,dGVzdA==']}
        onChange={onChange}
        onUpload={onUpload}
      />
    </IntlProvider>
  );
  return { ...view, onChange, onUpload, user: userEvent.setup() };
}

it('opens new local artwork and confirms only the selected robot', async () => {
  const { user, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  await user.click(screen.getByRole('button', { name: 'Robots' }));
  const robot = screen.getByRole('button', { name: 'Robot 1' });
  expect(robot).toHaveTextContent(/^$/);
  expect(robot.querySelector('img')?.src).toContain('avatar-229.png');
  await user.click(robot);
  await user.click(screen.getByRole('button', { name: 'Use this avatar' }));
  expect(onUpload.mock.calls[0][0].name).toBe('avatar-229.png');
});

it('filters new partners and the 204 existing avatars by category and search without applying a selection', async () => {
  const { user, onChange, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  const dialog = screen.getByRole('dialog', { name: 'Choose an avatar' });
  const library = within(dialog).getByRole('group', { name: 'Avatar library' });
  expect(dialog).toHaveAccessibleDescription(/243 avatars/);
  expect(within(library).getAllByRole('button')).toHaveLength(204 + 39);
  await user.click(within(dialog).getByRole('button', { name: 'Partners' }));
  expect(within(library).getAllByRole('button')).toHaveLength(39);
  expect(within(library).getByRole('button', { name: 'Partner 3' }).querySelector('img')?.src)
    .toMatch(/^data:image\/svg\+xml/);
  await user.click(within(dialog).getByRole('button', { name: 'Animal companions' }));
  expect(within(dialog).getByRole('button', { name: 'Animal companions' })).toHaveFocus();
  expect(within(library).getAllByRole('button')).toHaveLength(24);
  await user.type(within(dialog).getByRole('searchbox'), 'fox');
  expect(within(library).getAllByRole('button')).toHaveLength(1);
  await user.click(within(library).getByRole('button', { name: 'Fox' }));
  await waitFor(() =>
    expect(within(dialog).getByRole('button', { name: 'Use this avatar' })).toBeEnabled()
  );
  expect(onChange).not.toHaveBeenCalled();
  expect(onUpload).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onUpload).not.toHaveBeenCalled();
});

it('uploads a prepared PNG File only on confirmation and keeps the existing persistence contract', async () => {
  const { user, onChange, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  const confirm = screen.getByRole('button', { name: 'Use this avatar' });
  await waitFor(() => expect(confirm).toBeEnabled());
  await user.click(confirm);
  expect(onUpload).toHaveBeenCalledTimes(1);
  const file = onUpload.mock.calls[0][0];
  expect(file).toBeInstanceOf(File);
  expect(file.name).toBe('avatar-303.png');
  expect(file.type).toBe('image/png');
  expect(file.size).toBe(9);
  expect(candidates[0].src).toMatch(/avatar-303\.png/);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps app logo, emoji and custom images available in the picker', async () => {
  const { user, onChange, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  const saved = screen.getByRole('group', { name: 'Current and saved avatars' });
  expect(within(saved).getByRole('button', { name: 'CodeBuddy logo' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(within(saved).getByRole('button', { name: 'Custom image 3' })).toBeInTheDocument();
  await user.click(within(saved).getByRole('button', { name: 'Saved avatar 2' }));
  expect(onChange).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Use this avatar' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith('🦊');
  expect(candidates).toHaveLength(0);
  expect(screen.queryByLabelText('Avatar image file')).toBeNull();
  expect(onUpload).not.toHaveBeenCalled();
});

it('discards a pending candidate on Escape and restores the trigger without late upload', async () => {
  autoBlob = false;
  const { user, onUpload } = mount();
  const trigger = screen.getByRole('button', { name: 'Change avatar' });
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  expect(screen.getByRole('button', { name: 'Use this avatar' })).toBeDisabled();
  await user.click(screen.getByRole('searchbox'));
  await user.type(screen.getByRole('searchbox'), 'fox');
  await user.keyboard('{Escape}');
  expect(candidates[0].onload).toBeNull();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await waitFor(() => expect(trigger).toHaveFocus());
  await act(async () => pendingBlobs[0](new Blob(['late'])));
  expect(onUpload).not.toHaveBeenCalled();
});

it('keeps failed assets unapplied and allows retrying the same avatar', async () => {
  failNextImage = true;
  const { user, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this avatar');
  expect(screen.getByRole('button', { name: 'Use this avatar' })).toBeDisabled();
  expect(onUpload).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Use this avatar' })).toBeEnabled()
  );
  await user.click(screen.getByRole('button', { name: 'Use this avatar' }));
  expect(onUpload).toHaveBeenCalledTimes(1);
});

it('rejects a late conversion from a previous candidate and only confirms the latest candidate', async () => {
  autoBlob = false;
  const { user, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  await user.click(screen.getByRole('button', { name: 'Panda' }));
  await act(async () => pendingBlobs[0](new Blob(['old'])));
  expect(screen.getByRole('button', { name: 'Use this avatar' })).toBeDisabled();
  await act(async () => pendingBlobs[1](new Blob(['new'])));
  await user.click(screen.getByRole('button', { name: 'Use this avatar' }));
  expect(onUpload).toHaveBeenCalledTimes(1);
  expect(onUpload.mock.calls[0][0].name).toBe('avatar-304.png');
});

it('contains keyboard focus in the Radix picker and returns it on cancellation', async () => {
  const { user } = mount();
  const trigger = screen.getByRole('button', { name: 'Change avatar' });
  await user.click(trigger);
  expect(screen.getByRole('searchbox')).toHaveFocus();
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('searchbox')).toHaveFocus();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('does not apply a candidate when canvas readback is refused', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(() => {
    throw new DOMException('tainted', 'SecurityError');
  });
  const { user, onUpload } = mount();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  await user.click(screen.getByRole('button', { name: 'Fox' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this avatar');
  expect(screen.getByRole('button', { name: 'Use this avatar' })).toBeDisabled();
  expect(onUpload).not.toHaveBeenCalled();
});

it('previews a local image inside the picker and applies it only after confirmation', async () => {
  const { user, onChange } = mount();
  const png = 'data:image/png;base64,QUJD';
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 12, height: 16, close: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(png);
  expect(screen.queryByRole('button', { name: 'Upload image' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  const dialog = screen.getByRole('dialog');
  await user.upload(within(dialog).getByLabelText('Avatar image file'), new File(['img'], 'a.png', { type: 'image/png' }));
  await waitFor(() => expect(dialog.querySelector(`img[src="${png}"]`)).toBeTruthy());
  expect(onChange).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Use this avatar' }));
  expect(onChange).toHaveBeenCalledWith(png);
});
