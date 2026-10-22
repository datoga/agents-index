import type { FeePolicy, Money, PaymentType } from "@/lib/commerce/types";

function nonNegativeInteger(value: string | undefined, fallback = 0): number {
  if (value === undefined || value.trim() === "") return fallback;
  if (!/^\d+$/.test(value.trim())) throw new Error("fee_configuration_invalid");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("fee_configuration_invalid");
  return parsed;
}

export function configuredFeePolicy(env: Record<string, string | undefined> = process.env): FeePolicy {
  const percentageBps = nonNegativeInteger(env.PLATFORM_FEE_PERCENT_BPS);
  const fixedMinor = nonNegativeInteger(env.PLATFORM_FEE_FIXED_MINOR);
  const donationPercentage = env.DONATION_PLATFORM_FEE_PERCENT_BPS;
  const donationFixed = env.DONATION_PLATFORM_FEE_FIXED_MINOR;
  const policy: FeePolicy = { percentageBps, fixedMinor };
  if (donationPercentage !== undefined || donationFixed !== undefined) {
    policy.donation = {
      percentageBps: nonNegativeInteger(donationPercentage, percentageBps),
      fixedMinor: nonNegativeInteger(donationFixed, fixedMinor),
    };
  }
  if (percentageBps > 10_000 || (policy.donation && policy.donation.percentageBps > 10_000)) throw new Error("fee_configuration_invalid");
  return policy;
}

function feeParts(policy: FeePolicy, type?: PaymentType): { percentageBps: number; fixedMinor: bigint } {
  const parts = type === "donation" && policy.donation ? policy.donation : policy;
  if (!Number.isInteger(parts.percentageBps) || parts.percentageBps < 0 || parts.percentageBps > 10_000) {
    throw new Error("fee_percentage_invalid");
  }
  const fixedMinor = BigInt(parts.fixedMinor);
  if (fixedMinor < 0n) throw new Error("fee_fixed_invalid");
  return { percentageBps: parts.percentageBps, fixedMinor };
}

export function calculatePlatformFee(amount: Money, policy: FeePolicy, type?: PaymentType): Money {
  if (amount.amountMinor <= 0n) throw new Error("amount_invalid");
  const { percentageBps, fixedMinor } = feeParts(policy, type);
  const percentNumerator = amount.amountMinor * BigInt(percentageBps);
  const percentageFee = (percentNumerator + 5_000n) / 10_000n;
  const amountMinor = percentageFee + fixedMinor;
  if (amountMinor > amount.amountMinor) throw new Error("fee_exceeds_payment");
  return { amountMinor, currency: amount.currency };
}
