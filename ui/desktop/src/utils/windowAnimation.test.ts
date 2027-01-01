import { EventEmitter } from 'node:events';
import type { BrowserWindow, Rectangle } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import {
  configureWindowRendering,
  maintainVisibleWindowFrames,
  maintainWindowZoom,
  restoreSavedWindowSize,
} from './windowAnimation';

describe('desktop rendering before Electron is ready', () => {
  it.each([
    ['win32', 'WDAGUtilityAccount', 1],
    ['win32', 'wdagutilityaccount', 1],
    ['win32', 'desktop-user', 0],
    ['win32', undefined, 0],
    ['darwin', 'WDAGUtilityAccount', 0],
  ] as const)('configures hardware acceleration for %s / %s', (platform, username, calls) => {
    const app = { disableHardwareAcceleration: vi.fn() };
    configureWindowRendering(app, platform, username);
    expect(app.disableHardwareAcceleration).toHaveBeenCalledTimes(calls);
  });
});

describe('visible window frame scheduling', () => {
  it('keeps a visible unfocused window animating, and throttles only while hidden or minimized', () => {
    let visible = false;
    let minimized = false;
    const window = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      isVisible: () => visible,
      isMinimized: () => minimized,
      webContents: { setBackgroundThrottling: vi.fn() },
    });
    maintainVisibleWindowFrames(window as unknown as BrowserWindow);
    const throttle = window.webContents.setBackgroundThrottling;
    expect(throttle).toHaveBeenLastCalledWith(true);
    for (let round = 0; round < 3; round++) {
      visible = true;
      window.emit('show');
      expect(throttle).toHaveBeenLastCalledWith(false);
      window.emit('blur');
      expect(throttle).toHaveBeenLastCalledWith(false);
      minimized = true;
      window.emit('minimize');
      expect(throttle).toHaveBeenLastCalledWith(true);
      minimized = false;
      window.emit('restore');
      expect(throttle).toHaveBeenLastCalledWith(false);
      visible = false;
      window.emit('hide');
      expect(throttle).toHaveBeenLastCalledWith(true);
    }
  });
});

it('preserves the saved outer size across Windows launches at fractional display scale', () => {
  const saved = { x: 35, y: 0, width: 1281, height: 644 };
  let bounds = { ...saved };
  for (let launch = 0; launch < 3; launch++) {
    const previous = bounds;
    bounds = { ...previous, width: previous.width + 3 };
    const window = {
      getBounds: () => bounds,
      setBounds: (size: Partial<Rectangle>) => {
        bounds = { ...bounds, ...size, width: (size.width ?? bounds.width) + 1 };
      },
    };
    restoreSavedWindowSize(window, previous);
    expect(bounds).toEqual(saved);
  }
});

it('leaves system limits alone when a window cannot reach its saved size', () => {
  const saved = { x: 10, y: 20, width: 1024, height: 560 };
  const window = { getBounds: () => ({ ...saved, height: 600 }), setBounds: vi.fn() };
  restoreSavedWindowSize(window, saved);
  expect(window.setBounds).toHaveBeenCalledTimes(1);
  expect(window.setBounds).toHaveBeenCalledWith({ width: 1024, height: 560 });
});

it('keeps the current zoom across main-frame routes, reloads and returns to a previously zoomed page', () => {
  let percent = 110;
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getZoomFactor: vi.fn(() => 1),
    setZoomFactor: vi.fn(),
  });
  maintainWindowZoom({ webContents: contents } as unknown as BrowserWindow, () => percent);
  const route = (main: boolean) =>
    contents.emit('did-navigate-in-page', {}, 'file:///index.html#/toolbox', main);
  route(false);
  expect(contents.setZoomFactor).not.toHaveBeenCalled();
  route(true);
  expect(contents.setZoomFactor).toHaveBeenLastCalledWith(1.1);
  contents.getZoomFactor.mockReturnValue(1.1);
  route(true);
  expect(contents.setZoomFactor).toHaveBeenCalledTimes(1);
  percent = 100;
  route(true);
  expect(contents.setZoomFactor).toHaveBeenLastCalledWith(1);
  percent = 120;
  contents.emit('did-finish-load');
  expect(contents.setZoomFactor).toHaveBeenLastCalledWith(1.2);
});

it('restores zoom before a reloaded page can switch routes while resources are pending', () => {
  let visible = 1.1;
  let reported = visible;
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    getZoomFactor: () => reported,
    setZoomFactor: (factor: number) => {
      visible = factor;
      reported = factor;
    },
  });
  maintainWindowZoom({ webContents: contents } as unknown as BrowserWindow, () => 100);
  contents.emit('dom-ready');
  expect(visible).toBe(1);

  // A hash change may update the reported factor without rescaling the page.
  reported = 1;
  contents.emit('did-navigate-in-page', {}, 'file:///index.html#/toolbox', true);
  contents.emit('did-finish-load');
  expect(visible).toBe(1);
});
