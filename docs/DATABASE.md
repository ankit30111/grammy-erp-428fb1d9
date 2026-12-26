# ERP database map

Generated 28 Sep 2026 from the live database, last updated 24 Dec 2026. Every table also carries this description as a Postgres comment, so it shows in the Supabase table editor.

## How stock and production flow

```
part_brands (tick) --sync_brand_variants--> parts (brand versions) + bom
projections --> production_schedules --> production_orders (voucher)
   production_orders.parent_order_id = sub-assembly voucher built for a finished-good voucher
stock_holds --> kit_preparation / kit_items --> stock_ledger (ISSUE)
hourly_production --> PQC --> OQC --> receive_finished_goods --> stock_ledger (SUBASSEMBLY_RECEIPT / FG)
grn / grn_items --IQC--> stock_ledger (GRN) ; post_stock_count --> stock_ledger (OPENING_STOCK / STOCK_RECONCILIATION)
stock_ledger --trigger--> stock_balance
```

When a screen looks wrong, open **Management → System Check** (`system_health_check()`): it lists which consistency rule is broken and which records.

## Ask

The schema `ask` holds plain views (`parts`, `purchases`, `receipts`, `projections`, `sales`, `stock`, `bom`, `files` and others) for the
page Ask the ERP. They run with the rights of the person who asks. `ask_erp(sql)` runs one read-only SELECT on them and nothing
else, `ask_names()` gives the names a question can contain. A changed view has to be changed in `src/lib/ask/compose.ts` too.

## Access

| Table | What one row is | Links to |
|---|---|---|
| `approval_workflows` | Legacy generic approval records (masters use approval_status on the row itself). | — |
| `audit_logs` | Who changed what and when, written by audit_state_transition triggers. | — |
| `ask_log` | Questions asked on the page Ask: how they were answered, rows found, thumbs up or down. Own questions, administrators all. | user_accounts |
| `department_permissions` | Which app module a department may open. | departments |
| `departments` | A department (Management, R&D, Store...). Rights come from department membership. | — |
| `task_heads` | A person who may see, add and change every team task. Gives no other right. | user_accounts |
| `team_tasks` | A task given to a person, by hand or from a meeting (My Tasks). parent_id = the task a sub-task belongs to; depends_on = the step that has to be closed first (waiting and ready_at are kept by trigger). | team_tasks, user_accounts |
| `plants` | A factory / legal entity. Everything with plant_id belongs to one. | — |
| `user_accounts` | A person who can sign in (mirror of auth.users) with role and default plant. | departments, plants |
| `user_departments` | User x department. Drives can_approve / can_edit_masters / has_role. | departments, user_accounts |
| `user_plants` | User x plant. Drives in_plant() on every plant-scoped table. | plants, user_accounts |

## Masters

| Table | What one row is | Links to |
|---|---|---|
| `bom` | One line of a bill of materials: parent part contains child part x quantity. Written only through apply_bom. | parts |
| `bom_change_requests` | A BOM change by R&D waiting for Management approval. | parts |
| `brand_sync_issues` | What the last branding sync could not line up. Rebuilt on every sync. | parts |
| `brands` | Two-letter brand codes (PH, CR...) used in finished-good codes and brand versions. | — |
| `customer_warehouses` | Ship-to addresses of a customer. | customers |
| `customers` | Customer master. | — |
| `document_counters` | Running counters for document numbers (PO series). | — |
| `crs_fields` | The name of each CRS field, a copy of `src/lib/crs/crsFields.json` for reading a CRS in the database. | — |
| `part_brands` | Printed part x brand it is printed for (the Branding tick). Drives sync_brand_variants. | brands, parts |
| `part_categories` | Part-code prefix registry (P, E, SA, JA...) and the tier each belongs to. `ccl_words` says which new parts start as critical components: `{*}` all, else those with one of the words in the name. | — |
| `part_specifications` | Versioned specification / IQC documents of a part. | parts |
| `part_vendors` | Approved vendor for a part (one may be primary). | parts, vendors |
| `model_versions` | A model's master BOM per version: 1.0, 1.1 by ECN (ecn_no, reason), 2.0 for a redesign. Draft until Management releases it. Lines are base parts. | parts (model) |
| `part_work_files` | A work instruction or workflow chart of a finished good, or of its model when it is for all brands. The newest is in use. Files over 45 MB are kept in parts in the store `work-files`. | parts |
| `parts` | Every part code: purchased parts, sub-assemblies, finished goods (brand codes, JA-006-PH, with model_id + model_version), models (source_type MODEL, JA-006) and brand versions (branded_from). `is_ccl` = critical component; `sourcing_type` LOCAL = India, IMPORTED = China, empty = nobody chose. A brand version always has the marks of its base part. | brands, plants, parts (model) |
| `released_part_codes` | Codes freed by deleting unused parts, handed out again by next_part_code. | — |
| `vendor_contacts` | Extra contact people at a vendor. | vendors |
| `vendors` | Supplier master. Bank and PAN readable only via get_vendor_finance. | — |

