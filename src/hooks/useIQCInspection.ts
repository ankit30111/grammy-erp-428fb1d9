import { NEXT, offerNext } from "@/lib/next";

import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { MOVEMENT_TYPES } from '@/constants/movementTypes';
import { useToast } from '@/hooks/use-toast';
import { IQC_OUTCOME, type IqcVerdict } from '@/constants/iqcOutcome';
import type { Database } from '@/integrations/supabase/types';
import {
  getStockLocationId,
  hasLedgerEntry,
  postStockMovements,
  type StockMovement,
} from '@/utils/stockLedger';

/**
 * The verdict vocabulary comes from `iqc_outcome` in the generated database
 * types, so the compiler checks it against the live enum instead of a copy of it
 * that can drift. It previously used APPROVED / REJECTED / SEGREGATED, and the
 * Pass radio went on saying APPROVED for months after this line was corrected,
 * because a hand-written union in two files is two places for one fact.
 */
export interface InspectionResult {
  status: IqcVerdict;
  remarks: string;
  acceptedQuantity: number;
  rejectedQuantity: number;
  iqcReport?: File;
  selectedFile?: string;
}

export const useIQCInspection = (grn: any) => {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [inspectionResults, setInspectionResults] = useState<Record<string, InspectionResult>>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  // Initialize results when GRN changes
  useEffect(() => {
    if (!grn?.grn_items) {
      setInspectionResults({});
      return;
    }
    
    const initialResults: Record<string, InspectionResult> = {};
    grn.grn_items.forEach((item: any) => {
      if (!item.iqc_outcome || item.iqc_outcome === IQC_OUTCOME.PENDING) {
        initialResults[item.id] = {
          status: IQC_OUTCOME.ACCEPTED,
          remarks: '',
          acceptedQuantity: item.received_quantity || 0,
          rejectedQuantity: 0,
          selectedFile: '',
        };
      }
    });
    
    setInspectionResults(initialResults);
    setValidationErrors({});
  }, [grn]);

  const validateQuantities = (itemId: string, results: Record<string, InspectionResult>): string | null => {
    const item = grn.grn_items.find((i: any) => i.id === itemId);
    if (!item) return "Item not found";
    
    const result = results[itemId];
    if (!result) return "No inspection data";
    
    const total = result.acceptedQuantity + result.rejectedQuantity;
    const received = item.received_quantity;
    
    if (total !== received) {
      return `Total quantities (${total}) must equal received quantity (${received})`;
    }
    
    if (result.acceptedQuantity < 0 || result.rejectedQuantity < 0) {
      return "Quantities cannot be negative";
    }
    
    return null;
  };

  const updateInspectionResult = (itemId: string, updates: Partial<InspectionResult>) => {
    const newResults = {
      ...inspectionResults,
      [itemId]: {
        ...inspectionResults[itemId],
        ...updates
      }
    };
    
    setInspectionResults(newResults);
    
    // Clear validation error if quantities are now valid
    const error = validateQuantities(itemId, newResults);
    setValidationErrors(prev => ({
      ...prev,
      [itemId]: error || ''
    }));
  };

  const submitInspection = useMutation({
    mutationFn: async () => {
      const itemIds = Object.keys(inspectionResults);
      
      console.log('Starting IQC submission for items:', itemIds);
      console.log('Inspection results:', inspectionResults);
      
      // Validate all items before submission
      const errors: Record<string, string> = {};
      itemIds.forEach(itemId => {
        const error = validateQuantities(itemId, inspectionResults);
        if (error) {
          errors[itemId] = error;
        }
      });
      
      if (Object.keys(errors).length > 0) {
        console.error('Validation errors found:', errors);
        setValidationErrors(errors);
        throw new Error("Please fix validation errors before submitting");
      }

      try {
        // Upload IQC reports with retry logic
        const uploadResults: { itemId: string; reportUrl: string }[] = [];
        
        for (const itemId of itemIds) {
          const result = inspectionResults[itemId];
          let reportUrl = '';

          if (result.iqcReport) {
            console.log('Uploading IQC report for item:', itemId);
            const fileName = `iqc-report-${grn.grn_number}-${itemId}-${Date.now()}.${result.iqcReport.name.split('.').pop()}`;
            
            let uploadAttempts = 0;
            const maxRetries = 3;
            
            while (uploadAttempts < maxRetries) {
              try {
                const { error: uploadError } = await supabase.storage
                  .from("iqc-reports")
                  .upload(fileName, result.iqcReport, {
                    cacheControl: '3600',
                    upsert: false
                  });

                if (uploadError) {
                  console.error(`Upload attempt ${uploadAttempts + 1} failed:`, uploadError);
                  uploadAttempts++;
                  if (uploadAttempts >= maxRetries) {
                    throw new Error(`File upload failed after ${maxRetries} attempts: ${uploadError.message}`);
                  }
                  await new Promise(resolve => setTimeout(resolve, 1000 * uploadAttempts));
                  continue;
                }
                
                reportUrl = fileName;
                console.log('File uploaded successfully:', fileName);
                break;
              } catch (error) {
                console.error(`Upload error on attempt ${uploadAttempts + 1}:`, error);
                uploadAttempts++;
                if (uploadAttempts >= maxRetries) {
                  throw error;
                }
                await new Promise(resolve => setTimeout(resolve, 1000 * uploadAttempts));
              }
            }
          }

          uploadResults.push({ itemId, reportUrl });
        }

        // Get current user ID
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          throw new Error('User not authenticated');
        }

        console.log('Authenticated user:', user.id);

        // Update all GRN items
        for (const { itemId, reportUrl } of uploadResults) {
          const result = inspectionResults[itemId];
          
          console.log(`Updating GRN item ${itemId} with:`, {
            iqc_outcome: result.status,
            iqc_accepted_quantity: result.acceptedQuantity,
            iqc_rejected_quantity: result.rejectedQuantity,
            iqc_report_url: reportUrl || null
          });

          // Not `any`. Typing this as the table's own Update row is what makes
          // the compiler check iqc_outcome against the live enum - with `any`,
          // any string at all was acceptable here, which is how "APPROVED"
          // travelled all the way to Postgres.
          const updateData: Database['public']['Tables']['grn_items']['Update'] = {
            iqc_outcome: result.status,
            iqc_at: new Date().toISOString(),
            iqc_by: user.id,
            iqc_accepted_quantity: result.acceptedQuantity,
            iqc_rejected_quantity: result.rejectedQuantity,
            iqc_report_url: reportUrl || null
          };

          const { error } = await supabase
            .from("grn_items")
            .update(updateData)
            .eq("id", itemId);

          if (error) {
            console.error('Database update error for item', itemId, ':', error);
            throw new Error(`Failed to update item ${itemId}: ${error.message}`);
          }

          console.log(`Successfully updated GRN item ${itemId}`);
        }

        // Move stock out of quarantine: accepted -> MAIN, rejected -> REJECT
        let plantId: string | null = grn.plant_id ?? null;
        if (!plantId) {
          const { data: grnRow } = await supabase
            .from('grn')
            .select('plant_id')
            .eq('id', grn.id)
            .single();
          plantId = grnRow?.plant_id ?? null;
        }
        if (!plantId) throw new Error('GRN has no plant assigned; cannot post stock movements');

        const [quarantineId, mainId, rejectId] = await Promise.all([
          getStockLocationId(plantId, 'QUAR'),
          getStockLocationId(plantId, 'MAIN'),
          getStockLocationId(plantId, 'REJECT'),
        ]);

        const movements: StockMovement[] = [];
        for (const { itemId } of uploadResults) {
          const result = inspectionResults[itemId];
          // Idempotency: deterministic reference on the grn_item, skip if already posted
          if (await hasLedgerEntry('GRN_ITEM_IQC', itemId)) {
            console.log(`Stock movements already posted for GRN item ${itemId}, skipping`);
            continue;
          }

          const base = {
            plant_id: plantId,
            part_id: grn.grn_items.find((i: any) => i.id === itemId)?.part_id,
            reference_type: 'GRN_ITEM_IQC',
            reference_id: itemId,
            reference_number: grn.grn_number,
          };

          if (result.acceptedQuantity > 0) {
            movements.push({
              ...base,
              location_id: quarantineId,
              qty_delta: -result.acceptedQuantity,
              movement_type: MOVEMENT_TYPES.IQC_ACCEPT_OUT,
              reason_code: 'IQC_ACCEPTED',
              notes: `IQC accepted ${result.acceptedQuantity} — released from quarantine`,
            } as StockMovement);
            movements.push({
              ...base,
              location_id: mainId,
              qty_delta: result.acceptedQuantity,
              movement_type: MOVEMENT_TYPES.IQC_ACCEPT_IN,
              reason_code: 'IQC_ACCEPTED',
              notes: `IQC accepted ${result.acceptedQuantity} — into main store`,
            } as StockMovement);
          }

          if (result.rejectedQuantity > 0) {
            movements.push({
              ...base,
              location_id: quarantineId,
              qty_delta: -result.rejectedQuantity,
              movement_type: MOVEMENT_TYPES.IQC_REJECT_OUT,
              reason_code: 'IQC_REJECTED',
              notes: `IQC rejected ${result.rejectedQuantity} — out of quarantine`,
            } as StockMovement);
            movements.push({
              ...base,
              location_id: rejectId,
              qty_delta: result.rejectedQuantity,
              movement_type: MOVEMENT_TYPES.IQC_REJECT_IN,
              reason_code: 'IQC_REJECTED',
              notes: `IQC rejected ${result.rejectedQuantity} — into rejected material`,
            } as StockMovement);
          }
        }

        await postStockMovements(movements);



        // grn.status is NOT updated here. The recalc_grn_status trigger owns that
        // column and derives it from the items: it flips to IQC_DONE by itself once
        // every line has a non-PENDING iqc_outcome, and to STORE_CONFIRMED once
        // every line is counted in by the store.
        //
        // The old code wrote "IQC_COMPLETED", which is not a member of grn_status,
        // so submitting an inspection failed outright - and had it succeeded it
        // would have been a second writer racing the trigger.

      } catch (error) {
        console.error('IQC submission error:', error);
        throw error;
      }
    },
    onSuccess: () => {
      console.log('IQC submission successful, invalidating queries');
      queryClient.invalidateQueries({ queryKey: ['pending-grns'] });
      queryClient.invalidateQueries({ queryKey: ['completed-grns'] });
      queryClient.invalidateQueries({ queryKey: ['completed-iqc-items'] });
      queryClient.invalidateQueries({ queryKey: ['grn-items'] });
      toast({
        title: "Inspection Completed",
        // Says only what actually happened. It previously claimed "CAPA workflows
        // have been initiated for rejected/segregated items" - nothing in this
        // hook creates a CAPA, and the CAPA tables it would have written to no
        // longer exist. Telling someone a quality action was taken when it was
        // not is worse than telling them nothing.
        description: "Inspection results saved. Accepted stock has moved to the main store; rejected stock is in the reject location.",
      });
      offerNext(NEXT.inspected());
      setInspectionResults({});
      setValidationErrors({});
    },
    onError: (error: any) => {
      console.error("Error submitting IQC inspection:", error);

      // The reason is shown, not replaced.
      //
      // This used to match the thrown message against a list of phrases and
      // print a sentence of its own. Every failure of the grn_items write -
      // whatever Postgres actually said - came out as "Database update failed.
      // Please try again.", so the one useful fact was discarded at the last
      // step. Postgres had said `invalid input value for enum iqc_outcome:
      // "APPROVED"`, which names the bug outright; the screen said try again,
      // and trying again could never work.
      //
      // Only the two cases where the person can genuinely act differently keep a
      // sentence of their own. Everything else shows what the database said.
      const raw = String(error?.message ?? "Unknown error");
      const description =
        raw.includes("File upload failed")
          ? "The IQC report could not be uploaded. Check the connection and try again."
          : raw.includes("User not authenticated")
            ? "Your session has expired. Sign in again and retry."
            : raw.replace(/^Failed to update item [0-9a-f-]+: /, "");

      toast({
        title: "Inspection Failed",
        description,
        variant: "destructive",
      });
    },
  });

  return {
    inspectionResults,
    validationErrors,
    updateInspectionResult,
    submitInspection,
    validateQuantities
  };
};
