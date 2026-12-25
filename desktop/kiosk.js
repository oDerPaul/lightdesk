/**
 * Full screen and its lock. Without the PIN a DJ may enter full screen but not leave
 * it, minimise it or close the program. The page reports whether it is unlocked.
 */
export class Kiosk {
  /** @param {{setKiosk:(on:boolean)=>void, guard:(on:boolean)=>void, denied:()=>void, changed:(on:boolean)=>void}} hooks */
  constructor(hooks) { this.hooks = hooks; this.on = false; this.locked = true; }

  get guarded() { return this.on && this.locked; }

  setLocked(locked) { this.locked = locked; this.hooks.guard(this.guarded); }

  /** `verified`: the PIN or pattern has just been entered for exactly this. */
  set(on, verified = false) {
    if (!on && this.guarded && !verified) { this.hooks.denied(); return false; }
    this.on = on;
    this.hooks.setKiosk(on);
    this.hooks.guard(this.guarded);
    this.hooks.changed(on);
    return true;
  }

  /** May the program be closed (Alt+F4, taskbar, button)? */
  mayClose() {
    if (!this.guarded) return true;
    this.hooks.denied();
    return false;
  }
}
