import { describe, expect, test } from "vitest";
import { readLinemanOrder, readLinemanPage, type LinemanPage } from "@/lib/delivery-lineman";
import type { OcrWord } from "@/lib/slip-ocr";

// Every value below is invented (`docs/FIXTURE_POLICY.md`): the order number, restaurant, dishes,
// amounts, name and address match no real order. The **layout** follows the order page measured
// 2026-09-24 over 7 real orders (D-223): the order number, restaurant and order time on the first
// screenshot, the owner's block above `Menu` on both, and Vision's measured quirks — a baht sign
// read as `$` or `B`, a dropped quantity, a stray glyph after `Total`, Thai words spaced apart.

/** Lines as Vision returns them: one word per space-separated token, a row per line. */
function words(lines: readonly string[]): OcrWord[] {
  return lines.flatMap((line, row) => line.split(" ").map((text, column) => ({
    text, left: column * 50, right: column * 50 + 40, top: row * 30, bottom: row * 30 + 20
  })));
}

const OWNER_BLOCK = ["Invented Name", "0000000000", "9/9 Invented Road , Invented District", "Hang / place at given spot .", "Invented note to rider"];

const FIRST = [
  "14:40 4G 53", "< Order details Contact us",
  "Order No. LMF - 260912-000000001",
  "ร้าน ทดสอบ - สาขา ทดสอบ >",
  "12 SEP 26 21:00",
  "Delivery", ...OWNER_BLOCK, "Menu", "ข้าว", "Reorder"
];

const SECOND = (tail: readonly string[]) => [
  "14:40 4G 53", "< Order details Contact us",
  ...OWNER_BLOCK.slice(2), "Menu",
  "1 ข้าว ผัด ทดสอบ $ 120.00", "ไข่ ดาว ( 1 ) , เผ็ด น้อย",
  "ก๋วยเตี๋ยว ทดสอบ $ 60.00",
  ...tail, "Reorder"
];

const TAIL = [
  "Food $ 180.00", "Delivery fee $ 20.00",
  "VIP ) LINE MAN VIP Delivery Discount - ฿ 15.00", "# Coupon - $ 40.00",
  "Pay with mobile banking $ 145.00", "Total ? B145.00",
  "Payment Method SCB EASY"
];

const page = (lines: readonly string[]): LinemanPage => {
  const read = readLinemanPage(words(lines));
  if (!read.ok) throw new Error(read.message);
  return read.value;
};

