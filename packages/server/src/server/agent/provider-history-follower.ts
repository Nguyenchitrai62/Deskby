const TICK_MS = 3_000;
const MAX_FOLLOWED = 30;
/** Reading a long transcript costs seconds of work; keep it a small part of the time. */
const REST_PER_READ = 10;
/** A provider still writes a few lines after the last turn Deskby recorded. */
const OWN_WRITE_GRACE_MS = 5_000;

export interface ProviderHistoryStamp {
  modifiedAt: number;
  size: number;
  /** Whether the last message came from another program than Deskby. */
  writtenElsewhere(): Promise<boolean>;
}

export interface FollowedHistory {
  stamp: ProviderHistoryStamp | null;
  /** When Deskby last recorded something in the chat. */
  recordedAt: number;
}

interface FollowedAgent {
  seen: string | null;
  notBefore: number;
}

interface Options {
  /** Null when the chat is gone, archived, or its provider keeps no history to follow. */
  inspect(agentId: string): Promise<FollowedHistory | null>;
  /** False when the chat cannot be read now, for example while it is running a turn. */
  read(agentId: string): Promise<boolean>;
  onError(agentId: string, error: unknown): void;
  now?: () => number;
  schedule?: (tick: () => void, intervalMs: number) => () => void;
}

/**
 * Keeps opened chats up to date with what another program writes to the same session, such as a
 * session imported while Claude Code is still running it.
 */
export function createProviderHistoryFollower(options: Options) {
  const now = options.now ?? Date.now;
  const schedule =
    options.schedule ??
    ((run, intervalMs) => {
      const timer = setInterval(run, intervalMs);
      timer.unref();
      return () => clearInterval(timer);
    });
  const followed = new Map<string, FollowedAgent>();
  let cancel: (() => void) | null = null;
  let sweep: Promise<void> | null = null;
  let stopped = false;

  async function check(agentId: string, entry: FollowedAgent): Promise<void> {
    if (now() < entry.notBefore) return;
    const history = await options.inspect(agentId);
    if (!history?.stamp) {
      if (!history) followed.delete(agentId);
      return;
    }
    const stamp = `${history.stamp.modifiedAt}:${history.stamp.size}`;
    if (stamp === entry.seen) return;
    if (
      entry.seen === null &&
      history.stamp.modifiedAt <= history.recordedAt + OWN_WRITE_GRACE_MS &&
      !(await history.stamp.writtenElsewhere())
    ) {
      entry.seen = stamp;
      return;
    }
    const startedAt = now();
    if (await options.read(agentId)) entry.seen = stamp;
    entry.notBefore = now() + (now() - startedAt) * REST_PER_READ;
  }

  async function checkAll(): Promise<void> {
    for (const [agentId, entry] of Array.from(followed)) {
      if (stopped) return;
      try {
        await check(agentId, entry);
      } catch (error) {
        entry.notBefore = now() + 60_000;
        options.onError(agentId, error);
      }
    }
  }

  function tick(): Promise<void> {
    sweep ??= checkAll().finally(() => {
      sweep = null;
    });
    return sweep;
  }

  return {
    follow(agentId: string): void {
      if (stopped) return;
      const entry = followed.get(agentId) ?? { seen: null, notBefore: 0 };
      // Reinsert, so the chats opened longest ago are the ones dropped.
      followed.delete(agentId);
      followed.set(agentId, entry);
      const oldest = followed.keys().next().value;
      if (followed.size > MAX_FOLLOWED && oldest !== undefined) followed.delete(oldest);
      cancel ??= schedule(() => void tick(), TICK_MS);
    },
    tick,
    stop(): void {
      stopped = true;
      followed.clear();
      cancel?.();
      cancel = null;
    },
  };
}
