/**
 * Initial catalog of providers (prepagas) and plans, taken from the plan
 * pages of the Opciones de Salud intranet. Editable in Configuración → Prepagas.
 */
export const DEFAULT_HEALTH_PROVIDERS: { name: string; slug: string; plans: string[] }[] = [
  { name: "Medifé", slug: "medife", plans: ["Indie", "Bronce Classic", "Bronce", "Plata", "Oro", "Platinum"] },
  {
    name: "Prevención Salud",
    slug: "prevencion",
    plans: ["A1 CP", "A1", "A2 CP", "A2", "ION", "A4 CP", "A4", "A5"],
  },
  { name: "Hospital Británico", slug: "britanico", plans: ["Classic Plus", "Premium Plus"] },
  { name: "Hominis", slug: "hominis", plans: ["Aqua Más", "Vita Más"] },
  {
    name: "Avalian",
    slug: "avalian",
    plans: ["AS100", "AS200", "AS204", "AS200 SC", "HOY", "AS300", "AS400", "AS500"],
  },
  {
    name: "Contigo",
    slug: "contigo",
    plans: ["E-Salud", "S710 Plus", "Esencial +", "Estándar", "Preferencial", "Premium"],
  },
  { name: "Premedic", slug: "premedic", plans: ["PMO", "C-100", "200", "300", "400", "500"] },
  {
    name: "SanCor Salud",
    slug: "sancor",
    plans: ["F700", "F800", "800 Digital Flex", "1000", "1500", "3000", "3500", "4000", "4500", "5000", "6000"],
  },
  {
    name: "Cristal Salud + RAS",
    slug: "cristal-ras",
    plans: ["RAS 500 (PMO)", "RAS 1000", "RAS 1500", "Cristal Zafiro", "Cristal Esmeralda"],
  },
];
