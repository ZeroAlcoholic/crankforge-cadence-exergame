/**
 * Registers the service worker that keeps the game's files on the phone. Without service
 * worker support (or on a plain http:// address other than localhost) the game runs as before,
 * from the network; a failed registration is reported, never silently ignored.
 */
export async function registerOfflineCache({ onError = () => {} } = {}) {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('./crankforge-offline-sw.js', { type: 'module' });
    // Files this page loaded before the worker took over did not pass through it. Hand it the
    // list so it keeps them too; otherwise the game would only work offline after a second visit.
    const ready = await navigator.serviceWorker.ready;
    const urls = [location.href, ...performance.getEntriesByType('resource').map((e) => e.name)];
    ready.active?.postMessage({ type: 'keep-loaded', urls });
    return reg;
  } catch (err) {
    console.error('[offline] service worker registration failed:', err);
    onError(err);
    return null;
  }
}
