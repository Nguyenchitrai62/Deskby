import { create } from "zustand";

/** `none` là đang không chạy trong app máy tính, hoặc máy này không có phần nền. */
export type ThisComputerStatus = "none" | "starting" | "ready" | "failed";

export const useThisComputerStore = create<{ status: ThisComputerStatus }>(() => ({
  status: "none",
}));

export interface SignIn {
  /** Nối vào địa chỉ đã cho. Có `invite` thì máy này được ghi nhớ, lần sau không cần nữa. */
  connect(address: string, invite?: string): Promise<unknown>;
  isKnown(address: string): boolean;
  /** Phần nền trả lời nhưng không cho vào, khác với chưa nối được. */
  wasRefused(error: unknown): boolean;
}

const ATTEMPTS = 10;
const RETRY_MS = 1000;
/** Quá mức này thì rời màn khởi động, việc nối vẫn chạy tiếp và màn chào báo cho biết. */
const HOLD_SPLASH_MS = 6000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * App máy tính tự nối vào phần nền của chính nó. Trả `true` khi máy này có phần nền,
 * `false` thì bên gọi dò địa chỉ mặc định như bản web.
 */
export async function connectThisComputer(signIn: SignIn): Promise<boolean> {
  const backend = globalThis.__OFFICE_DESKTOP__?.backend;
  if (!backend) return false;
  useThisComputerStore.setState({ status: "starting" });
  const work = signInHere(backend, signIn).then(
    (found) => {
      useThisComputerStore.setState({ status: found ? "ready" : "none" });
      return found;
    },
    (error: unknown) => {
      console.warn("[Deskby] Không nối được phần nền trên máy này", error);
      useThisComputerStore.setState({ status: "failed" });
      return true;
    },
  );
  return Promise.race([work, wait(HOLD_SPLASH_MS).then(() => true)]);
}

async function signInHere(
  backend: { address(): Promise<string | null>; invite(): Promise<string> },
  signIn: SignIn,
): Promise<boolean> {
  const address = await backend.address();
  if (!address) return false;
  if (signIn.isKnown(address)) return true;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await signIn.connect(address);
      return true;
    } catch (error) {
      if (signIn.wasRefused(error)) break;
      // Cổng đã mở nhưng phần nền còn đang nạp.
      if (attempt >= ATTEMPTS) throw error;
      await wait(RETRY_MS);
    }
  }
  await signIn.connect(address, await backend.invite());
  return true;
}
