import { useId, useState, type FormEvent } from 'react';
import { PLATFORMS, type NewShopInput, type Platform, type Shop } from '../../core/domain';
import type { AddShopResult } from '../../shared/ipc';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
import { Dialog } from './ui/Dialog';
import { Select } from './ui/Select';
import { Spinner } from './ui/Spinner';
import { useToast } from './ui/Toast';

interface Props {
  add: (input: NewShopInput) => Promise<AddShopResult>;
  onAdded: (shop: Shop) => void;
  onClose: () => void;
}

type Scheme = 'http' | 'https' | 'socks5';

const field = 'field mt-1.5 w-full';
const label = 'block text-[13.5px] font-bold text-quiet';

/** Modal dialog for adding a shop with platform guidance and optional proxy settings. */
export function AddShopDialog({ add, onAdded, onClose }: Props) {
  const t = vi.addShop;
  const toast = useToast();
  const formId = useId();
  const [platform, setPlatform] = useState<Platform>('shopee');
  const [name, setName] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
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
      toast.show({ tone: 'success', title: t.addedToast(res.shop.displayName) });
      onAdded(res.shop);
      onClose();
    } catch {
      setError(t.unexpected);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t.title}
      size="md"
      dismissible={!busy}
      footer={
        <>
          <button type="button" disabled={busy} className="btn-secondary min-h-11" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" form={formId} disabled={busy} aria-busy={busy || undefined} className="btn-primary min-h-11 px-5">
            {busy && <Spinner size="sm" />}
            {t.submit}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-[18px]">
        <fieldset>
          <legend className={`${label} mb-2`}>{t.platform}</legend>
          <div className="grid grid-cols-2 gap-2.5">
            {PLATFORMS.map((p) => {
              const selected = platform === p;
              return (
                <label
                  key={p}
                  className={`relative flex cursor-pointer items-start gap-3 rounded-[18px] border-2 bg-white p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
                    selected ? 'border-cobalt bg-cobalt-tint' : 'border-line hover:border-control'
                  }`}
                >
                  <input
                    type="radio"
                    name="platform"
                    value={p}
                    checked={selected}
                    aria-label={vi.platform[p]}
                    aria-describedby={`platform-hint-${p}`}
                    onChange={() => setPlatform(p)}
                    className="absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-xl opacity-0"
                  />
                  <PlatformBadge platform={p} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold leading-snug text-ink">{vi.platform[p]}</div>
                    <div id={`platform-hint-${p}`} className="mt-0.5 text-[12px] leading-snug text-muted break-words">
                      {t.platformHints[p]}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>

        <label className={label}>
          {t.name}
          <input
            className={`${field} min-h-[46px]`}
            value={name}
            maxLength={40}
            placeholder={t.namePlaceholder}
            onChange={(e) => setName(e.target.value)}
            data-autofocus=""
          />
        </label>

        <div className="rounded-[18px] border-2 border-line">
          <button
            type="button"
            aria-expanded={showAdvanced}
            className="flex min-h-[46px] w-full items-center justify-between gap-2 px-3.5 text-left text-[14.5px] font-semibold"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <span className="flex items-baseline gap-2">
              <span>{t.advanced}</span>
              <span className="text-[12.5px] font-normal text-muted">{t.proxyToggle}</span>
            </span>
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`shrink-0 transition-transform duration-[var(--dur-fast)] ${showAdvanced ? 'rotate-180' : ''}`}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          {showAdvanced && (
            <div className="grid grid-cols-3 gap-3 px-3.5 pt-1 pb-4">
              <label className={label}>
                {t.scheme}
                <Select wrapperClassName="mt-1.5 w-full" value={scheme} onChange={(e) => setScheme(e.target.value as Scheme)}>
                  <option value="http">http</option>
                  <option value="https">https</option>
                  <option value="socks5">socks5</option>
                </Select>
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
      </form>
    </Dialog>
  );
}