## Planning

| Table | What one row is | Links to |
|---|---|---|
| `production_schedules` | A planned build on a date. One per voucher. Finished goods need a projection or a production plan; sub-assemblies do not. | parts, plants, production_lines, production_plans, projections |
| `projections` | Customer demand: finished good x quantity x month. Scheduled/vouchered/produced totals kept by trigger. status CANCELLED = kept in the list, counted nowhere. | customers, parts |
| `production_plans` | What we build next: product x quantity x date, with or without a container (GA/PL-2612-01, numbered by the database per company and month). plan_lines() works out its shortages, plan_progress() where it stands. The quantity is a target: plan_close() closes it at what was made (closed_quantity) with the customer POs that are finished, plan_reopen() opens both again. | import_containers, parts, plants |
| `customer_pos` | A confirmed PO received from a customer, with its file (bucket `customer-pos`) and the sender's GST number. | customers |
| `customer_po_lines` | One product, quantity and delivery date on a customer's PO, and how the customer writes the product. | customer_pos, parts |
| `customer_po_plans` | Which production plan builds a product of a customer's PO, and how many. By PO and product, so changing the PO keeps it. Written by customer_po_plan_set(). | customer_pos, parts, production_plans |
| `shortages` | Material shortages computed from projections, for Purchase. | parts, plants, production_orders, production_schedules, purchase_order_items |

## Production

| Table | What one row is | Links to |
|---|---|---|
| `hourly_production` | Hourly output report of a voucher; sums into production_orders.produced_quantity. | production_lines, production_orders |
| `production_lines` | A production line or sub-assembly cell of a plant. | plants |
| `production_order_lines` | Which production line(s) a voucher runs on. | parts, production_lines, production_orders |
| `product_entries` | Finished pieces entered by hand: MADE adds the production of a day, COUNTED says how many are ready right now. | parts, plants, finished_goods_inventory |
| `production_orders` | The production voucher (PV-...). parent_order_id = the voucher a sub-assembly is built for. | parts, plants, production_schedules, projections |
| `serial_number_assignments` | Serial number ranges given to a voucher. | plants, production_orders |

## Stock

| Table | What one row is | Links to |
|---|---|---|
| `finished_goods_inventory` | Finished goods booked in after OQC, one lot per voucher. | parts, plants, production_orders |
| `kit_feedback` | A difference production found in a kit, for the store to accept or reject. | kit_items, parts, plants, production_orders, stock_ledger |
| `kit_items` | One part in a kit: issued by store, received (counted) by production. | kit_preparation, parts |
| `kit_preparation` | The kit the store sends to production for a voucher. | plants, production_orders |
| `kit_returns` | Parts returned from the line to the store against a kit item. | kit_items, plants |
| `material_movement_log` | Legacy log of material requests (log_material_movement). | parts |
| `material_requests` | Extra material asked for by production outside the kit. | parts, plants, production_orders |
| `stock_balance` | Current quantity per part and location, kept equal to the ledger sum by trigger. | parts, plants, stock_locations |
| `stock_holds` | Stock reserved for a voucher until its kit is issued (sync_voucher_holds). | parts, plants, production_orders, stock_locations |
| `stock_ledger` | Every stock movement, append-only. The single source of truth for quantities. | parts, plants, stock_locations |
| `stock_to_confirm` | A part whose stock from before the ERP is not counted yet, with the old figure. Leaves the list when the store counts it. | parts, plants |
| `stock_locations` | MAIN / QUAR / REJECT store of a plant. | plants |

