import { describe, expect, test, vi } from 'vitest';
import { extractKey, KeyRecovery, withNewKey, type KeyRecoveryDeps } from './key-update';

const URL = 'http://127.0.0.1:23090/mcp';
const KEY = 'new-key-1234567890abcdef';

describe('extractKey', () => {
  test('takes the key out of the command Shop Manager copies, or a bare key', () => {
    expect(extractKey(`claude mcp add --transport http shopmanager "${URL}" --header "Authorization: Bearer ${KEY}"`)).toBe(KEY);
    expect(extractKey(`  ${KEY}\n`)).toBe(KEY);
  });
  test('anything else is not a key', () => {
    for (const t of ['', 'dạ shop chào anh/chị', 'short', 'two words-long-enough-here', 'https://example.com/aaaaaaaaaaaa', 'Authorization: Bearer YOUR_KEY']) expect(extractKey(t)).toBeNull();
  });
});

describe('withNewKey', () => {
  const server = (key: string, url = URL) => ({ type: 'http', url, headers: { Authorization: `Bearer ${key}`, 'X-Other': '1' } });
  test('replaces the key in user and project settings and leaves everything else alone', () => {
    const before = { theme: 'dark', mcpServers: { shopmanager: server('old'), other: server('keep') }, projects: { '/a': { mcpServers: { shopmanager: server('old') }, n: 1 }, '/b': { n: 2 } } };
    const after = JSON.parse(withNewKey(JSON.stringify(before), URL, KEY)) as typeof before;
    expect(after).toEqual({ ...before, mcpServers: { shopmanager: server(KEY), other: server('keep') }, projects: { '/a': { mcpServers: { shopmanager: server(KEY) }, n: 1 }, '/b': { n: 2 } } });
  });
  test('adds the user server when it was removed; a server at another address keeps its key', () => {
    const after = JSON.parse(withNewKey(JSON.stringify({ projects: { '/a': { mcpServers: { shopmanager: server('old', 'http://elsewhere/mcp') } } } }), URL, KEY)) as Record<string, never>;
    expect(after).toMatchObject({ mcpServers: { shopmanager: { type: 'http', url: URL, headers: { Authorization: `Bearer ${KEY}` } } }, projects: { '/a': { mcpServers: { shopmanager: server('old', 'http://elsewhere/mcp') } } } });
  });
  test('an unreadable config throws, so it is never overwritten', () => {
    expect(() => withNewKey('{broken', URL, KEY)).toThrow();
  });
});

