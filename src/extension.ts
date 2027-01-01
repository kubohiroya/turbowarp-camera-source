import {createStandaloneCameraControlsHost} from './standalone-camera-controls-host.js';
import {createCameraControls, type CameraControlsOptions} from './camera-controls.js';
import {fixedInputEditors, registerFixedInputEditors} from './fixed-input-editors.js';
import {registerSourceEditors} from './source-editors.js';
import {extensionConfig} from './config';
import definitions from './block-definitions.json';
import type {UsableIntrinsics} from './calibration/adaptation';
import {readCameraConditions, type CameraConditions} from './calibration/conditions';
import {
  decisiveFindings,
  evaluateProfileCompatibility,
  type CompatibilityReport
} from './calibration/compatibility';
import {CameraProfileRegistry, type ProfileAssessment} from './calibration/registry';
import {readCameraProfileDocument, serializeCameraIntrinsicProfile} from './calibration/profile';
import {serializeCameraInfoYaml} from './calibration/camera-info';
import {readProfileText} from './calibration/profile-text';
import {
  cameraProfileChannelName,
  createIndexedDbCameraProfileStore,
  type CameraProfileStore,
  type StoredCameraProfile
} from './calibration/store';
import type {CameraIntrinsicProfileV1, ProfileError} from './calibration/types';
import {
  createRuntimeCapability,
  runtimeCapabilityKey,
  type CameraSourceCapabilityV1
} from './runtime-capability';
import {toFlip, type Flip} from './flip';
import {captureSnapshot, type CameraCaptureOptions} from './snapshot';
import {
  requestUserMedia,
  supportsUserMediaElement,
  type UserMediaRequest
} from './user-media';
import {
  cameraSourceRuntimeKey,
  type CameraAcquireOptions,
  type CameraAdoptOptions,
  type CameraFrameRotation,
  type CameraFrameSource,
  type CameraLease,
  type CameraLeaseOptions
} from './runtime';

export type {
  CameraAcquireOptions,
  CameraAdoptOptions,
  CameraCaptureOptions,
  CameraFrameRotation,
  CameraFrameSource,
  CameraLease,
  CameraLeaseOptions,
  CameraSnapshot,
  CameraSnapshotType
} from './runtime';
import {createSilentSwitch} from './silent-switch';
import {createVideoPreview, type CameraRenderer, type VideoPreview} from './video-preview';
import {FrameTimeWatcher} from './frame-time';
import {createRotatedCameraVideo, type RotatedCameraVideo} from './rotated-video';

type BlockTypeName = 'COMMAND' | 'REPORTER' | 'BOOLEAN';
type ArgumentTypeName = 'STRING';

interface DefinitionArgument {
  type: ArgumentTypeName;
  defaultValue: string;
  menu?: string;
}

interface MenuDefinition {
  acceptReporters: boolean;
  items: readonly string[];
}

interface BlockDefinition {
  opcode: string;
  blockType: BlockTypeName;
  text: string;
  arguments: Record<string, DefinitionArgument>;
}


const blockDefinitions = definitions.blocks as readonly BlockDefinition[];
const menuDefinitions = definitions.menus as Readonly<Record<string, MenuDefinition>>;

/**
 * The documentation site this extension's palette button opens, and the icon the palette draws
 * on every block. Hosts that bundle several extensions read both out of `getInfo()`, so a
 * bundled Camera Source without them loses its docs button in the host's palette.
 */
export const EXTENSION_DOCS_URI = 'https://kubohiroya.github.io/turbowarp-camera-source/';
export const BLOCK_ICON_URI = extensionConfig.blockIconURI;

const defaultCameraId = 'default';

interface CameraSession {
  readonly cameraId: string;
  readonly leases: Set<symbol>;
  readonly previewLeases: Map<symbol, Flip>;
  active: boolean;
  stream: MediaStream | null;
  video: HTMLVideoElement | null;
  frameRotation: CameraFrameRotation | null;
  rotatedVideo: RotatedCameraVideo | null;
  preview: VideoPreview | null;
  startPromise: Promise<void> | null;
  activeDeviceId: string;
  frameTimes: FrameTimeWatcher | null;
  /**
   * Whether the stream came from the caller rather than from this extension.
   *
   * The one thing it decides is whether ending the session stops the tracks. Everything downstream
   * of the stream -- the video element, the preview, the frame times, the frame source -- is the
   * same either way, which is why adopting reuses that path instead of parallelling it.
   */
  adopted: boolean;
}

interface BlockPreviewLease {
  readonly lease: CameraLease;
  readonly flip: Flip;
}

interface CameraFailure {
  readonly code: string;
  readonly message: string;
}

function mediaDevices(): MediaDevices {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices || typeof devices.getUserMedia !== 'function') {
    throw new Error('Camera Source requires navigator.mediaDevices.getUserMedia.');
  }
  return devices;
}

function normalizeId(value: unknown, fallback = defaultCameraId): string {
  const text = String(value ?? '').trim();
  return text || fallback;
}

/**
 * The camera a page was opened for, from its query parameters.
 *
 * Returns only what was named, so a page opened without parameters starts a camera exactly as the
 * plain block does. A size or rate that is not a positive number is ignored rather than guessed.
 */
export function requestedCamera(search: string): Pick<CameraAcquireOptions, 'deviceId' | 'video'> {
  let parameters: URLSearchParams;
  try {
    parameters = new URLSearchParams(search);
  } catch {
    return {};
  }
  const deviceId = optionalText(parameters.get('cameraDeviceId'));
  const video: MediaTrackConstraints = {};
  if (deviceId) video.deviceId = {exact: deviceId};
  const ideal = (name: string): number | undefined => {
    const value = Number(parameters.get(name) ?? '');
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  const width = ideal('cameraWidth');
  const height = ideal('cameraHeight');
  const frameRate = ideal('cameraFrameRate');
  if (width !== undefined) video.width = {ideal: width};
  if (height !== undefined) video.height = {ideal: height};
  if (frameRate !== undefined) video.frameRate = {ideal: frameRate};
  if (Object.keys(video).length === 0) return {};
  return {...(deviceId ? {deviceId} : {}), video};
}

function optionalText(value: unknown): string {
  return String(value ?? '').trim();
}

function indexFrom(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) ? parsed - 1 : -1;
}

function videoConstraints(options: CameraAcquireOptions): MediaStreamConstraints {
  if (typeof options.video === 'object' && options.video !== null) {
    return {audio: false, video: options.video};
  }
  if (options.deviceId) {
    return {audio: false, video: {deviceId: {exact: options.deviceId}}};
  }
  return {audio: false, video: options.video ?? true};
}

/**
 * The flip a `show preview` block asked for.
 *
 * The menu accepts reporters, so the value can arrive as any string a project computed. Anything
 * outside the vocabulary falls back to horizontal rather than silently drawing the preview
 * unflipped: a project that asked for a flip and got none would look like the camera was wrong.
 */
function requestedPreviewFlip(args: {PREVIEW_FLIP?: unknown}): Flip {
  return toFlip(args.PREVIEW_FLIP, 'horizontal');
}

/** The preview flip a consumer asked for through the runtime API. */
function previewFlipOf(options: CameraLeaseOptions): Flip {
  return toFlip(options.previewFlip);
}

