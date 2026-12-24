import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, ClipboardCheck, Cpu, Download, ExternalLink, FileText, Files as FilesIcon, Folder, FolderOpen, Image, PackageCheck, Search, User, Wrench } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { RecordNav } from "@/components/shell/RecordNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CloseNote } from "@/components/ui/close-note";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { SortHead } from "@/components/ui/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty } from "@/components/ui/table-state";
import { Pick, useParam } from "@/components/Plans/fields";
import { canShow, downloadErpFile, ErpFile, fileText, fileType, isIqcSheet, loadErpFile, recordOf, useErpFiles } from "@/hooks/useErpFiles";
import { useAsked } from "@/hooks/useAsked";
import { useGrowingList } from "@/hooks/useGrowingList";
import { dmy, num } from "@/hooks/usePlans";
import { useSignedStorageUrl } from "@/hooks/useSignedStorageUrl";
import { find } from "@/lib/find";
import { showRow } from "@/lib/showRow";
import { cn } from "@/lib/utils";

/** The folders in the order in which they are looked for most. A new kind of file still shows, at the end. */
const ORDER = ["Software", "PC tools", "Work instructions", "Specification sheets", "Checklists", "Part photos", "IC datasheets", "Customer POs", "IQC reports", "RCA and CAPA", "R&D documents", "Vendor documents", "Customer documents", "Training", "Employee photos", "DASH documents", "Templates", "Old product documents", "Other files"];
const ICONS: Record<string, typeof FileText> = { Software: Cpu, "PC tools": Wrench, "Work instructions": BookOpen, Checklists: ClipboardCheck, "Part photos": Image, "Employee photos": User, "IQC reports": PackageCheck, "IC datasheets": Cpu, Training: BookOpen };
const iconOf = (f: ErpFile) => ICONS[f.folder] ?? (canShow(f) === "image" ? Image : FileText);
const size = (n: number | null) => (n === null ? "" : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const state = (f: ErpFile) => f.state && <Badge variant={f.state === "In production" ? "default" : f.state === "In testing" || f.state === "To approve" ? "warning" : "secondary"}>{f.state}</Badge>;
const owner = (f: ErpFile) => [f.code, f.title].filter(Boolean).join(" ");

/**
 * Every file uploaded anywhere in the ERP, in one place: to find, look at and download. Files are added,
 * replaced and removed where they belong (the part, the software version, the PO); this page only shows them.
 */
export default function Files() {
  const { data: files = [], isLoading, error } = useErpFiles();
  const [folder, setFolder] = useParam("folder"), [asked, setAsked] = useParam("q"), [sort, setSort] = useState("-date"), [open, setOpen] = useState("");
  useAsked("open", (id) => setOpen(id), !isLoading);

  const { rows: found, close } = useMemo(() => find(files, asked, fileText), [files, asked]);
  const folders = useMemo(() => {
    const count = new Map<string, number>(); for (const f of files) count.set(f.folder, 0); for (const f of found) count.set(f.folder, (count.get(f.folder) ?? 0) + 1);
    const at = (n: string) => { const i = ORDER.indexOf(n); return i < 0 ? ORDER.length : i; };
    return [...count].sort((a, b) => at(a[0]) - at(b[0]));
  }, [files, found]);
  const rows = useMemo(() => {
    const key = sort.replace("-", ""), way = sort.startsWith("-") ? -1 : 1;
    const value = (f: ErpFile): string | number => (key === "name" ? f.file_name : key === "owner" ? owner(f) : key === "size" ? f.size ?? 0 : f.created_at);
    return found.filter((f) => !folder || f.folder === folder).sort((a, b) => { const x = value(a), y = value(b); return way * (typeof x === "number" ? x - (y as number) : x.localeCompare(y as string, "en", { numeric: true })); });
  }, [found, folder, sort]);
  const { shown, hasMore, more, reach } = useGrowingList(rows.length, `${asked}|${folder}|${sort}`);
  const opened = files.find((f) => f.id === open), ids = rows.map((f) => f.id);
  const go = (id: string) => { reach(ids.indexOf(id)); setOpen(id); };
  const bytes = rows.reduce((n, f) => n + (f.size ?? 0), 0);

  return (
    <DashboardLayout>
      <PageHeader title="Files" meta={!isLoading && <span>{num(rows.length)} file{rows.length === 1 ? "" : "s"}, {size(bytes)}</span>} />
      {isLoading ? <Loading className="justify-center py-16" /> : error ? <Card><CardContent className="py-10 text-center text-sm text-destructive">The files could not be listed. {(error as Error).message}</CardContent></Card> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[16.5rem_minmax(0,1fr)]">
          <nav aria-label="Folders" className="hidden lg:block">
            <ul className="sticky top-4 space-y-0.5">
              {[["", found.length] as [string, number], ...folders].map(([name, n]) => { const on = folder === name, Icon = !name ? FilesIcon : on ? FolderOpen : Folder; return (
                <li key={name}><button type="button" aria-current={on || undefined} onClick={() => setFolder(name)}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors", on ? "bg-accent font-semibold text-primary" : "hover:bg-accent/60", !n && !on && "text-muted-foreground opacity-60")}>
                  <Icon className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{name || "All files"}</span><span className="text-xs text-muted-foreground">{num(n)}</span>
                </button></li>); })}
            </ul>
          </nav>
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[14rem] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search the files" placeholder="File name, part, software, vendor, PO" className="pl-9" value={asked} onChange={(e) => setAsked(e.target.value)} />
              </div>
              <div className="w-full sm:w-56 lg:hidden"><Pick label="Folder" value={folder} onChange={setFolder} options={[["", `All files (${num(found.length)})`], ...folders.map(([name, n]): [string, string] => [name, `${name} (${num(n)})`])]} /></div>
            </div>
            <CloseNote show={close} q={asked} />
            <Card><CardContent className="p-0"><Table>
              <TableHeader><TableRow>
                <SortHead name="name" sort={sort} onSort={setSort}>File</SortHead>
                <SortHead name="owner" sort={sort} onSort={setSort} className="hidden md:table-cell">Belongs to</SortHead>
                <SortHead name="size" sort={sort} onSort={setSort} down className="hidden text-right sm:table-cell">Size</SortHead>
                <SortHead name="date" sort={sort} onSort={setSort} down className="hidden sm:table-cell">Uploaded</SortHead>
                <TableHead className="w-14"><span className="sr-only">Download</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {!rows.length && <TableEmpty columns={5} message={files.length ? "No file matches" : "No files yet"} hint={!files.length ? "Files show here as soon as they are uploaded anywhere in the ERP." : folder && found.length ? "There are matches in other folders." : "Try the part code, or a part of the name."}
                  action={folder && found.length > 0 && <Button variant="outline" size="sm" onClick={() => setFolder("")}>Look in all folders</Button>} />}
                {rows.slice(0, shown).map((f) => { const Icon = iconOf(f); return (
                  <TableRow key={f.id} data-row={f.id} className="cursor-pointer" onClick={() => go(f.id)}>
                    <TableCell className="max-w-0 md:w-[46%]">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sunken text-muted-foreground"><Icon className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <button type="button" className="block max-w-full truncate text-left text-sm font-medium" title={f.file_name}>{f.file_name}</button>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"><span>{f.what}</span>{state(f)}<span className="truncate md:hidden">{owner(f)}</span></span>
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-0 md:table-cell md:w-[34%]"><span className="block truncate font-mono text-sm">{f.code}</span><span className="block truncate text-sm text-muted-foreground" title={f.title ?? undefined}>{f.title}</span></TableCell>
                    <TableCell className="hidden whitespace-nowrap text-right text-sm text-muted-foreground sm:table-cell">{size(f.size)}</TableCell>
                    <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground sm:table-cell">{dmy(f.created_at)}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}><Button variant="ghost" size="icon" aria-label={`Download ${f.file_name}`} title="Download" onClick={() => downloadErpFile(f)}><Download className="h-4 w-4" /></Button></TableCell>
                  </TableRow>); })}
              </TableBody>
            </Table>{hasMore && <div ref={more} className="h-8" />}</CardContent></Card>
          </div>
        </div>
      )}
      {opened && (
        <Dialog open onOpenChange={(o) => { if (!o) { showRow(open); setOpen(""); } }}>
          <DialogContent nav={<RecordNav ids={ids} current={open} onGo={go} noun="file" />} className="max-h-[92vh] max-w-3xl"><FileWindow key={opened.id} f={opened} /></DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
}

/** For a file that is put together before it is shown: an IQC sheet with its CCL band. */
function useMadeUrl(f: ErpFile, on: boolean) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!on) return;
    let live = true, made = "";
    loadErpFile(f).then((b) => { if (live) setUrl((made = URL.createObjectURL(b))); }, () => undefined);
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [f, on]);
  return url;
}

