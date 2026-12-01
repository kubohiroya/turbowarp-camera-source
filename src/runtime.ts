/**
 * The contract other extensions use to share a camera with this one.
 *
 * Published as its own entry point so a consumer states what it expects instead of re-declaring it.
 * A hand-written copy of an interface compiles perfectly against nothing: when the shape here
 * changes, the copy keeps type-checking in its own repository and fails at runtime in a browser,
 * which is the worst order to find out. Importing these declarations moves that failure to the
 * consumer's build.
 *
 * This module holds no logic and pulls in none of the extension, so importing it costs a consumer
 * nothing at runtime beyond the three constants below.
 */

/** The extension ID, as it appears in block opcodes and in a project's extension list. */
export const cameraSourceExtensionId = 'kubohiroyacamerasource';

/**
 * Where the extension instance puts itself on the VM runtime.
 *
 * Present as soon as the extension is registered. Absent means Camera Source is not loaded, which a
 * consumer has to handle whatever else it does.
 */
export const cameraSourceRuntimeKey = 'ext_kubohiroyacamerasource';

/**
 * Where the versioned capability sits, when the build publishing it has that path enabled.
 *
 * Separate from `cameraSourceRuntimeKey` on purpose. The extension key is present as soon as Camera
 * Source is registered; this one appears only when the calibration profile contract is switched on.
 * A consumer can therefore tell "not loaded" from "loaded, and not offering profiles", and neither
 * has to be reported as the other.
 */
export const cameraSourceCapabilityKey = 'kubohiroyaCameraSourceCapability';

/** The capability version this build implements. `requireVersion` refuses any other. */
export const cameraSourceCapabilityVersion = 1 as const;

/**
 * Which way an image has been turned over.
 *
 * `horizontal` is the left-right mirror, matching `cv::flip` with a flip code of 1, ffmpeg's
 * `hflip` and CSS `scaleX(-1)`. Rotation is deliberately not folded in: a portrait capture is a
 * rotation and not a flip, and once both exist their order matters.
 */
export type Flip = 'none' | 'horizontal' | 'vertical' | 'both';

/** Clockwise degrees from the camera's video pixels into the host's stage coordinates. */
export type CameraFrameRotation = 0 | 90 | 180 | 270 | -90 | -180 | -270;

/** What taking a lease needs, however the stream behind it was obtained. */
export interface CameraLeaseOptions {
  /** Free text naming the caller. Appears in diagnostics; never used to decide anything. */
  owner?: string;
  /** The role name of the stream, such as `pose` or `qr`. Callers naming the same one share it. */
  cameraId?: string;
  /** How this consumer wants the stage preview drawn. Only meaningful together with `preview`. */
  previewFlip?: Flip;
  preview?: boolean;
}

export interface CameraAcquireOptions extends CameraLeaseOptions {
  deviceId?: string;
  video?: MediaTrackConstraints | boolean;
}

/**
 * What adopting a stream the caller already holds needs.
 *
 * No `deviceId` or `video`: the stream exists, so there is nothing left to constrain. Which device
 * it came from is readable from the track, and `CameraFrameSource.deviceId` reports it.
 */
export interface CameraAdoptOptions extends CameraLeaseOptions {
  /**
   * The stream to share. Camera Source never stops its tracks.
   *
   * Releasing the last lease ends the session and detaches the stream, leaving the caller to stop
   * it when it is finished with the camera. Stopping a track cannot be undone and takes the frames
   * away from every other consumer of the same stream, so the side that opened it is the only side
   * that can know when that is right.
   */
  stream: MediaStream;
}

export interface CameraFrameSource {
  readonly kind: 'video';
  readonly element: HTMLVideoElement;
  readonly width: number;
  readonly height: number;
  /**
   * How the stage preview is being drawn, which says nothing about the pixels.
   *
   * The preview applies this flip after any configured frame rotation. The flip only affects
   * rendering. Use it to align an overlay with the preview.
   */
  readonly previewFlip: Flip;
  readonly deviceId: string;
  /**
   * When the frame the element is showing was captured, as of the moment this source was taken.
   *
   * Absent until the camera has presented a frame, and where the browser has no
   * `requestVideoFrameCallback`; absent means unknown, never now. The element can present a newer
   * frame between taking the source and reading pixels from it, so the time belongs to the frame
   * presented when the source was taken — take the source immediately before reading pixels.
   */
  readonly frameTime?: CameraFrameTime;
}

/**
 * The capture time of a presented frame.
 *
 * `timestampUs` is microseconds since the Unix epoch on the page's monotonic clock
 * (`performance.timeOrigin + time`). Cameras on one page share that clock, so their frames can be
 * compared directly; it is not synchronized with any other computer.
 */
export interface CameraFrameTime {
  readonly timestampUs: number;
  /**
   * `capture` is when the frame left the device (`captureTime`). `presentation` is when the browser
   * presented it (`presentationTime`), later by the capture and decode pipeline, and used only where
   * the browser reports no capture time.
   */
  readonly source: 'capture' | 'presentation';
  /** Increases with every presented frame, so a frame already used can be recognized. */
  readonly presentedFrames: number;
}

