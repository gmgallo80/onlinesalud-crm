import { z } from "zod";

import { INCOME_TYPES } from "@/db/enums";
import { normalizePhone } from "@/lib/phone";

export const MANUAL_SOURCES = ["manual", "referral", "whatsapp", "meta_ads", "quote_form", "other"] as const;

export const newOpportunitySchema = z.object({
  requestId: z.string().uuid(),
  firstName: z.string().trim().min(1, "Ingresá el nombre.").max(100),
  lastName: z.string().trim().max(100).default(""),
  phone: z
    .string()
    .max(60)
    .transform(normalizePhone)
    .refine((v) => /^\d{10,15}$/.test(v), "Ingresá un teléfono válido con código de área."),
  email: z.union([z.literal(""), z.string().trim().email("Email inválido.").max(254)]).default(""),
  incomeType: z.union([z.literal(""), z.enum(INCOME_TYPES)]).default(""),
  zone: z.string().trim().max(80).default(""),
  interestedProviderId: z.union([z.literal(""), z.string().uuid()]).default(""),
  assigneeId: z.union([z.literal(""), z.string().uuid()]).default(""),
  source: z.enum(MANUAL_SOURCES).default("manual"),
  observations: z.string().trim().max(2000).default(""),
});

export type NewOpportunityInput = z.input<typeof newOpportunitySchema>;

export class NewOpportunityError extends Error {}