/**
 * What the last save or restore for a camera id came to.
 *
 * `saved` and `restored` succeeded. `no-profile` is a save with nothing registered to save. `none`,
 * `incompatible` and `undetermined` are restores that registered nothing, and why. `unavailable` is
 * either one finding the browser storage unusable.
 */
type StoredProfileState =
  | 'saved'
  | 'no-profile'
  | 'restored'
  | 'none'
  | 'incompatible'
  | 'undetermined'
  | 'unavailable';

interface StoredProfileOutcome {
  readonly state: StoredProfileState;
  readonly detail: string;
}

export interface CameraSourceExtensionOptions {
  /** Where saved profiles live. IndexedDB unless something else is handed in. */
  readonly profileStore?: CameraProfileStore;
}

/** The document with its camera id replaced, or the value untouched when it is not an object. */
function rebindCameraId(document: unknown, cameraId: string): unknown {
  if (typeof document !== 'object' || document === null || Array.isArray(document)) return document;
  return {...(document as Record<string, unknown>), cameraId};
}

function parseJson(text: string): {ok: true; value: unknown} | {ok: false} {
  try {
    return {ok: true, value: JSON.parse(text)};
  } catch {
    return {ok: false};
  }
}

/** Which saved profile, in words an operator can match against the file they exported. */
function describeStoredProfile(profile: CameraIntrinsicProfileV1): string {
  const label = profile.device?.label;
  return `Profile ${profile.profileId} calibrated at ${profile.calibratedAt}${label ? ` on ${label}` : ''}.`;
}

function compatibilityDetail(report: CompatibilityReport): string {
  const findings = decisiveFindings(report);
  if (findings.length === 0) return 'The profile matches the camera as configured.';
  return findings.map((entry) => entry.detail).join(' ');
}

/**
 * Newest calibration first.
 *
 * Timestamps are compared as instants, so an offset other than `Z` still sorts where it belongs. One
 * that does not parse sorts last: it cannot be shown to be newer than anything.
 */
function newestFirst(left: StoredCameraProfile, right: StoredCameraProfile): number {
  const instant = (text: string): number => {
    const value = Date.parse(text);
    return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
  };
  const byCalibration = instant(right.calibratedAt) - instant(left.calibratedAt);
  if (byCalibration !== 0 && !Number.isNaN(byCalibration)) return byCalibration;
  return instant(right.savedAt) - instant(left.savedAt) || 0;
}

function cameraFailure(error: unknown): CameraFailure {
  if (error instanceof Error) {
    return {code: error.name || 'Error', message: error.message};
  }
  return {code: 'Error', message: String(error)};
}

export class CameraSourceExtension implements TurboWarpExtension {
  private readonly sessions = new Map<string, CameraSession>();
  private readonly frameRotations = new Map<string, CameraFrameRotation>();
  private readonly blockLeases = new Map<string, CameraLease>();
  private readonly blockPreviewLeases = new Map<string, BlockPreviewLease>();
  private readonly blockPreviewRevisions = new Map<string, number>();
  private readonly cameraFailures = new Map<string, CameraFailure>();
  private readonly controls = new Set<{dispose(): void}>();
  private standaloneControls: ReturnType<typeof createStandaloneCameraControlsHost> | null = null;
  private readonly cameraButtons = new Map<string, UserMediaRequest>();
  /**
   * Streams the camera button opened for a block. They are adopted like a host's, but this
   * extension is the side that opened them, so ending their session stops them too.
   */
  private readonly cameraButtonStreams = new WeakSet<MediaStream>();
  private readonly profiles = new CameraProfileRegistry();
  private readonly generations = new Map<string, number>();
  private readonly lastConditions = new Map<string, string>();
  private readonly assessments = new Map<
    string,
    {
      readonly signature: string;
      readonly profile: CameraIntrinsicProfileV1 | undefined;
      readonly assessment: ProfileAssessment | undefined;
    }
  >();
  /** The object published on the runtime, kept so disposal can withdraw exactly what it published. */
  private readonly capability: CameraSourceCapabilityV1;
  private profileError: ProfileError | undefined;
  private devices: MediaDeviceInfo[] = [];
  private readonly profileStore: CameraProfileStore;
  private readonly storedProfileOutcomes = new Map<string, StoredProfileOutcome>();
  private readonly profileChannel: BroadcastChannel | undefined;
  private storedProfilesGeneration = 0;

  private removeSourceEditors: () => void;
  private removeFixedEditors: () => void = () => {};
  /**
   * Loading a project disposes the runtime, which releases the editor registrations, but the
   * extension stays loaded for the next project. Register them again once that project has loaded.
   */
  private editorsReleased = false;

  private readonly silentSwitch = createSilentSwitch();

