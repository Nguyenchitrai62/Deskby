import { useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { getRun, getRuns, type AgentRun, type RunStep } from "../shared/deskby";
import { tr, trText } from "../shared/text.ts";
import { FormScroll } from "./keyboard";
import { Button, Card, T, messageOf, shortTime, type Theme } from "./ui";

type RunRow = Omit<AgentRun, "steps">;
const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";

/** Các lượt agent của tôi đã chạy trên máy này. Đang chạy thì tự cập nhật. */
export function useRuns(hostId: string, busy: boolean) {
  const load = useRpc(getRuns);
  return useQuery({ queryKey: ["deskby", hostId, "runs"], queryFn: () => load({}), refetchInterval: (q) => (busy || q.state.data?.runs.some((r) => r.status === "running") ? 2000 : false) }).data?.runs ?? [];
}

const LOOK: Record<AgentRun["status"], { icon: string; tone: "statusSuccess" | "statusWarning" | "statusDanger" | "foregroundMuted"; label: string }> = {
  running: { icon: "Loader", tone: "foregroundMuted", get label() { return tr`Đang chạy`; } },
  done: { icon: "CircleCheck", tone: "statusSuccess", get label() { return tr`Đã trả lời`; } },
  owner: { icon: "Hand", tone: "statusWarning", get label() { return tr`Chuyển cho bạn`; } },
  failed: { icon: "CircleAlert", tone: "statusDanger", get label() { return tr`Lỗi`; } },
};
const asked = (text: string) => text.replace(/@agent-\w+\s*/g, "").trim();
const lasted = (ms: number) => (ms < 60_000 ? tr`${Math.max(1, Math.round(ms / 1000))} giây` : tr`${Math.round(ms / 60_000)} phút`);

function StatusIcon({ theme, status, size = 18 }: { theme: Theme; status: AgentRun["status"]; size?: number }) {
  return status === "running" ? <ActivityIndicator size="small" color={theme.colors.accent} /> : <Icon name={LOOK[status].icon} size={size} color={theme.colors[LOOK[status].tone]} />;
}
const summary = (run: RunRow) => [LOOK[run.status].label, run.count ? tr`${run.count} thao tác` : "", run.ms ? lasted(run.ms) : "", run.machine ? tr`dùng máy` : ""].filter(Boolean).join(", ");

export function RunList({ theme, runs, onOpen }: { theme: Theme; runs: RunRow[]; onOpen(id: string): void }) {
  const [all, setAll] = useState(false);
  if (!runs.length) return <T theme={theme} tone="muted" size={13}>{tr`Mỗi lần có người nhờ, agent đọc gì, chạy lệnh gì và trả lời ra sao đều ghi lại ở đây. Chỉ bạn xem được.`}</T>;
  return (
    <View style={{ gap: 8 }}>
      <Card theme={theme} flush>
        {(all ? runs : runs.slice(0, 5)).map((run) => (
          <Pressable key={run.id} accessibilityRole="button" accessibilityLabel={tr`Xem lượt chạy: ${run.text.slice(0, 60)}`} onPress={() => onOpen(run.id)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 12, backgroundColor: pressed ? theme.colors.surface2 : "transparent" })}>
            <StatusIcon theme={theme} status={run.status} />
            <View style={{ flex: 1 }}>
              <T theme={theme} size={14} numberOfLines={1}>{run.requester}: {asked(run.text).replace(/\s+/g, " ")}</T>
              <T theme={theme} tone="muted" size={12} numberOfLines={1}>{run.room}, {shortTime(run.at)}. {summary(run)}</T>
            </View>
            <Icon name="ChevronRight" size={16} color={theme.colors.foregroundMuted} />
          </Pressable>
        ))}
      </Card>
      {runs.length > 5 ? <Button theme={theme} small label={all ? tr`Thu gọn` : tr`Xem tất cả ${runs.length} lượt`} onPress={() => setAll(!all)} /> : null}
    </View>
  );
}