describe('KeyRecovery', () => {
  function setup(over: Partial<KeyRecoveryDeps> = {}) {
    let now = 0;
    const d = {
      ask: vi.fn(async (_problem?: string): Promise<'copied' | 'later' | 'timeout' | 'closed'> => 'copied'),
      closeAsk: vi.fn(),
      readClipboard: vi.fn(async () => KEY),
      clearClipboard: vi.fn(async () => {}),
      verify: vi.fn(async (_key: string): Promise<'ok' | 'rejected' | 'unreachable'> => 'ok'),
      save: vi.fn((_key: string) => {}),
      tell: vi.fn(async (_text: string) => {}),
      log: vi.fn((_text: string) => {}),
      wait: vi.fn(async () => {}),
      now: () => now,
      broken: vi.fn((_reason: string) => {}),
    };
    Object.assign(d, over);
    return { d, r: new KeyRecovery(d), advance: (ms: number) => (now += ms) };
  }

  test('tells the owner once, checks the copied key, saves it and clears the clipboard', async () => {
    const { d, r } = setup();
    await Promise.all([r.rejected(), r.rejected(), r.rejected()]);
    expect(d.tell).toHaveBeenCalledOnce();
    expect(d.verify).toHaveBeenCalledWith(KEY);
    expect(d.save).toHaveBeenCalledExactlyOnceWith(KEY);
    expect(d.clearClipboard).toHaveBeenCalledWith(KEY);
  });

  test('never saves a refused key or a clipboard without one: it asks again and says why', async () => {
    const { d, r } = setup();
    d.readClipboard.mockResolvedValueOnce('xin chào');
    d.verify.mockResolvedValueOnce('rejected');
    await r.rejected();
    expect(d.ask.mock.calls.map((c) => c[0])).toEqual([undefined, expect.stringContaining('Chưa thấy mã'), expect.stringContaining('không nhận')]);
    expect(d.save).toHaveBeenCalledOnce();
  });

  test('waits while Shop Manager restarts', async () => {
    const { d, r } = setup();
    d.verify.mockResolvedValueOnce('unreachable').mockResolvedValueOnce('unreachable');
    await r.rejected();
    expect(d.wait).toHaveBeenCalledTimes(2);
    expect(d.save).toHaveBeenCalledOnce();
  });

  test('"later" is left alone for 30 minutes, then asked again without another Telegram message', async () => {
    const { d, r, advance } = setup();
    d.ask.mockResolvedValueOnce('later');
    await r.rejected();
    await r.rejected();
    expect(d.ask).toHaveBeenCalledOnce();
    advance(31 * 60_000);
    await r.rejected();
    expect(d.ask).toHaveBeenCalledTimes(2);
    expect(d.tell).toHaveBeenCalledOnce();
  });

  test('a key that works again closes the window and tells the owner; nothing is said if it never failed', async () => {
    const { d, r } = setup();
    r.accepted();
    expect(d.tell).not.toHaveBeenCalled();
    await r.rejected();
    r.accepted();
    r.accepted();
    expect(d.closeAsk).toHaveBeenCalledOnce();
    expect(d.tell).toHaveBeenCalledTimes(2);
    expect(d.tell.mock.calls[1]![0]).toContain('✅');
    expect(r.active).toBe(false);
  });

  test('a failed save is reported without the key, and can be tried again', async () => {
    const { d, r } = setup({ save: vi.fn(() => { throw new Error(`cannot write ${KEY}`); }) });
    d.ask.mockResolvedValueOnce('copied').mockResolvedValueOnce('later');
    await r.rejected();
    expect(d.ask.mock.calls[1]![0]).toContain('Chưa lưu được');
    expect(JSON.stringify([d.log.mock.calls, d.tell.mock.calls, d.ask.mock.calls])).not.toContain(KEY);
  });

  describe('when the recovery itself does not work, it is reported once per outage', () => {
    test('the key is refused three times', async () => {
      const { d, r } = setup();
      d.verify.mockResolvedValueOnce('rejected').mockResolvedValueOnce('rejected').mockResolvedValueOnce('rejected').mockResolvedValueOnce('rejected');
      await r.rejected();
      expect(d.broken).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('refused 3 times'));
    });
    test('the config cannot be saved', async () => {
      const { d, r } = setup({ save: vi.fn(() => { throw new Error(`no ${KEY}`); }) });
      d.ask.mockResolvedValueOnce('copied').mockResolvedValueOnce('later');
      await r.rejected();
      expect(d.broken).toHaveBeenCalledOnce();
      expect(JSON.stringify(d.broken.mock.calls)).not.toContain(KEY);
    });
    test('the window keeps closing by itself', async () => {
      const { d, r } = setup();
      d.ask.mockResolvedValue('closed');
      for (let i = 0; i < 4; i++) await r.rejected();
      expect(d.broken).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('window'));
    });
    test('a tested and saved key is still refused two minutes later', async () => {
      const { d, r, advance } = setup();
      await r.rejected();
      await r.rejected();
      expect(d.ask).toHaveBeenCalledOnce();
      expect(d.broken).not.toHaveBeenCalled();
      advance(121_000);
      await r.rejected();
      expect(d.broken).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('saved'));
    });
    test('an unexpected error is reported instead of crashing the runner', async () => {
      const { d, r } = setup();
      d.readClipboard.mockRejectedValueOnce(new TypeError(`boom ${KEY}`));
      await expect(r.rejected()).resolves.toBeUndefined();
      expect(d.broken).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('TypeError'));
      expect(JSON.stringify(d.broken.mock.calls)).not.toContain(KEY);
    });
    test('an owner who is away or says later is not a fault', async () => {
      const { d, r, advance } = setup();
      d.ask.mockResolvedValueOnce('timeout').mockResolvedValueOnce('later').mockResolvedValueOnce('timeout');
      for (let i = 0; i < 3; i++) { await r.rejected(); advance(31 * 60_000); }
      expect(d.broken).not.toHaveBeenCalled();
    });
  });
});
