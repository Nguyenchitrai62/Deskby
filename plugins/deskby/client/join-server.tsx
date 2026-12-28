import { useRpc } from "@getpaseo/plugin/client";
import { useState } from "react";
import { View } from "react-native";
import { checkServer, claimDevice, connect, register, type Found } from "../shared/deskby";
import { useSameName } from "./same-name";
import { Button, Card, Field, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

const hostOf = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * Chọn máy chủ phòng: nhập địa chỉ hoặc dán link, app kiểm tra rồi mới hỏi tiếp đúng thứ cần.
 * `url`: máy chủ đang dùng dở (vd bị gỡ khỏi tài khoản), điền sẵn cho đỡ gõ. `myName`: đã có tài khoản thì không hỏi tên.
 */
export function JoinServer({ theme, url = "", myName, onDone }: { theme: Theme; url?: string; myName?: string; onDone(roomId: number | null): void }) {
  const [text, setText] = useState(hostOf(url));
  const [found, setFound] = useState<Found | null>(null);
  const [had, setHad] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });
  const check = useRpc(checkServer), join = useRpc(connect), create = useRpc(register), claim = useRpc(claimDevice);
  const { enter, modal } = useSameName(theme);

  const run = async (work: () => Promise<unknown>) => {
    setState({ busy: true, error: "" });
    try { await work(); setState({ busy: false, error: "" }); } catch (e) { setState({ busy: false, error: messageOf(e) }); }
  };
  const look = (value: string) => run(async () => {
    const next = await check({ text: value });
    if (next.kind === "personal") { await join({ link: next.link, name: "", keepName: false }); onDone(null); return; }
    setFound(next);
  });
  const accept = (keep: "mine" | "theirs") => run(async () => {
    if (found?.kind !== "device") return;
    await claim({ url: found.url, code: found.code, keep, name: found.look.name });
    onDone(null);
  });
  const lookCode = (url: string) => { void look(`${url}/#may-${code.trim().replace(/\s+/g, "-")}`); };
  const signUp = (url: string) => { void run(async () => { await create({ url, name, password }); onDone(null); }); };
  const button = (label: string, onPress: () => void, disabled = false, primary = true) => <Button theme={theme} kind={primary ? "primary" : "plain"} label={state.busy && primary ? tr`Đang kiểm tra...` : label} disabled={state.busy || disabled} onPress={onPress} />;
  const nameField = <Field theme={theme} label={tr`Tên của bạn trong các phòng`} autoCapitalize="words" hint={tr`Chỉ dùng trong máy chủ này, đổi được bất cứ lúc nào.`} value={name} onChangeText={setName} />;

  let body = null;
  if (!found) body = (
    <>
      <Field theme={theme} label={tr`Địa chỉ máy chủ phòng`} placeholder="phong.cong-ty.vn" hint={tr`Dán link mời vào đây cũng được.`} keyboardType="url" value={text} onChangeText={setText} onSubmitEditing={() => { if (text.trim()) void look(text); }} />
      {button(tr`Tiếp tục`, () => { void look(text); }, !text.trim())}
      <T theme={theme} tone="muted" size={13}>{tr`Người giữ máy chủ đọc được tin trong phòng. Phần điều khiển máy này từ điện thoại thì không liên quan tới máy chủ phòng.`}</T>
    </>
  );
  else if (found.kind === "invite") body = (
    <>
      <T theme={theme} tone="muted">{tr`${found.by} mời bạn vào phòng`}</T>
      <T theme={theme} bold size={18}>{found.room}</T>
      {myName ? null : nameField}
      {button(tr`Vào phòng`, () => { void run(async () => {
        const link = found.link;
        const r = await enter(myName ?? name.trim(), (input) => join({ link, ...input }));
        if (r) onDone(r.roomId);
      }); }, !myName && !name.trim())}
    </>
  );
  else if (found.kind === "device") body = (
    <>
      <T theme={theme} tone="muted">{tr`Thêm máy này vào tài khoản`}</T>
      <T theme={theme} bold size={18}>{found.look.name}</T>
      {found.look.merge && found.look.mine ? (
        <>
          <T theme={theme}>{tr`Máy này đang dùng tên "${found.look.mine.name}", ở ${found.look.mine.rooms} phòng. Hai tài khoản sẽ gộp làm một: phòng, quyền admin và tin cũ dồn về một tên, không tách lại được.`}</T>
          {button(tr`Gộp, dùng tên "${found.look.name}"`, () => { void accept("theirs"); })}
          {button(tr`Gộp, dùng tên "${found.look.mine.name}"`, () => { void accept("mine"); }, false, false)}
        </>
      ) : button(tr`Thêm máy này`, () => { void accept("theirs"); })}
    </>
  );
  else if (found.kind === "server") body = (
    <>
      <T theme={theme} tone="accent">{tr`Đã thấy máy chủ ${hostOf(found.url)}`}</T>
      <T theme={theme}>{tr`Bạn đã dùng phòng của máy chủ này ở máy khác chưa?`}</T>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Button theme={theme} kind={had ? "plain" : "primary"} grow label={tr`Chưa, đặt tên mới`} onPress={() => setHad(false)} />
        <Button theme={theme} kind={had ? "primary" : "plain"} grow label={tr`Rồi, thêm máy này`} onPress={() => setHad(true)} />
      </View>
      {had ? (
        <>
          <Field theme={theme} label={tr`Mã thêm thiết bị`} placeholder="K7QD-3MXP" autoCapitalize="characters" hint={tr`Ở máy đang dùng: mở Phòng, vào Tài khoản và thiết bị, bấm Thêm thiết bị.`} value={code} onChangeText={setCode} onSubmitEditing={() => { if (code.trim()) lookCode(found.url); }} />
          {button(tr`Tiếp tục`, () => lookCode(found.url), !code.trim())}
        </>
      ) : (
        <>
          {nameField}
          {found.password ? <Field theme={theme} label={tr`Mật khẩu máy chủ`} secureTextEntry hint={tr`Hỏi người giữ máy chủ. Chỉ cần nhập một lần.`} value={password} onChangeText={setPassword} onSubmitEditing={() => { if (name.trim() && password) signUp(found.url); }} /> : null}
          {button(tr`Vào máy chủ`, () => signUp(found.url), !name.trim() || (found.password && !password))}
        </>
      )}
    </>
  );

  return (
    <Card theme={theme}>
      {body}
      {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
      {found ? <Button theme={theme} label={tr`Nhập địa chỉ khác`} disabled={state.busy} onPress={() => { setFound(null); setState({ busy: false, error: "" }); }} /> : null}
      {modal}
    </Card>
  );
}
