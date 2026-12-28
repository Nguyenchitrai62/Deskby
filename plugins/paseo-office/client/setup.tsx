import { useRpc } from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { connect, saveAgent, type AgentEngine, type AgentMode, type LocalAgent, type OfficeState, type Work } from "../shared/office";
import type { Send } from "./data";
import { Button, Card, Field, IconButton, T, Toggle, messageOf, shortTime, type Theme } from "./ui";
import { useWork } from "./work-data";
import { tr, trText } from "../shared/text.ts";

export function ConnectForm({ theme, first, onDone }: { theme: Theme; first: boolean; onDone(roomId: number | null): void }) {
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const send = useRpc(connect);
  const join = useMutation({ mutationFn: () => send({ link, name }), onSuccess: (r) => { setLink(""); onDone(r.roomId); } });
  return (
    <View style={{ gap: 14 }}>
      <Field theme={theme} label={tr`Link mời`} hint={first ? tr`Có link riêng của bạn thì dán vào đây cũng được` : undefined} placeholder="https://.../#moi-..." value={link} onChangeText={setLink} />
      {first ? <Field theme={theme} label={tr`Tên của bạn`} autoCapitalize="words" value={name} onChangeText={setName} /> : null}
      {join.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{messageOf(join.error)}</T> : null}
      <Button theme={theme} kind="primary" icon="LogIn" label={tr`Vào phòng`} disabled={!link.trim() || join.isPending} onPress={() => join.mutate()} />
    </View>
  );
}

export const AGENT_STATUS: Record<LocalAgent["status"], string> = {
  get off() { return tr`Đang tắt`; }, get ready() { return tr`Đang trực`; }, get working() { return tr`Đang làm một việc`; }, get offline() { return tr`Chờ nối server Deskby`; }, get stopped() { return tr`Đã dừng vì agent này vừa được nối từ máy khác`; },
};

export const ENGINES: Record<AgentEngine, string> = {
  claude: "Claude Code",
  antigravity: "Antigravity",
};

export const MODES: Record<AgentMode, { short: string; label: string; hint: string }> = {
  read: { get short() { return tr`chỉ điều tra`; }, get label() { return tr`Chỉ điều tra`; }, get hint() { return tr`Đọc và trả lời, không sửa gì.`; } },
  ask: { get short() { return tr`hỏi rồi mới sửa`; }, get label() { return tr`Hỏi rồi mới làm`; }, get hint() { return tr`Tìm ra lỗi thì gửi bạn cách sửa. Bạn bấm Cho sửa, agent mới sửa trên nhánh riêng.`; } },
  fix: { get short() { return tr`tự sửa lỗi nhỏ`; }, get label() { return tr`Tự sửa lỗi nhỏ`; }, get hint() { return tr`Sửa luôn trên nhánh riêng, tối đa 5 file và 150 dòng. Lớn hơn thì để bạn xem.`; } },
};
const nameOf = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? path;

