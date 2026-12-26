import { ExcelButton, TickBar } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { Checkbox } from "@/components/ui/checkbox";
import { useTicks } from "@/hooks/useTicks";
import { saveMany } from "@/lib/bulk";
import { dmy, plural } from "@/hooks/usePlans";
import { PartCode } from "@/components/Parts/PartMarks";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { qualityRouteTabs } from "@/components/shell/moduleTabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Download, FileCheck, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format, startOfMonth, endOfMonth } from "date-fns";
import LineRejectionManager from "@/components/quality/LineRejectionManager";
import IQCInspectionDialog from "@/components/quality/IQCInspectionDialog";
import { showRow } from "@/lib/showRow";
import { levelLabel, usePendingFlags } from "@/hooks/useInspectionFlags";
import { ComplaintPartsIqc } from "@/components/complaints/ComplaintPartsIqc";
import { IQCReportViewer } from "@/components/quality/IQCReportViewer";

const iqcTabs = [
  { id: "pending", label: "Pending IQC" },
  { id: "completed", label: "Completed IQC" },
  { id: "line-rejection", label: "Line Rejection" },
  { id: "part-analysis", label: "Complaint Parts" },
  { id: "analytics", label: "Analytics" },
];

const OUTCOME: Record<string, string> = { ACCEPTED: "Approved", REJECTED: "Rejected", PARTIAL: "Segregated", FAILED: "Failed" };
const CAPA: Record<string, string> = { OPEN: "CAPA open", SUBMITTED: "Vendor replied", ACCEPTED: "CAPA accepted", REJECTED: "CAPA rejected", CLOSED: "CAPA closed" };
const waits = (i: any) => !i.iqc_outcome || i.iqc_outcome === "PENDING";
const needsCapa = (i: any) => i.iqc_outcome === "REJECTED" || i.iqc_outcome === "PARTIAL";