describe("readLinemanOrder", () => {
  test("reads the order across two screenshots, and never the owner's block", () => {
    const read = readLinemanOrder([page(FIRST), page(SECOND(TAIL))]);
    expect(read).toEqual({
      ok: true,
      value: {
        platform: "lineman", bookingId: "LMF-260912-000000001", restaurant: "ร้านทดสอบ - สาขาทดสอบ",
        orderedAt: "2026-09-12T21:00:00+07:00", paymentMethod: "Pay with mobile banking",
        items: [
          { position: 1, quantity: 1, name: "ข้าวผัดทดสอบ", options: ["ไข่ดาว (1), เผ็ดน้อย"], amountMinor: "12000" },
          { position: 2, quantity: 1, name: "ก๋วยเตี๋ยวทดสอบ", options: [], amountMinor: "6000" }
        ],
        foodMinor: "18000", deliveryFeeMinor: "2000",
        adjustments: [
          { position: 1, kind: "discount", name: "VIP) LINE MAN VIP Delivery Discount", amountMinor: "1500" },
          { position: 2, kind: "discount", name: "# Coupon", amountMinor: "4000" }
        ],
        totalMinor: "14500", chargedMinor: "14500"
      }
    });
    const text = JSON.stringify(read);
    for (const secret of ["Invented Name", "0000000000", "Invented Road", "Invented note"]) expect(text).not.toContain(secret);
  });

  test("a split payment keeps the total and charges only the Pay line", () => {
    const read = readLinemanOrder([page(FIRST), page(SECOND([
      "Food $ 180.00", "Delivery fee $ 30.00", "VIP LINE MAN VIP Delivery Discount - $ 15.00",
      "Pay delivery fee with mobile banking $ 15.00", "Total @ $ 195.00"
    ]))]);
    expect(read.ok && [read.value.totalMinor, read.value.chargedMinor, read.value.paymentMethod])
      .toEqual(["19500", "1500", "Pay delivery fee with mobile banking"]);
  });

  test("refuses when the dishes do not sum to Food", () => {
    const read = readLinemanOrder([page(FIRST), page(SECOND(["Food $ 181.00", ...TAIL.slice(1)]))]);
    expect(read).toMatchObject({ ok: false, code: "ITEMS_MISMATCH" });
  });

  test("refuses when food, fee and discounts do not make the total", () => {
    const read = readLinemanOrder([page(FIRST), page(SECOND(TAIL.map((line) => line.replace("B145.00", "B146.00").replace("$ 145.00", "$ 146.00"))))]);
    expect(read).toMatchObject({ ok: false, code: "TOTAL_MISMATCH" });
  });

  test("refuses screenshots picked bottom first, or without the order's top", () => {
    expect(readLinemanOrder([page(SECOND(TAIL)), page(FIRST)])).toMatchObject({ ok: false, code: "NEEDS_MORE" });
    expect(readLinemanOrder([page(SECOND(TAIL))])).toMatchObject({ ok: false, code: "NEEDS_MORE" });
  });

  test("refuses screenshots that do not overlap", () => {
    const other = SECOND(TAIL).map((line) => (OWNER_BLOCK.includes(line) ? `Other ${line}` : line));
    expect(readLinemanOrder([page(FIRST), page(other)])).toMatchObject({ ok: false, code: "NO_OVERLAP" });
  });

  test("refuses a second order's first screenshot in the same pick", () => {
    expect(readLinemanOrder([page(FIRST), page(FIRST)])).toMatchObject({ ok: false, code: "TWO_ORDERS" });
  });

  test("refuses a first screenshot's dishes that the second prices differently", () => {
    const first = page([...FIRST.slice(0, -2), "1 ข้าว ผัด ทดสอบ $ 125.00", "ไข่ ดาว", "Reorder"]);
    expect(readLinemanOrder([first, page(SECOND(TAIL))])).toMatchObject({ ok: false, code: "NO_OVERLAP" });
  });

  test("refuses an order number whose date is not the printed date", () => {
    expect(readLinemanPage(words(FIRST.map((line) => line.replace("260912", "260911"))))).toMatchObject({ ok: false, code: "MALFORMED_LINE" });
  });

  test("reads the order time with a comma after the year, glued or split off as its own word", () => {
    const plain = page(FIRST).orderedAt;
    expect(plain).toBe("2026-09-12T21:00:00+07:00");
    for (const printed of ["12 SEP 26, 21:00", "12 SEP 26 , 21:00"]) {
      expect(page(FIRST.map((line) => line === "12 SEP 26 21:00" ? printed : line)).orderedAt).toBe(plain);
    }
  });

  test("refuses an order number with no order time or no restaurant as MALFORMED_LINE, not NOT_AN_ORDER", () => {
    expect(readLinemanPage(words(FIRST.filter((line) => line !== "12 SEP 26 21:00"))))
      .toEqual({ ok: false, code: "MALFORMED_LINE", message: "The first screenshot shows no order time." });
    expect(readLinemanPage(words(FIRST.filter((line) => !line.startsWith("ร้าน")))))
      .toEqual({ ok: false, code: "MALFORMED_LINE", message: "The first screenshot shows no restaurant." });
  });

  test("refuses an image that is not an order page", () => {
    expect(readLinemanPage(words(["Invented other app", "Menu"]))).toMatchObject({ ok: false, code: "NOT_AN_ORDER" });
  });
});

