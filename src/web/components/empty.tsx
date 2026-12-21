import { DesertIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";

export function Empty({
  text,
  action,
}: {
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <HugeiconsIcon
        icon={DesertIcon}
        size={72}
        strokeWidth={1.25}
        className="shrink-0 opacity-75"
        aria-hidden="true"
      />
      <p>{text}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