  public constructor(options: CameraSourceExtensionOptions = {}) {
    this.removeSourceEditors = registerSourceEditors(Scratch);
    try {
      this.removeFixedEditors = registerFixedInputEditors(Scratch, fixedInputEditors);
      this.profileStore = options.profileStore ?? createIndexedDbCameraProfileStore();
      this.profileChannel = this.openProfileChannel();
      Scratch.vm.runtime[cameraSourceRuntimeKey] = this;
      // Published unconditionally. It was once behind a startup flag, on the reasoning that consumer
      // extensions are its audience and the path was unproven -- but the extensions that would prove
      // it are the ones the missing key turned away, and an absent key is indistinguishable from
      // Camera Source not being loaded. Withholding it bought nothing and cost a diagnosis.
      this.capability = createRuntimeCapability({
          registerProfile: (document) => this.profiles.register(document),
          forgetProfile: (cameraId) => this.profiles.forget(cameraId),
          profileFor: (cameraId) => this.profiles.get(cameraId),
          calibratedCameras: () => this.profiles.cameraIds(),
          assessProfile: (cameraId) => {
            return this.assessmentOf(cameraId);
          },
          intrinsicsFor: (cameraId) => this.intrinsicsOf(cameraId),
          conditionsFor: (cameraId) => this.conditionsOf(cameraId),
        conditionsGeneration: (cameraId) => this.generationOf(cameraId)
      });
      Scratch.vm.runtime[runtimeCapabilityKey] = this.capability;
      Scratch.vm.runtime.on?.('PROJECT_STOP_ALL', this.handleProjectBoundary);
      Scratch.vm.runtime.on?.('PROJECT_LOADED', this.handleProjectBoundary);
      Scratch.vm.runtime.on?.('RUNTIME_DISPOSED', this.handleRuntimeDisposed);
      Scratch.vm.runtime.on?.('PROJECT_LOADED', this.restoreEditors);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  public getInfo(): Record<string, unknown> {
    return {
      id: extensionConfig.id,
      name: Scratch.translate(definitions.extensionName),
      docsURI: EXTENSION_DOCS_URI,
      blockIconURI: BLOCK_ICON_URI,
      blocks: blockDefinitions.map((block) => this.toScratchBlock(block)),
      menus: Object.fromEntries(
        Object.entries(menuDefinitions).map(([id, menu]) => [
          id,
          {acceptReporters: menu.acceptReporters, items: [...menu.items]}
        ])
      )
    };
  }

  public isCameraRunning(args: {CAMERA_ID?: unknown} = {}): boolean {
    const session = this.sessions.get(normalizeId(args.CAMERA_ID));
    return session?.stream ? this.isStreamRunning(session.stream) : false;
  }

  public cameraErrorCode(args: {CAMERA_ID?: unknown} = {}): string {
    return this.cameraFailures.get(normalizeId(args.CAMERA_ID))?.code ?? '';
  }

  public cameraError(args: {CAMERA_ID?: unknown} = {}): string {
    return this.cameraFailures.get(normalizeId(args.CAMERA_ID))?.message ?? '';
  }

  public cameraDeviceIdReporter(args: {CAMERA_ID?: unknown} = {}): string {
    return this.sessions.get(normalizeId(args.CAMERA_ID))?.activeDeviceId ?? '';
  }

  public cameraFrameWidth(args: {CAMERA_ID?: unknown} = {}): number {
    const session = this.sessions.get(normalizeId(args.CAMERA_ID));
    if (!session?.stream) return 0;
    if (session.rotatedVideo) return session.rotatedVideo.element.videoWidth;
    return session.video?.videoWidth || this.trackSetting(session, 'width');
  }

  public cameraFrameHeight(args: {CAMERA_ID?: unknown} = {}): number {
    const session = this.sessions.get(normalizeId(args.CAMERA_ID));
    if (!session?.stream) return 0;
    if (session.rotatedVideo) return session.rotatedVideo.element.videoHeight;
    return session.video?.videoHeight || this.trackSetting(session, 'height');
  }

  public cameraFrameRate(args: {CAMERA_ID?: unknown} = {}): number {
    const session = this.sessions.get(normalizeId(args.CAMERA_ID));
    return session?.stream ? this.trackSetting(session, 'frameRate') : 0;
  }

  public async startSharedCamera(args: {CAMERA_ID?: unknown; DEVICE_ID?: unknown} = {}): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    if (this.blockLeases.has(cameraId)) return;
    const deviceId = optionalText(args.DEVICE_ID);
    const options: CameraAcquireOptions = {owner: 'camera-source-block', cameraId};
    if (deviceId) options.deviceId = deviceId;
    const lease = await this.acquireCamera(options);
    this.blockLeases.set(cameraId, lease);
  }

  public setCameraFrameRotation(cameraId: string, rotation: CameraFrameRotation | null): void {
    if (rotation !== null && ![0, 90, 180, 270, -90, -180, -270].includes(rotation)) {
      throw new TypeError('Camera frame rotation must be a quarter turn in degrees, or null.');
    }
    const id = normalizeId(cameraId);
    const session = this.sessions.get(id);
    if (session?.frameRotation === null && rotation !== null) {
      throw new Error('Enable camera frame rotation before opening the camera.');
    }
    if (session && session.frameRotation !== null) {
      const outputRotation = rotation ?? 0;
      session.rotatedVideo?.setRotation(outputRotation);
      session.frameRotation = outputRotation;
    }
    if (rotation === null) {
      this.frameRotations.delete(id);
    } else {
      this.frameRotations.set(id, rotation);
    }
  }

  public async acquireCamera(options: CameraAcquireOptions = {}): Promise<CameraLease> {
    const cameraId = normalizeId(options.cameraId);
    const session = this.session(cameraId);
    if (session.startPromise) {
      await session.startPromise;
    } else if (!session.stream) {
      await this.start(session, options);
    }
    return this.lease(session, options);
  }

  /**
   * Shares a stream the caller already holds, under a camera id, without opening a camera.
   *
   * Refuses when the id already runs a different stream rather than quietly joining it: the caller
   * asked for its own stream to be shared, and answering with somebody else's would leave it
   * believing a stream is in use that nobody reads. Adopting the same stream twice is the one case
   * that joins, because that is what the caller asked for and already got.
   */
  public async adoptCamera(options: CameraAdoptOptions): Promise<CameraLease> {
    const stream = options?.stream;
    if (typeof stream !== 'object' || stream === null || typeof stream.getTracks !== 'function') {
      throw new TypeError('Camera Source adoptCamera requires a MediaStream.');
    }
    const cameraId = normalizeId(options.cameraId);
    const session = this.session(cameraId);
    if (session.startPromise) await session.startPromise;
    if (session.stream && session.stream !== stream) {
      throw new Error(
        `Camera id ${cameraId} already runs another stream. Release its leases before adopting.`
      );
    }
    if (!session.stream) await this.adopt(session, stream);
    return this.lease(session, options);
  }

  private lease(session: CameraSession, options: CameraLeaseOptions): CameraLease {
    const cameraId = session.cameraId;
    const token = Symbol(String(options.owner ?? 'camera-lease'));
    session.leases.add(token);
    try {
      if (options.preview === true) {
        session.previewLeases.set(token, previewFlipOf(options));
        this.ensurePreview(session);
        session.preview?.setFlip(this.previewFlip(session));
      }
    } catch (error) {
      session.leases.delete(token);
      session.previewLeases.delete(token);
      this.stopWhenUnused(session);
      this.cameraFailures.set(cameraId, cameraFailure(error));
      throw error;
    }
    let released = false;
    return Object.freeze({
      getFrameSource: () => this.getFrameSource(session),
      captureFrame: async (captureOptions?: CameraCaptureOptions) => {
        // Reads the session's own element, so the stream this lease already holds is the one
        // captured and no second camera is opened.
        if (released) throw new Error('This camera lease has been released.');
        const video = this.sessions.get(session.cameraId) === session
          ? session.rotatedVideo?.element ?? session.video
          : null;
        if (!video) throw new Error('Shared camera is not running.');
        return captureSnapshot(video, captureOptions);
      },
      release: async () => {
        if (released) return;
        released = true;
        session.leases.delete(token);
        session.previewLeases.delete(token);
        if (session.previewLeases.size === 0) {
          session.preview?.dispose();
          session.preview = null;
        } else {
          session.preview?.setFlip(this.previewFlip(session));
        }
        this.stopWhenUnused(session);
      }
    });
  }

  public async showCameraPreview(
    args: {CAMERA_ID?: unknown; PREVIEW_FLIP?: unknown} = {}
  ): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    const flip = requestedPreviewFlip(args);
    const existing = this.blockPreviewLeases.get(cameraId);
    if (existing?.flip === flip) return;
    const revision = this.nextPreviewBlockRevision(cameraId);

    const lease = await this.acquireCamera({
      owner: 'camera-source-preview-block',
      cameraId,
      preview: true,
      previewFlip: flip
    });
    if (this.blockPreviewRevisions.get(cameraId) !== revision) {
      await lease.release();
      return;
    }
    const current = this.blockPreviewLeases.get(cameraId);
    this.blockPreviewLeases.set(cameraId, {lease, flip});
    await current?.lease.release();
  }

  public async hideCameraPreview(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    this.nextPreviewBlockRevision(cameraId);
    const existing = this.blockPreviewLeases.get(cameraId);
    if (!existing) return;
    this.blockPreviewLeases.delete(cameraId);
    await existing.lease.release();
  }

  public stopSharedCamera(args: {CAMERA_ID?: unknown} = {}): void {
    this.stopCameraSession(normalizeId(args.CAMERA_ID));
  }