// The December 2026 page: the order time is pinned under the title on every screenshot, dishes print
// whole baht (sometimes after a struck-through old price), and no `Pay … with …` line is printed.
const PINNED = "12 SEP 26, 21:00";
const pinnedFirst = (time = PINNED, number = "000000001") => [
  "14:40 4G 53", "< Order details Contact us", time,
  `Order No. LMF - 260912-${number}`,
  "ร้าน ทดสอบ - สาขา ทดสอบ >", "Call restaurant J",
  "Delivery", ...OWNER_BLOCK, "Menu", "ข้าว", "Reorder"
];
const PINNED_TAIL = [
  "Food ฿ 180.00", "Low - cost delivery ฿ 20.00",
  "VIP LINE MAN VIP Delivery Discount - ฿ 20.00", "Coupon - ฿ 35.50",
  "Total ? ฿ 144.50", "Payment Method K PLUS", "Green choice I need plastic cutleries"
];
const pinnedSecond = (time = PINNED, tail: readonly string[] = PINNED_TAIL) => [
  "14:41 4G 53", "< Order details Contact us", time,
  ...OWNER_BLOCK.slice(2), "Menu",
  "1 ข้าว ผัด ทดสอบ ฿ 200 ฿ 120", "ไข่ ดาว",
  "1 1แถม1 ทดสอบ B60",
  ...tail, "Reorder"
];

