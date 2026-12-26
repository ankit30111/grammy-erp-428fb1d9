/** Rows and columns of any file: Excel as it is, a PDF or a photo as it is printed. */
export const rowsOfFile = async (file: File) => (await sheetOfFile(file)).rows;
/** The same with all words of the paper: the rows hold only its table. */
export async function sheetOfFile(file: File): Promise<{ rows: string[][]; words: string }> {
  if (/\.(xlsx|csv)$/i.test(file.name)) { const rows = await (await import("@/lib/xlsxLite")).readSpreadsheetFile(file); return { rows, words: rows.flat().join(" ") }; }
  const [{ openPoFile }, { pageGrid }, { itemsOf }] = await Promise.all([import("@/lib/po/openFile"), import("./grid"), import("./items")]), d = await openPoFile(file, () => undefined);
  d.pages.forEach((p) => URL.revokeObjectURL(p.picture)); return { rows: d.pages.flatMap((p) => itemsOf(p.words)?.rows ?? pageGrid(p.words)), words: d.pages.flatMap((p) => p.words.map((w) => w.t)).join(" ") };
}
