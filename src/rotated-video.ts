import type {CameraFrameRotation} from './runtime.js';

export interface RotatedCameraVideo {
  readonly element: HTMLVideoElement;
  setRotation(rotation: CameraFrameRotation): void;
  dispose(): void;
}

export function createRotatedCameraVideo(
  source: HTMLVideoElement,
  initialRotation: CameraFrameRotation
): RotatedCameraVideo {
  const canvas = document.createElement('canvas');
  const drawing = canvas.getContext('2d', {alpha: false});
  if (!drawing || typeof canvas.captureStream !== 'function') {
    throw new Error('Camera frame rotation requires canvas video capture.');
  }
  const context = drawing;

  let rotation = initialRotation;
  function drawFrame(): void {
    const {videoWidth: width, videoHeight: height} = source;
    if (!width || !height || source.readyState < 2) return;
    const quarterTurn = Math.abs(rotation) % 180 === 90;
    const outputWidth = quarterTurn ? height : width;
    const outputHeight = quarterTurn ? width : height;
    if (canvas.width !== outputWidth) canvas.width = outputWidth;
    if (canvas.height !== outputHeight) canvas.height = outputHeight;
    context.save();
    try {
      context.translate(outputWidth / 2, outputHeight / 2);
      context.rotate(rotation * Math.PI / 180);
      context.drawImage(source, -width / 2, -height / 2);
    } finally {
      context.restore();
    }
  }

  // Set the initial canvas dimensions before creating the capture track.
  drawFrame();
  const element = document.createElement('video');
  element.muted = true;
  element.playsInline = true;
  const stream = canvas.captureStream();
  let cancelFrame: (() => void) | undefined;
  let lastTime = source.currentTime;
  let disposed = false;

  function update(): void {
    if (disposed) return;
    if (typeof source.requestVideoFrameCallback === 'function' || source.currentTime !== lastTime) {
      drawFrame();
      lastTime = source.currentTime;
    }
    schedule();
  }

  function schedule(): void {
    if (typeof source.requestVideoFrameCallback === 'function') {
      const id = source.requestVideoFrameCallback(update);
      cancelFrame = () => source.cancelVideoFrameCallback(id);
    } else {
      const id = requestAnimationFrame(update);
      cancelFrame = () => cancelAnimationFrame(id);
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelFrame?.();
    element.srcObject = null;
    for (const track of stream.getTracks()) track.stop();
  }

  try {
    element.srcObject = stream;
    drawFrame();
    schedule();
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    element,
    setRotation(nextRotation) {
      if (disposed || nextRotation === rotation) return;
      rotation = nextRotation;
      drawFrame();
    },
    dispose
  };
}
