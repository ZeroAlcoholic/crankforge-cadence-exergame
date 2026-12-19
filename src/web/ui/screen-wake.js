/**
 * Keeps the phone screen on while it is wanted, and lets it turn off when it is not.
 *
 * The lock must be released, not just forgotten: a lock taken at the start of a ride and never
 * released kept the screen on for as long as the page was open. The system drops the lock
 * when the page is hidden, so it is taken again when the page comes back, if still wanted.
 */
export class ScreenWake {
  constructor({ nav = navigator, doc = document } = {}) {
    this.nav = nav;
    this.doc = doc;
    this.wanted = false;
    this.sentinel = null;
    this._requesting = false;
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'visible' && this.wanted) this._acquire();
    });
  }

  set(wanted) {
    this.wanted = Boolean(wanted);
    if (this.wanted) this._acquire();
    else this._release();
  }

  async _acquire() {
    if (this.sentinel || this._requesting) return;
    if (!('wakeLock' in this.nav) || this.doc.visibilityState !== 'visible') return;
    this._requesting = true;
    try {
      const s = await this.nav.wakeLock.request('screen');
      if (!this.wanted) {
        await s.release();
        return;
      }
      this.sentinel = s;
      s.addEventListener('release', () => {
        if (this.sentinel === s) this.sentinel = null;
      });
    } catch (err) {
      // Refused (battery saver, page not focused): the screen follows the system timeout.
      console.warn('[screen-wake] keep-screen-on refused:', err?.message || err);
    } finally {
      this._requesting = false;
    }
  }

  _release() {
    const s = this.sentinel;
    this.sentinel = null;
    if (s) s.release().catch((err) => console.warn('[screen-wake] release failed:', err?.message || err));
  }
}
