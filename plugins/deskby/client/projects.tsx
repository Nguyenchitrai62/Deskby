import type { PluginProjectSnapshot } from "@getpaseo/plugin";
import type { AgentRef, PluginScreenProps } from "@getpaseo/plugin/client";
import { useAgent, useAgents, useProject, useProjects, useWorkspaces } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { tr } from "../shared/text.ts";
import { deskbyApp } from "./app-update";
import { isMain, useChats } from "./news";
import { Avatar, Button, ContentSheet, IconButton, T, scrollPageBackground, shortTime, type Theme } from "./ui";

type ProjectRef = PluginProjectSnapshot["ref"];
type App = { newChat?(input: { serverId: string; projectId: string; directory: string; name: string }): void; addProject?(): void };
const app = deskbyApp as App | undefined;
const SHOWN = 3;

function ChatLine({ theme, reference, asking, open }: { theme: Theme; reference: AgentRef; asking: boolean; open?: (agentId: string) => void }) {
  const agent = useAgent(reference);
  if (!agent) return null;
  const running = !asking && !agent.requiresAttention && (agent.status === "running" || agent.status === "initializing");
  const title = agent.title?.trim() || tr`Chat chưa đặt tên`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={!open} onPress={() => open?.(agent.id)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: pressed ? theme.colors.surface2 : "transparent" })}>
      <T theme={theme} numberOfLines={1} style={{ flex: 1 }} bold={asking || agent.requiresAttention}>{title}</T>
      {asking ? <Icon name="Hand" size={15} color={theme.colors.statusWarning} /> : running ? <ActivityIndicator size="small" color={theme.colors.foregroundMuted} /> : agent.requiresAttention ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.statusSuccess }} /> : <T theme={theme} tone="muted" size={12}>{shortTime(Date.parse(agent.lastActivityAt))}</T>}
    </Pressable>
  );
}

function ProjectCard({ theme, reference, chats, asking, hostId, open }: { theme: Theme; reference: ProjectRef; chats: readonly AgentRef[]; asking: Set<string>; hostId: string; open?: (agentId: string) => void }) {
  const project = useProject(reference);
  const [all, setAll] = useState(false);
  if (!project) return null;
  const shown = all ? chats : chats.slice(0, SHOWN);
  return (
    <View style={{ backgroundColor: theme.colors.surface1, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 18, padding: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 6, paddingLeft: 8 }}>
        <Avatar theme={theme} id={`phong-${project.displayName}`} name={project.displayName.replace(/[_-]+/g, " ")} size={36} />
        <View style={{ flex: 1 }}>
          <T theme={theme} bold numberOfLines={1}>{project.displayName}</T>
          <T theme={theme} tone="muted" size={12} numberOfLines={1}>{project.rootPath}</T>
        </View>
        {app?.newChat ? <IconButton theme={theme} icon="SquarePen" label={tr`Chat mới trong ${project.displayName}`} onPress={() => app.newChat!({ serverId: hostId, projectId: reference.id, directory: project.rootPath, name: project.displayName })} /> : null}
      </View>
      {shown.map((ref) => <ChatLine key={ref.key} theme={theme} reference={ref} asking={asking.has(ref.key)} open={open} />)}
      {chats.length > SHOWN ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(!all)} style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 12 }}>
          <T theme={theme} tone="muted" size={13}>{all ? tr`Thu gọn` : tr`Xem cả ${chats.length} chat`}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Mỗi dự án một thẻ: chat gần đây và nút viết chat mới đúng thư mục đó. Dự án vừa làm nằm trên. */
export function ProjectsScreen({ theme, host, layout, navigation }: PluginScreenProps) {
  const hosts = [host.id];
  const projects = useProjects({ hosts });
  const byProject = new Map(useWorkspaces({ hosts, groupBy: (w) => w.projectId ?? "" }).flatMap((g) => g.items.map((w) => [w.key, g.key] as const)));
  const groups = useAgents({ hosts, where: isMain, orderBy: ["lastActivityAt", "desc"], groupBy: (a) => byProject.get(a.workspace.key) ?? "" });
  const asking = new Set(useChats().needs.map((r) => r.key));
  const place = (ref: ProjectRef) => { const at = groups.findIndex((g) => g.key === ref.id); return at < 0 ? groups.length : at; };
  const open = navigation ? (agentId: string) => navigation.openAgent({ agentId, serverId: host.id }) : undefined;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: scrollPageBackground(theme, layout.compact) }} contentContainerStyle={{ padding: 12, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center" }}>
      <ContentSheet theme={theme} compact={layout.compact} gap={12}>
        {projects.length ? null : <T theme={theme} tone="muted" style={{ padding: 16, textAlign: "center" }}>{tr`Chưa có dự án nào trên máy này.`}</T>}
        {[...projects].sort((a, b) => place(a) - place(b)).map((ref) => <ProjectCard key={ref.key} theme={theme} reference={ref} chats={groups.find((g) => g.key === ref.id)?.items ?? []} asking={asking} hostId={host.id} open={open} />)}
        {app?.addProject ? <Button theme={theme} icon="FolderPlus" label={tr`Thêm dự án`} onPress={() => app.addProject!()} /> : null}
      </ContentSheet>
    </ScrollView>
  );
}
