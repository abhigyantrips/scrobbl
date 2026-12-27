import { Link, type LinkProps } from "@tanstack/react-router";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
} from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PageLinkVariant = "card-action" | "back" | "action";

export type PageLinkProps = Omit<LinkProps, "children"> & {
  variant?: PageLinkVariant;
  icon?: IconSvgElement;
  className?: string;
  children: ReactNode;
};

export const PAGE_LINK_BACK_CLASS =
  "group/page-link inline-flex shrink-0 items-center whitespace-nowrap font-medium transition-all select-none active:translate-y-px hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring h-8 gap-1.5 rounded-[10px] border border-border/80 bg-card pl-2.5 pr-3 text-xs text-muted-foreground hover:border-border hover:bg-secondary/75 hover:text-foreground cursor-pointer";

export function BackButton({
  onClick,
  className,
  children,
}: {
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(PAGE_LINK_BACK_CLASS, className)}
    >
      <HugeiconsIcon
        icon={ArrowLeft01Icon}
        size={14}
        className="shrink-0 text-muted-foreground transition-transform duration-150 group-hover/page-link:-translate-x-0.5 group-hover/page-link:text-foreground"
      />
      <span>{children}</span>
    </button>
  );
}

export function PageLink({
  variant = "card-action",
  icon,
  className,
  children,
  ...linkProps
}: PageLinkProps) {
  const isBack = variant === "back";
  const isAction = variant === "action";
  const arrowSize = isAction ? 15 : 14;

  return (
    <Link
      {...linkProps}
      className={cn(
        "group/page-link inline-flex shrink-0 items-center whitespace-nowrap font-medium transition-all select-none active:translate-y-px hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        variant === "card-action" &&
          "h-8 gap-1.5 rounded-[10px] border border-border/75 bg-secondary/65 pl-3 pr-2.5 text-xs text-foreground/85 hover:border-border hover:bg-[var(--control-hover)] hover:text-foreground",
        variant === "back" &&
          "h-8 gap-1.5 rounded-[10px] border border-border/80 bg-card pl-2.5 pr-3 text-xs text-muted-foreground hover:border-border hover:bg-secondary/75 hover:text-foreground",
        variant === "action" &&
          "min-h-[38px] gap-2 rounded-[var(--radius)] border border-border/75 bg-secondary px-3.5 py-2 text-sm text-secondary-foreground hover:border-border hover:bg-[var(--control-hover)] hover:text-foreground",
        className,
      )}
    >
      {isBack ? (
        <HugeiconsIcon
          icon={ArrowLeft01Icon}
          size={arrowSize}
          className="shrink-0 text-muted-foreground transition-transform duration-150 group-hover/page-link:-translate-x-0.5 group-hover/page-link:text-foreground"
        />
      ) : icon ? (
        <HugeiconsIcon
          icon={icon}
          size={isAction ? 15 : 14}
          className="shrink-0 text-muted-foreground transition-colors group-hover/page-link:text-foreground"
        />
      ) : null}

      <span>{children}</span>

      {!isBack ? (
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          size={arrowSize}
          className="shrink-0 text-muted-foreground transition-transform duration-150 group-hover/page-link:translate-x-0.5 group-hover/page-link:text-foreground"
        />
      ) : null}
    </Link>
  );
}
