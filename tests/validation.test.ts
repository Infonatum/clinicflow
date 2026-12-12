import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, periodRange, todayIn } from "@/lib/dates";
import { formatMoney, parseMoneyToCents } from "@/lib/money";
import {
  ageOn,
  entryInput,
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
  it("international numbers need a +", () => {
    expect(normalizePhone("+1 212 555 0100", "en")).toBe("+12125550100");
    expect(normalizePhone("212 555 0100", "en")).toBeNull();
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
