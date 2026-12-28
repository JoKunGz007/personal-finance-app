import type { PageText, TextItem } from "@/lib/masked-diagnostics";
import { SYNTHETIC_GLYPH_ADVANCE } from "./synthetic-pdf";

// Invented synthetic geometry for contract versions scb-layout-v1 and kbank-layout-v1.
//
// Per docs/FIXTURE_POLICY.md every value and coordinate here is made up. The layouts were
// learned from masked structural dumps (D-035), and a dump's coordinates are deliberately
// **not** transcribed: the column positions below are chosen to be readable, the money
// columns are placed far closer together than a real statement prints them so the
// tolerance is actually stressed, and every amount, balance, date, channel and
// description is fictional.
//
// What does follow the real documents is the *structure*, because that is the whole point
// of having read the dumps: two right-aligned money sub-columns under one slash-joined
// heading, a brought-forward pseudo-row repeated per page, KBANK's three-line heading
// block and hyphen date separator, SCB's combined date-and-time run and `DESC :` marker,
// and the two different summary encodings. Heading words are the bank's boilerplate, not
// statement content.

// Money runs carry an explicit `width` so their right edges land exactly where a
// right-aligned column would put them — the reader's money geometry is entirely about
// right edges, so a fixture that omitted widths would prove nothing about it.
//
// The advance comes from the PDF generator rather than being chosen here. These fixtures
// are rendered into real PDFs and read back through pdf.js (tests/e2e/statement-pdf.spec.ts),
// and pdf.js reports the *rendered* width — so a fixture that invented its own advance
// would place a column at one right edge and have the browser find it at another, with
// the error growing with the length of the figure. That is precisely the failure the
// right-edge rule exists to catch, and it would have shown up only in a browser.
const GLYPH = SYNTHETIC_GLYPH_ADVANCE;

function rightAligned(str: string, rightEdge: number, y: number): TextItem {
  const width = str.length * GLYPH;
  return { str, x: rightEdge - width, y, width };
}

// ---------------------------------------------------------------------------
// SCB
// ---------------------------------------------------------------------------

const SCB = {
  headingY: 700,
  thaiMirrorY: 690,
  carryForwardY: 670,
  firstRowY: 650,
  rowPitch: 24,
  detailOffset: 9,
  footerY: 300,
  summaryY: 120,
  // Spaced so that no run's rendered width reaches the next run's x: pdf.js merges
  // near-adjacent runs on a line and offers no way to turn it off, and a merged run
  // destroys the grammar (GOTCHAS).
  columns: { date: 40, time: 75, code: 115, channel: 145, money: 200, balance: 290, description: 380 },
  codeX: 120,
  channelX: 150,
  // The two money columns, as right edges. Real ones sit much further apart; these are
  // close enough to matter and still clear of COLUMN_EDGE_TOLERANCE.
  debitEdge: 240,
  creditEdge: 265,
  balanceEdge: 330,
  markerX: 350,
  descriptionX: 400,
  carryForwardX: 60,
  summaryLabelX: 50
} as const;

export type ScbRow = {
  dateTime: string;
  code: string;
  channel: string;
  debit?: string;
  credit?: string;
  balance: string;
  description: string;
  detail?: string;
  // Prints the figure in the other money column without changing the balance chain, which
  // is how a reader that trusted geometry alone would invert a real transaction (D-039).
  misfiled?: boolean;
};

export type ScbFrameSpec = { accountNumber?: string | null; period?: string | null };
export type ScbTotalsSpec = {
  debitTotal?: string | null;
  creditTotal?: string | null;
  debitCount?: string | null;
  creditCount?: string | null;
};

