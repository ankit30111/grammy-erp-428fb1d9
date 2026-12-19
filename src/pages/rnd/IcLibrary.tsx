import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FileText, Pencil, Plus, Search } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { IcForm } from "@/components/PLM/ModelIcs";
import { type IcWithUse, openDatasheet, useIcCategories, useIcLibrary } from "@/hooks/useIcs";
import { usePermissions } from "@/hooks/usePermissions";

const sel = "h-10 rounded-md border border-input bg-background px-2 text-sm";

/**
 * Every IC Grammy uses: number, manufacturer, category, datasheet, and the products (models) it is
 * in - main or alternate. R&D adds and edits; everyone signed in can read.
 */
export default function IcLibrary() {
  const { data: ics = [], isLoading } = useIcLibrary();
  const { data: categories = [] } = useIcCategories();
  const { canEditMasters, canApprove } = usePermissions();
  const canEdit = canEditMasters || canApprove;
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [editing, setEditing] = useState<IcWithUse | "new" | null>(null);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ics.filter((ic) => (cat === "all" || ic.category === cat) &&
      (!s || `${ic.ic_number} ${ic.manufacturer ?? ""} ${ic.uses.map((u) => u.model?.part_code).join(" ")}`.toLowerCase().includes(s)));
  }, [ics, q, cat]);

  return (
    <DashboardLayout>
      <PageHeader title="IC library" breadcrumb={[{ label: "R&D", to: "/rnd" }, { label: "IC library" }]}
        meta={<span>{ics.length} IC{ics.length === 1 ? "" : "s"}</span>}
        actions={canEdit && <Button onClick={() => setEditing("new")}><Plus /> New IC</Button>} />
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="IC number, manufacturer or product" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className={sel} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[44rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>IC</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Used in</TableHead>
                  <TableHead className="w-24">Datasheet</TableHead>
                  {canEdit && <TableHead className="w-12" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? <TableRow><TableCell colSpan={5} className="text-muted-foreground">Loading…</TableCell></TableRow>
                  : !shown.length ? <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">{ics.length ? "No IC matches." : "No ICs yet. Add them here or from a product in R&D."}</TableCell></TableRow>
                  : shown.map((ic) => {
                    const mains = ic.uses.filter((u) => !u.alternate_of && u.model);
                    const alts = ic.uses.filter((u) => u.alternate_of && u.model);
                    return (
                      <TableRow key={ic.id} className="align-top">
                        <TableCell><span className="font-mono font-semibold">{ic.ic_number}</span>
                          <span className="block text-xs text-muted-foreground">{ic.manufacturer ?? "maker not set"}</span>
                          {ic.description && <span className="block max-w-xs whitespace-pre-wrap text-xs text-muted-foreground">{ic.description}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap">{ic.category}</TableCell>
                        <TableCell className="text-sm">
                          <span className="font-medium">{mains.length} product{mains.length === 1 ? "" : "s"}</span>
                          {mains.length > 0 && <span className="block font-mono text-xs">{mains.map((u) => u.model!.part_code).sort().join(", ")}</span>}
                          {alts.length > 0 && <span className="block text-xs text-muted-foreground">alternate in {alts.map((u) => u.model!.part_code).sort().join(", ")}</span>}
                        </TableCell>
                        <TableCell>{ic.datasheet_path
                          ? <Button variant="link" className="h-auto p-0" onClick={() => openDatasheet(ic.datasheet_path!)}><FileText className="mr-1 h-4 w-4" />Open</Button>
                          : <span className="text-xs text-muted-foreground">none</span>}</TableCell>
                        {canEdit && <TableCell><Button size="icon" variant="ghost" aria-label={`Edit ${ic.ic_number}`} onClick={() => setEditing(ic)}><Pencil className="h-4 w-4" /></Button></TableCell>}
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">ICs are put on a product in R&amp;D (product → Versions &amp; brands) or on the <Link className="underline" to="/models">Models</Link> page.</p>
        </CardContent>
      </Card>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editing === "new" ? "New IC" : `Edit ${editing.ic_number}`}</DialogTitle>
              <DialogDescription>Changes apply to every product that uses this IC.</DialogDescription>
            </DialogHeader>
            <IcForm initial={editing === "new" ? undefined : editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
          </DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
}
