import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { AgentRef, PluginScreenProps } from "@getpaseo/plugin/client";
import { useAgent, useAgents, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { gist } from "../shared/replies";
import { UpdateCard } from "./app-update";
import { Approval } from "./approval";
import { Decision } from "./chat";
import { useRuns } from "./runs";
import { useDeskby } from "./data";
import { DeviceCard } from "./account";
import { AskCard } from "./directory";
import { useLastAnswer } from "./last-answer";
import { ReplyChips } from "./quick-replies";
import { Card, ContentSheet, T, scrollPageBackground, shortTime, type Theme } from "./ui";
import { useWork } from "./work-data";
import { tr, trText } from "../shared/text.ts";

type Agent = PluginAgentSnapshot;
export const isMain = (a: Agent) => !a.background && !a.parentAgent;
const isNew = (a: Agent) => isMain(a) && a.requiresAttention;
const isBusy = (a: Agent) => isMain(a) && !a.requiresAttention && (a.status === "running" || a.status === "initializing");
/** Chat đang xin phép thường vẫn ghi là "đang chạy", chỉ workspace của nó mới cho biết đang chờ người. */
export function useChats() {
  const waiting = new Set(useWorkspaces({ where: (w) => w.indicator === "needs_input" }).map((w) => w.key));
  const asks = (a: Agent) => isBusy(a) && waiting.has(a.workspace.key);
  const newest = ["lastActivityAt", "desc"] as const;
  const needs = useAgents({ where: (a) => asks(a) || (isNew(a) && a.attentionReason !== "finished"), orderBy: [...newest] });
  const done = useAgents({ where: (a) => isNew(a) && a.attentionReason === "finished", orderBy: [...newest] });
  const busy = useAgents({ where: (a) => isBusy(a) && !asks(a), orderBy: [...newest] });
  return { needs, done, busy };
}

/** Số việc mới, để hiện ở menu. */
export function useNewsCount(hostId: string): { fresh: number; asking: number } {
  const { needs, done } = useChats();
  const deskby = useDeskby(hostId, null).view.data;
  const asking = needs.length + (deskby?.state?.inbox.length ?? 0) + (deskby?.state?.asks?.length ?? 0) + (deskby?.state?.links?.length ?? 0) + (deskby?.agent.works.length ?? 0);
  return { fresh: done.length, asking };
}

/** Một chat vừa xong hoặc đang cần mình: đọc ý chính và đáp ngay tại đây. */
function ChatNews({ theme, reference, open }: { theme: Theme; reference: AgentRef; open?: (agentId: string) => void }) {
  const agent = useAgent(reference);
  const project = useWorkspace(agent?.workspace ?? reference.id, (w) => w.projectDisplayName);
  const answer = useLastAnswer(agent);
  if (!agent) return null;
  const permission = agent.attentionReason === "permission" || agent.status === "running";
  const failed = agent.attentionReason === "error";
  return (
    <Card theme={theme} accent={permission}>
      <Pressable accessibilityRole="button" accessibilityLabel={tr`Mở ${agent.title ?? "chat"}`} disabled={!open} onPress={() => open?.(agent.id)} style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name={permission ? "Hand" : failed ? "CircleAlert" : "CircleCheck"} size={17} color={permission ? theme.colors.statusWarning : failed ? theme.colors.statusDanger : theme.colors.statusSuccess} />
          <T theme={theme} bold numberOfLines={1} style={{ flex: 1 }}>{agent.title?.trim() || tr`Chat chưa đặt tên`}</T>
          <T theme={theme} tone="muted" size={12}>{shortTime(Date.parse(agent.lastActivityAt))}</T>
        </View>
        <T theme={theme} tone="muted" size={12} numberOfLines={1}>{project ?? tr`Không thuộc dự án`}</T>
        {failed ? <T theme={theme} tone="danger" size={14}>{tr`Chat dừng vì lỗi, mở ra để xem.`}</T> : answer ? <T theme={theme} size={14}>{gist(answer)}</T> : null}
      </Pressable>
      {permission ? <View style={{ marginLeft: -42, marginRight: -12 }}><Approval theme={theme} agent={agent} /></View> : <ReplyChips theme={theme} agent={agent} answer={answer} />}
    </Card>
  );
}

function BusyRow({ theme, reference, open }: { theme: Theme; reference: AgentRef; open?: (agentId: string) => void }) {
  const agent = useAgent(reference);
  if (!agent) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr`Mở ${agent.title ?? "chat"}`} disabled={!open} onPress={() => open?.(agent.id)} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40, paddingHorizontal: 6 }}>
      <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
      <T theme={theme} numberOfLines={1} style={{ flex: 1 }}>{agent.title?.trim() || tr`Chat chưa đặt tên`}</T>
    </Pressable>
  );
}

