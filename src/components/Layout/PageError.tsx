import { Component, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * When one page breaks, only that page is replaced by a message; the menu and the other pages keep
 * working. Without this, one mistake in one page empties the whole screen.
 */
export class PageError extends Component<{ where: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  /** Another page was opened: try again. */
  componentDidUpdate(before: { where: string }) { if (before.where !== this.props.where && this.state.error) this.setState({ error: null }); }

  componentDidCatch(error: Error) { console.error("Page error:", error); }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto mt-10 max-w-md rounded-lg border bg-card p-6 text-center shadow-sm">
        <h1 className="text-lg font-semibold">This page could not be shown</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Nothing was lost in the ERP. Load the page again; if it happens once more, send this line to your admin.</p>
        <p className="mt-3 break-words rounded-md bg-sunken px-3 py-2 font-mono text-xs">{this.state.error.message}</p>
        <Button className="mt-4" onClick={() => window.location.reload()}><RotateCw className="h-4 w-4" /> Load again</Button>
      </div>
    );
  }
}
