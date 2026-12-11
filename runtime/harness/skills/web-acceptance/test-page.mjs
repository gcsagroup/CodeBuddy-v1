// For node:test suites using the Playwright library. The suite owns browser;
// each test owns only its context, including when page creation/navigation fails.
export async function testPage(testContext, browser, options = {}) {
  // Register before awaiting creation: a test may time out during newContext.
  const pending = browser.newContext(options);
  testContext.after(async () => {
    const context = await pending.catch(() => undefined);
    await context?.close();
  });
  const context = await pending;
  testContext.signal.throwIfAborted();
  return context.newPage();
}