const Section = ({ theme, title, children }: { theme: Theme; title: string; children: ReactNode }) => <View style={{ gap: 8 }}><T theme={theme} tone="muted" bold size={12}>{title}</T>{children}</View>;

/** Lúc vắng mặt có gì: việc cần mình, chat vừa xong, lịch vừa chạy, phòng có tin. Không tốn lượt AI nào. */
export function NewsScreen({ theme, host, layout, openScreen, navigation }: PluginScreenProps) {
  const runs = useRuns(host.id, false);
  const openRun = (jobId: number) => { const run = runs.find((r) => r.id.startsWith(`${jobId}-`)); return run && (() => openScreen({ screenId: "deskby", params: { tab: "agent", run: run.id } })); };
  const { needs, done, busy } = useChats();
  const { view, send } = useDeskby(host.id, null);
  const deskby = view.data;
  const inbox = deskby?.state?.inbox ?? [];
  const works = deskby?.agent.works ?? [];
  const asks = deskby?.state?.asks ?? [];
  const links = deskby?.state?.links ?? [];
  const rooms = deskby?.state?.rooms.filter((r) => r.unread > 0 && !deskby.muted.includes(r.id)) ?? [];
  const jobs = (useWork(host.id).view?.jobs ?? []).filter((j) => j.runs[0] && j.runs[0].status !== "quiet" && Date.now() - j.runs[0].at < 864e5);
  const open = navigation ? (agentId: string) => navigation.openAgent({ agentId, serverId: host.id }) : undefined;
  const line = (key: string, icon: string, title: string, text: string, onPress: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1 })}>
      <Icon name={icon} size={18} color={theme.colors.foregroundMuted} />
      <View style={{ flex: 1 }}><T theme={theme} bold size={14} numberOfLines={1}>{title}</T><T theme={theme} tone="muted" size={13} numberOfLines={2}>{text}</T></View>
    </Pressable>
  );
  const nothing = !needs.length && !links.length && !asks.length && !done.length && !inbox.length && !works.length && !rooms.length && !jobs.length;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: scrollPageBackground(theme, layout.compact) }} contentContainerStyle={{ padding: 14, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
      <ContentSheet theme={theme} compact={layout.compact} gap={20}>
        <UpdateCard theme={theme} hostId={host.id} />
        {nothing ? <Card theme={theme}><View style={{ alignItems: "center", gap: 10, paddingVertical: 28 }}><Icon name="CircleCheck" size={32} color={theme.colors.statusSuccess} /><T theme={theme} tone="muted">{tr`Bạn đã xem hết. Không có gì đang chờ.`}</T></View></Card> : null}
        {needs.length || links.length || asks.length || inbox.length || works.length ? (
          <Section theme={theme} title={tr`Cần bạn`}>
            {needs.map((ref) => <ChatNews key={ref.key} theme={theme} reference={ref} open={open} />)}
            {links.map((l) => <DeviceCard key={`may-${l.id}`} theme={theme} request={l} send={send} />)}
            {asks.map((a) => <AskCard key={`xin-${a.id}`} theme={theme} ask={a} send={send} />)}
            {inbox.map((i) => <Decision key={i.id} theme={theme} item={i} send={send} onRun={openRun(i.id)} />)}
            {works.length ? line("sua", "Wrench", tr`${works.length} bản sửa chờ kiểm tra`, works.map((w) => w.name).join(", "), () => openScreen({ screenId: "deskby", params: { tab: "agent" } })) : null}
          </Section>
        ) : null}
        {done.length ? <Section theme={theme} title={tr`Đã xong`}>{done.map((ref) => <ChatNews key={ref.key} theme={theme} reference={ref} open={open} />)}</Section> : null}
        {jobs.length ? <Section theme={theme} title={tr`Lịch trong 24 giờ qua`}>{jobs.map((j) => line(j.id, j.runs[0].status === "failed" ? "CircleAlert" : "CalendarClock", j.title, `${shortTime(j.runs[0].at)}: ${gist(trText(j.runs[0].text)) || tr`Đang chạy`}`, () => openScreen({ screenId: "lich", params: { job: j.id } })))}</Section> : null}
        {rooms.length ? <Section theme={theme} title={tr`Phòng có tin mới`}>{rooms.map((r) => line(`phong-${r.id}`, "MessagesSquare", `${r.name} (${r.unread})`, r.last ? `${r.last.name}: ${gist(r.last.text)}` : "", () => openScreen({ screenId: "deskby", params: { room: String(r.id), name: r.name } })))}</Section> : null}
        {busy.length ? <Section theme={theme} title={tr`Đang chạy`}>{busy.map((ref) => <BusyRow key={ref.key} theme={theme} reference={ref} open={open} />)}</Section> : null}
      </ContentSheet>
    </ScrollView>
  );
}