export function buildScbPage(
  rows: readonly ScbRow[],
  options: {
    headings?: boolean;
    frame?: ScbFrameSpec | null;
    carryForward?: string | null;
    totals?: ScbTotalsSpec | null;
    balanceHeading?: string;
    footer?: boolean;
    // "plain" is the second print template (D-314): heading `Description`, one line per
    // row, description straight after the balance, no `DESC :` marker, no continuation.
    template?: "v1" | "plain";
    rowPitch?: number;
  } = {}
): PageText {
  const {
    headings = true, frame = {}, carryForward = null, totals = null,
    balanceHeading = "Balance/Baht", footer = true, template = "v1"
  } = options;
  const plain = template === "plain";
  const rowPitch = options.rowPitch ?? SCB.rowPitch;
  const items: TextItem[] = [];

  if (frame) {
    const values = { accountNumber: "123-456789-0", period: "01/01/2026 - 31/01/2026", ...frame };
    // Thai labels, as the dumps record for this layout, printed in a block on the right.
    if (values.accountNumber !== null) {
      items.push({ str: "เลขที่บัญชี", x: 420, y: 740 });
      items.push({ str: values.accountNumber, x: 500, y: 740 });
    }
    items.push({ str: "ที่อยู่", x: 420, y: 730 });
    items.push({ str: "88 Synthetic Road", x: 500, y: 730 });
    if (values.period !== null) {
      items.push({ str: "วันที่", x: 420, y: 720 });
      items.push({ str: values.period, x: 500, y: 720 });
    }
  }

  if (headings) {
    items.push({ str: "Date", x: SCB.columns.date, y: SCB.headingY });
    items.push({ str: "Time", x: SCB.columns.time, y: SCB.headingY });
    items.push({ str: "Code", x: SCB.columns.code, y: SCB.headingY });
    items.push({ str: "Channel", x: SCB.columns.channel, y: SCB.headingY });
    items.push({ str: "Debit/Credit", x: SCB.columns.money, y: SCB.headingY });
    // Carries the currency as well as the column name; see docs/SCB_CONTRACT.md.
    items.push({ str: balanceHeading, x: SCB.columns.balance, y: SCB.headingY });
    items.push({ str: plain ? "Description" : "Description/Note", x: SCB.columns.description, y: SCB.headingY });
    // The Thai mirror line, which prints six runs for seven columns and must never be
    // taken as a second heading row.
    items.push({ str: "วันที่", x: SCB.columns.date, y: SCB.thaiMirrorY });
    items.push({ str: "เวลา รายการ", x: SCB.columns.time, y: SCB.thaiMirrorY });
    items.push({ str: "ช่องทาง", x: SCB.columns.channel, y: SCB.thaiMirrorY });
    items.push({ str: "ลูกหนี้/เจ้าหนี้", x: SCB.columns.money, y: SCB.thaiMirrorY });
    items.push({ str: "ยอดเงินคงเหลือ", x: SCB.columns.balance, y: SCB.thaiMirrorY });
    items.push({ str: "รายละเอียด", x: SCB.columns.description, y: SCB.thaiMirrorY });
  }

  if (carryForward !== null) {
    items.push({ str: "ยอดยกมา (Balance Brought Forward)", x: SCB.carryForwardX, y: SCB.carryForwardY });
    items.push(rightAligned(carryForward, SCB.balanceEdge, SCB.carryForwardY));
  }

  rows.forEach((row, index) => {
    const y = SCB.firstRowY - index * rowPitch;
    items.push({ str: row.dateTime, x: SCB.columns.date, y });
    items.push({ str: row.code, x: SCB.codeX, y });
    items.push({ str: row.channel, x: SCB.channelX, y });
    const debitEdge = row.misfiled ? SCB.creditEdge : SCB.debitEdge;
    const creditEdge = row.misfiled ? SCB.debitEdge : SCB.creditEdge;
    if (row.debit !== undefined) items.push(rightAligned(row.debit, debitEdge, y));
    if (row.credit !== undefined) items.push(rightAligned(row.credit, creditEdge, y));
    items.push(rightAligned(row.balance, SCB.balanceEdge, y));
    if (plain) {
      if (row.description !== "") items.push({ str: row.description, x: SCB.descriptionX, y });
      return;
    }
    items.push({ str: "DESC :", x: SCB.markerX, y });
    items.push({ str: row.description, x: SCB.descriptionX, y });
    // The continuation line, present on every real row, carrying the marker again.
    items.push({ str: "DESC :", x: SCB.markerX, y: y - SCB.detailOffset });
    items.push({ str: row.detail ?? "-", x: SCB.descriptionX, y: y - SCB.detailOffset });
  });

  // Page furniture below the grid, far enough down that it must not be absorbed into the
  // last row as a continuation.
  if (footer) items.push({ str: "88 Synthetic Road, Bangkok 10110", x: 40, y: SCB.footerY });

  if (totals) {
    const values = {
      debitTotal: "1,000.00", creditTotal: "1,000.00", debitCount: "2", creditCount: "1", ...totals
    };
    if (values.debitTotal !== null) {
      items.push({ str: "TOTAL AMOUNTS (Debit)", x: SCB.summaryLabelX, y: SCB.summaryY });
      items.push(rightAligned(values.debitTotal, SCB.debitEdge, SCB.summaryY));
    }
    if (values.creditTotal !== null) {
      items.push({ str: "TOTAL AMOUNTS (Credit)", x: SCB.summaryLabelX, y: SCB.summaryY - 14 });
      items.push(rightAligned(values.creditTotal, SCB.creditEdge, SCB.summaryY - 14));
    }
    // Both counts on one line, right-aligned on the two money columns.
    if (values.debitCount !== null) {
      items.push({ str: "TOTAL ITEMS", x: SCB.summaryLabelX, y: SCB.summaryY - 28 });
      items.push(rightAligned(values.debitCount, SCB.debitEdge, SCB.summaryY - 28));
      items.push(rightAligned(values.creditCount ?? "0", SCB.creditEdge, SCB.summaryY - 28));
    }
  }

  return items;
}

