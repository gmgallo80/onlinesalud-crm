/**
 * Email template rendering. Variables use {{nombre}} syntax.
 * Unknown variables are left visible so the seller notices them in the preview.
 */

export const EMAIL_TEMPLATE_VARIABLES = {
  nombre: "Nombre del cliente",
  apellido: "Apellido del cliente",
  prepaga: "Prepaga cotizada",
  plan: "Plan cotizado",
  valor: "Valor cotizado por mes",
  vendedor: "Nombre del vendedor",
  vendedor_email: "Email del vendedor",
  vendedor_telefono: "Teléfono del vendedor",
  empresa: "Nombre de la empresa",
} as const;

export type EmailTemplateVariable = keyof typeof EMAIL_TEMPLATE_VARIABLES;
export type EmailTemplateValues = Partial<Record<EmailTemplateVariable, string | null | undefined>>;

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/gi;

export function renderTemplate(
  template: string,
  values: EmailTemplateValues
): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const text = template.replace(VAR_RE, (whole, rawName: string) => {
    const name = rawName.toLowerCase();
    if (!(name in EMAIL_TEMPLATE_VARIABLES)) return whole;
    const v = values[name as EmailTemplateVariable]?.trim();
    if (!v) {
      missing.add(name);
      return "";
    }
    return v;
  });
  return { text: text.replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " "), missing: [...missing] };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain text → minimal, safe HTML (paragraphs + line breaks + links). */
export function textToHtml(text: string, brandColor = "#0e7c7b"): string {
  const paragraphs = text
    .trim()
    .split(/\n{2,}/)
    .map((p) =>
      escapeHtml(p)
        .replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" style="color:${brandColor}">$1</a>`)
        .replace(/\n/g, "<br>")
    )
    .map((p) => `<p style="margin:0 0 14px">${p}</p>`)
    .join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">${paragraphs}</div>`;
}

export function isValidEmailAddress(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(value.trim());
}
