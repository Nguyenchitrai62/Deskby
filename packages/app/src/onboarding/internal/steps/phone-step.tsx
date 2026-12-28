import Download from "lucide-react-native/icons/download";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { WaysToConnect } from "@/devices";
import { deskbyLinks } from "@/office-app/version";
import { openExternalUrl } from "@/utils/open-external-url";

/** Deskby is only on Android, and its file is on the releases page instead of a store. */
function openReleases() {
  void openExternalUrl(deskbyLinks.releases).catch(console.error);
}

/** Get the app, then connect it the same ways the host's Devices settings offer. */
export function PhoneStep({ serverId }: { serverId: string }) {
  return (
    <View style={styles.container}>
      <View style={styles.storeLinks}>
        <Button variant="outline" leftIcon={Download} onPress={openReleases}>
          Android (APK)
        </Button>
      </View>
      <WaysToConnect serverId={serverId} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    gap: theme.spacing[6],
  },
  storeLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
}));
