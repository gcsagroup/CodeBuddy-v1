// Keep typed HTTP facts until the native adapter classifies the failure.
// A Symbol sidecar is local to this stream and cannot enter JSON history.
export function patchChatProviderError(source) {
  const previous='            output.errorMessage = formatProviderError(normalizeProviderError(error));';
  if(source.split(previous).length!==2)
    throw new Error('Review the pinned Pi structured HTTP error boundary.');
  return source.replace(previous, previous + `
            if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) {
                output[Symbol.for("codebuddy.providerHttpError")] = Object.freeze({
                    status: error.status,
                    type: typeof error.type === "string" ? error.type : undefined,
                });
            }`);
}
