import { describe, expect, it, vi } from "vitest";
import {
  createProviderHistoryFollower,
  type FollowedHistory,
} from "./provider-history-follower.js";

function setup(initial: { modifiedAt: number; recordedAt: number; elsewhere?: boolean }) {
  let clock = 1_000_000;
  const file = { elsewhere: false, size: 1, ...initial };
  const read = vi.fn(async (_agentId: string) => true);
  const inspect = async (): Promise<FollowedHistory | null> => ({
    stamp: {
      modifiedAt: file.modifiedAt,
      size: file.size,
      writtenElsewhere: async () => file.elsewhere,
    },
    recordedAt: file.recordedAt,
  });
  const follower = createProviderHistoryFollower({
    inspect,
    read,
    onError: vi.fn(),
    now: () => clock,
    schedule: () => () => {},
  });
  return { follower, file, read, advance: (ms: number) => (clock += ms) };
}

describe("provider history follower", () => {
  it("reads an imported session again each time the other program writes to it", async () => {
    const { follower, file, read } = setup({ modifiedAt: 900, recordedAt: 1_000, elsewhere: true });
    follower.follow("a");
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(1);
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(1);
    file.modifiedAt = 20_000;
    file.size = 2;
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("does not read a chat only Deskby wrote to", async () => {
    const { follower, read } = setup({ modifiedAt: 1_500, recordedAt: 1_000 });
    follower.follow("a");
    await follower.tick();
    expect(read).not.toHaveBeenCalled();
  });

  it("tries again when the chat was busy", async () => {
    const { follower, read } = setup({ modifiedAt: 90_000, recordedAt: 1_000 });
    read.mockResolvedValueOnce(false);
    follower.follow("a");
    await follower.tick();
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("rests after a slow read", async () => {
    const { follower, file, read, advance } = setup({ modifiedAt: 90_000, recordedAt: 1_000 });
    read.mockImplementation(async () => {
      advance(1_000);
      return true;
    });
    follower.follow("a");
    await follower.tick();
    file.size = 2;
    advance(9_000);
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(1);
    advance(1_000);
    await follower.tick();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
