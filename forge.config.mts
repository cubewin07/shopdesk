import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerZIP } from '@electron-forge/maker-zip';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

/**
 * What goes into the app. The Vite plugin alone keeps only /.vite, but better-sqlite3 is a native
 * module, not bundled, so without it the app can't start once it is outside this repo.
 */
const PACKAGED = [
  /^\/\.vite(\/|$)/,
  /^\/package\.json$/,
  /^\/node_modules$/,
  /^\/node_modules\/better-sqlite3$/,
  /^\/node_modules\/better-sqlite3\/(package\.json|LICENSE)$/,
  /^\/node_modules\/better-sqlite3\/lib(\/|$)/,
  /^\/node_modules\/better-sqlite3\/prebuilds(\/darwin-[^/]+)?$/,
];

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    appBundleId: 'com.cubewin07.shopdesk',
    icon: 'assets/icon',
    // The update button runs these from inside the app.
    extraResource: ['scripts/app-build.sh', 'scripts/swap-app.sh'],
    ignore: (file: string) => file !== '' && !PACKAGED.some((re) => re.test(file)),
  },
  hooks: {
    // Signed for this Mac only (no Apple account). Without it the signature is broken: packaging
    // changes the app after Electron's own signature was made.
    postPackage: async (_config, { outputPaths }) => {
      for (const dir of outputPaths) {
        for (const name of readdirSync(dir).filter((n) => n.endsWith('.app'))) {
          execFileSync('codesign', ['--force', '--deep', '--sign', '-', path.join(dir, name)], { stdio: 'pipe' });
        }
      }
    },
  },
  rebuildConfig: {},
  makers: [new MakerZIP({}, ['darwin'])],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: 'src/main/main.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
        {
          entry: 'src/preload/preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
