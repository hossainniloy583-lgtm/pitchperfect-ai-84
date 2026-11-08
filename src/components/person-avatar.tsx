import { initials } from "@/lib/inbox";
import { cn } from "@/lib/utils";

export function PersonAvatar({ name, url, size = "sm", className }: { name: string; url?: string | null | undefined; size?: "xs" | "sm" | "md" | "lg"; className?: string }) {
  const dim = { xs: "size-5 text-[9px]", sm: "size-7 text-[10px]", md: "size-9 text-xs", lg: "size-16 text-lg" }[size];
  return url
    ? <img src={url} alt="" loading="lazy" className={cn("shrink-0 rounded-full border border-border object-cover", dim, className)} />
    : <span aria-hidden="true" className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-primary", dim, className)}>{initials(name)}</span>;
}
