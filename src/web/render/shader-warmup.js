/**
 * Compiles every material's shader while the stage loads, instead of the first time the object
 * comes into view mid-ride. On a phone a first-sight compile of a dozen shaders froze the
 * screen for a moment; during the loading screen nobody sees it.
 *
 * three.js finds materials for compile() whether or not their objects are visible. What it
 * does depend on is where the frame is drawn: drawn into the bloom buffer a material gets a
 * different shader (no tone mapping, linear output) than drawn to the screen. So the compile
 * targets the same buffer the frame will be drawn into; compiling for the screen while bloom
 * is on built shaders the ride never used.
 */
export function warmUpShaders(renderer, scene, camera, target = null) {
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  try {
    renderer.compile(scene, camera);
  } finally {
    renderer.setRenderTarget(previous);
  }
}
