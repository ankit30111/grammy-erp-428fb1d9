import type { ReactNode } from "react";

/**
 * The content of one page. The menu and the top bar around it are drawn once, by AppShell, for all
 * pages; a page only brings its own content.
 */
export const DashboardLayout = ({ children }: { children: ReactNode }) => <>{children}</>;
