import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {CameraSourceExtension} from '../src/extension.js';

const listeners = new Map<string, Set<() => void>>();
const emit = (event: string): void => listeners.get(event)?.forEach((listener) => listener());

beforeEach(() => {
  listeners.clear();
  vi.stubGlobal('Scratch', {
    vm: {
      runtime: {
        on: (name: string, listener: () => void) =>
          listeners.set(name, (listeners.get(name) ?? new Set()).add(listener)),
        off: (name: string, listener: () => void) => listeners.get(name)?.delete(listener)
      }
    },
    extensions: {unsandboxed: true, register: vi.fn()},
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'boolean'},
    ArgumentType: {STRING: 'string'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: (message: string) => message
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('silent mode of the device', () => {
  it('is left to the browser until the block runs', () => {
    const audioSession = {type: 'auto'};
    vi.stubGlobal('navigator', {audioSession});
    const extension = new CameraSourceExtension();
    expect(audioSession.type).toBe('auto');
    extension.followSilentSwitch();
    extension.followSilentSwitch();
    expect(audioSession.type).toBe('ambient');
  });

  it.each(['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'])('is given back on %s', (event) => {
    const audioSession = {type: 'playback'};
    vi.stubGlobal('navigator', {audioSession});
    const extension = new CameraSourceExtension();
    extension.followSilentSwitch();
    extension.followSilentSwitch();
    emit(event);
    expect(audioSession.type).toBe('playback');
  });

  it('keeps what somebody else chose meanwhile, and what was there before', () => {
    const audioSession = {type: 'auto'};
    vi.stubGlobal('navigator', {audioSession});
    const extension = new CameraSourceExtension();
    extension.followSilentSwitch();
    audioSession.type = 'play-and-record';
    emit('PROJECT_STOP_ALL');
    expect(audioSession.type).toBe('play-and-record');
    audioSession.type = 'ambient';
    extension.followSilentSwitch();
    emit('PROJECT_STOP_ALL');
    expect(audioSession.type).toBe('ambient');
  });

  it('is no error where the browser has no such choice', () => {
    vi.stubGlobal('navigator', {});
    expect(() => new CameraSourceExtension().followSilentSwitch()).not.toThrow();
  });
});