  public followSilentSwitch(): void {
    this.silentSwitch.follow();
  }

  public async refreshCameraDevices(): Promise<void> {
    this.devices = (await mediaDevices().enumerateDevices()).filter(
      (device) => device.kind === 'videoinput'
    );
  }

  public cameraDeviceCount(): number {
    return this.devices.length;
  }

  public cameraDeviceIdAt(args: {INDEX?: unknown}): string {
    return this.devices[indexFrom(args.INDEX)]?.deviceId ?? '';
  }

  public cameraDeviceLabelAt(args: {INDEX?: unknown}): string {
    return this.devices[indexFrom(args.INDEX)]?.label ?? '';
  }

  public stopAllCameras(): void {
    for (const control of [...this.controls]) control.dispose();
    this.controls.clear();
    for (const request of [...this.cameraButtons.values()]) request.dismiss();
    this.cameraButtons.clear();
    for (const cameraId of [...this.sessions.keys()]) {
      this.stopCameraSession(cameraId);
    }
    this.blockLeases.clear();
    this.blockPreviewLeases.clear();
  }

  /** Final disposal by the owner: nothing registers again after it. */
  public readonly dispose = (): void => {
    Scratch.vm.runtime.off?.('RUNTIME_DISPOSED', this.handleRuntimeDisposed);
    Scratch.vm.runtime.off?.('PROJECT_LOADED', this.restoreEditors);
    this.editorsReleased = false;
    this.removeEditors();
    this.tearDown();
  };

  /**
   * Every project load disposes the runtime while this instance stays loaded for the next project.
   * Only what belonged to the old project goes; the capability, the project-boundary listeners and
   * the profile channel stay, and the editor registrations come back once the next project loads.
   */
  private readonly handleRuntimeDisposed = (): void => {
    this.removeEditors();
    this.editorsReleased = true;
    this.handleProjectBoundary();
    this.standaloneControls?.dispose();
    this.standaloneControls = null;
  };

  private readonly restoreEditors = (): void => {
    if (!this.editorsReleased) return;
    this.editorsReleased = false;
    try {
      this.removeSourceEditors = registerSourceEditors(Scratch);
      this.removeFixedEditors = registerFixedInputEditors(Scratch, fixedInputEditors);
    } catch (error) {
      // The VM emits PROJECT_LOADED while it loads the project, so throwing here would fail that load.
      this.removeEditors();
      this.editorsReleased = true;
      console.error('The editors were not registered again:', error);
    }
  };

  private removeEditors(): void {
    this.removeFixedEditors();
    this.removeSourceEditors();
  }

  private tearDown(): void {
    this.stopAllCameras();
    this.frameRotations.clear();
    this.standaloneControls?.dispose();
    this.standaloneControls = null;
    // Only withdraw the capability if it is still the one this instance published. A reloaded
    // project builds a new extension before the old one is disposed, and deleting the key blindly
    // would take the new instance's capability away from every consumer.
    const runtime = Scratch.vm.runtime;
    if (runtime[runtimeCapabilityKey] === this.capability) delete runtime[runtimeCapabilityKey];
    this.profileChannel?.close();
    this.silentSwitch.release();
    Scratch.vm.runtime.off?.('PROJECT_STOP_ALL', this.handleProjectBoundary);
    Scratch.vm.runtime.off?.('PROJECT_LOADED', this.handleProjectBoundary);
  }

  private readonly handleProjectBoundary = (): void => {
    this.stopAllCameras();
    this.silentSwitch.release();
    // Profiles survive: one describes a camera and a lens, neither of which belongs to the project
    // that happened to register it, and making an operator import the file again on every load
    // would be the kind of friction that gets worked around rather than followed.
    //
    // The error does not survive. It names what the last register call did, and once the project
    // that made that call is gone there is nothing left for it to be about; a stale message under
    // `camera profile error` reads as a fresh failure of whatever loaded next.
    //
    // The condition generations stay as they are. A consumer compares the integer to decide whether
    // what it derived from a profile is still good, and that question does not change because a
    // project boundary went past.
    //
    // Save and restore outcomes go with the error, for the same reason. The storage generation does
    // not: it counts saves, and a project that loads after one still needs to see that it happened.
    this.profileError = undefined;
    this.storedProfileOutcomes.clear();
  };

  public registerCameraProfile(args: {PROFILE_JSON?: unknown} = {}): void {
    this.registerProfileText(args.PROFILE_JSON, (document) => document);
  }

  /**
   * Registers a profile under the camera id the project names, whatever id the document carries.
   *
   * The id in a document is the name the camera had where it was solved. A calibration app knows one
   * camera and calls it `default`; the app that uses the result may call the same camera `pose`.
   * Rebinding happens before validation, so the document is checked as the profile it is about to
   * become rather than as the one it was.
   */
  public registerCameraProfileAs(args: {PROFILE_JSON?: unknown; CAMERA_ID?: unknown} = {}): void {
    const cameraId = normalizeId(args.CAMERA_ID);
    this.registerProfileText(args.PROFILE_JSON, (document) => rebindCameraId(document, cameraId));
  }

  /**
   * Writes the profile registered for a camera to browser storage.
   *
   * Only a registered profile can be saved, so whatever reaches storage has already passed
   * validation. Other windows on the origin are told once the write has committed, not before: a
   * window that went looking on the strength of an uncommitted write would find nothing and conclude
   * there was nothing to find.
   */
  public async saveCameraProfile(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    const profile = this.profiles.get(cameraId);
    if (!profile) {
      this.storedProfileOutcomes.set(cameraId, {state: 'no-profile', detail: ''});
      return;
    }
    const label = profile.device?.label;
    const record: StoredCameraProfile = {
      profileId: profile.profileId,
      cameraId: profile.cameraId,
      calibratedAt: profile.calibratedAt,
      savedAt: new Date().toISOString(),
      ...(label === undefined ? {} : {deviceLabel: label}),
      document: serializeCameraIntrinsicProfile(profile)
    };
    try {
      await this.profileStore.put(record);
    } catch {
      this.storedProfileOutcomes.set(cameraId, {state: 'unavailable', detail: ''});
      return;
    }
    this.storedProfilesGeneration += 1;
    this.storedProfileOutcomes.set(cameraId, {state: 'saved', detail: describeStoredProfile(profile)});
    try {
      this.profileChannel?.postMessage({profileId: profile.profileId});
    } catch {
      // The save itself stands. Another window that missed the message still finds the profile the
      // next time it restores; it only loses the prompt to look now.
    }
  }

  /**
   * Registers the newest saved profile that fits the camera as it is configured now.
   *
   * Fails closed. Only a `compatible` verdict registers anything; `undetermined` is not a weaker yes,
   * and a camera that has not delivered a frame yet cannot be shown to match any calibration. When
   * nothing qualifies, whatever is already registered for the camera stays exactly as it was: a
   * restore that found nothing usable has no business taking away a profile that was.
   *
   * Every candidate is judged against the conditions directly, without going through the registry,
   * so trying a candidate that loses never displaces the registered one even for a moment.
   */
  public async restoreStoredCameraProfile(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    await this.restoreStoredProfile(normalizeId(args.CAMERA_ID), false);
  }

