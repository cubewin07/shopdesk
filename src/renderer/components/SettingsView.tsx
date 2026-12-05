import type { Shop, ShopMode } from '../../core/domain';
import { vi } from '../i18n/vi';
import { ApprovalSettings } from './ApprovalSettings';
import { AutopilotSettings } from './AutopilotSettings';
import { McpSettings } from './McpSettings';
import { TelegramSettings } from './TelegramSettings';

interface Props {
  shops: Shop[];
  onSetMode: (id: string, mode: ShopMode) => void;
  onRemove: (shop: Shop) => void;
}

export function SettingsView({ shops, onSetMode, onRemove }: Props) {
  return (
    <div className="p-6">
      <ApprovalSettings />
      <h2 className="mb-3 text-base font-semibold">{vi.settings.shopsTitle}</h2>
      {shops.length === 0 ? (
        <p className="text-sm text-gray-500">{vi.noShops}</p>
      ) : (
        <table className="w-full max-w-3xl text-sm">
          <tbody>
            {shops.map((s) => (
              <tr key={s.id} className="border-b border-gray-100">
                <td className="py-2">
                  {vi.platformBadge[s.platform]} {s.displayName}
                </td>
                <td className="py-2 text-gray-500">{vi.platform[s.platform]}</td>
                <td className="py-2">
                  <label className="sr-only" htmlFor={`mode-${s.id}`}>
                    {vi.settings.mode}
                  </label>
                  <select id={`mode-${s.id}`} className="rounded border border-gray-300 px-2 py-1" value={s.mode} onChange={(e) => onSetMode(s.id, e.target.value as ShopMode)}>
                    {(['auto', 'draft_only', 'off'] as const).map((m) => (
                      <option key={m} value={m}>
                        {vi.mode[m]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2 text-right">
                  <button data-testid={`remove-${s.displayName}`} className="text-red-600 hover:underline" onClick={() => onRemove(s)}>
                    {vi.removeShop.button}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <AutopilotSettings />
      <TelegramSettings />
      <McpSettings />
    </div>
  );
}
