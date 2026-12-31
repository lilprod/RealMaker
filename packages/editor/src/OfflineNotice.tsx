import { useOnline } from "./hooks.ts";
import { useI18n } from "./i18n/index.tsx";
import { Icon } from "./icons.tsx";

export function OfflineNotice() {
  const { t } = useI18n();
  if (useOnline()) return null;
  return (
    <p className="rm-ed-offline" role="status">
      <Icon name="offline" />
      {t("status.offline")}
    </p>
  );
}
