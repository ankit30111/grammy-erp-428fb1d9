import jsPDF from 'jspdf';
import { format } from 'date-fns';
import { PAPER, setLetters, widthOf, wrap, write } from '@/lib/paper';

export interface PDFGenerationOptions {
  filename?: string;
  title?: string;
  orientation?: 'portrait' | 'landscape';
  format?: 'a4' | 'letter';
}

export class PDFGenerator {
  private pdf: jsPDF;
  private pageWidth: number;
  private pageHeight: number;
  private margin: number = 20;
  private currentY: number = 20;

  /** `letters` come from loadLetters(): they have the rupee sign, the built-in ones do not. */
  constructor(letters: string[], options: PDFGenerationOptions = {}) {
    this.pdf = new jsPDF({
      orientation: options.orientation || 'portrait',
      unit: 'mm',
      format: options.format || 'a4',
      compress: true
    });
    setLetters(this.pdf, letters);

    this.pageWidth = this.pdf.internal.pageSize.getWidth();
    this.pageHeight = this.pdf.internal.pageSize.getHeight();
  }

  private font(size: number, weight: 'normal' | 'bold' = 'normal') {
    this.pdf.setFontSize(size);
    this.pdf.setFont(PAPER, weight);
  }

  /** What is written ends here: the footer is below. */
  private get bottom() { return this.pageHeight - 24; }

  /** Starts a new page when what follows would not fit. */
  keepRoom(height: number) { if (this.currentY + height > this.bottom) this.addPage(); }

  // Add company header
  addCompanyHeader(companyName: string = "Grammy Electronics") {
    this.font(20, 'bold');
    write(this.pdf, companyName, this.margin, this.currentY + 8);

    // Subtitle
    this.font(10);
    write(this.pdf, 'Manufacturing Management System', this.margin, this.currentY + 15);

    this.currentY += 22;
    this.addLine();
  }

  // Add document title
  addDocumentTitle(title: string, documentNumber?: string) {
    this.currentY += 3;
    this.font(10);
    const dateText = `Generated: ${format(new Date(), 'dd-MM-yyyy HH:mm')}`;
    const right = this.pageWidth - this.margin, dateWidth = widthOf(this.pdf, dateText);
    write(this.pdf, dateText, right, this.currentY, 'right');

    this.font(16, 'bold');
    write(this.pdf, title, this.margin, this.currentY);
    const titleEnd = this.margin + widthOf(this.pdf, title) + 10;

    if (documentNumber) {
      this.font(12);
      const number = `#${documentNumber}`, fits = titleEnd + widthOf(this.pdf, number) + 5 < right - dateWidth;
      if (!fits) this.currentY += 7;
      write(this.pdf, number, fits ? titleEnd : this.margin, this.currentY);
    }

    this.currentY += 6;
    this.addLine();
  }

  // Add section header
  addSectionHeader(title: string) {
    this.keepRoom(28); // never alone at the end of a page
    this.currentY += 5;
    this.font(12, 'bold');
    write(this.pdf, title, this.margin, this.currentY);
    this.currentY += 8;
  }

  // Add key-value pairs
  addKeyValuePairs(data: Array<{ label: string; value: string }>, columns: number = 2) {
    const columnWidth = (this.pageWidth - 2 * this.margin) / columns, step = 4;

    for (let i = 0; i < data.length; i += columns) {
      const row = data.slice(i, i + columns).map((item) => {
        this.font(9, 'bold');
        const label = `${item.label}:`, labelWidth = widthOf(this.pdf, label) + 3;
        this.font(9);
        const room = columnWidth - labelWidth - 4;
        // a line to sign on is made shorter, it does not go on below
        if (/^_+$/.test(item.value)) return { label, labelWidth, lines: wrap(this.pdf, item.value, room).slice(0, 1) };
        return { label, labelWidth, lines: wrap(this.pdf, item.value, room) };
      });
      const extra = (Math.max(...row.map((r) => r.lines.length)) - 1) * step;
      this.keepRoom(extra);
      row.forEach((r, c) => {
        const x = this.margin + c * columnWidth;
        this.font(9, 'bold');
        write(this.pdf, r.label, x, this.currentY);
        this.font(9);
        r.lines.forEach((l, n) => write(this.pdf, l, x + r.labelWidth, this.currentY + n * step));
      });
      this.currentY += 8 + extra;
    }
    this.currentY += 1;
  }

  /** Text over the whole width: a note, the terms. It goes on over the page when it is long. */
  addText(paragraphs: string[]) {
    this.font(9);
    paragraphs.forEach((p) => {
      wrap(this.pdf, p, this.pageWidth - 2 * this.margin).forEach((l) => { if (this.currentY > this.bottom) { this.addPage(); this.font(9); } write(this.pdf, l, this.margin, this.currentY); this.currentY += 4; });
      this.currentY += 2;
    });
    this.currentY += 3;
  }

