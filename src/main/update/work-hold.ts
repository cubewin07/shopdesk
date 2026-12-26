export interface WorkHoldDeps {
  claude: { stop(): void; idle(): Promise<void>; start(): void };
  sending: { hold(): Promise<void>; resume(): void };
}

/**
 * Brings ShopDesk to rest before a restart: Claude finishes what it is writing, then the replies on
 * their way finish. What Claude wrote meanwhile waits in the queue. `resume` also cancels a hold that
 * is still waiting, so a late one can't stop sending again after the update was given up.
 */
export function workHold(d: WorkHoldDeps): { hold(): Promise<void>; resume(): void } {
  let turn = 0;
  return {
    hold: async () => {
      const mine = ++turn;
      d.claude.stop();
      await d.claude.idle();
      if (mine === turn) await d.sending.hold();
    },
    resume: () => {
      turn++;
      d.sending.resume();
      d.claude.start();
    },
  };
}
