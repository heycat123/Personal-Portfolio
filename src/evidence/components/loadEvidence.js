// Start the deadline before sign-in. An unresponsive identity provider must also be retryable.
export default function loadEvidence(getToken, request, success, fail, timeoutMs = 15000) {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => {
    controller.abort();
    fail('This took too long. Check your connection and try again.');
  }, timeoutMs);
  Promise.resolve().then(getToken).then(token => {
    if (!signal.aborted) return request({ token, signal });
  }).then(result => {
    if (!signal.aborted) success(result?.data);
  }).catch(error => {
    if (signal.aborted) return;
    if (error.status === 409) return fail('The evidence or match changed. Recount before reviewing again.');
    if (error.status === 403) return fail('You do not have permission to do this.');
    fail(error.status === 404
      ? 'This evidence is no longer available to you.'
      : 'We could not load the evidence. Please try again.');
  }).finally(() => clearTimeout(timer));
  return () => { clearTimeout(timer); controller.abort(); };
}
