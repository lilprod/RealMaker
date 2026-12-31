import { Button, Dialog, TextField } from "@realmaker/ui";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";

type RenameDialogProps = { name: string; onRename: (name: string) => void; onClose: () => void };

export function RenameDialog({ name, onRename, onClose }: RenameDialogProps) {
  const { t } = useI18n();
  const [value, setValue] = useState(name);
  const empty = value.trim() === "";
  const submit = () => {
    if (empty) return;
    onRename(value.trim());
    onClose();
  };
  return (
    <Dialog
      open
      title={t("rename.title")}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={empty} onClick={submit}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("rename.label")}
        value={value}
        error={empty ? t("rename.empty") : undefined}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
        }}
      />
    </Dialog>
  );
}
