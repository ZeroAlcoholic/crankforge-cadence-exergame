// Callable, constructible object whose every property is itself inert: lets browser-only
// collaborators (renderer, audio, BLE adapter, IndexedDB store) be no-ops in Node.
const inert = new Proxy(function () {}, {
  get: (t, k) => (k === 'then' ? undefined : inert),
  apply: () => inert,
  construct: () => inert,
});
export const AudioEngine = inert;
export const RoadWorldRenderer = inert;
export const SensorAdapter = inert;
export const CrankforgeStore = inert;
export const getUnlockMilestone = () => null;
export default inert;
