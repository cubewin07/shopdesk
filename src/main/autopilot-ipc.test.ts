import { expect, test, vi } from 'vitest';
import { CHANNELS } from '../shared/ipc';
import type { AutopilotHost } from './autopilot-host';
import { registerAutopilotIpc } from './autopilot-ipc';
import type { IpcMainLike } from './ipc';

const setup = () => {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const ipc: IpcMainLike = { handle: (c, fn) => void handlers.set(c, fn), on: () => {} } as IpcMainLike;
  const host = {
    status: vi.fn(() => ({ keyState: 'none' })),
    setKey: vi.fn(async () => ({ ok: false, error: 'invalid_key' })),
    clearKey: vi.fn(),
    setEnabled: vi.fn(() => ({ ok: true })),
    setModel: vi.fn(),
    setDuty: vi.fn(),
  };
  registerAutopilotIpc(ipc, host as unknown as AutopilotHost);
  const invoke = async (c: string, ...a: unknown[]) => handlers.get(c)!({}, ...a);
  return { host, invoke };
};

test('channels validate input with zod', async () => {
  const { host, invoke } = setup();
  await expect(invoke(CHANNELS.autopilotSetDuty, 's1', 'robot')).rejects.toThrow();
  await expect(invoke(CHANNELS.autopilotSetKey, 42)).rejects.toThrow();
  await expect(invoke(CHANNELS.autopilotSetEnabled, 'yes')).rejects.toThrow();
  await invoke(CHANNELS.autopilotSetDuty, 's1', 'autopilot');
  await invoke(CHANNELS.autopilotSetEnabled, true);
  await invoke(CHANNELS.autopilotSetModel, 'claude-haiku-5-5');
  expect(host.setDuty).toHaveBeenCalledWith('s1', 'autopilot');
  expect(host.setEnabled).toHaveBeenCalledWith(true);
  expect(host.setModel).toHaveBeenCalledWith('claude-haiku-5-5');
});

test('errors carry codes only', async () => {
  const { invoke } = setup();
  expect(await invoke(CHANNELS.autopilotSetKey, 'sk-ant-whatever')).toEqual({ ok: false, error: 'invalid_key' });
  expect(await invoke(CHANNELS.autopilotStatus)).toEqual({ keyState: 'none' });
});