  /** What is inside a wire set: a short block for each wire. A block never breaks over two pages. */
  addWireSet(title: string, lines: { no: number; head: string; qty: string; end1: string; end2: string; body: string }[]) {
    const left = this.margin, width = this.pageWidth - 2 * this.margin, pdf = this.pdf, step = 3.6;
    this.keepRoom(24); pdf.setTextColor(0, 0, 0); this.font(9, 'bold');
    wrap(pdf, title, width).forEach((t) => { write(pdf, t, left, this.currentY + 4); this.currentY += 4; }); this.currentY += 3;
    lines.forEach((l) => {
      this.font(8, 'bold'); const head = wrap(pdf, l.head, width - 12 - widthOf(pdf, l.qty));
      this.font(8); const text = [l.end1, l.end2, l.body].flatMap((t) => wrap(pdf, t, width - 10)), h = 7 + (head.length - 1 + text.length) * step; this.keepRoom(h);
      pdf.setDrawColor(210, 210, 210); pdf.line(left, this.currentY, left + width, this.currentY);
      this.font(8, 'bold'); write(pdf, String(l.no), left + 1, this.currentY + 4); head.forEach((t, i) => write(pdf, t, left + 8, this.currentY + 4 + i * step)); write(pdf, l.qty, left + width, this.currentY + 4, 'right');
      this.font(8); text.forEach((t, i) => write(pdf, t, left + 8, this.currentY + 4 + (head.length + i) * step)); this.currentY += h;
    });
    this.currentY += 4;
  }

  /** A table. Long text goes on in the next line of its cell, a row never breaks over two pages, and the headings come again on every page. */
  addTable(headers: string[], rows: string[][], options: {
    headerBg?: [number, number, number];
    cellPadding?: number;
    fontSize?: number;
    /** How wide the columns are against each other; all the same when left out. */
    widths?: number[];
  } = {}) {
    const { headerBg = [52, 73, 94], cellPadding = 2, fontSize = 8, widths = headers.map(() => 1) } = options;
    const tableWidth = this.pageWidth - 2 * this.margin, sum = widths.reduce((a, b) => a + b, 0), step = fontSize * 0.45;
    const cols = widths.map((w) => (w / sum) * tableWidth), left = cols.map((_, i) => this.margin + cols.slice(0, i).reduce((a, b) => a + b, 0));
    const lay = (cells: string[]) => { const lines = cells.map((c, i) => wrap(this.pdf, String(c), cols[i] - 2 * cellPadding)); return { lines, h: 8 + (Math.max(...lines.map((l) => l.length)) - 1) * step }; };
    const print = ({ lines }: ReturnType<typeof lay>) => lines.forEach((cell, i) => cell.forEach((t, n) => write(this.pdf, t, left[i] + cellPadding, this.currentY + 5 + n * step)));

    let top = 0;
    const head = () => {
      this.font(fontSize, 'bold'); const h = lay(headers); top = this.currentY;
      this.pdf.setFillColor(...headerBg); this.pdf.rect(this.margin, top, tableWidth, h.h, 'F');
      this.pdf.setTextColor(255, 255, 255); print(h); this.currentY += h.h;
      this.pdf.setTextColor(0, 0, 0); this.font(fontSize);
    };
    /** The frame and the lines between the columns, for the part of the table on this page. */
    const frame = () => {
      this.pdf.setDrawColor(200, 200, 200); this.pdf.rect(this.margin, top, tableWidth, this.currentY - top);
      left.slice(1).forEach((x) => this.pdf.line(x, top, x, this.currentY));
    };

    head();
    rows.forEach((row, n) => {
      const r = lay(row);
      if (this.currentY + r.h > this.bottom) { frame(); this.addPage(); head(); }
      if (n % 2 === 0) { this.pdf.setFillColor(249, 249, 249); this.pdf.rect(this.margin, this.currentY, tableWidth, r.h, 'F'); }
      print(r); this.currentY += r.h;
    });
    frame();
    this.currentY += 6;
  }

  // Add line separator
  addLine() {
    this.pdf.setDrawColor(200, 200, 200);
    this.pdf.line(this.margin, this.currentY, this.pageWidth - this.margin, this.currentY);
    this.currentY += 5;
  }

  // Add new page
  addPage() {
    this.pdf.addPage();
    this.currentY = 20;
  }

  /** The foot of every page. Call it last, when all pages are there. */
  addFooter(text: string = '') {
    const footerY = this.pageHeight - 15, pages = this.pdf.getNumberOfPages();

    for (let n = 1; n <= pages; n++) {
      this.pdf.setPage(n);
      this.font(8);
      this.pdf.setTextColor(128, 128, 128);
      write(this.pdf, `Page ${n} of ${pages}`, this.pageWidth - this.margin, footerY, 'right');
      if (text) write(this.pdf, text, this.margin, footerY);
      this.pdf.setDrawColor(200, 200, 200);
      this.pdf.line(this.margin, footerY - 5, this.pageWidth - this.margin, footerY - 5);
    }
  }

  // Save PDF
  save(filename: string) {
    this.pdf.save(filename);
  }

  // Get PDF as blob
  getBlob(): Blob {
    return this.pdf.output('blob');
  }

  // Get PDF as data URL
  getDataURL(): string {
    return this.pdf.output('dataurlstring');
  }
}
