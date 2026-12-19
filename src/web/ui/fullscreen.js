/**
 * Full screen for a phone on the handlebar: hides Chrome's address bar and Android's system
 * bars, then locks landscape. Launched from the home-screen icon (manifest display:
 * fullscreen) the page is already full screen and this does nothing.
 *
 * requestFullscreen needs a tap. It is not called from the Bluetooth buttons: entering full
 * screen there could use up the tap that requestDevice() needs to open the device chooser.
 */

export function isFullscreen(doc = document, win = window) {
  if (doc.fullscreenElement) return true;
  return Boolean(win.matchMedia?.('(display-mode: fullscreen)').matches);
}

export function fullscreenSupported(doc = document) {
  return typeof doc.documentElement?.requestFullscreen === 'function';
}

/**
 * Enter full screen and lock landscape. Must run inside a tap handler.
 * @returns {Promise<{ ok: boolean, reason?: string }>} why it did not happen, for the UI
 */
export async function enterFullscreen(doc = document, win = window) {
  if (isFullscreen(doc, win)) return { ok: true };
  if (!fullscreenSupported(doc)) return { ok: false, reason: '此瀏覽器不支援全螢幕' };
  try {
    await doc.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch (err) {
    return { ok: false, reason: `全螢幕被瀏覽器拒絕：${err.message}` };
  }
  // Landscape lock is a bonus: some browsers allow full screen but not the lock.
  try {
    await win.screen?.orientation?.lock?.('landscape');
  } catch (err) {
    console.warn('[fullscreen] landscape lock refused:', err.message);
  }
  return { ok: true };
}

export async function exitFullscreen(doc = document) {
  if (doc.fullscreenElement) await doc.exitFullscreen();
}

/**
 * Wires the toolbar toggle and the "enter on first tap" elements.
 * @param {{ toggle: HTMLElement, autoEnter: HTMLElement[], onError: (msg: string) => void }} p
 */
export function setupFullscreen({ toggle, autoEnter, onError }, doc = document, win = window) {
  const refresh = () => {
    // Inside the installed app there is nothing to toggle. Chrome also reports
    // display-mode: fullscreen for requestFullscreen, so that alone would hide the button
    // right after entering and leave no way back out.
    const app = !doc.fullscreenElement && Boolean(win.matchMedia?.('(display-mode: fullscreen)').matches);
    toggle.style.display = fullscreenSupported(doc) && !app ? '' : 'none';
    toggle.textContent = doc.fullscreenElement ? '🗗' : '⛶';
    toggle.setAttribute('aria-label', doc.fullscreenElement ? '離開全螢幕' : '全螢幕');
  };
  toggle.addEventListener('click', async () => {
    if (doc.fullscreenElement) {
      try {
        await exitFullscreen(doc);
      } catch (err) {
        onError(`無法離開全螢幕：${err.message}`);
      }
      return;
    }
    const r = await enterFullscreen(doc, win);
    if (!r.ok) onError(r.reason);
  });
  for (const el of autoEnter) {
    el.addEventListener('click', () => {
      // Quiet on refusal: the tap's own action goes on; the toggle stays for a retry.
      enterFullscreen(doc, win).then((r) => { if (!r.ok) console.warn('[fullscreen]', r.reason); });
    });
  }
  doc.addEventListener('fullscreenchange', refresh);
  refresh();
}
