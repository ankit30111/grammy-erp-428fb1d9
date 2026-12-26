# Working on Grammy ERP

Read this first. It says what exists already, so that nothing is built twice.

## One place for each thing

Before adding a page, a form, a list or a database function, look for the one that does something like it
and extend that one. Links from other pages may lead to it; a second screen for the same work may not exist.

| Thing | The only place | Other pages |
|---|---|---|
| Projections: add, change, cancel | `/projection` (grid cell or the form on top) | The button in the top bar opens it |
| A customer's confirmed PO | `/customer-pos`, by hand or from its file (`CustomerPoForm.tsx`). By PO or by product; rows below in `PoLines.tsx` | The projection cell opens the same form |
| What we build next | `/plans`, `/plans/:id` | The projection cell and each product of a customer PO open the same form. A plan may exist before the parts list (`noPartsList`). It needs its month (`MonthDate`), the date may follow (`day_known`): print it with `whenOf()`. Several ticked POs: one plan per product (`PlanMany.tsx`) |
| Which customer PO a plan is for, closing a plan | `/plans/:id` (`Plans/PlanPos.tsx`) | The customer PO links to a plan too, only of the same product. A plan's quantity is a target, never a limit |
| Which PO is served first | The order they were received: PO date, then number. `byReceived()` and `po_order()` in the database, for dispatch, ready stock and plans | Never by delivery date |
| What went to a customer | `/sales?tab=dispatch` (`Dispatch/Dispatches.tsx`, form `DispatchForm.tsx`), by the open POs, with or without an invoice; its file: `InvoiceFile.tsx`, bucket `dispatch-invoices`; the paper beside the form: `PaperLines.tsx`, `Paper/PaperSide.tsx`, `lib/intake/packingList.ts`, bucket `dispatch-notes` | The customer PO opens the same form. `customer_po_progress()` says what is dispatched, left, ready and not planned |
| Ready stock and the production of a day | `/finished-goods` (`Dispatch/ReadyStock.tsx`, form `EntryForm.tsx`) | Ready stock goes to the earliest plans first (`plan_cover()`): only the rest is to build. Finished goods are lots, boards and packs are in the store's ledger; `ready_stock()` reads both |
| What is short | `/purchase?tab=material-shortages`, for plans, without a plan (`for=none`, `loose_lines()`: customer POs, bought parts sold as they are, spare orders, vouchers) or for projections | Source and vendor are only read there: they belong to the part and change by an ECN or a 4M change |
| Making a PO | `/purchase?tab=create-po` (`CreatePo.tsx`), from shortages or by hand, imports too | |
| All purchase orders: sort, by plan or container | `/purchase?tab=purchase-orders` (`PurchaseOrderRegister.tsx`) | Plans link to it with `plan=` |
| One purchase order: approve, reject, change, PDF, remind, close short | `PurchaseOrderWindow.tsx` | Opened by Approvals and by Purchase |
| A container's number and dates | `/container-tracking` | A linked plan follows by trigger |
| A wire (Y code): new, use an old one, replace one | `/rnd?tab=wires` (`Wires/WiresTab.tsx`; new and edit in `WireWindow.tsx`, spec sheets from Excel, PDF or photo in `WireUpload.tsx`, read by `lib/wireSheet.ts`). The database compares (`wire_match`) and a person decides | Choosing category Y in the new-part form leads there. Missing details are filled in directly (`wire_save_details`); a longer length and a replacement are ECNs |
| What is inside a wire set (C code) | `/rnd?tab=wires&view=sets` (`Wires/WireSets.tsx`) | PO, PDF, Excel, GRN and IQC show it with `PoWireLines`, from the copy saved when the PO was approved |
| Software of a product, per IC | R&D, the model's Versions & brands (`PLM/Software.tsx`) | Finished goods and the production voucher show and download it (`Parts/ModelSoftware.tsx`) |
| ICs, chipsets, and the PC tools that load software | `/rnd/ics`, tabs Components and Software tools | "ICs used" on a product picks from it |
| Counting stock, old stock too | `/store?tab=stock-reconciliation` | |
| Where the stock of a part went | `/store?tab=inventory`, click the part | |
| Receiving material | `/grn`. What came in is laid over the POs by `grn_split()` and saved by `grn_receive()`: one GRN per PO, tied by `grn.delivery_id` (`hooks/useReceive.ts`, `PPC/ReceiveSplit.tsx`) | Any quantity is accepted. The PO on the paper first, then PO date and number |
| How far a PO is received | `purchase_order_items.received_percent`, `over_quantity`, `over_percent`, `po_received()` | PO window and list |
| What waits for somebody | `my_tasks()` in the database | Dashboard, bell, menu numbers |
| Any uploaded file: find, look at, download, delete | `/files` (`Files.tsx`), from the view `erp_files` | Files are added and replaced where they belong. Administrators delete here: `files_delete()` puts a file into `file_bin` ("Deleted"), from there it goes back or is removed for good. A new file store needs its branch in `erp_files`, a new column with a path its line in `file_places()` |
| A question in plain words | `/ask` (`src/lib/ask`), see "Ask the ERP" below | |
| CCL (critical component) and India / China | They belong to the part: its form, or many at once with ticks on Parts and "Mark parts" in a BOM | Every part code is printed with `<PartCode code=…>` (`Parts/PartMarks.tsx`), which shows them by colour and flag. The rule for new parts is `part_categories.ccl_words`. Violet (`ccl`) is used for nothing else |
| Work instruction and workflow chart of a finished good | The part's window, Documents (`Parts/WorkFiles.tsx`) | The edit form opens the same window. Big files go through `src/lib/bigFile.ts` |
| CRS of a product | R&D, the product's CRS tab (`PLM/CrsTab.tsx`) | The Claude connector fills the same fields (`get_crs`, `fill_crs`). After a change to `crsFields.json` copy it to `supabase/functions/erp-mcp` and run `node scripts/check-connector.mjs` |
| A new customer or vendor | Their own page (Customers, Vendors) | Only administrators may also add one from inside another form (the customer PO has it). Everybody else is sent to the page |
| Filling a form from a printed sheet (PDF or photo) | `components/Paper/Paper.tsx` with `readPo.ts` | Used by the customer PO, both GRN forms (vendor's invoice) and Receive complaint (return challan). A form that is typed from paper gets the same: read, show beside the picture, the person saves |
| The ERP on a phone, files shared from WhatsApp | `/android` (shows the live site), `public/sw.js`, `manifest.webmanifest`, `src/lib/phoneApp.ts` | `sw.js` never stores pages, code or figures. Keep it that way |
| Text on a printed paper (PO, voucher, labels, ID cards) | `src/lib/paper.ts` (`write`, `wrap`, `fitLines`) | Never `doc.text` with helvetica for data: it has no ₹ or Ω. A date or address that is not known is never invented. After a change run `node scripts/check-papers.mjs` |
| The lines of a printed table of goods | `itemsOf()` in `lib/intake/items.ts` | Columns by their headings, checked against the printed total. A quantity that is not certain stays empty |
| Dropping, pasting or uploading any file | `components/Intake/Intake.tsx`, everywhere | Files wait in `lib/intake/tray.ts` until they are used or left out. It reads the file, says what it is (`lib/intake/what.ts`, rules only) and hands it to the page that works with it (`useHanded`). A new kind of file: a rule, a line in `WORK`, `useHanded` on its page. Then run `node scripts/check-intake.mjs` |
| Is this entered already? | `useTwins.ts` with `po_twins`, `customer_po_twins`, `invoice_twins`, `wire_match` | A form that can be filled twice from the same paper asks one of these |
| Many files at once | `usePaperStack` (one form after the other), `CustomerPoStack`, `BulkFiles` (files of parts), `WireUpload` | Every file input that fills a form is `multiple` |
| Ticks in a list, many files at once, a list as Excel | `useTicks()` (Shift ticks all in between), `TickBar` and `ExcelButton` (`ui/list-tools.tsx`), `saveMany()` and `saveList()` (`lib/bulk.ts`) | Every new list gets them without being asked: search, sorting, Excel, and ticks wherever something can be done with many rows |
| What comes after a step | `src/lib/next.ts` (`NEXT`), shown by `shell/NextStep.tsx` | A form that finishes a step calls `offerNext(NEXT…)` instead of a toast |
| Rows pasted from Excel | `usePasted()` in the list (`hooks/usePasted.ts`), read by `lib/intake/pasted.ts` | Pasted where no list is open, they go through Intake |
| Late, short, coming this week | `today_board()`, on the dashboard (`Dashboard/Today.tsx`) | |
| A price above the last one | `price_rises()`, `po_price_rises()`, shown by `Purchase/PriceRise.tsx` | |
| A message to a vendor | `Purchase/VendorMessage.tsx` (WhatsApp, the person sends it) | |
| Labels and scanning | `lib/labels.ts`, `Parts/Labels.tsx`, `Intake/Scanner.tsx`; the QR code holds `/p/<part code>` | |
| Urgent tasks | `team_tasks.is_urgent`; the words are in `says_urgent()` and `saysUrgent()`: change both | |
| Finding anything | The search box (Ctrl K): `search_everything()`, `search_files()` and `src/components/Search/places.tsx` | |

## Screens

- Every calculation is done in the database. Screens show and ask, they do not work figures out again.
- A record opens in a window with `nav={<RecordNav … />}` on `DialogContent`: arrows and the ← → keys go to the
  record before and after. The window stays, its body has `key={id}`, so nothing typed for one record reaches the next.
- `useSafeClose` warns before typed work is lost. `useAsked("open" | "new")` opens a record from a link.
  `showRow(id)` brings the list back to it (rows carry `data-row`). Long forms: `<DialogFooter sticky>`.
- Use what is there: `Segmented`, `SearchPick`, `QtyInput` (decimals), `EmptyState`, `Loading`, `TableEmpty`, `Badge`
  (prints a status as words), `PageHeader` (sets the browser tab), `TabBar`, `SortHead` (a heading that sorts).
- A list that can grow has a search box, `SortHead` with `sortRows()` (`src/lib/sortRows.ts`) and `ExcelButton` with only what that person sees on the page. Ticks only where something can be
  done with many rows. The employee export never holds ID numbers, bank, salary, date of birth, address or phone.
- Every search box compares with `find()` from `src/lib/find.ts` (J6 finds JA-006, recieve finds receive), never with `includes()`.
  Show `<CloseNote>` above the list. `public.search_rank` holds the same rules for Ctrl K: change both, then run
  `node scripts/check-search.mjs` and `node scripts/local-db.mjs`.
- Few steps, plain words, no jargon. Undo or a second click instead of "Are you sure?". It has to work on a phone.
- An IQC checklist is opened and downloaded only through `loadPartDoc()`: it prints the CCL band on it (`src/lib/partSheet.ts`).
- Never show a made-up or empty figure. If it cannot be worked out, leave it out.

## Ask the ERP

A question is read by the app itself: `understand.ts` finds codes, vendors, customers, people and names, `compose.ts` puts the
SQL together from subject, filters and the way to look at it. It answers only when it has used every word that means something;
otherwise it says so. `library.ts` holds worked examples for questions that need more than that. Only what is left goes to the AI
(`engine.ts`: Gemma 4 E2B in the browser, files in `/ai` on the hosting, see `docs/HOSTING.md`). The AI never writes SQL and never
states a figure: it says the question again in standard words (`schema.ts`), `agrees()` checks that nothing got lost, and every
value is taken from the person's own words. A question that was read wrongly: add the word to `words.ts` or an example to
`library.ts`, then run `node scripts/check-ask.mjs` and `node scripts/local-db.mjs`. The questions people asked and their thumbs
are in `ask_log`. The queries run through `ask_erp()`, which only reads, only the views of the schema `ask`, with the person's rights.

## Reading a customer's PO

The file is read in the browser, never sent to a service. `src/lib/po/openFile.ts` opens it, `scan.worker.ts` reads scans
with a small open model (PP-OCRv6 tiny, Apache 2.0; files in `public/reader`), `readPo.ts` finds the fields. After a change
there run `node scripts/check-po-reader.mjs`. Add a made-up PO to its samples for a new layout, never a real one.

## Database

- Changes are SQL files in `supabase/migrations`, run by hand in the Supabase SQL editor. Try them first in a
  transaction that is rolled back. There are no automatic backups on the free plan.
- Parts, BOMs, sub-assemblies, products, customers and vendors are never deleted. Stock changes only through the
  ledger (`post_stock_movements`), never by hand.
- `node scripts/local-db.mjs` rebuilds the whole database on this computer from the migrations (4 seconds) and
  checks the purchase order rules with real access rights. It never touches the live database.
- `docs/DATABASE.md` describes every table. A new table also needs a comment, access rules and a place in
  `AREAS` in `SystemCheck.tsx`.

## Publishing

See `docs/HOSTING.md`. This repository is public: no passwords, no bank details, no vendor or customer data in it.