  /**
   * Like `restore stored camera profile`, but only from profiles calibrated on the device the camera
   * is running on now.
   *
   * Compatibility alone cannot tell two cameras of the same model apart: they report the same label
   * and the same capture conditions, so either one's calibration reads as `compatible` for the other.
   * What differs is the device id, which is scoped to this origin and browser profile. That scope is
   * exactly where browser storage lives, so a profile saved here and a camera opened here agree on it
   * for as long as the browser keeps both.
   *
   * A camera that is not running has no device id, and the answer is then `undetermined`. A profile
   * brought in from another browser carries another id and is never a candidate; register it with
   * the file and `bind camera profile ... to its current device` first.
   */
  public async restoreStoredCameraProfileForDevice(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    await this.restoreStoredProfile(normalizeId(args.CAMERA_ID), true);
  }

  /**
   * Records the device the camera is running on in its registered profile.
   *
   * For the case where the operator has said which camera a profile belongs to, typically by loading
   * a file for it. Only a profile `compatible` with the camera as it is now is bound: a profile that
   * does not fit is not made more trustworthy by naming a device in it. A label the camera reports is
   * written too when the profile has none; one it already has has been compared and matched.
   */
  public bindCameraProfileToDevice(args: {CAMERA_ID?: unknown} = {}): void {
    const cameraId = normalizeId(args.CAMERA_ID);
    const profile = this.profiles.get(cameraId);
    if (!profile) return;
    const conditions = this.conditionsOf(cameraId);
    if (conditions.deviceId.length === 0) return;
    if (evaluateProfileCompatibility(profile, conditions).state !== 'compatible') return;
    const document = JSON.parse(serializeCameraIntrinsicProfile(profile)) as Record<string, unknown>;
    const label = profile.device?.label ?? conditions.label;
    document['device'] = {...(label === undefined ? {} : {label}), deviceId: conditions.deviceId};
    this.profiles.register(document);
  }

  /** Whether the registered profile was calibrated on, or bound to, the device the camera runs on. */
  public cameraProfileOnDevice(args: {CAMERA_ID?: unknown} = {}): boolean {
    const cameraId = normalizeId(args.CAMERA_ID);
    const deviceId = this.profiles.get(cameraId)?.device?.deviceId;
    return deviceId !== undefined && deviceId.length > 0 && deviceId === this.conditionsOf(cameraId).deviceId;
  }

  /**
   * Starts a camera the way the page's query parameters ask, or as `start shared camera` does when
   * they ask nothing.
   *
   * How one app hands a camera to another it opens on the same origin. An app running several USB
   * cameras opens the lens calibration app for one of them, and the calibration has to be solved on
   * that device at the size the app will use: a camera the browser picks may be the other camera of
   * the same model, and a profile solved at another size is `incompatible`.
   *
   * `cameraDeviceId` is required exactly. `cameraWidth`, `cameraHeight` and `cameraFrameRate` are
   * asked for as `ideal`, the way the opening app asked, so the camera settles on the same mode.
   */
  public async startRequestedSharedCamera(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    if (this.blockLeases.has(cameraId)) return;
    const lease = await this.acquireCamera({
      owner: 'camera-source-block',
      cameraId,
      ...requestedCamera(globalThis.location?.search ?? '')
    });
    this.blockLeases.set(cameraId, lease);
  }

  /** Whether this browser has the camera button element at all. */
  public cameraButtonAvailable(): boolean {
    return supportsUserMediaElement();
  }

  /**
   * Starts a camera from the browser's own camera button, rather than from `getUserMedia`.
   *
   * For a `.sb3` opened in the editor. The document belongs to TurboWarp there, so no host above
   * the project can place a capability element -- and without one, the browser-managed handover is
   * closed to the work entirely. #39 kept this element out of the extension so that no extension
   * could manufacture an operator's intent; placing a block *is* that intent, and the browser still
   * collects the click and draws the prompt. What the block does is put the element where it can be
   * clicked.
   *
   * A camera id that already runs a stream joins it: a packaged work's host adopted one before the
   * project started, and asking again would only refuse (`adoptCamera` guards an id against a
   * second stream). So the same project runs in both distributions with this block in it.
   *
   * Nothing here throws into the project. A refusal, an unsupported browser and a failed open all
   * land in `shared camera error code`, and `start shared camera` remains available.
   */
  public async startSharedCameraFromCameraButton(args: {CAMERA_ID?: unknown} = {}): Promise<void> {
    const cameraId = normalizeId(args.CAMERA_ID);
    if (this.blockLeases.has(cameraId)) return;
    if (this.sessions.get(cameraId)?.stream) {
      // Somebody else already opened this id. Join it instead of asking for a second stream.
      this.blockLeases.set(cameraId, await this.acquireCamera({owner: 'camera-source-block', cameraId}));
      return;
    }
    if (!supportsUserMediaElement()) {
      this.cameraFailures.set(cameraId, {
        code: 'usermedia-unsupported',
        message: 'This browser has no camera button element.'
      });
      return;
    }
    const host = this.cameraControlsHost();
    const container = host ? null : this.cameraButtonContainer();
    if (!host && !container) {
      this.cameraFailures.set(cameraId, {
        code: 'usermedia-no-stage',
        message: 'The stage the camera button would be placed on was not found.'
      });
      return;
    }
    this.cameraButtons.get(cameraId)?.dismiss();
    const request = requestUserMedia({
      document,
      ...(host ? {cameraControls: host, cameraId} : {container: container!}),
      label: Scratch.translate('Allow the camera')
    });
    this.cameraButtons.set(cameraId, request);
    const outcome = await request.settled;
    if (this.cameraButtons.get(cameraId) === request) this.cameraButtons.delete(cameraId);
    if (outcome.kind === 'cancelled') {
      this.cameraFailures.set(cameraId, {
        code: 'usermedia-cancelled',
        message: 'The camera was not allowed.'
      });
      return;
    }
    if (outcome.kind === 'error') {
      this.cameraFailures.set(cameraId, {code: outcome.code, message: outcome.message});
      return;
    }
    try {
      // The tracks belong to the element's caller, which is this block. `adoptCamera` never stops
      // an adopted stream, so the session is told that this one is ours to stop when it ends.
      this.cameraButtonStreams.add(outcome.stream);
      this.blockLeases.set(
        cameraId,
        await this.adoptCamera({owner: 'camera-source-block', cameraId, stream: outcome.stream})
      );
    } catch (error) {
      outcome.stream.getTracks().forEach((track) => track.stop());
      this.cameraFailures.set(cameraId, cameraFailure(error));
    }
  }

  private cameraControlsHost() {
    if (Scratch.gui?.cameraControls) return Scratch.gui.cameraControls;
    if (typeof document === 'undefined' || !document.body) return null;
    this.standaloneControls ??= createStandaloneCameraControlsHost(document,
      Scratch.translate.language || document.documentElement?.lang || globalThis.navigator?.language || 'en');
    return this.standaloneControls.host;
  }

