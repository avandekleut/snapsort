import { createRequire } from 'node:module';
import { build, type Plugin } from 'esbuild';

/**
 * Resolve bare imports with Node's own algorithm. esbuild's built-in
 * resolution switches to Yarn Plug'n'Play when it finds a `.pnp.cjs` in any
 * parent folder (one in $HOME broke this build), and then refuses packages
 * that sit in node_modules. This repo uses node_modules.
 */
const nodeResolution: Plugin = {
  name: 'node-resolution',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith('@aws-sdk/') || args.path.startsWith('node:')) {
        return { path: args.path, external: true };
      }
      try {
        return {
          path: createRequire(`${args.resolveDir}/`).resolve(args.path),
        };
      } catch {
        return undefined;
      }
    });
  },
};

/**
 * Bundles the backend's Lambda entries (`{ index: …/lambda.ts }` makes
 * `outDir/index.js`) with esbuild (no Docker).
 */
export async function bundleBackend(
  entries: Record<string, string>,
  outDir: string,
) {
  await build({
    entryPoints: entries,
    outdir: outDir,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    minify: true,
    sourcemap: true,
    plugins: [nodeResolution],
  });
}
