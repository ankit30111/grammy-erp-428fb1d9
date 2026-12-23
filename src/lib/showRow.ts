/**
 * After a window closes, the list shows where the person was: the row comes into view and lights up
 * once. Rows carry data-row="<id>".
 */
export function showRow(id: string | null | undefined) {
  if (!id) return;
  requestAnimationFrame(() => {
    const row = [...document.querySelectorAll<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)].find((el) => el.offsetParent !== null);
    if (!row) return;
    row.scrollIntoView({ block: "nearest" });
    row.classList.remove("found");
    void row.offsetWidth;
    row.classList.add("found");
    window.setTimeout(() => row.classList.remove("found"), 2400);
  });
}