  /** Generic controls live here; consumers supply only preview-specific operations. */
  public registerCameraControls(options: CameraControlsOptions) {
    const host = this.cameraControlsHost();
    if (!host || typeof document === 'undefined') return null;
    const cameraId = normalizeId(options.cameraId);
    let stream: MediaStream | null = null;
    let lease: CameraLease | null = null;
    let request: UserMediaRequest | null = null;
    let disposed = false;
    const port = options.port || {isCameraRunning: () => this.isCameraRunning({CAMERA_ID: cameraId})};
    const panel = createCameraControls({...options, locale: options.locale || Scratch.translate.language || '', cameraId, document, host,
      port: {...port, isCameraRunning: () => this.isCameraRunning({CAMERA_ID: cameraId}) || port.isCameraRunning()},
      requestStart: async () => {
        if (disposed || request || this.isCameraRunning({CAMERA_ID: cameraId})) return;
        if (!supportsUserMediaElement()) throw new Error(Scratch.translate('This browser has no camera button element.'));
        request = requestUserMedia({document, cameraControls: host, cameraId, owner: options.owner,
          label: Scratch.translate('Allow the camera')});
        const outcome = await request.settled;
        request = null;
        if (outcome.kind === 'error') throw new Error(outcome.message);
        if (outcome.kind !== 'stream') return;
        if (disposed) { outcome.stream.getTracks().forEach(track => track.stop()); return; }
        stream = outcome.stream;
        try {
          const adopted = await this.adoptCamera({cameraId, owner: options.owner, stream});
          if (disposed) { adopted.release(); return; }
          lease = adopted;
        }
        catch (failure) { stream.getTracks().forEach(track => track.stop()); stream = null; throw failure; }
      }
    });
    const control = {...panel, dispose: () => {
      if (disposed) return;
      disposed = true;
      request?.dismiss(); panel.dispose();
      lease?.release();
      stream?.getTracks().forEach(track => track.stop());
      this.controls.delete(control);
    }};
    this.controls.add(control);
    return control;
  }

  /** Removes a camera button still waiting for an answer; the script waiting on it continues. */
  public hideCameraButton(args: {CAMERA_ID?: unknown} = {}): void {
    this.cameraButtons.get(normalizeId(args.CAMERA_ID))?.dismiss();
  }

  /**
   * Where the camera button goes: the element that holds the stage canvas.
   *
   * The preview is a renderer skin, so the extension has had no DOM of its own to hang this on. A
   * capability element cannot be drawn into WebGL, and the editor's own layout is not ours to
   * restructure, so it is placed over the canvas and centred, with the element keeping its own look.
   */
  private cameraButtonContainer(): Element | null {
    const renderer = Scratch.vm.runtime.renderer as CameraRenderer | undefined;
    const canvas = renderer?.gl?.canvas as {parentElement?: Element | null} | undefined;
    const parent = canvas?.parentElement ?? null;
    if (!parent) return null;
    // A statically positioned parent would place the element against the page, not the stage.
    const style = (parent as Element & {style?: CSSStyleDeclaration}).style;
    const computed = (globalThis as {getComputedStyle?: (element: Element) => CSSStyleDeclaration})
      .getComputedStyle?.(parent);
    if (style && computed?.position === 'static') style.position = 'relative';
    return parent;
  }

  private async restoreStoredProfile(cameraId: string, sameDevice: boolean): Promise<void> {
    let records: StoredCameraProfile[];
    try {
      records = await this.profileStore.list();
    } catch {
      this.storedProfileOutcomes.set(cameraId, {state: 'unavailable', detail: ''});
      return;
    }
    // Read after the list has arrived, so the verdict is about the camera as it is when it is used.
    const conditions = this.conditionsOf(cameraId);
    if (sameDevice && conditions.deviceId.length === 0) {
      this.storedProfileOutcomes.set(cameraId, {
        state: 'undetermined',
        detail: 'The camera is not running, so the device a saved profile was calibrated on cannot be compared.'
      });
      return;
    }
    let incompatible: CompatibilityReport | undefined;
    let undetermined: CompatibilityReport | undefined;
    let otherDevices = 0;
    for (const record of [...records].sort(newestFirst)) {
      const parsed = parseJson(record.document);
      if (!parsed.ok) continue;
      const document = rebindCameraId(parsed.value, cameraId);
      const result = readCameraProfileDocument(document);
      if (!result.ok) continue;
      if (sameDevice && result.profile.device?.deviceId !== conditions.deviceId) {
        otherDevices += 1;
        continue;
      }
      const report = evaluateProfileCompatibility(result.profile, conditions);
      if (report.state === 'compatible') {
        this.profiles.register(document);
        this.storedProfileOutcomes.set(cameraId, {
          state: 'restored',
          detail: describeStoredProfile(result.profile)
        });
        return;
      }
      if (report.state === 'incompatible') incompatible ??= report;
      else undetermined ??= report;
    }
    // A mismatch is reported ahead of an unsettled one. It is a definite reason the saved calibration
    // does not describe this camera, which a retry once the camera is running would not change.
    const decisive = incompatible ?? undetermined;
    this.storedProfileOutcomes.set(
      cameraId,
      decisive === undefined
        ? {
            state: 'none',
            detail:
              otherDevices === 0
                ? ''
                : `${otherDevices} saved profile(s) were calibrated on other devices and were not considered.`
          }
        : {state: decisive.state as StoredProfileState, detail: compatibilityDetail(decisive)}
    );
  }

  public storedCameraProfileResult(args: {CAMERA_ID?: unknown} = {}): string {
    return this.storedProfileOutcomes.get(normalizeId(args.CAMERA_ID))?.state ?? '';
  }

  public storedCameraProfileDetail(args: {CAMERA_ID?: unknown} = {}): string {
    return this.storedProfileOutcomes.get(normalizeId(args.CAMERA_ID))?.detail ?? '';
  }

  /**
   * A counter that moves whenever a profile is saved, here or in another window on this origin.
   *
   * A project waiting for the calibration app compares this integer rather than polling storage: it
   * restores when the number moves, and the restore decides whether what arrived is usable.
   */
  public storedCameraProfilesGeneration(): number {
    return this.storedProfilesGeneration;
  }

  public forgetCameraProfile(args: {CAMERA_ID?: unknown} = {}): void {
    this.profiles.forget(normalizeId(args.CAMERA_ID));
  }

  public cameraProfileRegistered(args: {CAMERA_ID?: unknown} = {}): boolean {
    return this.profiles.has(normalizeId(args.CAMERA_ID));
  }

  public cameraProfileJson(args: {CAMERA_ID?: unknown} = {}): string {
    const profile = this.profiles.get(normalizeId(args.CAMERA_ID));
    return profile ? serializeCameraIntrinsicProfile(profile) : '';
  }

  /**
   * The registered profile as a ROS `camera_info` YAML document, which is how a calibration is
   * written to a file or handed to another machine.
   *
   * The standard part loads in ROS and OpenCV-based tools as it is. What deciding compatibility needs
   * and ROS has no place for travels in the `turbowarp_camera_source` mapping, which ROS's reader
   * does not look at.
   */
  public cameraProfileYaml(args: {CAMERA_ID?: unknown} = {}): string {
    const profile = this.profiles.get(normalizeId(args.CAMERA_ID));
    return profile ? serializeCameraInfoYaml(profile) : '';
  }