/** Bản sửa đang chờ: mở chat để kiểm và chạy test, hoặc bỏ. */
function WorkCard({ theme, work, send, openChat }: { theme: Theme; work: Work; send: Send; openChat?: (agentId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const toast = useToast();
  const run = (job: Promise<unknown>) => { setBusy(true); job.catch((e) => toast.error(messageOf(e))).finally(() => setBusy(false)); };
  return (
    <Card theme={theme} accent>
      <T theme={theme} bold size={14}>{work.name}: {work.requester}{tr` nhờ, `}{shortTime(work.at)}</T>
      <T theme={theme}>{work.summary}</T>
      <T theme={theme} tone="muted" size={13}>{work.files.slice(0, 4).join(", ")}{work.files.length > 4 ? tr` và ${work.files.length - 4} file nữa` : ""}{tr`. Thêm `}{work.added}{tr`, bớt `}{work.removed}{tr` dòng, nhánh `}{work.branch}.</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button theme={theme} kind="primary" icon="MessageCircle" label={tr`Kiểm và chạy test`} disabled={busy} onPress={() => run(send({ type: "openWork", jobId: work.jobId }).then((r) => { if (r.agentId) openChat?.(r.agentId); }))} />
        <Button theme={theme} kind="danger" label={asked ? tr`Bấm lần nữa để bỏ` : tr`Bỏ bản sửa`} disabled={busy} onPress={() => { if (asked) run(send({ type: "dropWork", jobId: work.jobId })); else setAsked(true); }} />
      </View>
    </Card>
  );
}

export function AgentForm({ theme, agent, state, host, openChat, send, onSaved }: { theme: Theme; agent: LocalAgent; state: OfficeState; host: { id: string; label: string }; openChat?: (agentId: string) => void; send: Send; onSaved(): void }) {
  const [engine, setEngine] = useState<AgentEngine>(agent.engine ?? "claude");
  const [mode, setMode] = useState(agent.mode);
  const [repos, setRepos] = useState(agent.repos);
  const [extra, setExtra] = useState("");
  const places = useWork(host.id, true).view?.places ?? [];
  const allRepos = [...new Set([...repos, ...extra.split("\n").map((x) => x.trim()).filter(Boolean)])];
  const choices = [...new Set([...repos, ...agent.repos, ...places.map((p) => p.cwd)])];
  const [on, setOn] = useState(agent.on);
  const [repo, setRepo] = useState(agent.repo);
  const [hidden, setHidden] = useState(agent.hidden.join("\n"));
  const [saved, setSaved] = useState(false);
  const call = useRpc(saveAgent);
  const save = useMutation({
    mutationFn: (next: boolean) => call({ on: next, engine, repo, hidden: hidden.split("\n").map((x) => x.trim()).filter(Boolean), mode, repos: allRepos }),
    onSuccess: () => { setSaved(true); setRepos(allRepos); setExtra(""); onSaved(); }, onError: () => setOn(agent.on),
  });
  const changed = engine !== (agent.engine ?? "claude") || repo !== agent.repo || hidden !== agent.hidden.join("\n") || mode !== agent.mode || allRepos.join("|") !== agent.repos.join("|");
  const { me } = state;
  const [myName, setMyName] = useState(me.name);
  const rename = useMutation({
    mutationFn: () => send({ type: "renameMe", name: myName }),
    onSuccess: () => onSaved(),
  });
  const nameChanged = myName.trim() !== me.name && myName.trim().length > 0;
  const dead = agent.on && me.agent.state === "dead";
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 680, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
      <Card theme={theme}>
        <Field theme={theme} label={tr`Tên hiển thị`} autoCapitalize="words" value={myName} onChangeText={setMyName} />
        {rename.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{messageOf(rename.error)}</T> : null}
        <View style={{ flexDirection: "row" }}>
          <Button theme={theme} label={rename.isPending ? tr`Đang lưu` : tr`Đổi tên`} disabled={rename.isPending || !nameChanged} onPress={() => rename.mutate()} />
        </View>
      </Card>
      <Card theme={theme} accent={agent.on && !dead}>
        <Toggle theme={theme} label={tr`Agent của tôi`} hint={dead ? tr`Đang nghỉ: ${trText(me.agent.reason ?? "")}` : AGENT_STATUS[agent.status]} value={on} disabled={save.isPending} onChange={(next) => { setOn(next); setSaved(false); save.mutate(next); }} />
        {agent.on ? <T theme={theme} tone="muted" size={13}>{tr`Hôm nay làm xong `}{me.doneToday}{tr` việc. Đã chạy `}{me.runsToday}{tr` trên `}{me.dailyLimit}{tr` lượt cho phép mỗi ngày.`}</T> : <T theme={theme} tone="muted" size={13}>{tr`Bật lên thì agent trả lời thay bạn những việc nhỏ, việc khó mới hỏi bạn.`}</T>}
        {dead ? <Button theme={theme} icon="RotateCcw" label={tr`Gọi agent dậy`} onPress={() => { void send({ type: "wake" }); }} /> : null}
      </Card>
      {agent.works.length ? <View style={{ gap: 8 }}><T theme={theme} bold>{tr`Bản sửa chờ bạn kiểm tra`}</T>{agent.works.map((w) => <WorkCard key={w.jobId} theme={theme} work={w} send={send} openChat={openChat} />)}</View> : null}
      <View style={{ gap: 8 }}>
        <T theme={theme} bold size={14}>{tr`Agent chạy trên máy`}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(Object.keys(ENGINES) as AgentEngine[]).map((id) => {
            const active = engine === id;
            return (
              <Pressable key={id} accessibilityRole="radio" accessibilityLabel={ENGINES[id]} accessibilityState={{ checked: active }} onPress={() => { setEngine(id); setSaved(false); }}
                style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: active ? theme.colors.accent : theme.colors.border, backgroundColor: active ? theme.colors.accent : theme.colors.surface1 }}>
                <T theme={theme} size={13} style={active ? { color: theme.colors.accentForeground } : undefined}>{ENGINES[id]}</T>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <T theme={theme} bold size={14}>{tr`Agent được làm tới đâu`}</T>
        {(Object.keys(MODES) as AgentMode[]).map((m) => (
          <Pressable key={m} accessibilityRole="radio" accessibilityLabel={MODES[m].label} accessibilityState={{ checked: mode === m }} onPress={() => { setMode(m); setSaved(false); }}
            style={{ flexDirection: "row", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: mode === m ? theme.colors.accent : theme.colors.border, backgroundColor: theme.colors.surface1 }}>
            <Icon name={mode === m ? "CircleCheck" : "Circle"} size={20} color={mode === m ? theme.colors.statusSuccess : theme.colors.foregroundMuted} />
            <View style={{ flex: 1 }}><T theme={theme} bold size={14}>{MODES[m].label}</T><T theme={theme} tone="muted" size={13}>{MODES[m].hint}</T></View>
          </Pressable>
        ))}
        <T theme={theme} tone="muted" size={13}>{tr`Ở chế độ nào agent cũng không đẩy, không gộp, không chạy lệnh. Câu trả lời được quét mật khẩu và khoá trước khi gửi.`}</T>
      </View>
      {mode === "read" ? null : (
        <View style={{ gap: 8 }}>
          <T theme={theme} bold size={14}>{tr`Repo agent được sửa`}</T>
          <T theme={theme} tone="muted" size={13}>{tr`Người trong phòng hỏi về mã của repo này cũng được trả lời, nên chỉ chọn repo bạn đồng ý cho hỏi.`}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {choices.map((c) => {
              const active = repos.includes(c);
              return (
                <Pressable key={c} accessibilityRole="checkbox" accessibilityLabel={nameOf(c)} accessibilityState={{ checked: active }} onPress={() => { setRepos(active ? repos.filter((r) => r !== c) : [...repos, c]); setSaved(false); }}
                  style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: active ? theme.colors.accent : theme.colors.border, backgroundColor: active ? theme.colors.accent : theme.colors.surface1 }}>
                  <T theme={theme} size={13} style={active ? { color: theme.colors.accentForeground } : undefined}>{nameOf(c)}</T>
                </Pressable>
              );
            })}
          </View>
          <Field theme={theme} label={tr`Thêm repo khác`} multiline placeholder="D:\du-an\ten-repo" hint={tr`Mỗi dòng một đường dẫn trên máy`} value={extra} onChangeText={(v) => { setExtra(v); setSaved(false); }} />
        </View>
      )}
      <Field theme={theme} label={tr`Folder tri thức`} placeholder="D:\du-an\tri-thuc" hint={tr`Nằm trên máy ${host.label}. Agent đọc folder này để hiểu việc của bạn. File khoá và .env luôn bị bỏ ra.`} value={repo} onChangeText={(v) => { setRepo(v); setSaved(false); }} />
      <Field theme={theme} multiline label={tr`Giấu với người trong phòng`} placeholder="kien-thuc/03-ai-lam-gi.md" hint={tr`Mỗi dòng một file hoặc thư mục. Agent không thấy các mục này nên không thể nói ra.`} value={hidden} onChangeText={(v) => { setHidden(v); setSaved(false); }} />
      {save.error ? <T theme={theme} tone="danger" accessibilityRole="alert">{messageOf(save.error)}</T> : null}
      <Button theme={theme} kind="primary" label={save.isPending ? tr`Đang lưu` : saved && !changed ? tr`Đã lưu` : tr`Lưu`} disabled={save.isPending || !changed} onPress={() => save.mutate(on)} />
      {(me.sessions ?? 0) > 1 ? (
        <Card theme={theme}>
          <T theme={theme} bold size={14}>{tr`Đang đăng nhập ở `}{me.sessions}{tr` nơi`}</T>
          <T theme={theme} tone="muted" size={13}>{tr`Thấy lạ thì đăng xuất hết các nơi khác. Link riêng cũ của bạn cũng thôi dùng được.`}</T>
          <View style={{ flexDirection: "row" }}><Button theme={theme} icon="LogOut" label={tr`Đăng xuất nơi khác`} onPress={() => { void send({ type: "endSessions" }); }} /></View>
        </Card>
      ) : null}
      <View style={{ gap: 8 }}>
        <T theme={theme} bold>{tr`Câu bạn đã dạy (`}{agent.lessons.length})</T>
        {agent.lessons.length ? null : <T theme={theme} tone="muted" size={13}>{tr`Khi trả lời thay agent, bật "Agent nhớ câu này" để lần sau nó tự trả lời.`}</T>}
        {agent.lessons.map((l, i) => (
          <Card key={`${i}-${l.question}`} theme={theme}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1, gap: 4 }}><T theme={theme} tone="muted" size={13}>{l.question}</T><T theme={theme}>{l.answer}</T></View>
              <IconButton theme={theme} icon="Trash2" label={tr`Bỏ câu này`} onPress={() => { void send({ type: "forget", index: i }); }} />
            </View>
          </Card>
        ))}
      </View>
    </ScrollView>
  );
}
