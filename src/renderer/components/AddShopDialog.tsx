import { useState, type FormEvent } from 'react';
import { PLATFORMS, type NewShopInput, type Platform, type Shop } from '../../core/domain';
import type { AddShopResult } from '../../shared/ipc';
import { vi } from '../i18n/vi';

interface Props {
  add: (input: NewShopInput) => Promise<AddShopResult>;
  onAdded: (shop: Shop) => void;
  onClose: () => void;
}

type Scheme = 'http' | 'https' | 'socks5';

const field = 'mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-sm';
const label = 'block text-sm font-medium text-gray-700';

export function AddShopDialog({ add, onAdded, onClose }: Props) {
  const t = vi.addShop;
  const [platform, setPlatform] = useState<Platform>('shopee');
  const [name, setName] = useState('');
  const [showProxy, setShowProxy] = useState(false);
  const [scheme, setScheme] = useState<Scheme>('http');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const displayName = name.trim();
    if (!displayName) return setError(t.nameRequired);

    const input: NewShopInput = { platform, displayName };
    if (host.trim() || port.trim()) {
      const portNum = Number(port);
      if (!host.trim() || !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return setError(t.proxyIncomplete);
      input.proxy = {
        scheme,
        host: host.trim(),
        port: portNum,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
      };
    }

    setBusy(true);
    setError(null);
    try {
      const res = await add(input);
      if (!res.ok) return setError(res.error);
      onAdded(res.shop);
      onClose();
    } catch {
      setError(t.unexpected);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/30" role="dialog" aria-modal="true" aria-label={t.title}>
      <form onSubmit={submit} className="w-96 space-y-3 rounded-lg bg-white p-5 shadow-xl">
        <h2 className="text-lg font-semibold">{t.title}</h2>

        <label className={label}>
          {t.platform}
          <select className={field} value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {vi.platformBadge[p]} {vi.platform[p]}
              </option>
            ))}
          </select>
        </label>

        <label className={label}>
          {t.name}
          <input className={field} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>

        <button type="button" className="text-sm text-blue-600 hover:underline" onClick={() => setShowProxy((v) => !v)}>
          {t.proxyToggle}
        </button>

        {showProxy && (
          <div className="grid grid-cols-3 gap-2">
            <label className={label}>
              {t.scheme}
              <select className={field} value={scheme} onChange={(e) => setScheme(e.target.value as Scheme)}>
                <option value="http">http</option>
                <option value="https">https</option>
                <option value="socks5">socks5</option>
              </select>
            </label>
            <label className={`${label} col-span-2`}>
              {t.host}
              <input className={field} value={host} onChange={(e) => setHost(e.target.value)} />
            </label>
            <label className={label}>
              {t.port}
              <input className={field} inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
            <label className={label}>
              {t.username}
              <input className={field} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
            </label>
            <label className={label}>
              {t.password}
              <input className={field} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </label>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="rounded px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" disabled={busy} className="rounded bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50">
            {t.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