  public cameraProfileError(): string {
    return this.profileError?.code ?? '';
  }

  public cameraProfileErrorDetail(): string {
    if (!this.profileError) return '';
    const {path, message} = this.profileError;
    return path ? `${path}: ${message}` : message;
  }

  public cameraProfileCompatibility(args: {CAMERA_ID?: unknown} = {}): string {
    const cameraId = normalizeId(args.CAMERA_ID);
    return this.assessmentOf(cameraId)?.compatibility.state ?? '';
  }

  public cameraProfileCompatibilityDetail(args: {CAMERA_ID?: unknown} = {}): string {
    const cameraId = normalizeId(args.CAMERA_ID);
    const assessment = this.assessmentOf(cameraId);
    return assessment === undefined ? '' : compatibilityDetail(assessment.compatibility);
  }

  public cameraProfileAdaptation(args: {CAMERA_ID?: unknown} = {}): string {
    const cameraId = normalizeId(args.CAMERA_ID);
    return this.assessmentOf(cameraId)?.adaptation.state ?? '';
  }

  public cameraProfileIntrinsicsJson(args: {CAMERA_ID?: unknown} = {}): string {
    const cameraId = normalizeId(args.CAMERA_ID);
    // Withholding intrinsics that do not fit is decided once, in the assessment, so this surface
    // and the runtime capability cannot drift into answering the question differently.
    const usable = this.intrinsicsOf(cameraId);
    return usable === undefined ? '' : JSON.stringify(usable);
  }

  public cameraConditionsJson(args: {CAMERA_ID?: unknown} = {}): string {
    return JSON.stringify(this.conditionsOf(normalizeId(args.CAMERA_ID)));
  }

  public cameraConditionsGeneration(args: {CAMERA_ID?: unknown} = {}): number {
    return this.generationOf(normalizeId(args.CAMERA_ID));
  }

  /**
   * Registers profile text, whichever of the two forms an operator was handed.
   *
   * A ROS `camera_info` YAML file is what the calibration app writes and what leaves the PC; profile
   * JSON is what this extension renders and stores. Both reach the same validator, so a file is
   * accepted or refused for the same reasons whichever form it came in.
   */
  private registerProfileText(value: unknown, prepare: (document: unknown) => unknown): void {
    const parsed = readProfileText(Scratch.Cast.toString(value ?? ''));
    if (!parsed.ok) {
      this.profileError = parsed.error;
      return;
    }
    const result = this.profiles.register(prepare(parsed.document));
    this.profileError = result.ok ? undefined : result.error;
  }

  /**
   * Listens for saves made in other windows on this origin.
   *
   * Absent where the browser has no BroadcastChannel. The generation then moves only for saves made
   * here, and a project still finds another window's profile the next time it restores.
   */
  private openProfileChannel(): BroadcastChannel | undefined {
    const Channel = globalThis.BroadcastChannel;
    if (typeof Channel !== 'function') return undefined;
    try {
      const channel = new Channel(cameraProfileChannelName);
      channel.onmessage = () => {
        this.storedProfilesGeneration += 1;
      };
      return channel;
    } catch {
      return undefined;
    }
  }

  /** What the track reports about itself right now. Read only. */
  private intrinsicsOf(cameraId: string): UsableIntrinsics | undefined {
    const id = normalizeId(cameraId);
    return this.assessmentOf(id)?.usable;
  }

  private conditionsOf(cameraId: string): CameraConditions {
    const id = normalizeId(cameraId);
    const session = this.sessions.get(id);
    if (!session?.stream) {
      return {width: 0, height: 0, deviceId: '', previewFlip: 'none'};
    }
    const track = session.stream.getVideoTracks()[0];
    let settings: Record<string, unknown> = {};
    try {
      settings = (track?.getSettings() ?? {}) as unknown as Record<string, unknown>;
    } catch {
      settings = {};
    }
    const device = this.devices.find((entry) => entry.deviceId === session.activeDeviceId);
    return readCameraConditions(
      {
        width: session.video?.videoWidth ?? 0,
        height: session.video?.videoHeight ?? 0,
        deviceId: session.activeDeviceId,
        previewFlip: this.previewFlip(session),
        ...(device?.label ? {label: device.label} : {})
      },
      settings
    );
  }

  /**
   * A counter that moves when the geometry does.
   *
   * Derived by comparing the members that affect projection, so it advances on
   * a resolution change or a zoom and stays put for a frame rate change. A
   * consumer holding a placement solved from these conditions compares one
   * number rather than re-checking each of them.
   */
  /**
   * The conditions that decide geometry, as one comparable string.
   *
   * The preview flip is not among them. It changes how the stage draws the frame and nothing about
   * how the lens projects, so folding it in would advance the generation and invalidate consumers'
   * work every time an operator turned the preview over.
   */
  private conditionsSignature(conditions: CameraConditions): string {
    return JSON.stringify([
      conditions.width,
      conditions.height,
      conditions.resizeMode ?? null,
      conditions.zoom ?? null,
      conditions.focusMode ?? null,
      conditions.focusDistance ?? null,
      conditions.deviceId
    ]);
  }

  /**
   * The assessment for a camera, reusing the last one while nothing it depends on has changed.
   *
   * The conditions are read on every call, so this cannot answer with a stale view of the camera.
   * What is skipped is the derivation: judging compatibility builds a finding for every member it
   * compares, each with its own sentence, and these reporters are read from blocks that a project
   * can evaluate on every frame. Reusing the result while the inputs are identical keeps that off
   * the frame budget without putting a staleness window in its place.
   */
  private assessmentOf(cameraId: string): ProfileAssessment | undefined {
    const id = normalizeId(cameraId);
    const conditions = this.conditionsOf(id);
    const signature = this.conditionsSignature(conditions);
    const profile = this.profiles.get(id);
    const cached = this.assessments.get(id);
    // Profile identity, not profileId: registering again replaces the stored object, and a document
    // re-registered under the same id may differ in every other member.
    if (cached && cached.signature === signature && cached.profile === profile) {
      return cached.assessment;
    }
    const assessment = this.profiles.assess(id, conditions);
    this.assessments.set(id, {signature, profile, assessment});
    return assessment;
  }

  private generationOf(cameraId: string): number {
    const id = normalizeId(cameraId);
    const conditions = this.conditionsOf(id);
    const signature = this.conditionsSignature(conditions);
    const previous = this.lastConditions.get(id);
    if (previous === undefined) {
      this.lastConditions.set(id, signature);
      this.generations.set(id, 0);
      return 0;
    }
    if (previous === signature) return this.generations.get(id) ?? 0;
    const next = (this.generations.get(id) ?? 0) + 1;
    this.lastConditions.set(id, signature);
    this.generations.set(id, next);
    return next;
  }

  private session(cameraId: string): CameraSession {
    const existing = this.sessions.get(cameraId);
    if (existing) return existing;
    const session: CameraSession = {
      cameraId,
      leases: new Set(),
      previewLeases: new Map(),
      active: true,
      stream: null,
      video: null,
      frameRotation: this.frameRotations.get(cameraId) ?? null,
      rotatedVideo: null,
      preview: null,
      startPromise: null,
      activeDeviceId: '',
      frameTimes: null,
      adopted: false
    };
    this.sessions.set(cameraId, session);
    return session;
  }

