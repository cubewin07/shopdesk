/** Notices when the host loses its network and reports once it is back (spec §6.7 host alerts). */
export class NetworkWatch {
  private offlineSince: string | null = null;

  constructor(private readonly o: { isOnline: () => boolean; onBack: (since: string) => void; now?: () => Date }) {}

  check(): void {
    const online = this.o.isOnline();
    if (!online && this.offlineSince === null) this.offlineSince = (this.o.now?.() ?? new Date()).toISOString();
    if (online && this.offlineSince !== null) {
      const since = this.offlineSince;
      this.offlineSince = null;
      this.o.onBack(since);
    }
  }
}
