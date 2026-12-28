import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectThisComputer, useThisComputerStore, type SignIn } from "./this-computer";

const REFUSED = new Error("password_required");
const NOT_READY = new Error("socket closed");

function backendAt(address: string | null | Promise<string | null>) {
  const invite = vi.fn(async () => "invite-1");
  globalThis.__OFFICE_DESKTOP__ = {
    build: 16,
    backend: { address: async () => address, invite },
    update: {} as never,
  };
  return invite;
}

function signIn(connect: SignIn["connect"], known = false) {
  return {
    connect: vi.fn(connect),
    isKnown: () => known,
    wasRefused: (error: unknown) => error === REFUSED,
  };
}
const status = () => useThisComputerStore.getState().status;

describe("app máy tính tự nối vào phần nền của nó", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useThisComputerStore.setState({ status: "none" });
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.__OFFICE_DESKTOP__ = undefined;
  });

  it("bản web và máy không có phần nền thì để app dò địa chỉ như cũ", async () => {
    const door = signIn(async () => undefined);
    expect(await connectThisComputer(door)).toBe(false);
    backendAt(null);
    expect(await connectThisComputer(door)).toBe(false);
    expect(door.connect).not.toHaveBeenCalled();
    expect(status()).toBe("none");
  });

  it("không có mật khẩu thì vào thẳng, không xin mã mời", async () => {
    const invite = backendAt("127.0.0.1:6767");
    expect(await connectThisComputer(signIn(async () => undefined))).toBe(true);
    expect(invite).not.toHaveBeenCalled();
    expect(status()).toBe("ready");
  });

  it("có mật khẩu thì vào bằng mã mời của chính máy này", async () => {
    backendAt("127.0.0.1:6767");
    const door = signIn(async (_address, invite) => {
      if (!invite) throw REFUSED;
    });
    await connectThisComputer(door);
    expect(door.connect.mock.calls).toEqual([["127.0.0.1:6767"], ["127.0.0.1:6767", "invite-1"]]);
    expect(status()).toBe("ready");
  });

  it("máy đã nối từ trước thì không nối lại", async () => {
    backendAt("127.0.0.1:6767");
    const door = signIn(async () => undefined, true);
    expect(await connectThisComputer(door)).toBe(true);
    expect(door.connect).not.toHaveBeenCalled();
  });

  it("phần nền mở chậm thì rời màn khởi động nhưng vẫn chờ rồi nối", async () => {
    let open: (address: string) => void = () => undefined;
    backendAt(new Promise((resolve) => (open = resolve)));
    let tries = 0;
    const door = signIn(async () => {
      if (++tries < 3) throw NOT_READY;
    });
    const result = connectThisComputer(door);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await result).toBe(true);
    expect(status()).toBe("starting");
    open("127.0.0.1:6767");
    await vi.advanceTimersByTimeAsync(3000);
    expect(status()).toBe("ready");
  });

  it("nối mãi không được thì báo, không quay mãi", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    backendAt("127.0.0.1:6767");
    void connectThisComputer(
      signIn(async () => {
        throw NOT_READY;
      }),
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(status()).toBe("failed");
  });
});