  /**
   * Brings a caller's stream into a session, taking the same path `start` takes after acquisition.
   *
   * `adopted` is set before anything can fail, so no failure path can reach the tracks.
   */
  private async adopt(session: CameraSession, stream: MediaStream): Promise<void> {
    session.adopted = true;
    session.startPromise = this.attachStream(session, stream, 'Camera adoption was cancelled.');
    try {
      await session.startPromise;
    } catch (error) {
      if (this.sessions.get(session.cameraId) === session) {
        this.stopCameraSession(session.cameraId);
      }
      this.cameraFailures.set(session.cameraId, cameraFailure(error));
      throw error;
    }
  }

  private async start(session: CameraSession, options: CameraAcquireOptions): Promise<void> {
    session.startPromise = (async () => {
      const stream = await mediaDevices().getUserMedia(videoConstraints(options));
      try {
        await this.attachStream(session, stream, 'Camera acquisition was cancelled.');
      } catch (error) {
        stream.getTracks().forEach((track) => track.stop());
        throw error;
      }
    })();
    try {
      await session.startPromise;
    } catch (error) {
      if (this.sessions.get(session.cameraId) === session) {
        this.stopCameraSession(session.cameraId);
      }
      this.cameraFailures.set(session.cameraId, cameraFailure(error));
      throw error;
    }
  }

  private async attachStream(
    session: CameraSession,
    stream: MediaStream,
    cancelled: string
  ): Promise<void> {
    if (!session.active) throw new Error(cancelled);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    let rotatedVideo: RotatedCameraVideo | null = null;
    try {
      video.srcObject = stream;
      await video.play();
      if (!session.active) throw new Error(cancelled);
      const rotation = session.frameRotation;
      if (rotation !== null) {
        rotatedVideo = createRotatedCameraVideo(video, rotation);
        session.rotatedVideo = rotatedVideo;
        await rotatedVideo.element.play();
        if (!session.active) throw new Error(cancelled);
      }
      session.stream = stream;
      session.video = video;
      session.frameTimes = new FrameTimeWatcher(
        rotatedVideo?.element ?? video,
        globalThis.performance?.timeOrigin ?? 0,
        rotatedVideo === null
      );
      this.watchStreamEnd(session, stream);
      this.updateActiveDevice(session);
      this.cameraFailures.delete(session.cameraId);
    } catch (error) {
      rotatedVideo?.dispose();
      video.srcObject = null;
      throw error;
    }
  }

  private nextPreviewBlockRevision(cameraId: string): number {
    const revision = (this.blockPreviewRevisions.get(cameraId) ?? 0) + 1;
    this.blockPreviewRevisions.set(cameraId, revision);
    return revision;
  }

  private isStreamRunning(stream: MediaStream): boolean {
    return stream.active !== false && stream.getVideoTracks().some((track) => track.readyState !== 'ended');
  }

  private watchStreamEnd(session: CameraSession, stream: MediaStream): void {
    const handleEnded = (): void => {
      if (this.sessions.get(session.cameraId) !== session || session.stream !== stream) return;
      if (!this.isStreamRunning(stream)) this.stopCameraSession(session.cameraId);
    };
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', handleEnded, {once: true});
    }
  }

  private updateActiveDevice(session: CameraSession): void {
    const track = session.stream?.getVideoTracks()[0] ?? null;
    const settings = track?.getSettings();
    session.activeDeviceId = typeof settings?.deviceId === 'string' ? settings.deviceId : '';
  }

  private trackSetting(
    session: CameraSession,
    name: 'width' | 'height' | 'frameRate'
  ): number {
    const value = session.stream?.getVideoTracks()[0]?.getSettings()[name];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  private ensurePreview(session: CameraSession): void {
    const video = session.rotatedVideo?.element ?? session.video;
    if (session.preview || !video) return;
    const runtime = Scratch.vm.runtime;
    session.preview = createVideoPreview(
      runtime.renderer as CameraRenderer | undefined,
      video,
      this.previewFlip(session),
      () => runtime.requestRedraw?.()
    );
  }

  /**
   * How the preview is shown for a camera several consumers may be watching.
   *
   * Any consumer asking for a flipped preview flips it for everyone, which is
   * the same rule the previous boolean followed.
   */
  private previewFlip(session: CameraSession): Flip {
    for (const flip of session.previewLeases.values()) {
      if (flip !== 'none') return flip;
    }
    return 'none';
  }

  private getFrameSource(session: CameraSession): CameraFrameSource {
    const video = session.rotatedVideo?.element ?? session.video;
    if (!video || !session.stream) {
      throw new Error('Shared camera is not running.');
    }
    const frameTime = session.frameTimes?.latest();
    return Object.freeze({
      kind: 'video',
      element: video,
      width: video.videoWidth,
      height: video.videoHeight,
      previewFlip: this.previewFlip(session),
      deviceId: session.activeDeviceId,
      ...(frameTime === undefined ? {} : {frameTime})
    });
  }

  private stopWhenUnused(session: CameraSession): void {
    // A lease released after its session was replaced must not stop the
    // session that now owns the camera id.
    if (this.sessions.get(session.cameraId) !== session) return;
    if (session.leases.size === 0) this.stopCameraSession(session.cameraId);
  }

  private stopCameraSession(cameraId: string): void {
    const session = this.sessions.get(cameraId);
    if (!session) return;
    session.active = false;
    this.nextPreviewBlockRevision(cameraId);
    session.preview?.dispose();
    session.frameTimes?.dispose();
    session.frameTimes = null;
    session.rotatedVideo?.dispose();
    session.rotatedVideo = null;
    // An adopted stream is detached and left running. Stopping a track cannot be undone and takes
    // the frames away from every other consumer of that stream, so only the side that opened it can
    // know when that is right. A stream the camera button opened for a block is the exception:
    // that side is this extension, and nobody else holds the stream to stop it later.
    const stream = session.stream;
    if (stream && (!session.adopted || this.cameraButtonStreams.has(stream))) {
      this.cameraButtonStreams.delete(stream);
      stream.getTracks().forEach((track) => track.stop());
    }
    if (session.video) session.video.srcObject = null;
    session.stream = null;
    session.video = null;
    session.startPromise = null;
    session.preview = null;
    session.activeDeviceId = '';
    session.leases.clear();
    session.previewLeases.clear();
    this.sessions.delete(cameraId);
    this.blockLeases.delete(cameraId);
    this.blockPreviewLeases.delete(cameraId);
    this.assessments.delete(cameraId);
  }

  private toScratchBlock(block: BlockDefinition): Record<string, unknown> {
    return {
      opcode: block.opcode,
      blockType: Scratch.BlockType[block.blockType],
      text: Scratch.translate(block.text),
      arguments: Object.fromEntries(
        Object.entries(block.arguments).map(([name, argument]) => [
          name,
          {
            type: Scratch.ArgumentType[argument.type],
            defaultValue: argument.defaultValue,
            ...(argument.menu === undefined ? {} : {menu: argument.menu})
          }
        ])
      )
    };
  }
}
