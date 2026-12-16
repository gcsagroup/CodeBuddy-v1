// Serialize compatibility loading before linking the SDK implementation.
await import('./windows-process-errors.mjs');
await import('./sdk-budget-contract.mjs');
await import('./windows-acl-contract.mjs');
await import('./tool-error-contract.mjs');
await import('./subagent-return-contract.mjs');
await import('./native-schedule-contract.mjs');
await import('./skill-catalog-contract.mjs');
await import('./runtime-context-contract.mjs');
await import('./windows-preparation-contract.mjs');
await import('./shell-description-contract.mjs');
await import('./session-release-contract.mjs');
await import('./goal-subagent-wait-contract.mjs');
await import('./team-creation-contract.mjs');
const driver = await import('./driver.mjs');
export const { HARNESS_VERSION, HARNESS_REFERENCE_COMMIT, createHarnessDriver } = driver;

// Prime the same lazy dependency as Pi's chat serializer after the service
// starts listening. No client, credentials or request is created here.
export async function warmChatTransport() {
  await import('openai');
}
