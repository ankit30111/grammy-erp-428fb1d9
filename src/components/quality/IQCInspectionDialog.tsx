
import { cclRow, PartCode } from "@/components/Parts/PartMarks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RecordNav } from "@/components/shell/RecordNav";
import { dmy, num } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { Label } from "@/components/ui/label";
import { FileText, Upload, File, AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useIQCInspection } from "@/hooks/useIQCInspection";
import { useCAPATracking, CAPAImplementationCheck } from "@/hooks/useCAPATracking";
import CAPAImplementationSection from "./CAPAImplementationSection";
import { PartDocViewer, PartPhoto } from "@/components/Parts/PartDocuments";
import { usePartMarks } from "@/hooks/usePartMarks";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { IQC_OUTCOME, type IqcVerdict } from "@/constants/iqcOutcome";
import { DOC_ACCEPT, extOf } from "@/lib/uploads";
import { useGrnPlans } from "@/hooks/useInspectionFlags";
import { SameDelivery } from "@/components/PPC/ReceiveSplit";
import { SamplePlanBox } from "./SamplePlanBox";
import { ReceivedWires } from "@/components/Wires/WireText";
import { PcbComponentsCard } from "@/components/PLM/PcbComponents";

interface IQCInspectionDialogProps {
  grn: any;
  /** The GRNs that wait, as the list shows them, for the arrows. */
  ids: string[];
  onGo: (id: string) => void;
  onClose: () => void;
}

/** The inspection window. What was entered for one GRN never stays on the next one. */
const IQCInspectionDialog = ({ grn, ids, onGo, onClose }: IQCInspectionDialogProps) => {
  const [typed, setTyped] = useState(false);
  const close = useSafeClose(typed, onClose), next = ids[ids.indexOf(grn.id) + 1];
  const go = (id: string) => { setTyped(false); onGo(id); };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent nav={<RecordNav ids={ids} current={grn.id} noun="GRN" unsaved={typed} onGo={go} />} className="max-w-4xl max-h-[92vh]">
        <Inspection key={grn.id} grn={grn} hasNext={!!next} onTyped={() => setTyped(true)} onCancel={close}
          onDone={(andNext) => { if (andNext && next) go(next); else onClose(); }} />
      </DialogContent>
    </Dialog>
  );
};

