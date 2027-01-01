type TurboWarpExtension = import('@kubohiroya/turbowarp-runtime-adapter/extension').TurboWarpExtension;

type ExtensionHost = import('@kubohiroya/turbowarp-runtime-adapter/extension').ExtensionHost;

interface ScratchApi extends ExtensionHost {
  gui?: {cameraControls?: import('./camera-controls-host.js').CameraControlsHost};
  vm: {
    runtime: Record<string, unknown> & {
      renderer?: unknown;
      requestRedraw?: () => void;
      on?: (event: string, listener: () => void) => void;
      off?: (event: string, listener: () => void) => void;
    };
  };
}

declare const Scratch: ScratchApi;