export interface CameraLease {
  getFrameSource(): CameraFrameSource;
  /**
   * The frame the camera is presenting, encoded as a still image.
   *
   * For a consumer that wants a file rather than pixels: an asset store, a download, a server
   * publishing the latest frame. One that is going to process the image itself should read
   * `getFrameSource().element` instead and skip the encode.
   *
   * It draws from the stream this lease already holds, so it never opens a second camera, and it
   * changes nothing about the session: the lease is released the same way whether or not anything
   * was captured.
   *
   * Optional for the same reason as `adoptCamera`: this surface is narrowed by shape rather than by
   * a version, so a consumer compiled against these declarations can still meet a build that
   * predates the method. Feature detect it with `typeof lease.captureFrame === 'function'`.
   */
  captureFrame?(options?: CameraCaptureOptions): Promise<CameraSnapshot>;
  release(): Promise<void>;
}

export type {
  CameraCaptureOptions,
  CameraSnapshot,
  CameraSnapshotType
} from './snapshot.js';

import type {CameraCaptureOptions, CameraSnapshot} from './snapshot.js';

/**
 * What `Scratch.vm.runtime[cameraSourceRuntimeKey]` offers.
 *
 * Only the members a sharing consumer needs are named here. The extension instance carries its
 * block methods as well, but those are the block surface and not a contract between extensions.
 */
export interface CameraSourceRuntime {
  acquireCamera(options?: CameraAcquireOptions): Promise<CameraLease>;
  /**
   * Opt a camera id into shared frame rotation before acquiring or adopting it. Pass the angle
   * needed to bring browser-provided video pixels into stage coordinates. Update the angle while
   * running, including to zero, and every lease keeps the same video element. Set `null` to reset
   * the current output to zero and restore direct capture on the next start. The setting belongs
   * to the runtime.
   *
   * The rotated video feeds the preview, frame source and snapshots. Calibration still describes
   * native camera pixels. Use an unrotated session when solving or applying a calibration.
   */
  setCameraFrameRotation?(cameraId: string, rotation: CameraFrameRotation | null): void;
  /**
   * Shares a stream the caller already obtained, instead of opening a camera.
   *
   * Optional because this surface is narrowed by shape rather than by a version, so a consumer
   * compiled against these declarations can still meet a build that predates the method. Feature
   * detect it: `typeof runtime.adoptCamera === 'function'`. A caller reaching for it is already
   * feature detecting whatever produced the stream.
   */
  adoptCamera?(options: CameraAdoptOptions): Promise<CameraLease>;
}

/**
 * The profile contract, re-exported so a consumer states it rather than restating it.
 *
 * These are declarations only and cost a consumer nothing at run time. They are published because a
 * hand-written copy is checked against nothing: `turbowarp-camera-calibration` wrote its own copy of
 * the registry, named a method this extension does not have, and every attempt to publish a profile
 * failed for a reason unrelated to the message it produced. Its type-check passed throughout.
 */
export type {
  CameraProfileView,
  CameraSourceCapabilityV1
} from './runtime-capability.js';

export type {
  CalibrationCapture,
  CalibrationDeviceHint,
  CalibrationImage,
  CalibrationQuality,
  CameraDistortion,
  CameraIntrinsicProfileV1,
  CameraIntrinsics,
  CameraModel,
  DistortionModel,
  ProfileError,
  ProfileErrorCode,
  ProfileResult
} from './calibration/types.js';

export type {
  AdaptationCode,
  AdaptationState,
  ProfileAdaptation,
  UsableIntrinsics
} from './calibration/adaptation.js';

export type {
  CompatibilityCode,
  CompatibilityFinding,
  CompatibilityReport,
  CompatibilityState,
  FindingState
} from './calibration/compatibility.js';

export type {CameraConditions} from './calibration/conditions.js';

import type {CameraSourceCapabilityV1} from './runtime-capability.js';

/** Narrows a runtime value to the Camera Source surface, so a missing extension reads as absent. */
export function readCameraSourceRuntime(runtime: unknown): CameraSourceRuntime | undefined {
  if (typeof runtime !== 'object' || runtime === null) return undefined;
  const candidate = (runtime as Record<string, unknown>)[cameraSourceRuntimeKey];
  if (typeof candidate !== 'object' || candidate === null) return undefined;
  const {acquireCamera} = candidate as {acquireCamera?: unknown};
  return typeof acquireCamera === 'function' ? (candidate as CameraSourceRuntime) : undefined;
}

/**
 * Narrows a runtime value to the profile capability, or reports it as unavailable.
 *
 * Undefined means one of two things a consumer usually handles the same way: Camera Source is not
 * loaded, or it is loaded with the profile contract switched off. `readCameraSourceRuntime` is what
 * separates them when the difference matters -- a consumer that can still share a camera but cannot
 * ask about calibration should say that, rather than reporting the extension as missing.
 *
 * A version this build does not implement is a third thing again, and not an absence: the capability
 * is returned, and `requireVersion` refuses out loud when asked for a version it cannot honour.
 */
export function readCameraSourceCapability(
  runtime: unknown
): CameraSourceCapabilityV1 | undefined {
  if (typeof runtime !== 'object' || runtime === null) return undefined;
  const candidate = (runtime as Record<string, unknown>)[cameraSourceCapabilityKey];
  if (typeof candidate !== 'object' || candidate === null) return undefined;
  const {requireVersion} = candidate as {requireVersion?: unknown};
  return typeof requireVersion === 'function' ? (candidate as CameraSourceCapabilityV1) : undefined;
}