function Inspection({ grn, hasNext, onTyped, onDone, onCancel }: { grn: any; hasNext: boolean; onTyped: () => void; onDone: (andNext: boolean) => void; onCancel: () => void }) {
  const {
    inspectionResults,
    validationErrors,
    updateInspectionResult: update,
    submitInspection
  } = useIQCInspection(grn);
  const updateInspectionResult: typeof update = (...change) => { onTyped(); update(...change); };

  const { fetchRelevantCAPAs, submitCAPAChecks } = useCAPATracking();
  // Level, sample size and accept / reject numbers per line, worked out in the database.
  const { data: plans } = useGrnPlans(grn?.id);
  const [sheet, setSheet] = useState<{ path: string; title: string; part: any } | null>(null), marks = usePartMarks();
  const [capaChecks, setCAPAChecks] = useState<CAPAImplementationCheck[]>([]);

  // Handle file upload
  const handleFileChange = (itemId: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    updateInspectionResult(itemId, {
      iqcReport: file,
      selectedFile: file.name
    });
  };

  // Handle status change
  const handleStatusChange = (itemId: string, status: IqcVerdict) => {
    const item = grn.grn_items.find((i: any) => i.id === itemId);
    if (!item) return;

    let acceptedQty = item.received_quantity;
    let rejectedQty = 0;

    if (status === IQC_OUTCOME.REJECTED) {
      acceptedQty = 0;
      rejectedQty = item.received_quantity;
    } else if (status === IQC_OUTCOME.PARTIAL) {
      // For segregated, we'll let the user input the quantities
      acceptedQty = Math.floor(item.received_quantity / 2); // Default half-half
      rejectedQty = item.received_quantity - acceptedQty;
    }

    updateInspectionResult(itemId, {
      status,
      acceptedQuantity: acceptedQty,
      rejectedQuantity: rejectedQty,
    });
  };

  // Handle quantity inputs for segregated items
  const handleQuantityChange = (
    itemId: string, 
    field: 'acceptedQuantity' | 'rejectedQuantity',
    value: number
  ) => {
    const item = grn.grn_items.find((i: any) => i.id === itemId);
    if (!item) return;
    
    const clampedValue = Math.max(0, Math.min(value, item.received_quantity));
    const otherField = field === 'acceptedQuantity' ? 'rejectedQuantity' : 'acceptedQuantity';
    const otherValue = item.received_quantity - clampedValue;
    
    updateInspectionResult(itemId, {
      [field]: clampedValue,
      [otherField]: Math.max(0, otherValue)
    });
  };

  const handleRemarksChange = (itemId: string, remarks: string) => {
    updateInspectionResult(itemId, { remarks });
  };

  // A GRN of eight parts meant eight identical Pass clicks, each in its own
  // full-height block - which is what made the dialog feel like a form that
  // never ends. Almost every inspection passes every line, so the common case
  // gets one control and the exceptions are changed underneath it.
  const setAll = (status: IqcVerdict) => {
    pendingItems.forEach((item: any) => handleStatusChange(item.id, status));
  };

  const handleSubmit = async (andNext: boolean) => {
    try {
      // Submit CAPA checks first if any
      if (capaChecks.length > 0) {
        await submitCAPAChecks(capaChecks);
      }
      
      // Then submit the IQC inspection
      submitInspection.mutate(undefined, { onSuccess: () => onDone(andNext) });
    } catch (error) {
      console.error('Error submitting CAPA checks:', error);
    }
  };

  // Find items that need inspection
  const pendingItems = grn?.grn_items?.filter((item: any) => 
    !item.iqc_outcome || item.iqc_outcome === 'PENDING'
  ) || [];

  if (pendingItems.length === 0) return <><DialogHeader><DialogTitle>{grn.grn_number}</DialogTitle></DialogHeader><p className="py-10 text-center text-sm text-muted-foreground">Every line of this GRN is inspected.</p></>;

  // Check if any validation errors exist
  const hasValidationErrors = Object.keys(validationErrors).some(key => validationErrors[key]);
  
  // Check if all items have IQC reports uploaded
  const allReportsUploaded = pendingItems.every(item => 
    inspectionResults[item.id]?.iqcReport || inspectionResults[item.id]?.selectedFile
  );

  const busy = submitInspection.isPending, blocked = busy || hasValidationErrors || !allReportsUploaded;
  return (
    <>
        <DialogHeader>
          <DialogTitle className="leading-snug">Inspect {grn.grn_number}</DialogTitle>
          <DialogDescription>{[grn.vendors?.name, grn.purchase_orders?.po_number, `received ${dmy(grn.received_date)}`].filter(Boolean).join(", ")}</DialogDescription>
          <SameDelivery grn={grn} />
        </DialogHeader>

        <div className="space-y-6">
          {pendingItems.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
              <span className="text-sm text-muted-foreground">
                {pendingItems.length} lines to inspect — set them all to
              </span>
              <Button type="button" size="sm" variant="outline" className="h-7"
                      onClick={() => setAll(IQC_OUTCOME.ACCEPTED)}>Pass</Button>
              <Button type="button" size="sm" variant="outline" className="h-7"
                      onClick={() => setAll(IQC_OUTCOME.PARTIAL)}>Segregate</Button>
              <Button type="button" size="sm" variant="outline" className="h-7"
                      onClick={() => setAll(IQC_OUTCOME.REJECTED)}>Fail</Button>
              <span className="text-sm text-muted-foreground">then change the exceptions below.</span>
            </div>
          )}
          <div>
            {pendingItems.map((item: any) => {
              // Fetch relevant CAPAs for this item
              const relevantCAPAsQuery = fetchRelevantCAPAs(item.part_id, grn.vendor_id);
              const relevantCAPAs = relevantCAPAsQuery.data || [];

              return (
                <div key={item.id} className="border rounded-md mb-4 overflow-hidden">
                  <div className={cn("bg-muted p-4 border-b", cclRow(marks(item.parts?.part_code).ccl))}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <PartPhoto path={item.parts?.image_url} size={96} label={item.parts?.part_code} name={item.parts?.name} />
                        <span className="min-w-0"><PartCode code={item.parts?.part_code} className="flex w-fit font-medium" /><span className="block text-sm text-muted-foreground">{item.parts?.name}</span></span>
                      </div>
                      <div>
                        <span className="text-sm">
                          Received <strong>{num(item.received_quantity)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="p-4 space-y-4">
                    <SamplePlanBox entry={plans?.[item.id]} />
                    {/* A bought PCB: the components and makes R&D recorded, to check the board against. */}
                    <PcbComponentsCard partId={item.part_id} hideWhenEmpty />
                    <ReceivedWires po={grn.purchase_order_id} part={item.parts?.part_code} />
                    <div>
                      <Label>Inspection Outcome</Label>
                      <RadioGroup
                        value={inspectionResults[item.id]?.status}
                        onValueChange={(value) => handleStatusChange(item.id, value as IqcVerdict)}
                        className="flex items-center space-x-6 mt-2"
                      >
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value={IQC_OUTCOME.ACCEPTED} id={`pass-${item.id}`} />
                          <Label htmlFor={`pass-${item.id}`} className="text-success">Pass</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value={IQC_OUTCOME.PARTIAL} id={`segregate-${item.id}`} />
                          <Label htmlFor={`segregate-${item.id}`} className="text-warning">Segregate</Label>
                        </div>
                        <div className="flex items-center space-x-2">
                          <RadioGroupItem value={IQC_OUTCOME.REJECTED} id={`fail-${item.id}`} />
                          <Label htmlFor={`fail-${item.id}`} className="text-destructive">Fail</Label>
                        </div>
                      </RadioGroup>
                    </div>
                    
                    {inspectionResults[item.id]?.status === IQC_OUTCOME.PARTIAL && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label>Accepted Quantity</Label>
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              max={item.received_quantity}
                              value={inspectionResults[item.id]?.acceptedQuantity || 0}
                              onChange={(e) => handleQuantityChange(
                                item.id, 
                                'acceptedQuantity',
                                parseFloat(e.target.value) || 0
                              )}
                              className={`mt-1 ${validationErrors[item.id] ? 'border-destructive/30' : ''}`}
                            />
                          </div>
                          <div>
                            <Label>Rejected Quantity</Label>
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              max={item.received_quantity}
                              value={inspectionResults[item.id]?.rejectedQuantity || 0}
                              onChange={(e) => handleQuantityChange(
                                item.id, 
                                'rejectedQuantity',
                                parseFloat(e.target.value) || 0
                              )}
                              className={`mt-1 ${validationErrors[item.id] ? 'border-destructive/30' : ''}`}
                            />
                          </div>
                        </div>
                        {validationErrors[item.id] && (
                          <Alert variant="destructive">
                            <AlertTriangle className="h-4 w-4" />
                            <AlertDescription>{validationErrors[item.id]}</AlertDescription>
                          </Alert>
                        )}
                        <div className="text-sm text-muted-foreground">
                          Total: {(inspectionResults[item.id]?.acceptedQuantity || 0) + (inspectionResults[item.id]?.rejectedQuantity || 0)} / {item.received_quantity}
                        </div>
                      </div>
                    )}
                    
                     <div>
                       <Label>Upload IQC Report <span className="text-destructive">*</span></Label>
                       <div className="flex items-center gap-2 mt-1">
                        <div className="relative w-full">
                          <Input
                            type="file"
                            id={`iqc-report-${item.id}`}
                            className="hidden"
                            onChange={(e) => handleFileChange(item.id, e)}
                            accept={DOC_ACCEPT}
                          />
                           <Input
                             readOnly
                             value={inspectionResults[item.id]?.selectedFile || ''}
                             placeholder="Select a file... (Required)"
                             onClick={() => document.getElementById(`iqc-report-${item.id}`)?.click()}
                             className={`cursor-pointer pr-10 ${
                               !inspectionResults[item.id]?.selectedFile ? 'border-destructive/30' : ''
                             }`}
                           />
                          <Upload className="absolute right-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end space-x-2">
                      {([["Spec Sheet", "Specification Sheet", item.parts?.specification_sheet_url, File], ["IQC Format", "IQC Checklist", item.parts?.iqc_checklist_url, FileText]] as const).map(([text, title, path, Icon]) => (
                        <Button key={text} type="button" variant="outline" size="sm" className="gap-1" disabled={!path} onClick={() => setSheet({ path: path!, title, part: item.parts })}>
                          <Icon className="h-3 w-3" /> {text}
                        </Button>
                      ))}
                    </div>
                    
                    <div>
                      <Label>Remarks</Label>
                      <Textarea
                        value={inspectionResults[item.id]?.remarks || ''}
                        onChange={(e) => handleRemarksChange(item.id, e.target.value)}
                        placeholder="Enter inspection remarks..."
                        className="mt-1"
                      />
                    </div>

                    {/* CAPA Implementation Section */}
                    <CAPAImplementationSection
                      relevantCAPAs={relevantCAPAs}
                      grnItemId={item.id}
                      materialId={item.part_id}
                      vendorId={grn.vendor_id}
                      onCAPAChecksChange={(checks) => {
                        // Filter checks for this specific item and merge with existing
                        const otherChecks = capaChecks.filter(c => c.grn_item_id !== item.id);
                        setCAPAChecks([...otherChecks, ...checks]);
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          
          {/* Global validation errors */}
          {(hasValidationErrors || !allReportsUploaded) && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                {hasValidationErrors && "Please fix all validation errors before submitting the inspection."}
                {!hasValidationErrors && !allReportsUploaded && "Please upload IQC reports for all items before completing the inspection."}
              </AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter sticky>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          {hasNext && <Button variant="outline" onClick={() => handleSubmit(true)} disabled={blocked}>Complete and next</Button>}
          <Button onClick={() => handleSubmit(false)} disabled={blocked}>{busy ? "Saving…" : "Complete inspection"}</Button>
        </DialogFooter>
        {sheet && <PartDocViewer open onOpenChange={(o) => !o && setSheet(null)} path={sheet.path} part={sheet.part} title={sheet.title} fileName={`${sheet.part?.part_code} ${sheet.title}${extOf(sheet.path)}`} />}
    </>
  );
}

export default IQCInspectionDialog;
