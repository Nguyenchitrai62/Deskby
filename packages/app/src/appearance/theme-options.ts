import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAppSettings } from "@/hooks/use-settings";
import { isSceneId, SCENES } from "@/deskby-app/scenes/catalog";
import { useDeskbyLanguage } from "@/deskby-app/text";
import { useContributedThemes } from "./provider";
import {
  resolveThemeCatalog,
  type BuiltInThemePreference,
  type ThemeCatalogOption,
} from "./theme-catalog";

export type { BuiltInThemePreference, ThemeCatalogOption };

export function useThemeOptions(): readonly ThemeCatalogOption[] {
  const { t } = useTranslation();
  const language = useDeskbyLanguage();
  const { settings, updateSettings } = useAppSettings();
  const { options: pluginThemes, selected: selectedPluginTheme, select } = useContributedThemes();

  const onSelectBuiltIn = useCallback(
    (theme: BuiltInThemePreference) => {
      void updateSettings({ theme });
    },
    [updateSettings],
  );

  const labelForBuiltIn = useCallback(
    (name: BuiltInThemePreference) =>
      isSceneId(name) ? SCENES[name][language] : t(`settings.appearance.theme.options.${name}`),
    [language, t],
  );

  return useMemo(
    () =>
      resolveThemeCatalog({
        theme: settings.theme,
        pluginThemes,
        selectedPluginTheme,
        labelForBuiltIn,
        onSelectBuiltIn,
        onSelectPlugin: select,
      }),
    [labelForBuiltIn, onSelectBuiltIn, pluginThemes, select, selectedPluginTheme, settings.theme],
  );
}
