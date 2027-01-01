import type {FixedInputEditorOptions} from '@kubohiroya/turbowarp-extension-data-editor';
import {fixedInputBundle} from './fixed-input-schema.js';

const extensionId = 'kubohiroyacamerasource';
const flips = ['none', 'horizontal', 'vertical', 'both'];
const known = (value: unknown) => flips.some(flip => flip === value);

/**
 * `./editor-metadata` publishes this declaration without importing any package, so it does not use
 * the shared binding of the data editor. Device and session prerequisites remain runtime behavior.
 */
export const fixedInputEditors: readonly FixedInputEditorOptions[] = [
  {apiVersion: 1, extensionId, editorId: 'showCameraPreview-fixed', opcodes: [`${extensionId}_showCameraPreview`],
    contractId: 'turbowarp-camera-source/showCameraPreview', contractRevision: '1',
    validationContext: () => ({consumerId: 'turbowarp-camera-source', nowMs: 0, settings: null}),
    readOnlyArguments: [],
    bindings: [{
      argument: 'PREVIEW_FLIP', schemaBundle: fixedInputBundle('showCameraPreview', 'PREVIEW_FLIP'),
      control: {label: 'PREVIEW_FLIP', kind: 'enum', choices: flips.map(value => ({value}))},
      read: value => value,
      encode(value) {
        if (typeof value !== 'string' || !known(value)) throw new TypeError('Choose a known value.');
        return value;
      },
      validateCandidate: candidate => known(candidate) ? [] : [{message: 'Invalid fixed input.'}]
    }]
  }
];
