import type {FixedInputEditorOptions} from '@kubohiroya/turbowarp-extension-data-editor';
import {fixedInputBundle} from './fixed-input-schema.js';

const extensionId = 'kubohiroyacamerasource';
const flips = ['none', 'horizontal', 'vertical', 'both'];
const known = (value: unknown) => flips.some(flip => flip === value);

/** What the editing form calls the input. The saved values stay the same in both languages. */
const previewFlipText = {
  ja: {label: '映像の反転', help: 'horizontal は左右、vertical は上下、both は両方を反転します。none は反転しません。'},
  en: {label: 'Preview flip', help: 'horizontal swaps left and right, vertical swaps top and bottom, both does both, and none does neither.'}
};

/**
 * `./editor-metadata` publishes this declaration without importing any package, so it does not use
 * the shared binding of the data editor. Device and session prerequisites remain runtime behavior.
 */
export const createFixedInputEditors = (japanese: boolean): readonly FixedInputEditorOptions[] => [
  {apiVersion: 1, extensionId, editorId: 'showCameraPreview-fixed', opcodes: [`${extensionId}_showCameraPreview`],
    contractId: 'turbowarp-camera-source/showCameraPreview', contractRevision: '1',
    validationContext: () => ({consumerId: 'turbowarp-camera-source', nowMs: 0, settings: null}),
    readOnlyArguments: [],
    bindings: [{
      argument: 'PREVIEW_FLIP', schemaBundle: fixedInputBundle('showCameraPreview', 'PREVIEW_FLIP'),
      control: {...previewFlipText[japanese ? 'ja' : 'en'], kind: 'enum', choices: flips.map(value => ({value}))},
      read: value => value,
      encode(value) {
        if (typeof value !== 'string' || !known(value)) throw new TypeError('Choose a known value.');
        return value;
      },
      validateCandidate: candidate => known(candidate) ? [] : [{message: 'Invalid fixed input.'}]
    }]
  }
];

/** The declaration for tools that only read which inputs the form edits. */
export const fixedInputEditors = createFixedInputEditors(false);
