import { Modal } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Button, Field, T, type Theme } from "./ui";
import { tr, trText } from "../shared/text.ts";

type Entry = { sameName?: string };
type Asking = { message: string; name: string; answer(name: string | null): void };

/**
 * Vào phòng mà trùng tên: hỏi đổi hay giữ rồi làm tiếp. Trả về null nếu người dùng thôi.
 * `work` gọi máy chủ; `rename` đổi tên trước khi gọi lại, bỏ trống khi tên đi kèm trong lần gọi (người mới).
 */
export function useSameName(theme: Theme) {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [name, setName] = useState("");
  const current = useRef<Asking | null>(null);
  const close = (answer: string | null) => { const now = current.current; current.current = null; setAsking(null); now?.answer(answer); };

  async function enter<R extends Entry>(mine: string, work: (input: { name: string; keepName: boolean }) => Promise<R>, rename?: (name: string) => Promise<unknown>): Promise<R | null> {
    const first = await work({ name: mine, keepName: false });
    if (!first.sameName) return first;
    const message = first.sameName;
    const chosen = await new Promise<string | null>((answer) => { const next = { message, name: mine, answer }; current.current = next; setName(mine); setAsking(next); });
    if (chosen === null) return null;
    if (chosen === mine) return work({ name: mine, keepName: true });
    await rename?.(chosen);
    return enter(chosen, work, rename);
  }

  const modal = (
    <Modal title={tr`Trùng tên trong phòng`} open={!!asking} onOpenChange={(open) => { if (!open) close(null); }}>
      <Modal.Content>
        <T theme={theme}>{trText(asking?.message ?? "")}</T>
        <Field theme={theme} label={tr`Tên của bạn`} autoCapitalize="words" value={name} onChangeText={setName} />
        <Button theme={theme} kind="primary" label={tr`Đổi tên và vào`} disabled={!name.trim() || name.trim() === asking?.name} onPress={() => close(name.trim())} />
        <Button theme={theme} label={tr`Giữ "${asking?.name ?? ""}"`} onPress={() => close(asking?.name ?? null)} />
      </Modal.Content>
    </Modal>
  );
  return { enter, modal };
}
