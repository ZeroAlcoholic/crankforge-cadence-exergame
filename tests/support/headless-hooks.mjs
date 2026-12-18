/**
 * Module resolve hooks for running the real game logic in Node.
 * The browser gets 'tone' from an import map and needs WebGL, Web Audio, Web Bluetooth and
 * IndexedDB; those modules are swapped for an inert stub so race-game.js can be stepped
 * headless. Game rules, stages, parkour, signal pipeline and mapper run unmodified.
 */
const STUB = new URL('./inert-stub.mjs', import.meta.url).href;
const STUBBED = /\/(audio-engine|road-renderer|sensor-adapter|store)\.js$/;

export async function resolve(specifier, context, next) {
  if (specifier === 'tone') return { url: STUB, shortCircuit: true };
  // Only stub what the game loop imports; unit tests still load store.js etc. for real.
  const fromGame = /\/game\/race-game\.js$/.test(context.parentURL || '');
  if (fromGame && STUBBED.test(specifier)) return { url: STUB, shortCircuit: true };
  return next(specifier, context);
}
