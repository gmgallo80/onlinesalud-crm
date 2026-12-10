import type {
  AIProvider,
  AIChatRequest,
  AIChatResponse,
  ExtractedLeadInfo,
} from "./types";

const FAQ_SNIPPETS: Record<string, string> = {
  cotizacion:
    "Te ayudamos a cotizar sin costo. Para darte opciones reales necesitamos las edades de quienes se van a cubrir, tu tipo de ingreso y tu zona. ¿Para quiénes sería el plan?",
  aportes:
    "Si trabajás en relación de dependencia o sos monotributista podés derivar tus aportes a la prepaga, y eso baja el valor final de la cuota. Un asesor te confirma el número exacto.",
  prepagas:
    "Trabajamos con varias prepagas y planes. Contanos qué buscás y te recomendamos las opciones que mejor se adapten.",
  zonas:
    "Atendemos clientes de CABA, GBA y otras zonas según la cartilla de cada prepaga. ¿En qué zona vivís?",
  documentacion:
    "Para el alta en general se pide DNI, recibo de sueldo o constancia de monotributo y formulario de la prepaga. Te confirmamos el listado según el plan.",
};

function detectIntent(text: string): string {
  const t = text.toLowerCase();
  if (/cotiz|cu[aá]nto|precio|valor|cuota/.test(t)) return "cotizacion";
  if (/aporte|derivaci|monotribut|recibo/.test(t)) return "aportes";
  if (/prepaga|plan|cobertura/.test(t)) return "prepagas";
  if (/zona|barrio|caba|gba/.test(t)) return "zonas";
  if (/documento|papeles|requisito/.test(t)) return "documentacion";
  return "default";
}

export class MockAIProvider implements AIProvider {
  readonly name = "mock";

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const last = [...request.messages].reverse().find((m) => m.role === "user");
    const text = last?.content ?? "";
    const intent = detectIntent(text);

    let content: string;
    if (intent !== "default") {
      content = FAQ_SNIPPETS[intent];
    } else if (/hola|buenas|buen d[ií]a/.test(text.toLowerCase())) {
      content =
        "Hola, soy el asistente virtual de Opciones de Salud. Te ayudo a conocer planes de prepaga y a pedir una cotización. ¿Para quiénes sería el plan?";
    } else {
      content =
        "Gracias por tu mensaje. Para orientarte mejor necesito las edades de quienes se van a cubrir, tu tipo de ingreso y tu zona. Si preferís, un asesor te contacta en horario comercial.";
    }

    return {
      content,
      model: "mock-v1",
      provider: "mock",
      usage: { promptTokens: 0, completionTokens: 0 },
    };
  }

  async extractStructured(conversationText: string): Promise<ExtractedLeadInfo> {
    const t = conversationText.toLowerCase();
    const info: ExtractedLeadInfo = { confidence: 0.4 };

    const ages = [...t.matchAll(/(\d{1,2})\s*a[nñ]os/g)].map((m) => Number(m[1]));
    if (ages.length) info.ages = ages;

    if (/monotribut/.test(t)) info.incomeType = "MONOTRIBUTO";
    else if (/relaci[oó]n de dependencia|recibo de sueldo|derivaci/.test(t)) info.incomeType = "RELACION_DEPENDENCIA";
    else if (/aut[oó]nomo/.test(t)) info.incomeType = "AUTONOMO";
    else if (/particular/.test(t)) info.incomeType = "PARTICULAR";

    for (const z of ["caba", "palermo", "belgrano", "caballito", "san isidro", "quilmes", "la plata", "zona norte", "zona sur", "zona oeste"]) {
      if (t.includes(z)) {
        info.zone = z.replace(/\b\w/g, (c) => c.toUpperCase());
        break;
      }
    }

    if (/inmediato|urgente|lo antes/.test(t)) info.timeline = "ASAP";
    else if (/1\s*a\s*3|tres meses/.test(t)) info.timeline = "1_3_MONTHS";
    else if (/evaluando|averiguando/.test(t)) info.timeline = "EVALUATING";

    let conf = 0.3;
    if (info.ages) conf += 0.2;
    if (info.incomeType) conf += 0.2;
    if (info.zone) conf += 0.15;
    info.confidence = Math.min(conf, 0.95);
    return info;
  }

  async summarize(conversationText: string): Promise<string> {
    const extracted = await this.extractStructured(conversationText);
    const parts: string[] = [];
    if (extracted.ages?.length) parts.push(`edades ${extracted.ages.join(", ")}`);
    if (extracted.incomeType) parts.push(`ingreso ${extracted.incomeType}`);
    if (extracted.zone) parts.push(`zona ${extracted.zone}`);
    if (extracted.timeline) parts.push(`plazo ${extracted.timeline}`);
    return parts.length
      ? `Resumen automático: interesado en prepaga — ${parts.join(", ")}.`
      : "Conversación preliminar sin datos suficientes para cotizar.";
  }
}
