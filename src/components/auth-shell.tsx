import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  branding,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
  branding?: { name: string; logoUrl: string | null } | null;
}) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-5 py-12">
      <div aria-hidden className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex justify-center">
          {branding ? <div className="flex items-center gap-3">{branding.logoUrl && <img src={branding.logoUrl} alt="" className="h-12 max-w-40 object-contain" />}<span className="text-xl font-semibold">{branding.name}</span></div> : <Wordmark />}
        </div>
        <div className="surface p-7 shadow-[var(--shadow-elevated)]">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
        {footer ? <div className="mt-5 text-center text-sm">{footer}</div> : null}
      </div>
    </div>
  );
}
