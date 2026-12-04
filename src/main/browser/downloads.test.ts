import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { DownloadRegistry, uniqueDownloadPath } from './downloads';

const dir = '/Users/x/Downloads';
const existing = (...names: string[]) => (p: string) => names.map((n) => path.join(dir, n)).includes(p);

describe('uniqueDownloadPath', () => {
  test('never overwrites: name, name (1), name (2)', () => {
    expect(uniqueDownloadPath(dir, 'export.csv', existing())).toBe(path.join(dir, 'export.csv'));
    expect(uniqueDownloadPath(dir, 'export.csv', existing('export.csv'))).toBe(path.join(dir, 'export (1).csv'));
    expect(uniqueDownloadPath(dir, 'export.csv', existing('export.csv', 'export (1).csv'))).toBe(path.join(dir, 'export (2).csv'));
  });

  test('a name without extension', () => {
    expect(uniqueDownloadPath(dir, 'label', existing('label'))).toBe(path.join(dir, 'label (1)'));
  });

  test('path tricks stay inside the folder', () => {
    expect(uniqueDownloadPath(dir, '../../evil.sh', existing())).toBe(path.join(dir, 'evil.sh'));
    expect(uniqueDownloadPath(dir, '..\\..\\evil.sh', existing())).toBe(path.join(dir, 'evil.sh'));
    expect(uniqueDownloadPath(dir, '.hidden', existing())).toBe(path.join(dir, 'hidden'));
  });

  test('an empty name becomes "download"', () => {
    expect(uniqueDownloadPath(dir, '', existing())).toBe(path.join(dir, 'download'));
    expect(uniqueDownloadPath(dir, '/', existing())).toBe(path.join(dir, 'download'));
  });
});

describe('DownloadRegistry', () => {
  test('only recorded downloads resolve to a path', () => {
    const r = new DownloadRegistry();
    const id = r.add('/Users/x/Downloads/export.csv');
    expect(r.pathOf(id)).toBe('/Users/x/Downloads/export.csv');
    expect(r.pathOf('unknown')).toBeNull();
    expect(r.pathOf('/etc/passwd')).toBeNull();
  });
});
