// Use the installed desktop browser on Windows and macOS. Other platforms
// use Playwright's bundled Chromium.
export const browserChannel =
  process.platform === 'win32' ? 'msedge' : process.platform === 'darwin' ? 'chrome' : undefined;
