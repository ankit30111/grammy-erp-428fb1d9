import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";

export interface PageHeaderBreadcrumb {
  label: string;
  to?: string;
  onClick?: () => void;
}

interface PageHeaderProps {
  title: string;
  /** Name in the browser tab, when the title on the page is something else. */
  tabTitle?: string;
  breadcrumb?: PageHeaderBreadcrumb[];
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}

export function PageHeader({ title, tabTitle = title, breadcrumb, actions, meta, className }: PageHeaderProps) {
  // The browser tab carries the page's name, so several open ERP tabs can be told apart.
  useEffect(() => { document.title = `${tabTitle} | Grammy ERP`; }, [tabTitle]);

  return (
    <header className={cn("w-full pb-5", className)}>
      {breadcrumb && breadcrumb.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-1.5 flex min-w-0 items-center gap-2 text-[14.5px] text-muted-foreground">
          {breadcrumb.map((item, index) => {
            const isLast = index === breadcrumb.length - 1;
            return (
              <div key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-2">
                {index > 0 && <span className="opacity-45" aria-hidden="true">/</span>}
                {item.to && !isLast ? (
                  <Link className="truncate rounded-sm underline-offset-4 transition-colors hover:text-primary hover:underline" to={item.to} onClick={item.onClick}>
                    {item.label}
                  </Link>
                ) : (
                  <span className={cn("truncate", isLast && "text-foreground")} aria-current={isLast ? "page" : undefined}>
                    {item.label}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 break-words text-[22px] font-bold leading-tight tracking-[-0.02em] text-foreground sm:truncate sm:text-[25px]">{title}</h1>
        {(meta || actions) && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            {meta && <div className="text-[14px] text-muted-foreground">{meta}</div>}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