const IQC = () => {
  // GRNs holding a flagged part (CAPA awaited): IQC inspects them at a raised level.
  const { data: pendingFlags = [] } = usePendingFlags();
  const flaggedByGrn = pendingFlags.reduce((m: Record<string, string>, f) => {
    const t = `${f.part_code} at ${levelLabel(f.level)}`;
    return { ...m, [f.grn_id]: m[f.grn_id] ? `${m[f.grn_id]}, ${t}` : t };
  }, {});
  const [selectedTab, setSelectedTab] = useState("pending");

  const [selectedGRN, setSelectedGRN] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [viewMode, setViewMode] = useState<"month" | "all">("month");

  // Enhanced pending GRNs query - show ANY GRN that has at least one pending item
  const { data: pendingGRNs = [] } = useQuery({
    queryKey: ["pending-grns"],
    queryFn: async () => {
      console.log('Fetching pending GRNs...');
      
      const { data, error } = await supabase
        .from("grn")
        .select(`
          *,
          vendors!inner(name),
          purchase_orders(po_number),
          grn_items!inner(
            *,
            parts!inner(name, part_code, specification_sheet_url, iqc_checklist_url, image_url)
          )
        `)
        .order('created_at', { ascending: false });
      
      if (error) {
        console.error('Error fetching GRNs:', error);
        throw error;
      }
      
      console.log('All GRNs fetched:', data?.length);
      
      // Filter to show GRNs that have at least one item with PENDING or null IQC status
      const filteredData = data?.filter(grn => {
        const hasPendingItems = grn.grn_items.some((item: any) => 
          !item.iqc_outcome || item.iqc_outcome === 'PENDING'
        );
        
        if (hasPendingItems) {
          console.log(`GRN ${grn.grn_number} has pending items:`, 
            grn.grn_items.filter((item: any) => !item.iqc_outcome || item.iqc_outcome === 'PENDING')
          );
        }
        
        return hasPendingItems;
      }) || [];
      
      console.log('Filtered pending GRNs:', filteredData.length);
      return filteredData;
    },
  });

  // Enhanced completed IQC items query with CAPA information and filtering
  const { data: completedIQCItems = [] } = useQuery({
    queryKey: ["completed-iqc-items", viewMode, selectedMonth, selectedYear],
    queryFn: async () => {
      let query = supabase
        .from("grn_items")
        .select(`
          id,
          grn_id,
          part_id,
          received_quantity,
          iqc_accepted_quantity,
          iqc_rejected_quantity,
          iqc_outcome,
          iqc_at,
          iqc_report_url,
          grn:grn_id!inner(
            id,
            grn_number,
            vendor_id,
            vendors:vendor_id!inner(name, vendor_code),
            purchase_orders(po_number)
          ),
          parts:part_id!inner(name, part_code),
          capa!left(
            id,
            capa_number,
            status,
            document_url,
            created_at,
            closed_at
          )
        `)
        .not("iqc_outcome", "is", null)
        .neq("iqc_outcome", "PENDING")
        .in("iqc_outcome", ["ACCEPTED", "REJECTED", "PARTIAL"])
        .not('iqc_report_url', 'is', null)
        .neq('iqc_report_url', '');

      // Apply date filter based on view mode
      if (viewMode === "month") {
        const startDate = startOfMonth(new Date(selectedYear, selectedMonth - 1));
        const endDate = endOfMonth(new Date(selectedYear, selectedMonth - 1));
        query = query
          .gte("iqc_at", startDate.toISOString())
          .lte("iqc_at", endDate.toISOString());
      }

      const { data, error } = await query.order("iqc_at", { ascending: false });
      // Never swallow the error. The previous version destructured only `data`,
      // so when this query failed - which it did, every time, because it
      // embedded the dropped iqc_vendor_capa table - the tab rendered an empty
      // list with no indication that anything had gone wrong.
      if (error) throw error;
      return data || [];
    },
  });

  const handleInspectClick = (grn: any) => {
    setSelectedGRN(grn);
  };

  const getStatusBadge = (grn: any) => {
    const allApproved = grn.grn_items.every((item: any) => item.iqc_outcome === 'ACCEPTED');
    const hasRejected = grn.grn_items.some((item: any) => item.iqc_outcome === 'REJECTED');
    const hasSegregated = grn.grn_items.some((item: any) => item.iqc_outcome === 'PARTIAL');
    const hasPending = grn.grn_items.some((item: any) => !item.iqc_outcome || item.iqc_outcome === 'PENDING');
    
    if (hasPending) return <Badge variant="secondary">Pending IQC</Badge>;
    if (hasRejected) return <Badge variant="destructive">Rejected</Badge>;
    if (hasSegregated) return <Badge variant="outline">Segregated</Badge>;
    if (allApproved) return <Badge variant="default">Approved</Badge>;
    return <Badge variant="outline">Mixed Results</Badge>;
  };

  const getItemStatusBadge = (status: string) => {
    switch (status) {
      case 'ACCEPTED':
        return <Badge variant="default">Approved</Badge>;
      case 'REJECTED':
        return <Badge variant="destructive">Rejected</Badge>;
      case 'PARTIAL':
        return <Badge variant="outline">Segregated</Badge>;
      case 'FAILED':
        return <Badge variant="destructive">Failed</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  // The six old CAPA tables collapsed into one `capa` table whose status is an
  // enum: OPEN | SUBMITTED | ACCEPTED | REJECTED | CLOSED. The old labels
  // (capa_status AWAITED / RECEIVED / IMPLEMENTED) no longer exist, so every row
  // fell through to the default and printed "undefined".
  const getCAPAStatusBadge = (capaData: any) => {
    if (!capaData) return <Badge variant="secondary">No CAPA</Badge>;

    switch (capaData.status) {
      case 'OPEN':
        return <Badge variant="warning">CAPA open</Badge>;
      case 'SUBMITTED':
        return <Badge variant="outline">Vendor replied</Badge>;
      case 'ACCEPTED':
        return <Badge variant="default">CAPA accepted</Badge>;
      case 'REJECTED':
        return <Badge variant="destructive">CAPA rejected</Badge>;
      case 'CLOSED':
        return <Badge variant="default" className="bg-success">CAPA closed</Badge>;
      default:
        return <Badge variant="secondary">{capaData.status ?? "No CAPA"}</Badge>;
    }
  };

  const getDaysOpen = (initiatedAt: string) => {
    const initiated = new Date(initiatedAt);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - initiated.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  // Filter completed items based on search term
  const [sort, setSort] = useState("");
  const { rows: foundItems, close } = find(completedIQCItems, searchTerm, (i) => textOf(i.grn?.grn_number, i.grn?.purchase_orders?.po_number, i.parts?.part_code, i.parts?.name, i.grn?.vendors?.name));
  const filteredCompletedItems = sortRows(foundItems, sort, (i, key) => (key === "po" ? i.grn?.purchase_orders?.po_number : key === "code" ? i.parts?.part_code : key === "name" ? i.parts?.name : key === "vendor" ? i.grn?.vendors?.name : key === "rejected" ? Number(i.iqc_rejected_quantity ?? 0) : key === "status" ? OUTCOME[i.iqc_outcome] : key === "date" ? i.iqc_at : i.grn?.grn_number));
  const t = useTicks(filteredCompletedItems.map((i) => i.id), `${viewMode}|${selectedMonth}|${selectedYear}`), picked = filteredCompletedItems.filter((i) => t.has(i.id));
  const reports = () => saveMany(picked.map((i) => ({
    name: `${`${i.grn?.grn_number ?? "GRN"} ${i.parts?.part_code ?? ""} IQC report`.replace(/\//g, "-")}${i.iqc_report_url!.match(/\.\w{2,5}$/)?.[0] ?? ""}`,
    load: async () => { const { data, error } = await supabase.storage.from("iqc-reports").download(i.iqc_report_url!); if (error || !data) throw new Error("The IQC report could not be downloaded"); return data; },
  })), "IQC reports");
  const completedSheet = () => (picked.length ? picked : filteredCompletedItems).map((i) => [i.grn?.grn_number, i.grn?.purchase_orders?.po_number ?? "Non-PO", i.parts?.part_code, i.parts?.name, i.grn?.vendors?.name, Number(i.received_quantity), i.iqc_accepted_quantity == null ? "" : Number(i.iqc_accepted_quantity), Number(i.iqc_rejected_quantity ?? 0),
    OUTCOME[i.iqc_outcome] ?? i.iqc_outcome, needsCapa(i) ? CAPA[i.capa?.[0]?.status ?? ""] ?? "No CAPA" : "Not required", i.iqc_at ? format(new Date(i.iqc_at), "dd-MM-yyyy") : ""]);

  // GRNs that wait for the inspection
  const [pendingSearch, setPendingSearch] = useState(""), [pendingSort, setPendingSort] = useState("");
  const { rows: foundGRNs, close: pendingClose } = find(pendingGRNs, pendingSearch, (g: any) => textOf(g.grn_number, g.purchase_orders?.po_number, g.vendors?.name, ...g.grn_items.flatMap((i: any) => [i.parts?.part_code, i.parts?.name])));
  const shownGRNs = sortRows(foundGRNs, pendingSort, (g: any, key) => (key === "po" ? g.purchase_orders?.po_number : key === "vendor" ? g.vendors?.name : key === "date" ? g.received_date : key === "items" ? g.grn_items?.length ?? 0 : g.grn_number));
  // one row for each part, the inspected ones of the same GRN too
  const pendingSheet = () => shownGRNs.flatMap((g: any) => g.grn_items.map((i: any) => [g.grn_number, g.purchase_orders?.po_number ?? "Non-PO GRN", g.vendors?.name, dmy(g.received_date), i.parts?.part_code, i.parts?.name, Number(i.received_quantity), waits(i) ? "Waiting" : OUTCOME[i.iqc_outcome] ?? i.iqc_outcome, flaggedByGrn[g.id] ?? ""]));

  // Generate year options (current year and 2 years back)
  const yearOptions = Array.from({ length: 3 }, (_, i) => new Date().getFullYear() - i);
  
  // Generate month options
  const monthOptions = [
    { value: 1, label: "January" },
    { value: 2, label: "February" },
    { value: 3, label: "March" },
    { value: 4, label: "April" },
    { value: 5, label: "May" },
    { value: 6, label: "June" },
    { value: 7, label: "July" },
    { value: 8, label: "August" },
    { value: 9, label: "September" },
    { value: 10, label: "October" },
    { value: 11, label: "November" },
    { value: 12, label: "December" },
  ];


  return (
    <DashboardLayout>
      <PageHeader title="Quality Department" />
      <TabBar tabs={qualityRouteTabs} className="mb-3" />
      <TabBar tabs={iqcTabs} value={selectedTab} onChange={setSelectedTab} />
      <div className="grid gap-4 pt-4 md:gap-6">
        

          
          {selectedTab === "pending" && (
<div className="space-y-4">
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                <CardTitle>Pending Quality Inspections</CardTitle>
                {pendingGRNs.length > 0 && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div className="relative flex-1"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input aria-label="Search GRNs to inspect" placeholder="GRN, PO, vendor or part" className="pl-8 sm:w-64" value={pendingSearch} onChange={(e) => setPendingSearch(e.target.value)} /></div>
                  {shownGRNs.length > 0 && <ExcelButton name="Pending IQC" header={["GRN", "PO", "Vendor", "Received", "Part code", "Part", "Received quantity", "IQC", "Raised inspection"]} rows={pendingSheet} />}
                </div>}
              </CardHeader>
              <CardContent>
                <CloseNote show={pendingClose} q={pendingSearch} className="pb-3" />
                {pendingGRNs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    No pending GRNs for inspection
                  </div>
                ) : shownGRNs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">No GRN matches. Try the GRN or PO number, the vendor or a part.</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <SortHead name="grn" down sort={pendingSort} onSort={setPendingSort}>GRN Number</SortHead>
                        <SortHead name="po" sort={pendingSort} onSort={setPendingSort}>PO Number</SortHead>
                        <SortHead name="vendor" sort={pendingSort} onSort={setPendingSort}>Vendor</SortHead>
                        <SortHead name="date" sort={pendingSort} onSort={setPendingSort}>Received Date</SortHead>
                        <SortHead name="items" down sort={pendingSort} onSort={setPendingSort}>Items Count</SortHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shownGRNs.map((grn: any) => (
                        <TableRow key={grn.id} data-row={grn.id} className="cursor-pointer" onClick={() => handleInspectClick(grn)}>
                          <TableCell className="whitespace-nowrap font-medium">{grn.grn_number}</TableCell>
                          <TableCell className="font-medium text-primary">
                            {grn.purchase_orders?.po_number || "Non-PO GRN"}
                          </TableCell>
                          <TableCell>{grn.vendors?.name}</TableCell>
                          <TableCell>{new Date(grn.received_date).toLocaleDateString()}</TableCell>
                          <TableCell>{grn.grn_items?.length || 0}</TableCell>
                          <TableCell>
                            {getStatusBadge(grn)}
                            {flaggedByGrn[grn.id] && (
                              <div className="mt-1 text-xs font-medium text-warning" title="Inspect at the raised level shown in the inspection window">
                                Raised inspection: {flaggedByGrn[grn.id]}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <Button 
                              size="sm" 
                              variant="outline"
                              onClick={(e) => { e.stopPropagation(); handleInspectClick(grn); }}
                            >
                              <FileCheck className="h-3 w-3 mr-1" />
                              Inspect
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
)}
          
          {selectedTab === "completed" && (
<div>
            <Card>
              <CardHeader className="space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between space-y-2 sm:space-y-0">
                  <CardTitle>Completed IQC Items</CardTitle>
                  <div className="flex w-full items-center gap-2 sm:w-auto"><div className="relative flex-1 sm:w-64">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input 
                      placeholder="Search by GRN or material" 
                      className="pl-8"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>{filteredCompletedItems.length > 0 && <ExcelButton name="Completed IQC" header={["GRN", "PO", "Part code", "Part", "Vendor", "Received", "Accepted", "Rejected", "Status", "CAPA", "Date"]} rows={completedSheet} />}</div>
                </div>
                
                {/* Filter Controls */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-sm font-medium">View:</label>
                    <Select value={viewMode} onValueChange={(value: "month" | "all") => setViewMode(value)}>
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="month">Monthly</SelectItem>
                        <SelectItem value="all">All Time</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  {viewMode === "month" && (
                    <>
                      <div className="flex items-center gap-2">
                        <label className="text-sm font-medium">Month:</label>
                        <Select value={selectedMonth.toString()} onValueChange={(value) => setSelectedMonth(parseInt(value))}>
                          <SelectTrigger className="w-32">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {monthOptions.map((month) => (
                              <SelectItem key={month.value} value={month.value.toString()}>
                                {month.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <label className="text-sm font-medium">Year:</label>
                        <Select value={selectedYear.toString()} onValueChange={(value) => setSelectedYear(parseInt(value))}>
                          <SelectTrigger className="w-24">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {yearOptions.map((year) => (
                              <SelectItem key={year} value={year.toString()}>
                                {year}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                  
                  <div className="text-sm text-muted-foreground">
                    Showing {filteredCompletedItems.length} items
                    {viewMode === "month" && ` for ${monthOptions.find(m => m.value === selectedMonth)?.label} ${selectedYear}`}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <CloseNote show={close} q={searchTerm} className="pb-3" />
                {filteredCompletedItems.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {completedIQCItems.length === 0 ? "No completed IQC items found" : "No items match your search criteria"}
                  </div>
                ) : (
                    <Table className="min-w-[66rem] table-fixed text-xs">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[3%] p-2"><Checkbox aria-label="Tick all items" checked={t.all} onCheckedChange={(on) => t.tickAll(on === true)} /></TableHead>
                        <SortHead name="grn" down sort={sort} onSort={setSort} className="w-[10%] p-2">GRN No.</SortHead>
                        <SortHead name="po" sort={sort} onSort={setSort} className="w-[9%] p-2">PO No.</SortHead>
                        <SortHead name="code" sort={sort} onSort={setSort} className="w-[9%] p-2">Mat. Code</SortHead>
                        <SortHead name="name" sort={sort} onSort={setSort} className="w-[13%] p-2">Material Name</SortHead>
                        <SortHead name="vendor" sort={sort} onSort={setSort} className="w-[10%] p-2">Vendor</SortHead>
                        <TableHead className="w-[5%] p-2 text-center">Rcvd</TableHead>
                        <TableHead className="w-[5%] p-2 text-center">Acc.</TableHead>
                        <SortHead name="rejected" down sort={sort} onSort={setSort} className="w-[5%] p-2 text-center">Rej.</SortHead>
                        <SortHead name="status" sort={sort} onSort={setSort} className="w-[8%] p-2">Status</SortHead>
                        <TableHead className="w-[8%] p-2">Report</TableHead>
                        <TableHead className="w-[8%] p-2">CAPA</TableHead>
                        <SortHead name="date" down sort={sort} onSort={setSort} className="w-[8%] p-2">Date</SortHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredCompletedItems.map((item) => {
                        const capaData = item.capa?.[0];
                        const needsCAPA = needsCapa(item);
                        
                        return (
                          <TableRow key={item.id} className="h-16">
                            <TableCell className="p-2"><Checkbox aria-label={`Tick ${item.grn?.grn_number} ${item.parts?.part_code}`} checked={t.has(item.id)} onCheckedChange={(on) => t.tick(item.id, on === true)} /></TableCell>
                            <TableCell className="p-2 whitespace-normal break-words font-medium">{item.grn?.grn_number}</TableCell>
                            <TableCell className="p-2 whitespace-normal break-words font-medium text-primary">
                              {item.grn?.purchase_orders?.po_number || "Non-PO"}
                            </TableCell>
                            <TableCell className="p-2"><PartCode code={item.parts?.part_code} className="text-xs" /></TableCell>
                            <TableCell className="p-2 whitespace-normal break-words">
                              {item.parts?.name}
                            </TableCell>
                            <TableCell className="p-2 whitespace-normal break-words">
                              {item.grn?.vendors?.name}
                            </TableCell>
                            <TableCell className="p-2 text-center">{item.received_quantity}</TableCell>
                            <TableCell className="p-2 text-center">{item.iqc_accepted_quantity}</TableCell>
                            <TableCell className="p-2 text-center">{item.iqc_rejected_quantity || 0}</TableCell>
                            <TableCell className="p-2">{getItemStatusBadge(item.iqc_outcome)}</TableCell>
                            <TableCell className="p-2">
                              <IQCReportViewer
                                reportUrl={item.iqc_report_url}
                                itemId={item.id}
                                materialName={item.parts?.name || 'Unknown Material'}
                              />
                            </TableCell>
                            <TableCell className="p-2">
                              <div className="space-y-1">
                                {needsCAPA ? getCAPAStatusBadge(capaData) : <Badge variant="secondary" className="text-xs">Not Req.</Badge>}
                                {capaData && capaData.status === 'OPEN' && (
                                  <div className="text-xs text-destructive">
                                    {getDaysOpen(capaData.created_at)}d
                                  </div>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="whitespace-nowrap p-2 text-xs">
                              {item.iqc_at 
                                ? format(new Date(item.iqc_at), "dd/MM/yy")
                                : '-'
                              }
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            {picked.length > 0 && <TickBar label="The ticked IQC items" text={`${plural(picked.length, "item")} ticked`} onClear={t.clear}><Button size="sm" onClick={reports}><Download className="h-4 w-4" /> Download {picked.length === 1 ? "report" : "reports"}</Button></TickBar>}
          </div>
)}

          {selectedTab === "line-rejection" && (
<div>
            <LineRejectionManager />
          </div>
)}
          
          {selectedTab === "part-analysis" && (
<div>
            <ComplaintPartsIqc />
          </div>
)}
          
          {selectedTab === "analytics" && (
<div>
            <Card>
              <CardHeader>
                <CardTitle>IQC Analytics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-center py-8 text-muted-foreground">
                  Analytics data will be available once inspection data is collected
                </div>
              </CardContent>
            </Card>
          </div>
)}
        

        {/* IQC Inspection Dialog */}
        {selectedGRN && (
          <IQCInspectionDialog
            grn={selectedGRN}
            ids={shownGRNs.map((g: any) => g.id)}
            onGo={(id) => setSelectedGRN(pendingGRNs.find((g: any) => g.id === id) ?? null)}
            onClose={() => { showRow(selectedGRN.id); setSelectedGRN(null); }}
          />
        )}
      </div>
    </DashboardLayout>
  );
};

export default IQC;
