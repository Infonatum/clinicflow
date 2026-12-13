import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, periodRange, todayIn } from "@/lib/dates";
import { formatter } from "@/lib/format";
import { paymentMethodsFor } from "@/lib/locale";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import {
  ageOn,
  DOCUMENT_BODY_MAX,
  documentInput,
  entryInput,
  formatPhone,
  isValidName,
  normalizeCpf,
  normalizePhone,
  passwordProblem,
  patientInput,
} from "@/lib/validation";

describe("names (legacy rule)", () => {
  it.each(["Ana", "D'Ávila Souza", "Ana-Clara", "John Jr."])("accepts %s", (n) => expect(isValidName(n)).toBe(true));
  it.each(["A", "R2D2", "<script>", "123", " "])("rejects %s", (n) => expect(isValidName(n)).toBe(false));
});

describe("phones", () => {
  it("Brazilian numbers become E.164", () => {
    expect(normalizePhone("(11) 99999-0000", "pt")).toBe("+5511999990000");
    expect(normalizePhone("55 85 3333-4444", "pt")).toBe("+558533334444");
    expect(normalizePhone("0800 123", "pt")).toBeNull();
  });
  it("US numbers become E.164", () => {
    expect(normalizePhone("(212) 555-0100", "en")).toBe("+12125550100");
    expect(normalizePhone("1-305-555-0142", "en")).toBe("+13055550142");
    expect(normalizePhone("212 555 01", "en")).toBeNull();
    expect(normalizePhone("(012) 555-0100", "en")).toBeNull();
    expect(normalizePhone("(212) 155-0100", "en")).toBeNull();
  });
  it("international numbers need a +", () => {
    expect(normalizePhone("+1 212 555 0100", "en")).toBe("+12125550100");
    expect(normalizePhone("+44 20 7946 0958", "en")).toBe("+442079460958");
    expect(normalizePhone("+55 11 99999-0000", "pt")).toBe("+5511999990000");
  });
  it("formats phones for the language", () => {
    expect(formatPhone("+12125550100", "us")).toBe("(212) 555-0100");
    expect(formatPhone("+5511999990000", "br")).toBe("(11) 99999-0000");
    expect(formatPhone("+5511999990000", "us")).toBe("+5511999990000");
    expect(formatPhone("+12125550100", "br")).toBe("+12125550100");
  });
});

describe("CPF", () => {
  it("validates check digits", () => {
    expect(normalizeCpf("529.982.247-25")).toBe("529.982.247-25");
    expect(normalizeCpf("52998224724")).toBeNull();
    expect(normalizeCpf("111.111.111-11")).toBeNull();
  });
});

describe("patient input", () => {
  const today = "2026-12-12";
  it("hides tax id in English and rejects future birth dates", () => {
    const r = patientInput("en", today).safeParse({
      fullName: "Ana Lima",
      phone: "+5511999990000",
      birthDate: "2030-01-01",
      taxId: "529.982.247-25",
    });
    expect(r.success).toBe(false);
    const ok = patientInput("en", today).parse({
      fullName: " Ana  Lima ",
      phone: "+5511999990000",
      taxId: "529.982.247-25",
    });
    expect(ok.fullName).toBe("Ana Lima");
    expect(ok.taxId).toBeUndefined();
  });
  it("age is computed on birthdays", () => {
    expect(ageOn("2000-12-13", today)).toBe(25);
    expect(ageOn("2000-12-12", today)).toBe(26);
  });
});

describe("entries", () => {
  it("expenses cannot link a patient", () => {
    const r = entryInput.safeParse({
      type: "expense",
      date: "2026-01-01",
      description: "Rent",
      amountCents: 100,
      paymentMethod: "pix",
      patientId: "p1",
    });
    expect(r.success).toBe(false);
  });
  it.each(["card", "cash", "check", "ach", "zelle_venmo", "hsa_fsa", "pix"])("accepts method %s", (m) => {
    const r = entryInput.safeParse({
      type: "income",
      date: "2026-01-01",
      description: "Visit",
      amountCents: 100,
      paymentMethod: m,
    });
    expect(r.success).toBe(true);
  });
  it("offers US methods in English and Pix only in Portuguese", () => {
    expect(paymentMethodsFor("en")).toEqual(["card", "cash", "check", "ach", "zelle_venmo", "hsa_fsa"]);
    expect(paymentMethodsFor("pt")).toContain("pix");
    expect(paymentMethodsFor("en", "pix")).toContain("pix"); // editing keeps the recorded method
  });
});

describe("money and dates", () => {
  it("parses amounts per locale", () => {
    expect(parseMoneyToCents("1,234.56", "en")).toBe(123456);
    expect(parseMoneyToCents("1.234,56", "pt")).toBe(123456);
    expect(parseMoneyToCents("0", "en")).toBeNull();
    expect(parseMoneyToCents("-5", "en")).toBeNull();
    expect(parseMoneyToCents("1000000.01", "en")).toBeNull();
  });
  it("formats with the language currency", () => {
    expect(formatMoney(123456, "en")).toBe("$1,234.56");
    expect(formatMoney(123456, "pt").replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
  it("formats en-US dates as MMM D, YYYY with a 12-hour clock", () => {
    const f = formatter("en");
    expect(f.date("2026-12-12")).toBe("Dec 12, 2026");
    expect(f.dateTime(new Date("2026-12-12T20:14:00Z")).replace(/\s/g, " ")).toBe("Dec 12, 2026, 8:14 PM");
    expect(formatter("pt").date("2026-12-12")).toMatch(/12 de dez\.? de 2026/);
  });
  it("date helpers", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(periodRange("year", "2026-05-05")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(todayIn("America/Sao_Paulo", new Date("2026-12-13T02:00:00Z"))).toBe("2026-12-12");
    expect(todayIn("UTC", new Date("2026-12-13T02:00:00Z"))).toBe("2026-12-13");
  });
  it("password policy", () => {
    expect(passwordProblem("short1")).toBe("errors.passwordShort");
    expect(passwordProblem("onlyletters")).toBe("errors.passwordMix");
    expect(passwordProblem("password123")).toBe("errors.passwordCommon");
    expect(passwordProblem("maria2026x", "maria@x.com")).toBe("errors.passwordEmail");
    expect(passwordProblem("Clinic-Flow-42")).toBeNull();
  });
});

describe("policy document input", () => {
  it("trims, collapses the title and normalizes line endings", () => {
    const v = documentInput.parse({ title: "  Late   fees ", locale: "pt", body: "Line one.\r\n\r\nLine two.\r\n" });
    expect(v).toEqual({ title: "Late fees", locale: "pt", body: "Line one.\n\nLine two." });
  });

  it("rejects empty, too long and unknown values with i18n keys", () => {
    const bad = documentInput.safeParse({ title: " ", locale: "fr", body: "x".repeat(DOCUMENT_BODY_MAX + 1) });
    expect(bad.success).toBe(false);
    const messages = Object.fromEntries((bad.error?.issues ?? []).map((i) => [String(i.path[0]), i.message]));
    expect(messages).toEqual({ title: "errors.required", locale: "errors.required", body: "errors.tooLong" });
    expect(documentInput.safeParse({ title: "T".repeat(121), locale: "en", body: "ok" }).success).toBe(false);
    expect(documentInput.safeParse({ title: "T", locale: "en", body: "x".repeat(DOCUMENT_BODY_MAX) }).success).toBe(
      true,
    );
  });
});
