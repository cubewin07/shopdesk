/** Updating ShopDesk from GitHub's main branch, one click from Cài đặt (spec §6.9). Everything outside is injected. */

/** The steps scripts/app-build.sh reports. */
export const BUILD_STEPS = ['fetch', 'install', 'package', 'check'] as const;
export type BuildStep = (typeof BUILD_STEPS)[number];
export type UpdateStep = BuildStep | 'finish_sends' | 'backup' | 'restart';
export type UpdateFailure = 'check' | 'build' | 'missing_tool' | 'already_building' | 'sends_busy' | 'backup' | 'restart';

export interface BuildInfo {
  /** Full commit hash the running app was built from, or null when unknown. */
  commit: string | null;
  /** When that commit was made (ISO), or null. */
  date: string | null;
}

export interface NewVersion {
  commit: string;
  /** What changed, newest first: commit titles. */
  changes: string[];
}

export type UpdatePhase =
  | { kind: 'idle'; checkedAt: string | null }
  | { kind: 'checking' }
  | { kind: 'available'; version: NewVersion }
  | { kind: 'updating'; version: NewVersion; step: UpdateStep }
  /** `version` is set when the update itself failed, so it can be tried again. */
  | { kind: 'failed'; why: UpdateFailure; version: NewVersion | null };

export interface UpdateState {
  current: BuildInfo;
  /** Why this copy can't update itself, or null when it can. */
  unsupported: 'dev' | 'not_in_applications' | null;
  phase: UpdatePhase;
}

/** What to tell the owner after a restart for an update. */
export type UpdateNotice = 'updated' | 'incomplete';

/** A failed step with a cause the owner can act on. */
export class UpdateError extends Error {
  constructor(
    readonly why: UpdateFailure,
    message: string,
  ) {
    super(message);
  }
}

export interface UpdateFlowDeps {
  current: BuildInfo;
  unsupported: UpdateState['unsupported'];
  /** The newest commit on main that passed CI, or null when this one is as new. */
  check(): Promise<NewVersion | null>;
  /** Builds that commit, and no newer one, next to the running app. Changes nothing installed. */
  build(commit: string, onStep: (step: BuildStep) => void): Promise<{ commit: string; appPath: string }>;
  /** Resolves when no reply is on its way and no new one will start. */
  holdWork(): Promise<void>;
  resumeWork(): void;
  backup(): Promise<void>;
  /** Hands over to the script that swaps the app, then quits. */
  restart(appPath: string): Promise<void>;
  /** Survives the restart: which commit should be running afterwards. */
  expected: { get(): string | null; set(commit: string | null): void };
  onChange(state: UpdateState): void;
  log(msg: string, details?: unknown): void;
  now?(): Date;
  /** How long replies may take to finish before the update is given up. */
  holdTimeoutMs?: number;
}

const HOLD_TIMEOUT_MS = 60_000;

export class UpdateFlow {
  private phase: UpdatePhase = { kind: 'idle', checkedAt: null };
  private notice: UpdateNotice | null = null;

  constructor(private readonly d: UpdateFlowDeps) {
    const expected = d.expected.get();
    if (expected) {
      this.notice = expected === d.current.commit ? 'updated' : 'incomplete';
      d.expected.set(null);
      d.log('restarted for an update', { expected, running: d.current.commit, result: this.notice });
    }
  }

  state(): UpdateState {
    return { current: this.d.current, unsupported: this.d.unsupported, phase: this.phase };
  }

  /** The result of the last update, told once. */
  takeNotice(): UpdateNotice | null {
    const n = this.notice;
    this.notice = null;
    return n;
  }

  async check(): Promise<void> {
    if (this.d.unsupported || this.phase.kind === 'checking' || this.phase.kind === 'updating') return;
    const before = this.phase;
    this.set({ kind: 'checking' });
    try {
      const version = await this.d.check();
      this.set(version ? { kind: 'available', version } : { kind: 'idle', checkedAt: (this.d.now?.() ?? new Date()).toISOString() });
    } catch (e) {
      this.d.log('update check failed', { error: String(e) });
      // A version already found stays on offer while the network is away.
      this.set(before.kind === 'available' ? before : { kind: 'failed', why: 'check', version: before.kind === 'failed' ? before.version : null });
    }
  }

  /** The owner pressed Cập nhật và mở lại. Any failure leaves the running app as it was, sending again. */
  async start(): Promise<void> {
    if (this.d.unsupported) return;
    const version = this.phase.kind === 'available' || this.phase.kind === 'failed' ? this.phase.version : null;
    if (!version) return;
    const step = (s: UpdateStep) => this.set({ kind: 'updating', version, step: s });
    let held = false;
    let failure: UpdateFailure = 'build';
    try {
      step('fetch');
      const built = await this.d.build(version.commit, step);
      failure = 'sends_busy';
      step('finish_sends');
      held = true;
      await this.withTimeout(this.d.holdWork());
      failure = 'backup';
      step('backup');
      await this.d.backup();
      failure = 'restart';
      step('restart');
      this.d.expected.set(built.commit);
      await this.d.restart(built.appPath);
    } catch (e) {
      const why = e instanceof UpdateError ? e.why : failure;
      this.d.log('update failed', { why, error: String(e) });
      this.d.expected.set(null);
      if (held) this.d.resumeWork();
      this.set({ kind: 'failed', why, version });
    }
  }

  private async withTimeout(work: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('replies are still being sent')), this.d.holdTimeoutMs ?? HOLD_TIMEOUT_MS);
    });
    try {
      await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private set(phase: UpdatePhase): void {
    this.phase = phase;
    this.d.onChange(this.state());
  }
}
