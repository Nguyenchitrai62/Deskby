import Smartphone from "lucide-react-native/icons/smartphone";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { useFirstOnlineHost } from "@/components/welcome-screen/internal/use-first-online-host";
import { PairDeviceModal } from "@/devices";
import { PairOrInviteModal } from "@/devices/access";
import { canManageAccess } from "@/devices/can-manage-access";
import { useSessionStore } from "@/stores/session-store";
import { useDeskbyText } from "./text";

/** Nút ở màn chính của app máy tính, mở mã QR để điện thoại quét. Điện thoại và bản web thì không có. */
export function ConnectPhoneButton() {
  const serverId = useFirstOnlineHost();
  if (!globalThis.__DESKBY_DESKTOP__ || !serverId) return null;
  return <ConnectPhone key={serverId} serverId={serverId} />;
}

function ConnectPhone({ serverId }: { serverId: string }) {
  const text = useDeskbyText();
  const info = useSessionStore((state) => state.sessions[serverId]?.serverInfo ?? null);
  const [visible, setVisible] = useState(false);
  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);
  // Phần nền có tài khoản thì mã QR kèm lời mời, điện thoại quét là vào, không phải gõ mật khẩu.
  const accounts = info?.features?.daemonAccounts === true;
  if (accounts && !canManageAccess(info?.permissions)) return null;
  const Dialog = accounts ? PairOrInviteModal : PairDeviceModal;
  return (
    <View style={styles.row}>
      <Button
        variant="ghost"
        leftIcon={Smartphone}
        onPress={open}
        style={styles.pill}
        testID="deskby-connect-phone"
      >
        {text("connectPhone")}
      </Button>
      <Dialog serverId={serverId} visible={visible} onClose={close} />
    </View>
  );
}

// Thẳng hàng và cùng kiểu với nút nhập phiên ngay phía trên.
const styles = StyleSheet.create((theme) => ({
  row: {
    alignItems: "flex-start",
    paddingHorizontal: theme.spacing[4],
    paddingTop: theme.spacing[2],
  },
  pill: {
    borderRadius: theme.borderRadius.full,
    borderColor: theme.colors.borderAccent,
    backgroundColor: theme.colors.surfaceFloating,
  },
}));
