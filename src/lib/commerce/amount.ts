import type { Money } from "@/lib/commerce/types";

const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_DECIMAL = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const MAX_MINOR = 999_999_999_999_999_999n;

export function currencyExponent(currency: string): number {
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency_invalid");
  if (ZERO_DECIMAL.has(currency)) return 0;
  if (THREE_DECIMAL.has(currency)) return 3;
  return 2;
}

export function parseMoney(value: string, currency: string): Money {
  const exponent = currencyExponent(currency);
  if (value.length > 24 || !/^(?:0|[1-9][0-9]*)(?:\.([0-9]+))?$/.test(value)) throw new Error("amount_invalid");

  const [whole = "", fraction = ""] = value.split(".");
  if (whole.length > 15 || fraction.length > exponent) throw new Error("amount_precision_invalid");
  const paddedFraction = fraction.padEnd(exponent, "0");
  const amountMinor = BigInt(`${whole}${paddedFraction}` || "0");
  if (amountMinor <= 0n || amountMinor > MAX_MINOR) throw new Error("amount_out_of_range");
  return { amountMinor, currency };
}

export function formatMoney(amount: Money): string {
  if (amount.amountMinor < 0n) throw new Error("amount_invalid");
  const exponent = currencyExponent(amount.currency);
  if (exponent === 0) return amount.amountMinor.toString();
  const digits = amount.amountMinor.toString().padStart(exponent + 1, "0");
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}
