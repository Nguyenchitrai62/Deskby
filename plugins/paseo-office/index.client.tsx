import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ComponentType } from "react";
import { Platform } from "react-native";
import { usePublishHome } from "./client/app-home";
import { useAppUpdate } from "./client/app-update";
import { createChats } from "./client/chats";
import { useOffice } from "./client/data";
import { NewsScreen, useNewsCount } from "./client/news";
import { QuickReplies } from "./client/quick-replies";
import { ResumeBar } from "./client/resume-bar";
import { OfficeSettings } from "./client/settings";
import { ScheduleScreen } from "./client/schedule";
import { OfficeScreen } from "./client/screen";
import { Badge } from "./client/ui";
import { useWork } from "./client/work-data";
import { useSyncLook } from "./client/look";
import { inLanguage, names, useTellLocale } from "./client/language";
import { ProjectsScreen } from "./client/projects";
import { deviceSettings } from "./shared/device";
import { setLocale, tr } from "./shared/text.ts";

const CHATS = "chats";

export default function contribute(client: PluginClientContext) {
  function OfficeItem({ theme, host, currentScreen, openScreen }: PluginSidebarItemProps) {
    const view = useOffice(host.id, null).view.data;
    const waiting = (view?.state?.inbox.length ?? 0) + (view?.state?.asks?.length ?? 0) + (view?.state?.links?.length ?? 0);
    const unread = view?.state?.rooms.reduce((sum, r) => sum + (view.muted.includes(r.id) ? 0 : r.unread), 0) ?? 0;
    const [chats, setChats] = useState(client.sidebarView.isActive(CHATS));
    useEffect(() => {
      const stop = client.sidebarView.subscribe(() => setChats(client.sidebarView.isActive(CHATS)));
      return () => { void stop(); };
    }, []);
    const device = useSettings(deviceSettings);
    useEffect(() => {
      // Máy tính giữ danh sách theo dự án, có mục Ghim; danh sách theo ngày dành cho màn hẹp.
      if (Platform.OS === "web" || device.status !== "ready" || device.values.chatMenuShown) return;
      void client.sidebarView.select(CHATS).then(() => device.save({ ...device.values, chatMenuShown: true }, device.revision));
    }, [device.status]);
    return (
      <>
        <SidebarRow
          id="office" icon="MessagesSquare" active={currentScreen?.screenId === "office"} onPress={() => openScreen({ screenId: "office" })}
          trailing={waiting || unread ? <Badge theme={theme} count={waiting || unread} danger={waiting > 0} /> : undefined}
        />
        {chats || Platform.OS === "web" ? null : <SidebarRow id="chats" icon="List" label="Xem theo chat" onPress={() => { void client.sidebarView.select(CHATS); }} />}
      </>
    );
  }

  function ScheduleItem({ theme, host, currentScreen, openScreen }: PluginSidebarItemProps) {
    const view = useWork(host.id).view;
    const asking = view?.jobs.filter((j) => j.runs[0]?.status === "asking").length ?? 0;
    return <SidebarRow icon="CalendarClock" active={currentScreen?.screenId === "lich"} onPress={() => openScreen({ screenId: "lich" })} trailing={asking ? <Badge theme={theme} count={asking} danger /> : undefined} />;
  }

  function NewsItem({ theme, host, currentScreen, openScreen }: PluginSidebarItemProps) {
    const { fresh, asking } = useNewsCount(host.id);
    const update = useAppUpdate(host.id) ? 1 : 0;
    useTellLocale();
    useSyncLook();
    usePublishHome(host.id, fresh + asking + update);
    return <SidebarRow icon="Bell" active={currentScreen?.screenId === "moi"} onPress={() => openScreen({ screenId: "moi" })} trailing={fresh || asking || update ? <Badge theme={theme} count={fresh + asking + update} danger={asking > 0} /> : undefined} />;
  }

  setLocale(client.i18n.locale);
  const screen = (id: string, title: ReturnType<typeof names.message>, Component: ComponentType<PluginScreenProps>) => client.addScreen({ id, title, Component: inLanguage(Component) });
  const item = (id: string, title: ReturnType<typeof names.message>, Component: ComponentType<PluginSidebarItemProps>) => client.addSidebarHeaderItem({ id, title, Component: inLanguage(Component) });
  client.addSettingsScreen({ id: "office", title: "Deskby", icon: "MessagesSquare", Component: inLanguage(OfficeSettings) });
  screen("moi", names.message("news"), NewsScreen);
  screen("office", names.message("rooms"), OfficeScreen);
  item("office", names.message("rooms"), OfficeItem);
  screen("lich", names.message("schedule"), ScheduleScreen);
  item("lich", names.message("schedule"), ScheduleItem);
  item("moi", names.message("news"), NewsItem);
  screen("du-an", names.message("projects"), ProjectsScreen);
  client.addChatFooterItem({ id: "chay-tiep", Component: inLanguage(ResumeBar) });
  client.addChatFooterItem({ id: "tra-loi-nhanh", Component: inLanguage(QuickReplies) });
  client.addSidebarView({ id: CHATS, title: names.message("chats"), description: names.message("chatsHint"), Component: inLanguage(createChats(client)) });
  return () => {};
}