// A well-formed two-page SCB statement. The opening is printed, page two carries the
// balance forward, and the last page's summary agrees with the rows: two debits totalling
// 1,000.00 and one credit of 1,000.00.
export const scbStatement: PageText[] = [
  buildScbPage([
    { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound transfer" },
    { dateTime: "05/01/26 18:42", code: "C2", channel: "ECOM", credit: "1,000.00", balance: "5,749.50", description: "Synthetic inbound transfer" }
  ], { carryForward: "5,000.00" }),
  buildScbPage([
    { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic market purchase", detail: "Synthetic note" }
  ], { frame: null, carryForward: "5,749.50", totals: {} })
];

// The plain template (D-314), two pages. Rows are 12 apart, under the descriptor's
// detailTolerance of 14, so a next row must not be taken for a continuation. Same totals
// as `scbStatement`: two debits of 1,000.00 and one credit of 1,000.00.
export const SCB_PLAIN_ROW_PITCH = 12;
export const scbPlainStatement: PageText[] = [
  buildScbPage([
    { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic plain transfer out" },
    { dateTime: "05/01/26 18:42", code: "C2", channel: "ECOM", credit: "1,000.00", balance: "5,749.50", description: "Synthetic plain transfer in" }
  ], { carryForward: "5,000.00", template: "plain", rowPitch: SCB_PLAIN_ROW_PITCH }),
  buildScbPage([
    { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic plain purchase" }
  ], { frame: null, carryForward: "5,749.50", totals: {}, template: "plain", rowPitch: SCB_PLAIN_ROW_PITCH })
];

// ---------------------------------------------------------------------------
// KBANK
// ---------------------------------------------------------------------------

const KBANK = {
  upperHeadingY: 706,
  headingY: 700,
  lowerHeadingY: 694,
  carryForwardY: 674,
  firstRowY: 650,
  rowPitch: 24,
  detailOffset: 10,
  footerY: 300,
  summaryY: 760,
  columns: { date: 40, time: 80, description: 110, money: 180, balance: 260, channel: 330, details: 400 },
  dateX: 32,
  descriptionX: 115,
  channelX: 340,
  detailsX: 400,
  timeHeadingX: 70,
  currencyX: 270,
  frameLabelX: 340,
  frameValueX: 400,
  frameAmountEdge: 520,
  // Eight units apart: twice COLUMN_EDGE_TOLERANCE and no more, because the real pair is
  // the closer of the two layouts and a comfortable fixture would not prove the reader
  // can tell them apart.
  withdrawalEdge: 240,
  depositEdge: 248,
  balanceEdge: 310
} as const;

export type KbankRow = {
  date: string;
  // `null` prints no run in the time column, for a row whose dates share the date run.
  time: string | null;
  description: string;
  withdrawal?: string;
  deposit?: string;
  balance: string;
  channel?: string;
  details?: string;
  detail?: string;
  misfiled?: boolean;
};

export type KbankFrameSpec = {
  accountNumber?: string | null;
  period?: string | null;
  endingBalance?: string | null;
};
export type KbankTotalsSpec = { withdrawal?: string | null; deposit?: string | null };

export function buildKbankPage(
  rows: readonly KbankRow[],
  options: {
    headings?: boolean;
    frame?: KbankFrameSpec | null;
    carryForward?: string | null;
    totals?: KbankTotalsSpec | null;
    currencyMarker?: string | null;
    footer?: boolean;
    // The Thai-language print of the same layout: every heading, frame label, summary label
    // and the brought-forward label in Thai, everything else identical. The Thai wordings
    // are KBank's standard ones, inferred from masked shapes (docs/KBANK_CONTRACT.md).
    language?: "en" | "th";
  } = {}
): PageText {
  const {
    headings = true, frame = {}, carryForward = null, totals = null, footer = true, language = "en"
  } = options;
  const th = language === "th";
  const currencyMarker = options.currencyMarker === undefined ? (th ? "(บาท)" : "(THB)") : options.currencyMarker;
  const words = th
    ? {
        reference: "เลขที่อ้างอิง", account: "เลขที่บัญชีเงินฝาก", period: "รอบระหว่างวันที่", ending: "ยอดยกไป",
        withdrawal: "รวมถอนเงิน 2 รายการ", deposit: "รวมฝากเงิน 1 รายการ",
        timeAbove: "เวลา/", balanceAbove: "ยอดคงเหลือ",
        date: "วันที่", descriptions: "รายการ", money: "ถอนเงิน / ฝากเงิน", channel: "ช่องทาง", details: "รายละเอียด",
        timeBelow: "วันที่มีผล", carryForward: "ยอดยกมา"
      }
    : {
        reference: "Reference Code", account: "Account Number", period: "Period", ending: "Ending Balance",
        withdrawal: "Total Withdrawal 2 items", deposit: "Total Deposit 1 items",
        timeAbove: "Date/", balanceAbove: "Outstanding Balance",
        date: "Date", descriptions: "Descriptions", money: "Withdrawal / Deposit", channel: "Channel", details: "Details",
        timeBelow: "Trn.Time", carryForward: "Beginning Balance"
      };
  const items: TextItem[] = [];

  if (frame) {
    const values = {
      accountNumber: "123-4-56789-0", period: "01/01/2026 - 31/01/2026", endingBalance: null,
      ...frame
    };
    items.push({ str: words.reference, x: KBANK.frameLabelX, y: 800 });
    items.push({ str: "00000000000000000001", x: KBANK.frameValueX, y: 800 });
    if (values.accountNumber !== null) {
      items.push({ str: words.account, x: KBANK.frameLabelX, y: 790 });
      items.push({ str: values.accountNumber, x: KBANK.frameValueX, y: 790 });
    }
    if (values.period !== null) {
      items.push({ str: words.period, x: KBANK.frameLabelX, y: 780 });
      items.push({ str: values.period, x: KBANK.frameValueX, y: 780 });
    }
    if (th) {
      // The Thai print names the owning branch in the frame; a text value, never read.
      items.push({ str: "สาขาเจ้าของบัญชี", x: KBANK.frameLabelX, y: 775 });
      items.push({ str: "สาขาสมมติ", x: KBANK.frameValueX, y: 775 });
    }
    if (values.endingBalance !== null) {
      items.push({ str: words.ending, x: KBANK.frameLabelX, y: 770 });
      items.push(rightAligned(values.endingBalance, KBANK.frameAmountEdge, 770));
    }
  }

  // The summary block sits above the grid on page one, the opposite of SCB's.
  if (totals) {
    const values = { withdrawal: "2,000.00", deposit: "1,200.00", ...totals };
    if (values.withdrawal !== null) {
      // The count lives inside the label's own run, so it is read out of the text rather
      // than taken from the next column.
      items.push({ str: words.withdrawal, x: KBANK.frameLabelX, y: KBANK.summaryY });
      items.push(rightAligned(values.withdrawal, KBANK.frameAmountEdge, KBANK.summaryY));
    }
    if (values.deposit !== null) {
      items.push({ str: words.deposit, x: KBANK.frameLabelX, y: KBANK.summaryY - 13 });
      items.push(rightAligned(values.deposit, KBANK.frameAmountEdge, KBANK.summaryY - 13));
    }
  }

  if (headings) {
    // Three printed lines. The balance column's heading is on the upper one and the time
    // column's on the lower, so a reader anchoring on the main line alone finds five
    // anchors for six columns.
    items.push({ str: words.timeAbove, x: KBANK.timeHeadingX, y: KBANK.upperHeadingY });
    items.push({ str: words.balanceAbove, x: KBANK.columns.balance, y: KBANK.upperHeadingY });

    items.push({ str: words.date, x: KBANK.columns.date, y: KBANK.headingY });
    items.push({ str: words.descriptions, x: KBANK.columns.description, y: KBANK.headingY });
    items.push({ str: words.money, x: KBANK.columns.money, y: KBANK.headingY });
    items.push({ str: words.channel, x: KBANK.columns.channel, y: KBANK.headingY });
    items.push({ str: words.details, x: KBANK.columns.details, y: KBANK.headingY });

    items.push({ str: words.timeBelow, x: KBANK.timeHeadingX, y: KBANK.lowerHeadingY });
    if (currencyMarker !== null) items.push({ str: currencyMarker, x: KBANK.currencyX, y: KBANK.lowerHeadingY });
  }

  if (carryForward !== null) {
    // Leads with a date exactly as a transaction does, so only the label tells them apart.
    items.push({ str: "01-01-26", x: KBANK.dateX, y: KBANK.carryForwardY });
    items.push({ str: words.carryForward, x: KBANK.descriptionX, y: KBANK.carryForwardY });
    items.push(rightAligned(carryForward, KBANK.balanceEdge, KBANK.carryForwardY));
  }

  rows.forEach((row, index) => {
    const y = KBANK.firstRowY - index * KBANK.rowPitch;
    items.push({ str: row.date, x: KBANK.dateX, y });
    if (row.time !== null) items.push({ str: row.time, x: KBANK.columns.time, y });
    items.push({ str: row.description, x: KBANK.descriptionX, y });
    const withdrawalEdge = row.misfiled ? KBANK.depositEdge : KBANK.withdrawalEdge;
    const depositEdge = row.misfiled ? KBANK.withdrawalEdge : KBANK.depositEdge;
    if (row.withdrawal !== undefined) items.push(rightAligned(row.withdrawal, withdrawalEdge, y));
    if (row.deposit !== undefined) items.push(rightAligned(row.deposit, depositEdge, y));
    items.push(rightAligned(row.balance, KBANK.balanceEdge, y));
    if (row.channel) items.push({ str: row.channel, x: KBANK.channelX, y });
    if (row.details) items.push({ str: row.details, x: KBANK.detailsX, y });
    if (row.detail) items.push({ str: row.detail, x: KBANK.detailsX, y: y - KBANK.detailOffset });
  });

  if (footer) items.push({ str: "Page 1 of 1 - synthetic", x: KBANK.dateX, y: KBANK.footerY });

  return items;
}

// A well-formed two-page KBANK statement. The summary is at the top of page one, the
// closing balance is printed in the frame, and page two carries the balance forward.
export const kbankStatement: PageText[] = [
  buildKbankPage([
    { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00", channel: "K PLUS", details: "Synthetic inbound" },
    { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00", channel: "ATM Synthetic", details: "Synthetic cash" }
  ], { frame: { endingBalance: "0.00" }, carryForward: "800.00", totals: {} }),
  buildKbankPage([
    { date: "09-01-26", time: "12:00", description: "Payment", withdrawal: "1,500.00", balance: "0.00", channel: "K PLUS", details: "Synthetic payment", detail: "Synthetic wrapped detail" }
  ], { frame: null, carryForward: "1,500.00" })
];

export const SCB_GEOMETRY_FOR_TESTS = SCB;
export const KBANK_GEOMETRY_FOR_TESTS = KBANK;