const TOOL: Record<string, { icon: string; label: string }> = {
  Bash: { icon: "Terminal", get label() { return tr`Chạy lệnh`; } }, Read: { icon: "FileText", get label() { return tr`Đọc file`; } }, Grep: { icon: "Search", get label() { return tr`Tìm chữ`; } },
  Glob: { icon: "FolderSearch", get label() { return tr`Tìm file`; } }, Edit: { icon: "Pencil", get label() { return tr`Sửa file`; } }, Write: { icon: "FilePlus", get label() { return tr`Tạo file`; } },
};

function Step({ theme, step }: { theme: Theme; step: RunStep }) {
  const [open, setOpen] = useState(false);
  if (!step.tool) return <T theme={theme} size={14} selectable>{step.text}</T>;
  const look = TOOL[step.tool] ?? { icon: "Wrench", label: step.tool };
  const blocked = step.failed && /Deskby chặn/.test(step.output ?? "");
  const color = blocked ? theme.colors.statusWarning : step.failed ? theme.colors.statusDanger : theme.colors.foregroundMuted;
  const mono = { fontFamily: MONO, fontSize: 12, lineHeight: 18 } as const;
  return (
    <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.surface1 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${look.label}: ${step.text}`} accessibilityState={{ expanded: open }} disabled={!step.output} onPress={() => setOpen(!open)} style={{ flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 9 }}>
        <View style={{ paddingTop: 2 }}><Icon name={blocked ? "ShieldAlert" : look.icon} size={15} color={color} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <T theme={theme} tone="muted" size={12}>{blocked ? tr`${look.label}, đã bị chặn` : step.failed ? tr`${look.label}, lỗi` : look.label}</T>
          <Text selectable numberOfLines={open ? undefined : 2} style={{ ...mono, color: theme.colors.foreground }}>{step.text}</Text>
        </View>
        {step.output ? <Icon name={open ? "ChevronDown" : "ChevronRight"} size={16} color={theme.colors.foregroundMuted} /> : null}
      </Pressable>
      {open ? <Text selectable style={{ ...mono, color: theme.colors.foregroundMuted, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: 1, borderColor: theme.colors.border }}>{step.output}</Text> : null}
    </View>
  );
}

/** Một lượt chạy từ đầu tới cuối: ai nhờ gì, agent làm từng bước gì, câu nào đã lên phòng. */
export function RunDetail({ theme, hostId, id }: { theme: Theme; hostId: string; id: string }) {
  const load = useRpc(getRun);
  const { data, error } = useQuery({ queryKey: ["deskby", hostId, "run", id], queryFn: () => load({ id }), refetchInterval: (q) => (q.state.data?.run?.status === "running" ? 1200 : false) });
  const run = data?.run;
  if (!run) return <T theme={theme} tone={error || data ? "danger" : "muted"} style={{ padding: 20 }}>{error ? messageOf(error) : data ? tr`Lượt chạy này không còn trong nhật ký` : tr`Đang mở...`}</T>;
  return (
    <FormScroll contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 760, width: "100%", alignSelf: "center" }}>
      <Card theme={theme}>
        <T theme={theme} tone="muted" size={13}>{tr`${run.requester} nhờ trong phòng ${run.room}, ${shortTime(run.at)}`}</T>
        <T theme={theme} selectable>{asked(run.text)}</T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><StatusIcon theme={theme} status={run.status} size={15} /><T theme={theme} tone="muted" size={13}>{run.engine}. {summary(run)}</T></View>
      </Card>
      <T theme={theme} bold size={14}>{tr`Agent đã làm`}</T>
      {run.steps.length ? run.steps.map((step, i) => <Step key={step.id ?? i} theme={theme} step={step} />) : <T theme={theme} tone="muted" size={13}>{run.status === "running" ? tr`Đang nghĩ...` : tr`Agent trả lời thẳng, không dùng công cụ nào.`}</T>}
      {run.answer ? (
        <>
          <T theme={theme} bold size={14}>{run.status === "done" ? tr`Đã gửi lên phòng` : run.status === "owner" ? tr`Đã chuyển cho bạn, phòng chưa thấy` : tr`Vì sao dừng`}</T>
          <Card theme={theme} accent={run.status === "done"}><T theme={theme} selectable tone={run.status === "failed" ? "danger" : undefined}>{trText(run.answer)}</T></Card>
        </>
      ) : null}
    </FormScroll>
  );
}
