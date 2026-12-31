/**
 * Safari on an iPhone or iPad picks a kind of sound for the whole page. While a camera is in use it may
 * pick one that is heard although the device is set to silent. `ambient` is the kind that stays silent then.
 * Only Safari has this choice; elsewhere nothing happens.
 */
interface AudioSession {
  type: string;
}

export interface SilentSwitch {
  follow(): void;
  /** Gives the page back the kind it had, unless somebody else chose another one meanwhile. */
  release(): void;
}

export function createSilentSwitch(
  session: () => AudioSession | undefined = () =>
    (globalThis.navigator as {audioSession?: AudioSession} | undefined)?.audioSession
): SilentSwitch {
  let before: string | undefined;
  return {
    follow() {
      const current = session();
      if (!current || current.type === 'ambient') return;
      before = current.type;
      current.type = 'ambient';
    },
    release() {
      const current = session();
      if (current && before !== undefined && current.type === 'ambient') current.type = before;
      before = undefined;
    }
  };
}
