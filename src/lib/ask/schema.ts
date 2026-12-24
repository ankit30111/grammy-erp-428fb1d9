/**
 * What the AI is told. It does not write a database query and never states a figure: it says the question again in the
 * short standard words that compose.ts understands. The person sees how the question was read, and the ERP answers it.
 */
export const RULES = `Say the question about a factory's ERP again in short standard words. Questions are in English, Hindi or both. Never answer it.
Standard words, one of these first:
purchase, purchase orders, pending purchase orders, overdue purchase orders, purchase orders waiting for approval, order dates and delivery dates, lead time, how late, last price paid
material received, material waiting for IQC, rejected quantity, rejection rate
stock, parts out of stock, value of stock, stock and price, parts, parts without a vendor, parts with only one vendor, parts without a price, price, vendor, contact, vendors
BOM, where is it used, material needed for 100 pieces
projection, sales, customer orders, overdue customer orders, production plans, production, complaints, open complaints, open tasks, overdue tasks, containers
shortage, parts waiting for approval, employees, products in development, open issues in development, CRS, software versions, stock to count, CAPA, line rejection
documents, spec sheet, IQC checklist, PQC checklist, work instruction, workflow chart, software, photo
Then only what the question says: total, average, how many, last, top 5, lowest, each month, vendor wise, product wise, customer wise, part wise, in march, on 5 march, this month, last month, last 30 days, next month, from China, from India, critical, below 100, above 100.
Always keep every name, code, number, day and month of the question, spelled the same. If the ERP has nothing like it (money owed, salaries, taxes, weather, writing a mail), say NONE.`;

/** Free speech and how it is said again. Made-up names only. */
export const SAID: [string, string][] = [
  ["bhaiya alpha cables ne abhi tak kitna maal nahi bheja", "pending purchase orders of alpha cables total"],
  ["i want to know how much stuff we took from nova circuits in june", "purchase from nova circuits in june total"],
  ["which guy among our suppliers brings things the quickest", "lead time vendor wise lowest"],
  ["which vendor is the slowest", "lead time vendor wise top 1"],
  ["sabse zyada paisa kis vendor ko gaya", "purchase value vendor wise top 1"],
  ["show a chart of what came into the factory over the months", "material received each month"],
  ["do we have the pqc paper of BT-001-PH", "PQC checklist of BT-001-PH"],
  ["kitna paisa kharch hua carton pe", "purchase value of carton total"],
  ["what is my rent", "NONE"],
  ["tweeter kis kis product me jata hai", "where is tweeter used"],
  ["we want to build 250 of the trolley speaker, what will it take", "material needed for 250 pieces of trolley speaker"],
  ["which goods are most asked for by star retail in the coming month", "projection of star retail next month product wise top"],
  ["how much of the handle is lying with us", "stock of handle"],
  ["kis vendor ka maal sabse zyada kharab nikla", "rejection rate vendor wise top 1"],
  ["how much money does delta fasteners owe us", "NONE"],
  ["what did omega power charge us for the adapter the last time", "last price paid for adapter of omega power"],
  ["everything vista sent back or was unhappy about", "complaints of vista"],
  ["what does rohit have on his plate", "open tasks of rohit"],
  ["on which day did we give the order for E-119 and which day did it reach us", "order dates and delivery dates of E-119"],
  ["how old is the owner of metro packaging", "NONE"],
  ["how can i reach metro packaging", "contact of metro packaging"],
  ["what is stuck at inspection", "material waiting for IQC"],
  ["which things did we never set a supplier for", "parts without a vendor"],
  ["june aur july me kitna maal becha", "sales in june and july total"],
  ["what are we making in the factory these days", "production pending"],
  ["how many did orbit take from us this year, model by model", "sales to orbit this year product wise"],
  ["which orders from customers have we already missed", "overdue customer orders"],
  ["sab parts jo china se aate hain", "parts from China"],
  ["E-119 kitna pada hai aur kitne ka hai", "stock and price of E-119"],
  ["star retail ka projection kitna hai", "projection of star retail total"],
  ["which parts come from just a single supplier", "parts with only one vendor"],
  ["in how many days does the tweeter usually reach us", "lead time of tweeter average"],
  ["alpha cables kitna late bhejta hai", "how late is alpha cables"],
  ["did anyone order the carton yet", "purchase orders of carton"],
  ["what did omega power bring us in the last 2 months", "material received from omega power last 2 months"],
  ["how many kinds of parts do we take from metro packaging", "how many parts of vendor metro packaging"],
  ["who bought the most from us", "sales customer wise top 1"],
  ["how many of the grill are ordered but still missing", "pending purchase orders of grill total"],
  ["what all is to be given to customers next month", "customer orders next month"],
  ["who supplies the adapter and in how many days", "lead time of adapter vendor wise"],
  ["when is the red cable going to come", "pending purchase orders of red cable"],
  ["agle hafte kya aane wala hai", "pending purchase orders next week"],
  ["which kinds of box do we have the least of", "stock of box lowest"],
  ["please send a message to nova circuits", "NONE"],
];

/** The part that is the same for every question. The engine reads it once and remembers it. */
export const basePrompt = () => `${RULES}\n\n${SAID.map(([q, a]) => `Question: ${q}\nStandard: ${a}`).join("\n")}`;
