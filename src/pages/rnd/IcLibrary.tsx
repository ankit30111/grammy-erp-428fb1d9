import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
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
import { SoftwareTools } from "@/components/PLM/SoftwareTools";
import { TabBar } from "@/components/shell/TabBar";
import { useChipsets } from "@/hooks/useChipsets";
import { type IcWithUse, openDatasheet, useIcCategories, useIcLibrary } from "@/hooks/useIcs";
import { usePermissions } from "@/hooks/usePermissions";
import { Loading } from "@/components/ui/meter";

const sel = "h-10 rounded-md border border-input bg-card px-2 text-sm";

/**
 * Every IC Grammy uses: number, manufacturer, category, datasheet, and the products (models) it is
 * in - main or alternate. The second tab holds the PC tools that load software into them, by chipset.
 * R&D adds and edits; everyone signed in can read and download.
 */
export default function IcLibrary() {
  const { data: ics = [], isLoading } = useIcLibrary();
  const { data: categories = [] } = useIcCategories();
  const { canEditMasters, canApprove } = usePermissions();
  const canEdit = canEditMasters || canApprove;
  const [tab, setTab] = useState("components"), { data: families } = useChipsets(), chipset = useMemo(() => new Map((families ?? []).map((c) => [c.id, c.name])), [families]);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [editing, setEditing] = useState<IcWithUse | "new" | null>(null);

  const { rows: shown, close } = useMemo(() => find(ics.filter((ic) => cat === "all" || ic.category === cat), q,
    (ic) => textOf(ic.ic_number, ic.manufacturer, ic.value_rating, chipset.get(ic.chipset_id ?? ""), ...ic.uses.map((u) => u.model?.part_code), ...ic.pcbs.map((u) => u.pcb?.part_code))), [ics, q, cat, chipset]);

  return (
    <DashboardLayout>
      <PageHeader title="Component library" breadcrumb={[{ label: "R&D", to: "/rnd" }, { label: "Component library" }]}
        meta={<span>{ics.length} component{ics.length === 1 ? "" : "s"}</span>}
        actions={canEdit && tab === "components" && <Button onClick={() => setEditing("new")}><Plus /> New component</Button>} />
      <TabBar tabs={[{ id: "components", label: "Components" }, { id: "tools", label: "Software tools" }]} value={tab} onChange={setTab} />
      <div className="pt-4">
      {tab === "tools" ? <SoftwareTools canEdit={canEdit} /> : <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="Part number, make, value, product or PCB" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className={sel} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
              <option value="all">All types</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <CloseNote show={close} q={q} />
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[44rem]">
              <TableHeader>
                <TableRow>
                  <TableHead>Part number</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Used in</TableHead>
                  <TableHead className="w-24">Datasheet</TableHead>
                  {canEdit && <TableHead className="w-12" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? <TableRow><TableCell colSpan={5} className="py-8"><Loading className="justify-center" /></TableCell></TableRow>
                  : !shown.length ? <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">{ics.length ? "Nothing matches." : "No components yet. Add them here, on a product in R&D, or on a PCB."}</TableCell></TableRow>
                  : shown.map((ic) => {
                    const mains = ic.uses.filter((u) => !u.alternate_of && u.model);
                    const alts = ic.uses.filter((u) => u.alternate_of && u.model);
                    return (
                      <TableRow key={ic.id} className="align-top">
                        <TableCell><span className="font-mono font-semibold">{ic.ic_number}</span>
                          <span className="block text-xs text-muted-foreground">{[ic.value_rating, ic.manufacturer ?? "make not set"].filter(Boolean).join(" · ")}</span>
                          {ic.description && <span className="block max-w-xs whitespace-pre-wrap text-xs text-muted-foreground">{ic.description}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap">{ic.category}{ic.chipset_id && <span className="block text-xs text-muted-foreground">{chipset.get(ic.chipset_id)}</span>}</TableCell>
                        <TableCell className="text-sm">
                          {mains.length > 0 && <span className="font-medium">{mains.length} product{mains.length === 1 ? "" : "s"}</span>}
                          {mains.length > 0 && <span className="block font-mono text-xs">{mains.map((u) => u.model!.part_code).sort().join(", ")}</span>}
                          {alts.length > 0 && <span className="block text-xs text-muted-foreground">alternate in {alts.map((u) => u.model!.part_code).sort().join(", ")}</span>}
                          {ic.pcbs.some((u) => u.pcb) && (
                            <span className="block text-xs">On PCB{ic.pcbs.filter((u) => u.pcb).length === 1 ? "" : "s"}: <span className="font-mono">{[...new Set(ic.pcbs.filter((u) => u.pcb).map((u) => u.pcb!.part_code + (u.alternate_of ? " (alt)" : "")))].sort().join(", ")}</span></span>
                          )}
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
          <p className="text-xs text-muted-foreground">ICs are listed on a product in R&amp;D (Versions &amp; brands) or the <Link className="underline" to="/models">Models</Link> page; all components of a bought PCB on that PCB's part page (E- and EE- codes).</p>
        </CardContent>
      </Card>}
      </div>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{editing === "new" ? "New component" : `Edit ${editing.ic_number}`}</DialogTitle>
              <DialogDescription>Changes apply to every product and PCB that uses it.</DialogDescription>
            </DialogHeader>
            <IcForm initial={editing === "new" ? undefined : editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
          </DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
}
