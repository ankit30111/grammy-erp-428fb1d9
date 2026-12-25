import { LabelsDialog } from "@/components/Parts/Labels";
import { PartStock } from "@/components/Parts/PartStock";
import type { LabelPart } from "@/lib/labels";
import { useHanded } from "@/lib/intake/hand";
import { BulkFiles } from "@/components/Parts/BulkFiles";
import { WorkFileButtons } from "@/components/Parts/WorkFiles";
import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Link } from "react-router-dom";
import { useEffect, useState, useRef } from "react";
import { PartUnitFields, unitColumns, unitProblem, unitValueFromPart, type UnitValue } from "@/components/Parts/PartUnitFields";
import { format } from "date-fns";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { StatusBadge } from "@/components/ui/custom/StatusBadge";
import { 
  Card, CardContent, CardHeader, CardTitle 
} from "@/components/ui/card";
import { 
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell 
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { 
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter 
} from "@/components/ui/dialog";
import { 
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, 
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, 
  AlertDialogTitle 
} from "@/components/ui/alert-dialog";
import { 
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList
} from "@/components/ui/command";
import { 
  Popover, PopoverContent, PopoverTrigger 
} from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { FileUp, Search, Plus, Layers, FileText, Package, Upload, Edit, Trash2, Download, Eye, ExternalLink, Loader2, Check, ChevronsUpDown, ArrowUp, ArrowDown, ArrowUpDown, RotateCcw, ArrowLeft, QrCode } from "lucide-react";
import { TabBar } from "@/components/shell/TabBar";
import { RecordNav } from "@/components/shell/RecordNav";
import { Loading } from "@/components/ui/meter";
import { TableEmpty, TableSkeleton } from "@/components/ui/table-state";
import { useAsked } from "@/hooks/useAsked";
import { useGrowingList } from "@/hooks/useGrowingList";
import { useSafeClose } from "@/hooks/useSafeClose";
import { showRow } from "@/lib/showRow";
import { BOMBuilder } from "@/components/BOM/BOMBuilder";
import { CreatePartDialog } from "@/components/Parts/CreatePartDialog";
import { usePartCodeExport } from "@/hooks/usePartCodeExport";
import { usePartCategories, PART_TIERS, tierLabel, type PartTier } from "@/hooks/usePartCategories";
import { useRawMaterials } from "@/hooks/useRawMaterials";
import { type PartSourceType } from "@/hooks/useParts";
import { useVendors } from "@/hooks/useVendors";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { PartBomView, PartUsedInTables, PartWhereUsed } from "@/components/BOM/PartBomView";
import { PartBranding, BrandIssuesBanner } from "@/components/Parts/PartBranding";
import { usePermissions } from "@/hooks/usePermissions";
import { ApprovalBadge } from "@/components/Approvals/ApprovalBadge";
import { cclRow, fitsMark, MarkBar, MarkFields, type MarkFilter, MarkLegend, PartCode, SourceFlag } from "@/components/Parts/PartMarks";
import { countryOf, marksOfPart, type PartSource } from "@/hooks/usePartMarks";
import { PartDocButtons, PartDocumentInputs, PartPhotoPanel, docFilesToInput, type DocFiles } from "@/components/Parts/PartDocuments";
import { PartCrsButton } from "@/components/Parts/ModelCrs";
import { NoticeBar } from "@/components/Wires/WireText";
import { WirePanel } from "@/components/Wires/WirePanel";
import { ModelSoftwarePanel } from "@/components/Parts/ModelSoftware";
import { ModelIcsCard } from "@/components/PLM/ModelIcs";
import { PcbComponentsCard } from "@/components/PLM/PcbComponents";
import { DownloadBomButton } from "@/components/BOM/DownloadBomButton";


// The categories are no longer a list in this file. They live in
// public.part_categories, where the database can actually enforce that a letter
// means one thing - a list here could only ever describe the intention while a
// second screen or an import quietly broke it.


const RawMaterialsManagement = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  // The same full-width tab bar as Sales and Production: one tab per kind of
  // part, and the bill of materials beside them. The tab IS the type filter, so
  // the separate "All Types" dropdown goes.
  const [activeTab, setActiveTab] = useState<string>("PURCHASE");
  const { exportTier, busy: exportBusy } = usePartCodeExport();
  const filterSourceType = activeTab;
  // Sourcing, price and vendors only mean something for bought parts.
  const isPurchaseTab = activeTab === "PURCHASE";
  const [sortConfig, setSortConfig] = useState<{ key: 'part_code' | 'category' | 'vendors' | null; direction: 'asc' | 'desc' }>({ key: null, direction: 'asc' });
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [selectedMaterial, setSelectedMaterial] = useState<any>(null);
  const [deleting, setDeleting] = useState<any>(null);
  const [viewMaterial, setViewMaterial] = useState<any>(null);
  const [selectedVendors, setSelectedVendors] = useState<string[]>([]);
  const [primaryVendor, setPrimaryVendor] = useState<string>("");
  const [isUploading, setIsUploading] = useState(false);
  const [vendorSearchOpen, setVendorSearchOpen] = useState(false);
  const [vendorSearchValue, setVendorSearchValue] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [newMaterial, setNewMaterial] = useState({
    name: "",
    part_code: "",
    category: "",
    source_type: "PURCHASED" as PartSourceType,
    unit_of_measure: "",
    specification: "",
    sourcing_type: null as PartSource,
    is_ccl: false,
    currency: "",
    unit_price: "",
    cbm_per_unit: "",
    used_in: "",
    remarks: "",
    made_in_house: false,
    purchase_uom: "",
    purchase_factor: "1"
  });

  // Use the existing hooks
  const { rawMaterials, isLoading, updateRawMaterial, deleteRawMaterial, reactivatePart } = useRawMaterials();
  const [labels, setLabels] = useState<LabelPart[]>([]);
  const [bulkFiles, setBulkFiles] = useState<{ files: File[]; as?: string } | null>(null);
  useHanded("part-files", (files, as) => setBulkFiles({ files, as }), !isLoading);
  const [showInactive, setShowInactive] = useState(false);
  const [onlyMark, setOnlyMark] = useState<MarkFilter>("");
  // Ticked parts can be marked together: CCL, India, China.
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const { vendors = [] } = useVendors();
  const { categories } = usePartCategories();
  // parts.category holds the PREFIX ('P'), not the name ('Plastic'). All 2,290
  // imported rows are keyed that way; the old Add form wrote the name, so the
  // first part created here would have been the only row the filter could not
  // find. The lookup goes one way now, from prefix to label.
  const categoryName = (prefix?: string | null) =>
    categories.find((c) => c.prefix === prefix)?.name ?? prefix ?? "";
  // The type shown is the category's tier, not the part's source_type.
  const partTier = (prefix?: string | null) =>
    categories.find((c) => c.prefix === prefix)?.tier ?? null;
  const { canEditMasters, canApprove } = usePermissions();
  // A purchase-letter part marked made in-house (the O-code battery packs) is a
  // sub-assembly everywhere on this page; its code keeps its letter.
  const tierOfPart = (p: any): PartTier =>
    p?.made_in_house ? "SUB_ASSEMBLED" : ((partTier(p?.category) ?? "PURCHASE") as PartTier);
  const editTier = tierOfPart({ category: newMaterial.category, made_in_house: newMaterial.made_in_house });
  const editIsPurchase = editTier === "PURCHASE";
  const editIsFinishedTier = editTier === "FINISHED";
  const editIsPurchaseLetter = partTier(newMaterial.category) === "PURCHASE";
  const viewTier = tierOfPart(viewMaterial);
  // A finished good's CRS is kept on its model (JA-006 for JA-006-PH); its software on the brand code itself.
  const viewModelId: string | null = viewMaterial
    ? ((viewMaterial as any).source_type === "MODEL" ? viewMaterial.id : (viewMaterial as any).model_id ?? null) : null;
  const [editDocs, setEditDocs] = useState<DocFiles>({});
  const [bomParentId, setBomParentId] = useState<string | undefined>();
  const [editUnits, setEditUnits] = useState<UnitValue>(unitValueFromPart(null));
  // Edit Bill of Materials from a part: the BOM tab opens on that part.
  // The bill of materials is only ever opened from its own part, never from a
  // free-standing tab where any BOM could be picked and edited by accident.
  const openBomFor = (partId: string) => {
    setIsEditDialogOpen(false);
    setIsViewDialogOpen(false);
    setBomParentId(partId);
  };
  const tierLabelFor = (prefix?: string | null) =>
    PART_TIERS.find((t) => t.value === partTier(prefix))?.label ?? "Purchase Part";

  // Filter materials based on search and category
  const inList = rawMaterials.filter(material => {
    const matchesCategory = filterCategory === "all" || material.category === filterCategory;
    // Rows written before the type was on this screen have no source_type of their
    // own and are purchased by default, so they must answer to that filter too -
    // otherwise "Purchased" would hide the 2,000-odd parts it is naming.
    const matchesType = filterSourceType === "all" || tierOfPart(material) === filterSourceType;
    // Deactivated parts are out of the way unless asked for.
    const matchesActive = showInactive ? !material.is_active : material.is_active !== false;
    return matchesCategory && matchesType && matchesActive;
  });
  const boughtHere = (m: any) => m.source_type === "PURCHASED";
  const counted = (f: MarkFilter) => inList.reduce((n, m: any) => n + Number(fitsMark(f, marksOfPart(m), boughtHere(m))), 0);
  const markCounts = { ccl: counted("ccl"), LOCAL: counted("LOCAL"), IMPORTED: counted("IMPORTED"), none: counted("none") };
  const { rows: filteredMaterials, close } = find(inList.filter((m: any) => fitsMark(onlyMark, marksOfPart(m), boughtHere(m))), searchQuery, (m) => `${m.part_code} ${m.name}`);

  const getVendorSortValue = (material: any) => {
    const rels = material.part_vendors || [];
    const primary = rels.find((rv: any) => rv.is_primary);
    const name = primary?.vendors?.name || rels[0]?.vendors?.name || "";
    return name.toLowerCase();
  };

  const sortedMaterials = [...filteredMaterials];
  if (sortConfig.key) {
    sortedMaterials.sort((a, b) => {
      let av = "";
      let bv = "";
      if (sortConfig.key === 'part_code') {
        av = (a.part_code || "").toLowerCase();
        bv = (b.part_code || "").toLowerCase();
      } else if (sortConfig.key === 'category') {
        av = (a.category || "").toLowerCase();
        bv = (b.category || "").toLowerCase();
      } else if (sortConfig.key === 'vendors') {
        av = getVendorSortValue(a);
        bv = getVendorSortValue(b);
      }
      const cmp = av.localeCompare(bv);
      return sortConfig.direction === 'asc' ? cmp : -cmp;
    });
  }

  const list = useGrowingList(sortedMaterials.length, `${activeTab}|${searchQuery}|${filterCategory}|${onlyMark}|${showInactive}|${sortConfig.key}${sortConfig.direction}`);
  const partIds = sortedMaterials.map((m) => m.id);
  const editIds = sortedMaterials.filter((m: any) => !m.branded_from).map((m) => m.id);
  // A brand version is marked on its base part, so only base parts carry a tick.
  const canTick = canEditMasters && activeTab !== "FINISHED" && !showInactive, allTicked = editIds.length > 0 && editIds.every((id) => ticked.has(id));
  const tick = (ids: string[], on: boolean) => setTicked((now) => { const next = new Set(now); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; });
  useEffect(() => { setTicked(new Set()); setOnlyMark(""); }, [activeTab]);
  const byId = (id: string) => rawMaterials.find((m) => m.id === id);
  /** Back in the list: the part that was open last comes into view. */
  const backToList = (id?: string) => { if (!id) return; list.reach(partIds.indexOf(id)); window.setTimeout(() => showRow(id), 30); };

  const handleSort = (key: 'part_code' | 'category' | 'vendors') => {
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, direction: 'asc' };
      if (prev.direction === 'asc') return { key, direction: 'desc' };
      return { key: null, direction: 'asc' };
    });
  };

  const SortIcon = ({ column }: { column: 'part_code' | 'category' | 'vendors' }) => {
    if (sortConfig.key !== column) return <ArrowUpDown className="ml-1 h-3.5 w-3.5 opacity-50" />;
    return sortConfig.direction === 'asc'
      ? <ArrowUp className="ml-1 h-3.5 w-3.5" />
      : <ArrowDown className="ml-1 h-3.5 w-3.5" />;
  };

  const handleEditMaterial = (material: any) => {
    setSelectedMaterial(material);
    setNewMaterial({
      name: material.name,
      part_code: material.part_code || "",
      category: material.category,
      source_type: (material.source_type || "PURCHASED") as PartSourceType,
      // The column is uom. Reading unit_of_measure (which does not exist) showed
      // a blank unit and saved every edited part back as PCS.
      unit_of_measure: material.uom || "PCS",
      specification: material.specification || "",
      sourcing_type: (material.sourcing_type ?? null) as PartSource,
      is_ccl: Boolean(material.is_ccl),
      currency: material.currency || "",
      unit_price: material.unit_price?.toString() || "",
      cbm_per_unit: material.cbm_per_unit?.toString() || "",
      used_in: material.used_in_reference || "",
      remarks: material.remarks || "",
      made_in_house: Boolean(material.made_in_house),
      purchase_uom: material.purchase_uom || "",
      purchase_factor: String(material.purchase_factor ?? 1)
    });
    setEditUnits(unitValueFromPart(material));
    setSelectedVendors(material.part_vendors?.map((rv: any) => rv.vendors.id) || []);
    setPrimaryVendor(material.part_vendors?.find((rv: any) => rv.is_primary)?.vendors.id || "");
    setEditDocs({});
    setBefore("");
    setIsEditDialogOpen(true);
  };
  // The form as it opened, noted on the first drawing after it: anything different is not saved yet.
  const formNow = JSON.stringify([newMaterial, editUnits, selectedVendors, primaryVendor]);
  const [before, setBefore] = useState("");
  useEffect(() => { if (isEditDialogOpen && !before) setBefore(formNow); }, [isEditDialogOpen, before, formNow]);
  const unsaved = isEditDialogOpen && ((!!before && before !== formNow) || Object.values(editDocs).some(Boolean));
  const closeEdit = useSafeClose(unsaved, () => { setIsEditDialogOpen(false); backToList(selectedMaterial?.id); });
  const nextToEdit = selectedMaterial ? editIds[editIds.indexOf(selectedMaterial.id) + 1] : undefined;
  const goEdit = (id: string) => { const part = byId(id); if (part) handleEditMaterial(part); };

  const handleUpdateMaterial = async (andNext = false) => {
    if (!selectedMaterial) return;
    const unitErr = unitProblem(editUnits);
    if (unitErr) { toast.error(unitErr); return; }

    setIsUploading(true);
    try {
      await updateRawMaterial.mutateAsync({
        id: selectedMaterial.id,
        name: newMaterial.name,
        part_code: newMaterial.part_code,
        category: newMaterial.category,
        ...unitColumns(editUnits),
        used_in_reference: newMaterial.used_in,
        remarks: newMaterial.remarks,
        ...(editIsFinishedTier ? {} : { is_ccl: newMaterial.is_ccl }),
        ...(canApprove && editIsPurchaseLetter ? { made_in_house: newMaterial.made_in_house } : {}),
        specification: newMaterial.specification,
        ...(editIsPurchase
          ? {
              sourcing_type: newMaterial.sourcing_type,
              currency: newMaterial.sourcing_type === 'LOCAL' ? undefined : newMaterial.currency,
              unit_price: newMaterial.unit_price ? parseFloat(newMaterial.unit_price) : undefined,
              cbm_per_unit: newMaterial.cbm_per_unit ? parseFloat(newMaterial.cbm_per_unit) : undefined,
              vendorIds: selectedVendors,
              primaryVendorId: primaryVendor,
            }
          : {}),
        ...docFilesToInput(editTier, editDocs),
      });

      if (andNext && nextToEdit) { goEdit(nextToEdit); return; }
      setIsEditDialogOpen(false);
      setSelectedMaterial(null);
      backToList(selectedMaterial.id);
    } catch (error) {
      console.error("Update material error:", error);
    } finally {
      setIsUploading(false);
    }
  };

  /** The open part as it is now: marks set in its window show at once. */
  const nowOf = (m: any) => (m ? rawMaterials.find((x: any) => x.id === m.id) ?? m : m);
  const handleViewMaterial = (material: any) => {
    setViewTrail([]);
    setViewMaterial(material);
    setIsViewDialogOpen(true);
  };
  // A BOM line opens that part in the same window; Back returns to the part it came from.
  const [viewTrail, setViewTrail] = useState<any[]>([]);
  // Opening a BOM line (or going back) shows the new part from its top, not where the last one was scrolled to.
  const viewScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { viewScrollRef.current?.scrollTo({ top: 0 }); }, [viewMaterial?.id]);
  const editScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { editScrollRef.current?.scrollTo({ top: 0 }); }, [selectedMaterial?.id]);
  const openBomPart = (partId: string) => {
    const part = rawMaterials.find((m: any) => m.id === partId);
    if (!part) { toast.error("That part is not in the parts list (it may be inactive)."); return; }
    setViewTrail((t) => [...t, viewMaterial]);
    setViewMaterial(part);
  };
  const viewBack = () => {
    setViewTrail((t) => { const prev = t[t.length - 1]; if (prev) setViewMaterial(prev); return t.slice(0, -1); });
  };

  // From the search box: open this part, on the tab of its kind.
  useAsked("open", (id) => {
    const part = byId(id);
    if (!part) { toast.error("That part is not in the parts list."); return; }
    setBomParentId(undefined);
    setActiveTab(tierOfPart(part));
    if (part.is_active === false) setShowInactive(true);
    handleViewMaterial(part);
  }, !isLoading && categories.length > 0);
  useAsked("new", () => setIsAddDialogOpen(true), canEditMasters);
  useAsked("bom", (id) => setBomParentId(id));

  const handleVendorChange = (vendorId: string, checked: boolean) => {
    if (checked) {
      setSelectedVendors([...selectedVendors, vendorId]);
      if (selectedVendors.length === 0) {
        setPrimaryVendor(vendorId);
      }
    } else {
      setSelectedVendors(selectedVendors.filter(id => id !== vendorId));
      if (primaryVendor === vendorId) {
        setPrimaryVendor(selectedVendors.filter(id => id !== vendorId)[0] || "");
      }
    }
  };

  const downloadDocument = async (fileName: string, originalName: string) => {
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.storage
        .from("raw-material-documents")
        .download(fileName);

      if (error) throw error;

      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = originalName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Error downloading file:", error);
      toast.error("Failed to download file");
    }
  };

  const openDocument = async (fileName: string) => {
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase.storage
        .from("raw-material-documents")
        .createSignedUrl(fileName, 60 * 60); // 1 hour expiry

      if (error) throw error;

      if (data?.signedUrl) {
        window.open(data.signedUrl, '_blank');
      } else {
        toast.error("Failed to open document");
      }
    } catch (error) {
      console.error("Error opening document:", error);
      toast.error("Failed to open document");
    }
  };

  return (
    <DashboardLayout>
      <PageHeader title="Parts" actions={!bomParentId && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={!!exportBusy} onClick={() => exportTier(activeTab as PartTier)}
                  title="Download this list in the offline Part Code Master format">
            {exportBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exportBusy ? "Building Excel…" : "Export to Excel"}
          </Button>
          <Button variant="outline" title="Of the ticked parts, or of the list as it is filtered" onClick={() => setLabels((ticked.size ? [...ticked] : partIds.slice(0, 1000)).map(byId).filter((m: any) => m && m.source_type !== "MODEL") as any[])}><QrCode className="h-4 w-4" /> Print labels</Button>
          {canEditMasters && <Button variant="outline" onClick={() => setBulkFiles({ files: [] })}><FileUp className="h-4 w-4" /> Upload files</Button>}
          {canEditMasters && <Button onClick={() => setIsAddDialogOpen(true)}><Plus className="h-4 w-4" /> New part code</Button>}
        </div>
      )} />
      {/* One directory for everything that has a part code - purchased material,
          sub-assemblies and finished goods - with the bill of materials beside it,
          because a finished good is only finished once it has one. */}
      <TabBar
        tabs={[
          { id: "PURCHASE", label: "Purchase Part" },
          { id: "SUB_ASSEMBLED", label: "Sub-assembly" },
          { id: "FINISHED", label: "Finished Good" },
        ]}
        value={activeTab}
        onChange={(t) => { setBomParentId(undefined); setActiveTab(t); }}
      />
      {bomParentId && (
        <div className="pt-4">
          <BOMBuilder partId={bomParentId} onClose={() => setBomParentId(undefined)} />
        </div>
      )}
      {!bomParentId && (
      <>
      {/* It asks what kind of part it is first and then shows only that kind's fields; the code comes from the registry. */}
      <CreatePartDialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}
        onCreated={(part: any) => {
          // A new sub-assembly goes straight on to what it is built from.
          if (part?.id && ["ASSEMBLED_STOCKED", "ASSEMBLED_INLINE"].includes(part.source_type)) {
            setIsAddDialogOpen(false);
            openBomFor(part.id);
          }
        }} />
      <div className="space-y-4 pt-4">
        <BrandIssuesBanner />
        {/* Search and Filter */}
        <Card>
          <CardContent className="p-4">
            <div className="flex flex-col gap-3 md:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by part code or name..."
                  className="pl-8"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category.prefix} value={category.prefix}>
                      {category.name} ({category.prefix})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant={showInactive ? "default" : "outline"} onClick={() => setShowInactive((v) => !v)}>
                {showInactive ? "Show active parts" : "Show deactivated"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Materials Table */}
        <Card>
          <CardHeader className="flex-row items-baseline justify-between space-y-0">
            <CardTitle>{showInactive ? "Deactivated parts" : "Parts"}</CardTitle>
            {!isLoading && <span className="text-sm text-muted-foreground">{sortedMaterials.length.toLocaleString("en-IN")} {searchQuery || filterCategory !== "all" || onlyMark ? "found" : "in this list"}</span>}
          </CardHeader>
          <CardContent>
            {activeTab !== "FINISHED" && !isLoading && <MarkLegend counts={markCounts} value={onlyMark} onChange={setOnlyMark} className="pb-3" />}
            <CloseNote show={close} q={searchQuery} className="pb-3" />
            <Table>
              <TableHeader>
                <TableRow>
                  {canTick && <TableHead className="w-10 pr-0"><Checkbox aria-label="Tick all in this list" checked={allTicked} onCheckedChange={(c) => tick(editIds, !!c)} /></TableHead>}
                  <TableHead className="w-12 hidden 2xl:table-cell">S.No.</TableHead>
                  <TableHead>
                    <button
                      type="button"
                      onClick={() => handleSort('part_code')}
                      className="inline-flex items-center hover:text-foreground"
                    >
                      Part Code
                      <SortIcon column="part_code" />
                    </button>
                  </TableHead>
                  <TableHead>Part Name</TableHead>
                  <TableHead className="hidden lg:table-cell">
                    <button
                      type="button"
                      onClick={() => handleSort('category')}
                      className="inline-flex items-center hover:text-foreground"
                    >
                      Category
                      <SortIcon column="category" />
                    </button>
                  </TableHead>
                  {isPurchaseTab && <TableHead className="hidden xl:table-cell">Price</TableHead>}
                  {isPurchaseTab && <TableHead className="hidden xl:table-cell">
                    <button
                      type="button"
                      onClick={() => handleSort('vendors')}
                      className="inline-flex items-center hover:text-foreground"
                    >
                      Vendors
                      <SortIcon column="vendors" />
                    </button>
                  </TableHead>}
                  <TableHead className="text-right w-px whitespace-nowrap">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableSkeleton columns={(isPurchaseTab ? 7 : 5) + Number(canTick)} rows={8} />
                ) : filteredMaterials.length === 0 ? (
                  <TableEmpty columns={10} message="No part matches" hint="Try another word or category, or look on the other tabs." />
                ) : (
                  sortedMaterials.slice(0, list.shown).map((material, index) => (
                    <TableRow key={material.id} data-row={material.id} className={cn("cursor-pointer", cclRow(!!(material as any).is_ccl))} onClick={() => handleViewMaterial(material)}>
                      {canTick && <TableCell className="w-10 pr-0" onClick={(e) => e.stopPropagation()}>
                        {!(material as any).branded_from && <Checkbox aria-label={`Tick ${material.part_code}`} checked={ticked.has(material.id)} onCheckedChange={(c) => tick([material.id], !!c)} />}
                      </TableCell>}
                      <TableCell className="text-muted-foreground text-sm hidden 2xl:table-cell">{index + 1}</TableCell>
                      <TableCell className="font-medium whitespace-nowrap"><PartCode code={material.part_code} marks={marksOfPart(material as any)} slot={isPurchaseTab} /></TableCell>
                      <TableCell>
                        {material.name}<ApprovalBadge status={(material as any).approval_status} reason={(material as any).rejection_reason} />
                        {(material as any).branded_from && (
                          <Badge variant="outline" className="ml-2 whitespace-nowrap">{(material as any).brand} version</Badge>
                        )}
                        {!(material as any).branded_from && (material as any).brand_relevant && (
                          <Badge variant="outline" className="ml-2 whitespace-nowrap">Per brand</Badge>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <div className="text-sm">{categoryName(material.category)}</div>
                        <Badge
                          variant={tierOfPart(material) === "PURCHASE" ? "outline" : "default"}
                          className="mt-1 w-fit text-xs whitespace-nowrap"
                        >
                          {tierLabel(tierOfPart(material))}
                        </Badge>
                      </TableCell>
                      {isPurchaseTab && <TableCell className="hidden xl:table-cell">
                        <div className="flex flex-col gap-1">
                        {(material as any).unit_price ? (
                          <div className="text-sm">
                            <span className="font-medium">
                              {(material as any).currency || 'INR'} {(material as any).unit_price}
                            </span>
                            {(material as any).cbm_per_unit && (
                              <div className="text-xs text-muted-foreground">
                                CBM: {(material as any).cbm_per_unit}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-sm">No price</span>
                        )}
                        </div>
                      </TableCell>}
                      {isPurchaseTab && <TableCell className="hidden xl:table-cell">
                        {(() => {
                          // One vendor shown (the primary), the rest counted, so the column stays narrow.
                          const vs: any[] = material.part_vendors ?? [];
                          if (!vs.length) return <span className="text-muted-foreground text-sm">None</span>;
                          const first = vs.find((v) => v.is_primary) ?? vs[0];
                          return (
                            <span className="text-sm whitespace-nowrap" title={vs.map((v) => `${v.vendors?.vendor_code} ${v.vendors?.name}`).join("\n")}>
                              <span className="font-mono">{first.vendors?.vendor_code}</span>
                              {vs.length > 1 && <span className="text-muted-foreground"> +{vs.length - 1}</span>}
                            </span>
                          );
                        })()}
                      </TableCell>}
                      <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="icon"
                            aria-label="View"
                            onClick={() => handleViewMaterial(material)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          {canEditMasters && !(material as any).branded_from && (
                          <Button
                            variant="outline"
                            size="icon"
                            aria-label="Edit"
                            onClick={() => handleEditMaterial(material)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          )}
                          {canApprove && material.is_active === false && (
                            <Button variant="outline" size="icon" aria-label="Reactivate" title="Reactivate"
                                    onClick={() => reactivatePart.mutate(material.id)}>
                              <RotateCcw className="h-4 w-4" />
                            </Button>
                          )}
                          {canApprove && !(material as any).branded_from && (
                          <Button variant="outline" size="icon" aria-label="Delete" onClick={() => setDeleting(material)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            {list.hasMore && <div ref={list.more} className="py-4"><Loading className="justify-center">Showing more…</Loading></div>}
            {canTick && ticked.size > 0 && (
              <MarkBar parts={[...ticked].map(byId).filter((m: any) => !!m).map((m: any) => ({ id: m.id, marks: marksOfPart(m), bought: boughtHere(m) }))}
                onDone={() => setTicked(new Set())} onClear={() => setTicked(new Set())} />
            )}
          </CardContent>
        </Card>

        <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {deleting?.part_code}?</AlertDialogTitle>
              <AlertDialogDescription>
                {deleting?.name}. If nothing uses it yet, it is removed with its own BOM and its code can be used
                again. If stock, orders or other records use it, it is deactivated instead. A part inside another
                part's BOM has to be taken out of that BOM first.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => deleteRawMaterial.mutate(deleting.id)} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* View Material Dialog */}
        <Dialog open={isViewDialogOpen} onOpenChange={(o) => { setIsViewDialogOpen(o); if (!o) { setViewTrail([]); backToList(viewTrail[0]?.id ?? viewMaterial?.id); } }}>
          {/* Inside a BOM the arrows would leave it, so there Back is the way out. */}
          <DialogContent ref={viewScrollRef} className="max-w-5xl max-h-[92vh] overflow-y-auto"
            nav={!viewTrail.length && viewMaterial && <RecordNav ids={partIds} current={viewMaterial.id} noun="part" onGo={(id) => setViewMaterial(byId(id))} />}>
            <DialogHeader>
              {viewTrail.length > 0 && (
                <Button variant="ghost" size="sm" className="-ml-2 w-fit text-muted-foreground" onClick={viewBack}>
                  <ArrowLeft className="mr-1 h-4 w-4" /> Back to {viewTrail[viewTrail.length - 1]?.part_code}
                </Button>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <DialogTitle className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <PartCode code={viewMaterial?.part_code} marks={marksOfPart(nowOf(viewMaterial))} className="gap-2 text-[22px] font-semibold" />
                  <span className="break-words text-lg font-medium">{viewMaterial?.name}</span>
                </DialogTitle>
                {viewMaterial && <Button size="sm" variant="outline" className="ml-auto" onClick={() => setLabels([viewMaterial as any])}><QrCode className="h-4 w-4" /> Label</Button>}
                {canEditMasters && viewMaterial && !(viewMaterial as any).branded_from && (
                  <Button size="sm" className={viewTrail.length ? "mr-9" : undefined} onClick={() => { setIsViewDialogOpen(false); setViewTrail([]); handleEditMaterial(viewMaterial); }}><Edit className="h-4 w-4" /> Edit</Button>
                )}
              </div>
            </DialogHeader>
            {viewMaterial && (
              <div className="grid grid-cols-1 gap-6 py-4">
                {(viewMaterial as any).approval_status === "PENDING" && (
                  <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    Waiting for Management approval. It cannot go on a PO, a plan or a production order until then.
                  </p>
                )}
                {(viewMaterial as any).approval_status === "REJECTED" && (
                  <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    Rejected: {(viewMaterial as any).rejection_reason}. Edit and save it to send it again.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,4fr)_minmax(0,5fr)] md:items-start">
                  {/* Left: what the part is, where it comes from, its branding */}
                  <div className="grid min-w-0 grid-cols-1 gap-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <Label className="text-sm font-medium text-muted-foreground">Category</Label>
                        <p>{categoryName(viewMaterial.category)}</p>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-sm font-medium text-muted-foreground">Unit</Label>
                        <p>{(viewMaterial as any).uom || "N/A"}</p>
                      </div>
                      {viewTier === "PURCHASE" && viewMaterial.unit_price != null && (
                        <div className="space-y-1">
                          <Label className="text-sm font-medium text-muted-foreground">Unit Price</Label>
                          <p className="font-medium">{viewMaterial.currency ?? ""} {viewMaterial.unit_price}</p>
                        </div>
                      )}
                      {viewTier === "PURCHASE" && viewMaterial.last_price_update && (
                        <div className="space-y-1">
                          <Label className="text-sm font-medium text-muted-foreground">Last Price Update</Label>
                          <p>{format(new Date(viewMaterial.last_price_update), 'PPP')}</p>
                        </div>
                      )}
                      {viewTier === "PURCHASE" && viewMaterial.sourcing_type === 'IMPORTED' && viewMaterial.cbm_per_unit && (
                        <div className="space-y-1">
                          <Label className="text-sm font-medium text-muted-foreground">CBM per Unit</Label>
                          <p>{viewMaterial.cbm_per_unit} m³</p>
                        </div>
                      )}
                    </div>
                    {viewMaterial.specification && (
                      <div className="space-y-1">
                        <Label className="text-sm font-medium text-muted-foreground">Specification</Label>
                        <p className="text-sm bg-muted p-3 rounded break-words">{viewMaterial.specification}</p>
                      </div>
                    )}
                    {(viewMaterial as any).remarks && (
                      <div className="space-y-1">
                        <Label className="text-sm font-medium text-muted-foreground">Remarks</Label>
                        <p className="break-words">{(viewMaterial as any).remarks}</p>
                      </div>
                    )}
                    {viewMaterial.model_id && (
                      <div className="text-sm">
                        <span className="text-muted-foreground">Model </span>
                        <Link className="font-mono underline-offset-2 hover:underline"
                              to={`/models/${encodeURIComponent(String(viewMaterial.part_code).replace(/-[A-Z]{2}$/, ""))}`}>
                          {String(viewMaterial.part_code).replace(/-[A-Z]{2}$/, "")}
                        </Link>
                        <span className="text-muted-foreground"> · built on v{viewMaterial.model_version ?? "?"}</span>
                      </div>
                    )}
                    <div className="rounded-lg border">
                        {viewTier === "PURCHASE" ? (
                          <div className="space-y-3 p-4">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <h4 className="flex items-center gap-2 text-base font-semibold">
                                <SourceFlag source={marksOfPart(nowOf(viewMaterial)).source} />
                                {countryOf(marksOfPart(nowOf(viewMaterial)).source) || "India or China not set"}
                              </h4>
                              <span className="text-xs text-muted-foreground">Comes from</span>
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-sm font-medium text-muted-foreground">Vendors</Label>
                              {!viewMaterial.part_vendors?.length && <p className="text-sm text-muted-foreground">No vendor assigned</p>}
                              <ul className="space-y-2">
                                {[...(viewMaterial.part_vendors ?? [])].sort((a: any, b: any) => Number(b.is_primary) - Number(a.is_primary)).map((rv: any) => (
                                  <li key={rv.id} className="rounded-md border px-3 py-2 text-sm">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-medium">{rv.vendors?.name}</span>
                                      <span className="font-mono text-xs text-muted-foreground">{rv.vendors?.vendor_code}</span>
                                      {rv.is_primary && <Badge>Primary</Badge>}
                                    </div>
                                    {(rv.vendors?.contact_person_name || rv.vendors?.contact_number || rv.vendors?.email || rv.vendors?.location) && (
                                      <div className="mt-0.5 break-words text-xs text-muted-foreground">
                                        {[rv.vendors?.contact_person_name, rv.vendors?.contact_number, rv.vendors?.email, rv.vendors?.location].filter(Boolean).join(" · ")}
                                      </div>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        ) : (
                          <div className="p-4">
                            <h4 className="text-base font-semibold">Made at Grammy</h4>
                          </div>
                        )}
                    </div>
                    {(viewMaterial as any).source_type !== "MODEL" && <PartStock key={viewMaterial.id} part={viewMaterial as any} />}
                    <PartBranding part={viewMaterial} allParts={rawMaterials} />
                  </div>

                  {/* Right: the photo and the documents */}
                  <div className="grid min-w-0 grid-cols-1 gap-4">
                    <PartPhotoPanel path={(viewMaterial as any).image_url} code={viewMaterial.part_code} name={viewMaterial.name} />
                    {viewTier === "FINISHED" ? (
                      // Software and documents with R&D's CRS belong to the model.
                      <div className="min-w-0 divide-y rounded-lg border [&>*]:p-4">
                        <ModelSoftwarePanel partId={viewMaterial.id} isModel={(viewMaterial as any).source_type === "MODEL"} canEdit={canEditMasters || canApprove} />
                        <div className="space-y-1.5">
                          <Label className="text-sm font-medium text-muted-foreground">Documents</Label>
                          <PartDocButtons tier={viewTier} part={viewMaterial} extra={<><WorkFileButtons part={{ id: viewMaterial.id, part_code: viewMaterial.part_code, model_id: (viewMaterial as any).model_id }} canEdit={canEditMasters} /><PartCrsButton modelId={viewModelId} /></>} />
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border divide-y">
                        <div className="space-y-1.5 p-4">
                          <Label className="text-sm font-medium text-muted-foreground">Documents</Label>
                          <PartDocButtons tier={viewTier} part={viewMaterial} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>


                <NoticeBar parts={[viewMaterial.id]} />
                <WirePanel key={`wire-${viewMaterial.id}`} part={viewMaterial as any} />

                {(viewMaterial.category === "E" || viewMaterial.category === "EE") && (
                  <div className="rounded-lg border p-4"><PcbComponentsCard partId={viewMaterial.id} canEdit={canEditMasters || canApprove} /></div>
                )}

                {viewTier === "FINISHED" && viewModelId && (
                  <div className="rounded-lg border p-4"><ModelIcsCard modelId={viewModelId} canEdit={canEditMasters || canApprove} compact /></div>
                )}

                {viewTier !== "PURCHASE" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label className="text-sm font-medium text-muted-foreground">Bill of Materials</Label>
                      <div className="flex flex-wrap gap-2">
                        <DownloadBomButton part={viewMaterial as any} />
                        {canEditMasters && !viewMaterial.branded_from && (
                          <Button variant="outline" size="sm" onClick={() => openBomFor(viewMaterial.id)}>
                            <Edit /> Edit Bill of Materials
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">Click a line to open that part: its specification, IQC checklist, vendors and other documents.</p>
                    <PartBomView key={viewMaterial.id} partId={viewMaterial.id} onOpenPart={openBomPart} canMark={canEditMasters} />
                  </div>
                )}

                {/* Used In comes from the BOMs. A finished good goes into nothing. */}
                {viewTier !== "FINISHED" && (
                  <PartUsedInTables partId={viewMaterial.id} note={(viewMaterial as any).used_in_reference} />
                )}

              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Edit Dialog */}
        <Dialog open={isEditDialogOpen} onOpenChange={(o) => (o ? setIsEditDialogOpen(true) : closeEdit())}>
          <DialogContent ref={editScrollRef} className="max-w-2xl max-h-[90vh] overflow-y-auto" nav={selectedMaterial && <RecordNav ids={editIds} current={selectedMaterial.id} noun="part" unsaved={unsaved} onGo={goEdit} />}>
            <DialogHeader>
              <DialogTitle className="leading-snug">Edit {selectedMaterial?.part_code}</DialogTitle>
              <DialogDescription>{tierLabel(editTier)}</DialogDescription>
            </DialogHeader>
            {/* One column, top to bottom: a field never squeezes into half a row. */}
            <div key={selectedMaterial?.id} className="flex flex-col gap-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="edit-name">Part Name</Label>
                <Input 
                  id="edit-name" 
                  value={newMaterial.name} 
                  onChange={(e) => setNewMaterial({...newMaterial, name: e.target.value})}
                  placeholder="Enter part name"
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="edit-material-code">Part Code</Label>
                <Input 
                  id="edit-material-code" 
                  value={newMaterial.part_code} 
                  onChange={(e) => setNewMaterial({...newMaterial, part_code: e.target.value.toUpperCase()})}
                  placeholder="Enter material code (e.g., B-001, C-002)"
                />
              </div>
              
              {/* The part type is not editable here any more. It is derived from
                  the category by the database, so a select beside the category
                  would be a second writer for one fact - and the two could be set
                  to disagree. Change the category and the type follows. */}
              <div className="space-y-2">
                <Label>Part Type</Label>
                <div className="flex h-10 items-center rounded-md border bg-muted/40 px-3 text-sm">
                  {tierLabel(editTier)}
                </div>
                {/* The exception for purchase-letter codes that are built here -
                    the O-code battery packs. Management and Admin only. */}
                {partTier(newMaterial.category) === "PURCHASE" && canApprove && (
                  <label className="flex items-start gap-2 pt-1 text-sm">
                    <Checkbox
                      checked={newMaterial.made_in_house}
                      onCheckedChange={(v) => setNewMaterial({ ...newMaterial, made_in_house: Boolean(v) })}
                    />
                    <span>
                      Made in-house: keep this code, but treat it as a sub-assembly (BOM, CIR, PQC).
                    </span>
                  </label>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-category">Part Category</Label>
                <Select 
                  value={newMaterial.category} 
                  onValueChange={(value) => setNewMaterial({...newMaterial, category: value})}
                >
                  <SelectTrigger id="edit-category">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((category) => (
                      <SelectItem key={category.prefix} value={category.prefix}>
                        {category.name} ({category.prefix}-xxx)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <PartUnitFields idPrefix="edit-unit" value={editUnits} onChange={setEditUnits} />

              {!editIsFinishedTier && (
                <MarkFields bought={editIsPurchase} ccl={newMaterial.is_ccl} onCcl={(is_ccl) => setNewMaterial({ ...newMaterial, is_ccl })}
                  source={newMaterial.sourcing_type} onSource={(sourcing_type) => setNewMaterial({ ...newMaterial, sourcing_type,
                    // A part from India is in rupees and takes no container space.
                    ...(sourcing_type === "LOCAL" ? { currency: "", cbm_per_unit: "" } : {}) })} />
              )}

              {editIsPurchase && (
              <>
              {/* Edit Currency - not for parts from India */}
              {newMaterial.sourcing_type !== 'LOCAL' && (
                <div className="space-y-2">
                  <Label htmlFor="edit-currency">Currency</Label>
                  <Select 
                    value={newMaterial.currency} 
                    onValueChange={(value) => setNewMaterial({...newMaterial, currency: value})}
                  >
                    <SelectTrigger id="edit-currency">
                      <SelectValue placeholder="Select currency" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="USD">USD ($)</SelectItem>
                      <SelectItem value="RMB">RMB (¥)</SelectItem>
                      <SelectItem value="INR">INR (₹)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Edit Unit Price */}
              <div className="space-y-2">
                <Label htmlFor="edit-unit_price">
                  Unit Price {newMaterial.sourcing_type !== 'LOCAL' && newMaterial.currency && `(${newMaterial.currency})`}
                </Label>
                <Input 
                  id="edit-unit_price" 
                  type="number"
                  step="0.01"
                  value={newMaterial.unit_price} 
                  onChange={(e) => setNewMaterial({...newMaterial, unit_price: e.target.value})}
                  placeholder="Enter unit price"
                />
              </div>

              {/* Edit CBM per unit - Only for imported materials */}
              {newMaterial.sourcing_type === 'IMPORTED' && (
                <div className="space-y-2">
                  <Label htmlFor="edit-cbm_per_unit">CBM per Unit</Label>
                  <Input 
                    id="edit-cbm_per_unit" 
                    type="number"
                    step="0.0001"
                    value={newMaterial.cbm_per_unit} 
                    onChange={(e) => setNewMaterial({...newMaterial, cbm_per_unit: e.target.value})}
                    placeholder="Cubic meters per unit"
                  />
                  <p className="text-sm text-muted-foreground">
                    Used for container space calculation and cost allocation
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <Label>Vendors</Label>
                <Popover open={vendorSearchOpen} onOpenChange={setVendorSearchOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={vendorSearchOpen}
                      className="w-full justify-between"
                    >
                      {selectedVendors.length > 0
                        ? `${selectedVendors.length} vendor(s) selected`
                        : "Search and select vendors..."}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-full p-0">
                    <Command>
                      <CommandInput 
                        placeholder="Search vendors..." 
                        value={vendorSearchValue}
                        onValueChange={setVendorSearchValue}
                      />
                      <CommandList>
                        <CommandEmpty>No vendors found.</CommandEmpty>
                        <CommandGroup>
                          {find(vendors, vendorSearchValue, (v) => `${v.vendor_code} ${v.name}`).rows
                            .map((vendor) => (
                            <CommandItem
                              key={vendor.id}
                              onSelect={() => {
                                const isSelected = selectedVendors.includes(vendor.id);
                                handleVendorChange(vendor.id, !isSelected);
                              }}
                            >
                              <Check
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  selectedVendors.includes(vendor.id) ? "opacity-100" : "opacity-0"
                                )}
                              />
                              <div className="flex flex-col">
                                <span>{vendor.vendor_code} - {vendor.name}</span>
                              </div>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>

                {selectedVendors.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {selectedVendors.map(vendorId => {
                      const vendor = vendors.find(v => v.id === vendorId);
                      if (!vendor) return null;
                      return (
                        <Badge 
                          key={vendorId} 
                          variant={vendorId === primaryVendor ? "default" : "secondary"}
                          className="text-xs"
                        >
                          {vendor.vendor_code}
                          {vendorId === primaryVendor && " (Primary)"}
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedVendors.length > 1 && (
                <div className="space-y-2">
                  <Label htmlFor="edit-primary-vendor">Primary Vendor</Label>
                  <Select value={primaryVendor} onValueChange={setPrimaryVendor}>
                    <SelectTrigger id="edit-primary-vendor">
                      <SelectValue placeholder="Select primary vendor" />
                    </SelectTrigger>
                    <SelectContent>
                      {vendors.filter(v => selectedVendors.includes(v.id)).map((vendor) => (
                        <SelectItem key={vendor.id} value={vendor.id}>
                          {vendor.vendor_code} - {vendor.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              </>
              )}

              <div className="space-y-2">
                <Label htmlFor="edit-specification">Specification</Label>
                <Textarea 
                  id="edit-specification" 
                  value={newMaterial.specification} 
                  onChange={(e) => setNewMaterial({...newMaterial, specification: e.target.value})}
                  placeholder="Enter specification details"
                />
              </div>

              {!editIsFinishedTier && selectedMaterial && (
                <div className="space-y-2 sm:col-span-2">
                  <Label>Used In</Label>
                  <p className="text-xs text-muted-foreground">Filled in from the BOMs: add the part to a BOM and it shows here.</p>
                  <PartWhereUsed partId={selectedMaterial.id} />
                  {newMaterial.used_in && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      Earlier typed note: {newMaterial.used_in}
                      <Button type="button" variant="ghost" size="sm" className="h-6 px-2"
                              onClick={() => setNewMaterial({ ...newMaterial, used_in: "" })}>Clear</Button>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="edit-remarks">Remarks</Label>
                <Textarea
                  id="edit-remarks"
                  rows={2}
                  value={newMaterial.remarks}
                  onChange={(e) => setNewMaterial({...newMaterial, remarks: e.target.value})}
                />
              </div>

              <PartDocumentInputs tier={editTier} files={editDocs} onChange={setEditDocs} part={selectedMaterial} />

              {selectedMaterial && <PartBranding editable part={selectedMaterial} allParts={rawMaterials} />}

              {!editIsPurchase && selectedMaterial && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Bill of Materials</Label>
                    {canEditMasters && !selectedMaterial.branded_from && (
                      <Button type="button" variant="outline" size="sm" onClick={() => openBomFor(selectedMaterial.id)}>
                        <Edit /> Edit Bill of Materials
                      </Button>
                    )}
                  </div>
                  <PartBomView partId={selectedMaterial.id} />
                </div>
              )}
            </div>
            <DialogFooter sticky>
              <Button variant="ghost" onClick={closeEdit} disabled={isUploading}>Cancel</Button>
              {nextToEdit && <Button variant="outline" onClick={() => handleUpdateMaterial(true)} disabled={isUploading || updateRawMaterial.isPending}>Save and next</Button>}
              <Button onClick={() => handleUpdateMaterial()} disabled={isUploading || updateRawMaterial.isPending}>
                {isUploading || updateRawMaterial.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      </>
      )}
      {labels.length > 0 && <LabelsDialog parts={labels} onClose={() => setLabels([])} />}
      {bulkFiles && <BulkFiles parts={(rawMaterials as any[]).filter((p) => p.is_active !== false)} first={bulkFiles.files} as={bulkFiles.as} onClose={() => setBulkFiles(null)} />}
    </DashboardLayout>
  );
};

export default RawMaterialsManagement;
