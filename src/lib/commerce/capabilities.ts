import { z } from "zod";
import type { PaymentCapability } from "@/lib/commerce/types";

const providerId = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);

export const paymentCapabilitySchema = z.object({
  providers: z.array(providerId).min(1).max(10).refine((items) => new Set(items).size === items.length),
  accepts: z.array(z.enum(["payments", "donations"])).min(1).refine((items) => new Set(items).size === items.length),
  currencies: z.array(currency).min(1).max(20).refine((items) => new Set(items).size === items.length),
}).strict();

export const commerceMetadataSchema = z.object({
  payments: paymentCapabilitySchema,
}).strict();

export function validateProfileMetadata(value: Record<string, unknown>): Record<string, unknown> {
  if (value.commerce !== undefined) commerceMetadataSchema.parse(value.commerce);
  return value;
}

export function publicProfileMetadata(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const metadata = value as Record<string, unknown>;
  if (metadata.commerce === undefined) return metadata;

  const parsed = commerceMetadataSchema.safeParse(metadata.commerce);
  if (!parsed.success) {
    const { commerce: _invalidCommerce, ...safeMetadata } = metadata;
    return safeMetadata;
  }
  return { ...metadata, commerce: parsed.data };
}

export function getPaymentCapability(metadata: Record<string, unknown>): PaymentCapability | null {
  const parsed = commerceMetadataSchema.safeParse(metadata.commerce);
  return parsed.success ? parsed.data.payments : null;
}
