import type { BuildInfo } from '../../core/update/update-flow';

// Written into the bundle by vite.main.config.mts.
declare const __BUILD_COMMIT__: string | undefined;
declare const __BUILD_DATE__: string | undefined;

/** The commit this app was built from. The version number stays 0.1.0, so the commit is the version. */
export function buildInfo(): BuildInfo {
  const commit = typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : '';
  const date = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '';
  return { commit: /^[0-9a-f]{40}$/.test(commit) ? commit : null, date: date || null };
}