function FileWindow({ f }: { f: ErpFile }) {
  const inPieces = f.paths.length > 1, show = inPieces ? null : canShow(f), made = isIqcSheet(f) || f.bucket === "work-files"; // made: shown from the file as it is downloaded
  const { data: link } = useSignedStorageUrl(f.bucket, show && !made ? f.paths[0] : null), url = useMadeUrl(f, !!show && made) ?? link, to = recordOf(f), type = fileType(f);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words pr-2 leading-snug">{f.file_name}</DialogTitle>
        <DialogDescription>{[f.what, size(f.size), `uploaded ${dmy(f.created_at)}`].filter(Boolean).join(", ")}</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 gap-4">
        {(owner(f) || f.state) && <p className="flex flex-wrap items-center gap-2 text-sm">{state(f)}{f.code && <span className="font-mono font-medium">{f.code}</span>}{f.title && <span className="text-muted-foreground">{f.title}</span>}</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => downloadErpFile(f)}><Download className="h-4 w-4" /> Download</Button>
          {show && url && <Button variant="outline" asChild><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Open in a new tab</a></Button>}
          {to && <Button variant="outline" asChild><Link to={to}>Go to {f.code ?? "its record"} <ArrowRight className="h-4 w-4" /></Link></Button>}
        </div>
        {f.folder === "Software" && f.rec_kind === "part" && f.state === "In production" && <p className="text-sm text-muted-foreground">To load it, go to {f.code}: there it comes together with its PC tool and the steps.</p>}
        {f.folder === "Software" && f.state === "Old version" && <p className="text-sm text-muted-foreground">Not for production. The version in use is on {f.code}.</p>}
        {!show ? <p className="rounded-lg bg-sunken px-4 py-8 text-center text-sm text-muted-foreground">{inPieces ? "This file is too big to be shown here." : `${type ? `A ${type} file` : "This file"} cannot be shown here.`} Download it to open it.</p>
          : !url ? <Loading className="justify-center py-16" />
          : show === "image" ? <img src={url} alt={f.file_name} className="mx-auto max-h-[60vh] rounded-lg object-contain" />
          : show === "video" ? <video src={url} controls className="mx-auto max-h-[60vh] w-full rounded-lg" />
          : <iframe src={url} title={f.file_name} className="hidden h-[60vh] w-full rounded-lg border bg-white sm:block" />}
      </div>
    </>
  );
}
