import {defineConfig} from 'vite';
import {extensionManifestPlugin} from '@kubohiroya/turbowarp-extension-manifest';
import {extensionDistributionPlugin} from '@kubohiroya/turbowarp-extension-manifest/distribution-plugin';
import {turboWarpExtension} from '@kubohiroya/vite-plugin-turbowarp-extension';
import packageJson from './package.json' with {type: 'json'};
import definitions from './src/block-definitions.json' with { type: 'json' };
import {extensionConfig, extensionDescriptions} from './src/config.js';

export default defineConfig({
  plugins: [
    turboWarpExtension({
      id: extensionConfig.id,
      name: extensionConfig.name,
      description: extensionConfig.description,
      descriptions: extensionDescriptions,
      author: extensionConfig.author,
      license: extensionConfig.license,
      unsandboxed: 'required',
      package: packageJson,
      fileName: `${extensionConfig.slug}.js`
    }),
    extensionManifestPlugin({
      id: extensionConfig.id,
      definitions
    }),
    {
      name: 'stable-generated-region-comments',
      enforce: 'post',
      generateBundle(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type === 'chunk') {
            // Editor packages belong to the host GUI, never to standalone camera playback. Only the small
            // module that hands our declarations to that GUI, which imports nothing, is bundled.
            const editorDependency = Object.keys(output.modules).find(id =>
              /(?:^|\/)node_modules\/(?:.*\/)?(?:@kubohiroya\/turbowarp-extension-data-editor(?!\/dist\/block-editor-registration\.js$)|ajv|ajv-formats|yaml|react|react-dom|@rjsf\/[^/]+)(?:\/|$)/u.test(id));
            if (editorDependency) this.error(`Camera runtime includes an editor dependency: ${editorDependency}`);
            output.code = output.code.replace(/^[ \t]*\/\/#(?:end)?region\b[^\r\n]*(?:\r?\n|$)/gmu, '');
          }
        }
      }
    },
    // An editor checks this file before it moves a project to another version.
    extensionDistributionPlugin({packageMetadata: packageJson, settings: extensionConfig})
  ]
});
