const SOURCE_LABELS: Record<string, string> = {
  landing_form: "Formulario web",
  quote_form: "Formulario de cotización",
  manual: "Carga manual",
  whatsapp: "WhatsApp",
  meta_ads: "Meta Ads",
  referral: "Referido",
};

export function leadSourceLabel(source: string | null | undefined): string {
  return source ? SOURCE_LABELS[source] ?? source : "—";
}
