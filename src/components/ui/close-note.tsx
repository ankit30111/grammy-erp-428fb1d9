/** Said above a list that shows what is spelt almost like the typed word, because nothing is written like it. */
export const CloseNote = ({ show, q, className = "" }: { show: boolean; q: string; className?: string }) => show
  ? <p role="status" className={`text-sm text-muted-foreground ${className}`}>Nothing is written like “{q.trim()}”. These come closest.</p> : null;