## Purchase

| Table | What one row is | Links to |
|---|---|---|
| `container_materials` | Parts packed in an import container. | import_containers, parts |
| `grn` | Goods received note: a delivery against a PO or without one. | import_containers, plants, purchase_orders, vendors |
| `grn_items` | One part received on a GRN, with IQC outcome. | grn, parts, purchase_order_items |
| `grn_variance_resolutions` | How a store receiving difference was resolved. | grn_items, plants, stock_ledger |
| `import_containers` | An import container and its shipping milestones. | purchase_orders |
| `purchase_order_items` | One part on a PO; received quantity kept by trigger from GRNs. production_plan_id = the plan it was ordered for; closed_at = the pending quantity was given up. | parts, production_plans, purchase_orders |
| `po_wire_details` | The wires of a wire set as they were when the PO was approved. Information only: no price, no stock. | purchase_order_items, parts |
| `purchase_orders` | A purchase order to a vendor. | plants, projections, vendors |

## Quality

| Table | What one row is | Links to |
|---|---|---|
| `capa` | Corrective / preventive action, internal or against a vendor. | grn_items, line_rejections, parts, plants, production_orders, vendors |
| `customer_complaint_parts` | Parts involved in a customer complaint. | customer_complaints, parts, vendors |
| `complaint_repair_parts` | A part used to repair a customer's unit. A repaired complaint cannot be closed without it. A record only: it does not move stock. | customer_complaints, parts |
| `customer_complaints` | A complaint from a customer. | capa, customers, parts, plants |
| `line_rejections` | Parts rejected on the line during production. | employees, parts, plants, production_orders, vendors |
| `pqc_reports` | In-process (PQC) inspection report of a voucher. | plants, production_orders |
| `rca_reports` | Root-cause analysis report. | capa |
| `vendor_notifications` | Quality-claim mail to a vendor (sent by the send-vendor-notifications function). | capa, plants, vendors |

## Sales

| Table | What one row is | Links to |
|---|---|---|
| `dispatch_lines` | What went out on a dispatch: product, pieces, packing, and the customer PO it is for. `from_stock` is what was taken out of the ready stock. | dispatch_orders, parts, customer_pos |
| `dispatch_order_items` | Finished-goods lots on a dispatch. | dispatch_orders, finished_goods_inventory |
| `dispatch_orders` | A dispatch to a customer. The invoice number may be added later. | customer_warehouses, customers, plants |
| `spare_order_items` | One part on a spare order. | parts, spare_orders |
| `spare_orders` | An order for spare parts. | customers, plants |

## Files

Files lie in the storage buckets; a record keeps the path. The view `erp_files` lists all of them with their readable
name, folder and record, and runs with the access of the signed-in person. `certificate_files()` gives administrators the
owner of a vendor's or customer's certificate. `search_files()` and `search_everything()` answer the box in the top bar; both
compare with `search_rank()`.

A file deleted on the Files page moves to the table `file_bin`: it stays in its store, and `refs` remembers where it was shown
(`file_places()` lists every column with a path), until it is put back or deleted for good. Administrators only.

## R&D

