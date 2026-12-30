/** Cài đặt → Sao lưu. */
export interface BackupState {
  /** Null: the owner hasn't picked one, so copies stay in ShopDesk's own folder on this Mac. */
  folder: string | null;
  /** `elsewhere`: the picked folder couldn't be reached, so this copy is in ShopDesk's own folder. */
  last: { at: string; file: string; elsewhere: boolean } | null;
  /** The last try wrote nothing anywhere. */
  failed: boolean;
}
