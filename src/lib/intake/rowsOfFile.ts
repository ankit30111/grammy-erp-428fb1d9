/** Rows and columns of any file: Excel as it is, a PDF or a photo as it is printed. */
export async function rowsOfFile(file: File): Promise<string[][]> {
  if (/\.(xlsx|csv)$/i.test(file.name)) return (await import("@/lib/xlsxLite")).readSpreadsheetFile(file);
  const [{ openPoFile }, { pageGrid }] = await Promise.all([import("@/lib/po/openFile"), import("./grid")]), d = await openPoFile(file, () => undefined);
  d.pages.forEach((p) => URL.revokeObjectURL(p.picture)); return d.pages.flatMap((p) => pageGrid(p.words));
}