| Table | What one row is | Links to |
|---|---|---|
| `npd_benchmarks` | Competitor benchmarks of an NPD project. | npd_projects |
| `npd_bom_materials` | Draft BOM lines of an NPD project (before it becomes a part). | npd_projects, parts, vendors |
| `npd_projects` | A new product development project. | customers, parts |
| `npd_sample_tracking` | Samples sent / received for an NPD project. | npd_projects |
| `ics` | One IC in the component library, with its chipset. | ic_categories, chipsets |
| `model_ics` | An IC used on a model, or its alternate. | parts, ics |
| `software_releases` | One software version of a model or of a brand code, for one IC. | parts, ics |
| `chipsets` | A family of ICs that takes the same software tools, such as MV Silicon or AB. | — |
| `chipset_tools` | One way to load software into a chipset: a PC tool with its version and steps, or a way without a PC. | chipsets |
| `chipset_tool_files` | A file of a tool (the EXE, a driver). Files over 20 MB are kept in parts. | chipset_tools |
| `model_ic_tools` | The ways a product uses for one IC. No row means every way of the chipset. | model_ics, chipset_tools |
| `wires` | The details of a wire (Y code) as on its specification sheet: both ends, sequence, colours, length, gauge. What was only read from old text is listed in `unverified`. Written by wire_make(), wire_use() and wire_replace(). | parts, wire_connectors |
| `wire_connectors` | The connectors to choose from, such as 4 Pin 201, and TT for a bare end. | — |
| `wire_text_issues` | Old wires whose name and text say different things. | parts |
| `wire_decisions` | Who chose to use an old wire, make a new one or replace one, what was asked for and which wires were shown. | parts, ecns |
| `wire_settings` | One row: within how many mm a wire counts as very close. | — |
| `wire_sets` | A C code that is a wire set. | parts |
| `wire_set_lines` | One wire inside a wire set: usage, Y code, quantity per set. | wire_sets, parts |
| `ecn_set_swaps` | A wire set whose wire an ECN replaces. | ecns, wire_sets |
| `part_notices` | "Updated": a wire was replaced or got longer. Shown as a yellow bar until the old stock is used and 30 days are over; the row stays. | parts, ecns |
| `part_notice_reads` | Who has read a notice. | part_notices |

## HR

| Table | What one row is | Links to |
|---|---|---|
| `attendance` | Daily attendance of an employee. | employees |
| `employee_skills` | Employee x skill with level. | employees, skills |
| `employee_training` | Employee x training attended. | employees, training_programs |
| `employees` | An employee. | — |
| `payroll` | Monthly payroll of an employee. | employees |
| `performance_reviews` | Performance review of an employee. | employees |
| `skills` | Skill catalogue. | — |
| `training_programs` | A training programme. | — |

## Completing wires and no double entries (26 Dec 2026)

- `wire_save_details()` fills missing details of a Y code. R&D may fill what is unknown or unchecked; a known detail is corrected only by
  somebody who may approve, with a reason, as the next revision. `wire_text_issues.settled_at` marks a name that no longer disagrees.
- `wire_match()` compares from the first detail that is known. `wire_match_many()` does it for every line of an uploaded sheet.
- `doc_key()` makes one number out of every way of writing it. `customer_po_save()` compares with it, so a customer's PO cannot be entered twice.
- `po_twins()`, `customer_po_twins()`, `invoice_twins()` find the same order, the same PO under another number, and an invoice received before.
  `plan_create_pos()` refuses an identical open order unless it is sent with `again: true`.

## Urgent tasks, the day at a glance, prices (26 Dec 2026)

- `team_tasks.is_urgent`: on top of every list. Set with `team_task_urgent()`, in the form, or when a task is added whose text says so (`says_urgent()`).
- `today_board()`: late, short and coming in seven days, for the departments that have to do with it.
- `price_rises()` compares a price with the last order of the same part in the same currency, or with the price of the part. `po_price_rises()` does it for whole orders.

## Receiving any quantity, the invoice of a dispatch (26 Dec 2026)

- `grn_split()` lays what came in over the PO on the paper and the other open POs of the vendor for that part, and only reads. `grn_receive()` saves one delivery: one GRN per PO,
  tied by `grn.delivery_id`, all or nothing; a second click makes nothing new.
- `purchase_order_items.received_percent`, `over_quantity`, `over_percent` are worked out by the database. `po_received()` gives them for whole POs.
- `receiving_settings`: one row. When closing a small rest is suggested (5 %), and when a very large quantity is asked once more.
- `dispatch_orders.invoice_path`: our invoice as a file in the bucket `dispatch-invoices`, read by those who open the page of the dispatches.
- `dispatch_orders.delivery_note_number`, `delivery_note_path`: the delivery note of a dispatch and its file in the bucket `dispatch-notes`.
