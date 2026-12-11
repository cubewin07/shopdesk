import { useState, type FormEvent } from 'react';
import { PLATFORMS, type NewShopInput, type Platform, type Shop } from '../../core/domain';
import type { AddShopResult } from '../../shared/ipc';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
import { useRegisterOverlay } from './ui/overlay';

interface Props {
  add: (input: NewShopInput) => Promise<AddShopResult>;
  onAdded: (shop: Shop) => void;
  onClose: () => void;
}

type Scheme = 'http' | 'https' | 'socks5';

const field = 'field mt-1.5 w-full';
const label = 'block text-[13.5px] font-bold text-quiet';

export function AddShopDialog({ add, onAdded, onClose }: Props) {
  useRegisterOverlay(true);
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
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-ink/50 p-6" role="dialog" aria-modal="true" aria-label={t.title}>
      <form onSubmit={submit} className="flex max-h-full w-[540px] max-w-full flex-col gap-[18px] overflow-y-auto rounded-[18px] bg-sheet px-7 py-6 shadow-[0_24px_60px_rgba(23,37,46,0.3)]">
        <h2 className="font-display text-2xl font-bold tracking-tight">{t.title}</h2>

        <fieldset>
          <legend className={`${label} mb-2`}>{t.platform}</legend>
          <div className="grid grid-cols-4 gap-2">
            {PLATFORMS.map((p) => (
              <label
                key={p}
                className={`relative flex min-h-[74px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl bg-white text-[13.5px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-jade ${platform === p ? 'border-2 border-ink' : 'border border-control hover:border-muted'}`}
              >
                <input type="radio" name="platform" value={p} checked={platform === p} onChange={() => setPlatform(p)} className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-xl opacity-0" />
                <PlatformBadge platform={p} />
                {vi.platform[p]}
              </label>
            ))}
          </div>
        </fieldset>

        <label className={label}>
          {t.name}
          <input className={`${field} min-h-[46px]`} value={name} maxLength={40} placeholder={t.namePlaceholder} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>

        <div className="rounded-xl border border-line">
          <button type="button" aria-expanded={showProxy} className="flex min-h-[46px] w-full items-center justify-between px-3.5 text-[14.5px] font-semibold" onClick={() => setShowProxy((v) => !v)}>
            {t.proxyToggle}
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={showProxy ? 'rotate-180' : ''}>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          {showProxy && (
            <div className="grid grid-cols-3 gap-3 px-3.5 pt-1 pb-4">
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
                <input className={`${field} font-mono`} value={host} onChange={(e) => setHost(e.target.value)} />
              </label>
              <label className={label}>
                {t.port}
                <input className={`${field} font-mono`} inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} />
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
        </div>

        {error && (
          <p role="alert" className="-mt-2 text-[13.5px] font-semibold text-lacquer">
            {error}
          </p>
        )}

        <p className="text-[13.5px] leading-relaxed text-muted">{t.afterAdd(vi.platform[platform])}</p>

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" disabled={busy} className="btn-primary min-h-11 px-5">
            {t.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