describe("readLinemanOrder: the December 2026 page", () => {
  test("one payment method and no Pay line charges the whole total, and the owner's block stays out", () => {
    const read = readLinemanOrder([page(pinnedFirst()), page(pinnedSecond())]);
    expect(read).toEqual({
      ok: true,
      value: {
        platform: "lineman", bookingId: "LMF-260912-000000001", restaurant: "ร้านทดสอบ - สาขาทดสอบ",
        orderedAt: "2026-09-12T21:00:00+07:00", paymentMethod: "K PLUS",
        items: [
          { position: 1, quantity: 1, name: "ข้าวผัดทดสอบ", options: ["ไข่ดาว"], amountMinor: "12000" },
          { position: 2, quantity: 1, name: "1แถม1 ทดสอบ", options: [], amountMinor: "6000" }
        ],
        foodMinor: "18000", deliveryFeeMinor: "2000",
        adjustments: [
          { position: 1, kind: "discount", name: "VIP LINE MAN VIP Delivery Discount", amountMinor: "2000" },
          { position: 2, kind: "discount", name: "Coupon", amountMinor: "3550" }
        ],
        totalMinor: "14450", chargedMinor: "14450"
      }
    });
    const text = JSON.stringify(read);
    for (const secret of ["Invented Name", "0000000000", "Invented Road", "Invented note"]) expect(text).not.toContain(secret);
  });

  test("a payment shared with เป๋าตัง and no printed split is refused, never guessed", () => {
    const shared = PINNED_TAIL.flatMap((line) => line.startsWith("Payment Method")
      ? ["วิธี การ ชำระ ( ค่า อาหาร / ค่า จัดส่ง )", "เป๋า ตัง K PLUS"] : [line]);
    const read = readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, shared))]);
    expect(read).toMatchObject({ ok: false, code: "MALFORMED_LINE" });
    expect(!read.ok && read.message).toContain("เป๋าตัง");
  });

  test("a bracketed payment heading is not a payment method, so nothing is taken as charged", () => {
    const tail = PINNED_TAIL.map((line) => line.startsWith("Payment Method") ? "Payment Method ( Food / Delivery )" : line);
    expect(readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, tail))])).toMatchObject({ ok: false, code: "NEEDS_MORE" });
  });

  test("a stray glyph before Call restaurant does not hide the restaurant", () => {
    expect(page(pinnedFirst().map((line) => line === "Call restaurant J" ? "J Call restaurant" : line)).restaurant).toBe("ร้านทดสอบ - สาขาทดสอบ");
  });

  test("the back arrow read as > still opens the page, with Contact us on its own line", () => {
    // Vision's reading of two real pages, 2026-12-25; `<` was the only arrow accepted before.
    const flipped = (lines: readonly string[]) =>
      lines.flatMap((line) => line === "< Order details Contact us" ? ["> Order details", "Contact us"] : [line]);
    const read = readLinemanOrder([page(flipped(pinnedFirst())), page(flipped(pinnedSecond()))]);
    expect(read).toEqual(readLinemanOrder([page(pinnedFirst()), page(pinnedSecond())]));
    expect(read.ok).toBe(true);
    expect(page(flipped(pinnedSecond())).shotAt).toBe(14 * 60 + 41);
  });

  test("a bank icon read as text is not part of the payment method", () => {
    const method = (printed: string) => {
      const tail = PINNED_TAIL.map((line) => line.startsWith("Payment Method") ? `Payment Method ${printed}` : line);
      const read = readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, tail))]);
      return read.ok ? read.value.paymentMethod : read.code;
    };
    expect(method("K + K PLUS")).toBe("K PLUS");
    expect(method("K+ K PLUS")).toBe("K PLUS");
    expect(method("K PLUS")).toBe("K PLUS");
    expect(method("SCB EASY")).toBe("SCB EASY");
    expect(method("38 SCB EASY")).toBe("SCB EASY");
  });

  test("a sentence that only mentions Order details is not an order page", () => {
    const mention = pinnedSecond().map((line) => line === "< Order details Contact us" ? "See Order details" : line);
    expect(readLinemanPage(words(mention))).toMatchObject({ ok: false, code: "NOT_AN_ORDER" });
  });

  test("a whole-baht price misread with a leading zero refuses the order instead of throwing", () => {
    const misread = pinnedSecond().map((line) => line.replace("B60", "฿060"));
    expect(readLinemanOrder([page(pinnedFirst()), page(misread)])).toMatchObject({ ok: false, code: "ITEMS_MISMATCH" });
  });

  test("a Pay line still decides the charge when the page prints one", () => {
    const tail = [...PINNED_TAIL.slice(0, 4), "Pay delivery fee with mobile banking ฿ 20.00", ...PINNED_TAIL.slice(4)];
    const read = readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, tail))]);
    expect(read.ok && [read.value.totalMinor, read.value.chargedMinor]).toEqual(["14450", "2000"]);
  });

  test("an order with no payment method line, or an amount below Total, is refused", () => {
    const none = PINNED_TAIL.filter((line) => !line.startsWith("Payment Method"));
    expect(readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, none))])).toMatchObject({ ok: false, code: "NEEDS_MORE" });
    const priced = [...PINNED_TAIL, "Invented wallet ฿ 40.00"];
    expect(readLinemanOrder([page(pinnedFirst()), page(pinnedSecond(PINNED, priced))])).toMatchObject({ ok: false, code: "MALFORMED_LINE" });
  });

  test("pages with different pinned times never join, though the lines above Menu are the same", () => {
    expect(readLinemanOrder([page(pinnedFirst()), page(pinnedSecond("12 SEP 26, 21:07"))])).toMatchObject({ ok: false, code: "NO_OVERLAP" });
  });

  test("pages with the same pinned time join even when the lines above Menu were scrolled away", () => {
    const scrolled = pinnedSecond().filter((line) => !OWNER_BLOCK.includes(line));
    expect(readLinemanOrder([page(pinnedFirst()), page(scrolled)]).ok).toBe(true);
  });

  test("a dish priced differently on the next page refuses the join, whole baht included", () => {
    const first = page([...pinnedFirst().slice(0, -2), "1 ข้าว ผัด ทดสอบ ฿ 125", "ไข่", "Reorder"]);
    expect(readLinemanOrder([first, page(pinnedSecond())])).toMatchObject({ ok: false, code: "NO_OVERLAP" });
  });

  test("without the Call restaurant line the restaurant is refused, so no owner detail can become its name", () => {
    expect(readLinemanPage(words(pinnedFirst().filter((line) => !line.startsWith("Call restaurant")))))
      .toMatchObject({ ok: false, code: "MALFORMED_LINE", message: "The first screenshot shows no restaurant." });
  });

  test("the older page without a pinned time and without a Pay line still asks for more", () => {
    const tail = TAIL.filter((line) => !line.startsWith("Pay with"));
    expect(readLinemanOrder([page(FIRST), page(SECOND(tail))])).toMatchObject({ ok: false, code: "NEEDS_MORE" });
  });
});
