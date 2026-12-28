import { useRpc } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { saveAgent, type AgentEngine, type AgentMode, type LocalAgent, type DeskbyState, type Work } from "../shared/deskby";
import type { Send } from "./data";
import { FormScroll } from "./keyboard";
import { FolderModal, nameOf } from "./folder-picker";
import { Button, Card, Chip, IconButton, T, Toggle, messageOf, shortTime, type Theme } from "./ui";
import { useWork } from "./work-data";
import { tr, trText } from "../shared/text.ts";

export const AGENT_STATUS: Record<LocalAgent["status"], string> = {
  get off() { return tr`Đang tắt`; }, get ready() { return tr`Đang trực`; }, get working() { return tr`Đang làm một việc`; }, get offline() { return tr`Chờ nối server Deskby`; }, get stopped() { return tr`Đã dừng vì máy khác của bạn vừa nhận trực. Bật lại để trực ở máy này`; },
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

type Draft = Pick<LocalAgent, "on" | "engine" | "mode" | "repo" | "repos" | "hidden">;
const draftOf = ({ on, engine, mode, repo, repos, hidden }: LocalAgent): Draft => ({ on, engine: engine ?? "claude", mode, repo, repos, hidden });

/** Mọi thứ đều chọn bằng cách bấm và lưu ngay, nên không có nút Lưu. */
export function AgentForm({ theme, agent, state, host, openChat, send, onSaved }: { theme: Theme; agent: LocalAgent; state: DeskbyState; host: { id: string; label: string }; openChat?: (agentId: string) => void; send: Send; onSaved(): void }) {
  const [draft, setDraft] = useState(() => draftOf(agent));
  // Bật tắt từ trong phòng hay từ máy khác thì màn này đổi theo.
  const known = JSON.stringify(draftOf(agent));
  useEffect(() => { setDraft(JSON.parse(known) as Draft); }, [known]);
  const [picking, setPicking] = useState<"repo" | "repos" | "hidden" | null>(null);
  const [more, setMore] = useState(false);
  const places = useWork(host.id, true).view?.places ?? [];
  const { on, engine, mode, repo, repos, hidden } = draft;
  const choices = [...new Set([...repos, ...agent.repos, ...places.map((p) => p.cwd)])];
  const call = useRpc(saveAgent);
  const save = useMutation({ mutationFn: (next: Draft) => call(next), onSuccess: () => onSaved(), onError: () => setDraft(draftOf(agent)) });
  const needsRepo = mode !== "read" && !repos.length;
  const change = (part: Partial<Draft>) => {
    const next = { ...draft, ...part };
    setDraft(next);
    // Còn thiếu repo thì đợi chọn xong mới lưu.
    if (next.on && next.mode !== "read" && !next.repos.length) return;
    save.mutate(next);
  };
  const picked = (path: string) => {
    if (picking === "repo") change({ repo: path });
    else if (picking === "repos") change({ repos: [...new Set([...repos, path])] });
    else change({ hidden: [...new Set([...hidden, path.slice(repo.replace(/[\\/]+$/, "").length + 1).replace(/\\/g, "/")])] });
  };
  const { me } = state;
  const dead = agent.on && me.agent.state === "dead";
  return (
    <FormScroll contentContainerStyle={{ padding: 16, gap: 16, maxWidth: 680, width: "100%", alignSelf: "center" }}>
      <Card theme={theme} accent={agent.on && !dead}>
        <Toggle theme={theme} label={tr`Agent của tôi`} hint={dead ? tr`Đang nghỉ: ${trText(me.agent.reason ?? "")}` : AGENT_STATUS[agent.status]} value={on} disabled={save.isPending} onChange={(next) => change({ on: next })} />
        {agent.on ? <T theme={theme} tone="muted" size={13}>{tr`Hôm nay làm xong `}{me.doneToday}{tr` việc. Đã chạy `}{me.runsToday}{tr` trên `}{me.dailyLimit}{tr` lượt cho phép mỗi ngày.`}</T> : <T theme={theme} tone="muted" size={13}>{tr`Bật lên thì agent trả lời thay bạn những việc nhỏ, việc khó mới hỏi bạn.`}</T>}
        {dead ? <Button theme={theme} icon="RotateCcw" label={tr`Gọi agent dậy`} onPress={() => { void send({ type: "wake" }); }} /> : null}
      </Card>
      {agent.works.length ? <View style={{ gap: 8 }}><T theme={theme} bold>{tr`Bản sửa chờ bạn kiểm tra`}</T>{agent.works.map((w) => <WorkCard key={w.jobId} theme={theme} work={w} send={send} openChat={openChat} />)}</View> : null}
      {save.error ? <T theme={theme} tone="danger" accessibilityRole="alert">{messageOf(save.error)}</T> : null}
      <View style={{ gap: 8 }}>
        <T theme={theme} bold size={14}>{tr`Folder tri thức`}</T>
        <Pressable accessibilityRole="button" accessibilityLabel={tr`Chọn folder tri thức`} onPress={() => setPicking("repo")}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1 })}>
          <Icon name="FolderOpen" size={20} color={theme.colors.foregroundMuted} />
          <View style={{ flex: 1 }}>
            <T theme={theme} bold={!!repo} size={14} numberOfLines={1}>{repo ? nameOf(repo) : tr`Chọn folder`}</T>
            {repo ? <T theme={theme} tone="muted" size={12} numberOfLines={1} ellipsizeMode="middle">{repo}</T> : null}
          </View>
          <Icon name="ChevronRight" size={18} color={theme.colors.foregroundMuted} />
        </Pressable>
        <T theme={theme} tone="muted" size={13}>{repo ? tr`Nằm trên máy ${host.label}. Agent đọc folder này để hiểu việc của bạn. File khoá và .env luôn bị bỏ ra.` : tr`Không bắt buộc. Có folder thì agent tự trả lời được nhiều hơn, chưa có thì nó dựa vào câu bạn đã dạy và hỏi bạn phần còn lại.`}</T>
      </View>
      <View style={{ gap: 8 }}>
        <T theme={theme} bold size={14}>{tr`Agent được làm tới đâu`}</T>
        {(Object.keys(MODES) as AgentMode[]).map((m) => (
          <Pressable key={m} accessibilityRole="radio" accessibilityLabel={MODES[m].label} accessibilityState={{ checked: mode === m }} onPress={() => change({ mode: m })}
            style={{ flexDirection: "row", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: mode === m ? theme.colors.accent : theme.colors.border, backgroundColor: theme.colors.surface1 }}>
            <Icon name={mode === m ? "CircleCheck" : "Circle"} size={20} color={mode === m ? theme.colors.accent : theme.colors.foregroundMuted} />
            <View style={{ flex: 1 }}><T theme={theme} bold size={14}>{MODES[m].label}</T><T theme={theme} tone="muted" size={13}>{MODES[m].hint}</T></View>
          </Pressable>
        ))}
        <T theme={theme} tone="muted" size={13}>{tr`Ở chế độ nào agent cũng không đẩy, không gộp, không chạy lệnh. Câu trả lời được quét mật khẩu và khoá trước khi gửi.`}</T>
      </View>
      {mode === "read" ? null : (
        <View style={{ gap: 8 }}>
          <T theme={theme} bold size={14}>{tr`Repo agent được sửa`}</T>
          <T theme={theme} tone={needsRepo ? "accent" : "muted"} size={13}>{needsRepo ? tr`Chọn ít nhất một repo để dùng chế độ này.` : tr`Người trong phòng hỏi về mã của repo này cũng được trả lời, nên chỉ chọn repo bạn đồng ý cho hỏi.`}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {choices.map((c) => <Chip key={c} theme={theme} role="checkbox" label={nameOf(c)} active={repos.includes(c)} onPress={() => change({ repos: repos.includes(c) ? repos.filter((r) => r !== c) : [...repos, c] })} />)}
            <Chip theme={theme} icon="FolderOpen" label={tr`Folder khác`} onPress={() => setPicking("repos")} />
          </View>
        </View>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel={tr`Tuỳ chọn thêm`} accessibilityState={{ expanded: more }} onPress={() => setMore(!more)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 }}>
        <Icon name={more ? "ChevronDown" : "ChevronRight"} size={18} color={theme.colors.foregroundMuted} />
        <T theme={theme} bold size={14}>{tr`Tuỳ chọn thêm`}</T>
        <T theme={theme} tone="muted" size={13} numberOfLines={1} style={{ flex: 1 }}>{hidden.length ? tr`${ENGINES[engine]}, giấu ${hidden.length} mục` : ENGINES[engine]}</T>
      </Pressable>
      {more ? <>
        <View style={{ gap: 8 }}>
          <T theme={theme} bold size={14}>{tr`Agent chạy trên máy`}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{(Object.keys(ENGINES) as AgentEngine[]).map((id) => <Chip key={id} theme={theme} role="radio" label={ENGINES[id]} active={engine === id} onPress={() => change({ engine: id })} />)}</View>
        </View>
        <View style={{ gap: 8 }}>
          <T theme={theme} bold size={14}>{tr`Giấu với người trong phòng`}</T>
          <T theme={theme} tone="muted" size={13}>{tr`Agent không thấy các mục này nên không thể nói ra.`}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {hidden.map((item) => <Chip key={item} theme={theme} icon="X" label={item} onPress={() => change({ hidden: hidden.filter((h) => h !== item) })} />)}
            {repo ? <Chip theme={theme} icon="Plus" label={tr`Thêm mục`} onPress={() => setPicking("hidden")} /> : null}
          </View>
        </View>
      </> : null}
      <FolderModal theme={theme} title={picking === "hidden" ? tr`Chọn mục cần giấu` : picking === "repos" ? tr`Repo agent được sửa` : tr`Agent đọc folder nào?`} open={picking !== null} onClose={() => setPicking(null)} start={picking === "repo" ? repo : ""} within={picking === "hidden" ? repo : undefined} onPick={picked} />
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
    </FormScroll>
  );
}
