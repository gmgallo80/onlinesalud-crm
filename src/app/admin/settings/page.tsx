import { withBase } from "@/lib/base-path";
import { desc, eq } from "drizzle-orm";

import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { db, isDbConfigured } from "@/db";
import { activities, messages, settings } from "@/db/schema";
import Link from "next/link";
import { resolveWhatsAppAppSecret } from "@/integrations/whatsapp";
import { listTemplates } from "@/integrations/whatsapp/templates";
import { resolveEmailStatus } from "@/integrations/email";
import { canManageSettings } from "@/lib/auth/policies";
import { requireCapability } from "@/lib/auth/require-auth";
import { formatDateTime } from "@/lib/datetime";
import { env } from "@/lib/env";
import { getDefaultOrganization, getDefaultOrganizationId } from "@/lib/org";
import { resolveWhatsAppIntegrationStatus } from "@/services/whatsapp-inbound";

function configuredLabel(value: string | undefined): string {
  return value ? "Configurado" : "No configurado";
}

function SettingsRow({
  label,
  children,
  mono,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div
        className={
          mono
            ? "min-w-0 break-all font-mono text-xs sm:max-w-[70%] sm:text-right"
            : "min-w-0 break-words text-sm sm:max-w-[70%] sm:text-right"
        }
      >
        {children}
      </div>
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: "NOT_CONFIGURED" | "CONNECTED" | "ERROR" | "MOCK";
}) {
  const label =
    status === "CONNECTED"
      ? "Conectado"
      : status === "MOCK"
        ? "Mock / DEV"
        : status === "ERROR"
          ? "Error"
          : "No configurado";
  return <Badge variant={status === "CONNECTED" ? "secondary" : "outline"}>{label}</Badge>;
}

export default async function SettingsPage() {
  const session = await requireCapability(canManageSettings);
  const isAdmin = session.role === "ADMIN";
  const org = await getDefaultOrganization();
  const orgId = await getDefaultOrganizationId();

  const integration = resolveWhatsAppIntegrationStatus({
    mode: env.WHATSAPP_MODE,
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
    appSecret: resolveWhatsAppAppSecret(),
  });

  let businessHours: Record<string, unknown> | null = null;
  let lastWebhookAt: string | null = null;
  let lastSentAt: string | null = null;
  let lastError: string | null = null;

  if (isDbConfigured()) {
    try {
      const allSettings = await db
        .select()
        .from(settings)
        .where(eq(settings.organizationId, orgId));
      const map = Object.fromEntries(allSettings.map((r) => [r.key, r.value]));
      businessHours = (map.business_hours as Record<string, unknown>) ?? null;

      const recentActs = await db
        .select()
        .from(activities)
        .where(eq(activities.organizationId, orgId))
        .orderBy(desc(activities.createdAt))
        .limit(40);
      const webhookAct = recentActs.find((a) =>
        ["message_received", "conversation_started", "lead_created"].includes(
          a.type
        )
      );
      lastWebhookAt = webhookAct?.createdAt?.toISOString() ?? null;
      const errAct = recentActs.find((a) => a.type === "message_failed");
      lastError = errAct?.description ?? null;

      const outbound = await db
        .select()
        .from(messages)
        .where(eq(messages.organizationId, orgId))
        .orderBy(desc(messages.createdAt))
        .limit(30);
      const sent = outbound.find((m) => m.direction === "OUTBOUND");
      lastSentAt = sent?.createdAt?.toISOString() ?? null;
    } catch {
      /* ignore */
    }
  }

  const days = (businessHours?.days ?? {}) as Record<
    string,
    { start: string; end: string } | null
  >;
  const dayLabels: Record<string, string> = {
    mon: "Lunes",
    tue: "Martes",
    wed: "Miércoles",
    thu: "Jueves",
    fri: "Viernes",
    sat: "Sábado",
    sun: "Domingo",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configuración"
        description="Organización, catálogo, textos, integraciones y estado del sistema."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: "/admin/settings/prepagas", title: "Prepagas y planes", text: "Catálogo que usan las cotizaciones y los reportes." },
          { href: "/admin/settings/emails", title: "Plantillas de email", text: "Textos con variables para cotización, documentación y seguimiento." },
          { href: "/admin/settings/etapas", title: "Etapas del pipeline", text: "Nombres de las etapas que ve el equipo." },
          { href: "/admin/settings/etiquetas", title: "Etiquetas de contactos", text: "Grupos y etiquetas para clasificar y filtrar contactos." },
          { href: "/admin/settings/comisiones", title: "Comisiones", text: "% general y por vendedor para las ventas nuevas." },
          { href: "/admin/settings/inactividad", title: "Reglas de inactividad", text: "Días hasta Nunca respondieron y Archivados." },
          { href: "/admin/settings/fuentes", title: "Fuentes de prospectos", text: "Webhooks para Zapier, Elegimejor, Datex y otros." },
        ].map((c) => (
          <Link key={c.href} href={c.href} className="rounded-xl border border-border bg-white p-4 hover:border-brand">
            <p className="font-medium text-zinc-900">{c.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{c.text}</p>
          </Link>
        ))}
      </div>

      <Tabs defaultValue="org">
        <TabsList className="mb-1">
          <TabsTrigger value="org">Organización</TabsTrigger>
          <TabsTrigger value="hours">Horarios</TabsTrigger>
          <TabsTrigger value="whatsapp">WhatsApp</TabsTrigger>
          <TabsTrigger value="email">Email</TabsTrigger>
          <TabsTrigger value="ai">IA</TabsTrigger>
          <TabsTrigger value="tracking">Tracking</TabsTrigger>
        </TabsList>

        <TabsContent value="org" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Organización</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <SettingsRow label="Nombre">
                {org?.name ?? "Opciones de Salud (demo)"}
              </SettingsRow>
              <SettingsRow label="Slug">
                {org?.slug ?? env.NEXT_PUBLIC_ORG_SLUG}
              </SettingsRow>
              <SettingsRow label="Zona horaria" mono>
                {org?.timezone ?? "America/Argentina/Buenos_Aires"}
              </SettingsRow>
              <SettingsRow label="Base de datos">
                <Badge variant={isDbConfigured() ? "secondary" : "outline"}>
                  {isDbConfigured() ? "Activo" : "Inactivo"}
                </Badge>
              </SettingsRow>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="hours" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Horarios de atención</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-muted-foreground">
                Timezone:{" "}
                {(businessHours?.timezone as string) ??
                  "America/Argentina/Buenos_Aires"}
              </p>
              {Object.keys(dayLabels).map((key) => {
                const d = days[key];
                return (
                  <SettingsRow key={key} label={dayLabels[key]}>
                    {d ? `${d.start} – ${d.end}` : "Cerrado"}
                  </SettingsRow>
                );
              })}
              <p className="pt-2 text-xs text-muted-foreground">
                Configurado en settings.key = business_hours
                {isAdmin ? " (editable vía seed / DB por ahora)." : "."}
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="whatsapp" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">WhatsApp Cloud API</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!isAdmin ? (
                <p className="text-muted-foreground">
                  Solo ADMIN ve el detalle de integración.
                </p>
              ) : (
                <>
                  <SettingsRow label="Estado">
                    <StatusBadge status={integration.status} />
                  </SettingsRow>
                  <p className="text-xs text-muted-foreground">{integration.detail}</p>
                  <SettingsRow label="Phone Number ID" mono>
                    {env.WHATSAPP_PHONE_NUMBER_ID
                      ? `${env.WHATSAPP_PHONE_NUMBER_ID.slice(0, 4)}…`
                      : "No configurado"}
                  </SettingsRow>
                  <SettingsRow label="Business Account ID" mono>
                    {env.WHATSAPP_BUSINESS_ACCOUNT_ID
                      ? `${env.WHATSAPP_BUSINESS_ACCOUNT_ID.slice(0, 4)}…`
                      : "No configurado"}
                  </SettingsRow>
                  <SettingsRow label="Access Token">
                    {configuredLabel(env.WHATSAPP_ACCESS_TOKEN)}
                  </SettingsRow>
                  <SettingsRow label="META_APP_SECRET">
                    {configuredLabel(resolveWhatsAppAppSecret())}
                  </SettingsRow>
                  <SettingsRow label="Verify Token">
                    {configuredLabel(env.WHATSAPP_VERIFY_TOKEN)}
                  </SettingsRow>
                  <SettingsRow label="Webhook" mono>
                    {env.NEXT_PUBLIC_APP_URL}/api/webhooks/whatsapp
                  </SettingsRow>
                  <SettingsRow label="Último evento inbound">
                    {formatDateTime(lastWebhookAt) || "—"}
                  </SettingsRow>
                  <SettingsRow label="Último mensaje enviado">
                    {formatDateTime(lastSentAt) || "—"}
                  </SettingsRow>
                  <SettingsRow label="Último error">
                    <span className="text-amber-800">{lastError ?? "—"}</span>
                  </SettingsRow>
                  <div className="space-y-1 border-t border-border pt-3">
                    <p className="font-medium">Plantillas</p>
                    {listTemplates().map((t) => (
                      <SettingsRow key={t.key} label={t.label}>
                        <span className="font-mono text-xs">{t.name}</span>{" "}
                        <Badge variant={t.approved ? "secondary" : "outline"}>
                          {t.approved ? "Aprobada" : "Pendiente"}
                        </Badge>
                      </SettingsRow>
                    ))}
                    <p className="text-xs text-muted-foreground">
                      Se activan con WHATSAPP_TPL_&lt;CLAVE&gt;_APPROVED=true. Textos sugeridos en docs/WHATSAPP_TEMPLATES.md.
                    </p>
                  </div>
                  {integration.status === "NOT_CONFIGURED" ||
                  integration.status === "MOCK" ? (
                    <p className="rounded-md bg-zinc-50 p-3 text-xs text-muted-foreground">
                      WhatsApp no configurado para producción. En DEV usá{" "}
                      <code className="font-mono">POST /api/dev/whatsapp/simulate</code>.
                    </p>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="email" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Email (SMTP)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {(() => {
                const email = resolveEmailStatus();
                return (
                  <>
                    <SettingsRow label="Estado">
                      <Badge variant={email.status === "SMTP" ? "secondary" : "outline"}>
                        {email.status === "SMTP" ? "SMTP activo" : email.status === "MOCK" ? "Modo prueba" : "Incompleto"}
                      </Badge>
                    </SettingsRow>
                    {email.status === "SMTP" ? (
                      <>
                        <SettingsRow label="Servidor" mono>{email.host}</SettingsRow>
                        <SettingsRow label="Remitente" mono>{email.from}</SettingsRow>
                      </>
                    ) : null}
                    {email.status === "MISCONFIGURED" ? (
                      <p className="text-xs text-amber-800">Faltan: {email.missing.join(", ")}. Mientras tanto los emails se registran en modo prueba.</p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Variables: EMAIL_MODE=smtp, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM, EMAIL_REPLY_TO.
                    </p>
                  </>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ai" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Inteligencia artificial</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <SettingsRow label="Proveedor">
                <Badge variant="secondary">{env.AI_PROVIDER}</Badge>
              </SettingsRow>
              <SettingsRow label="Modelo">{env.AI_MODEL}</SettingsRow>
              <p className="text-xs text-muted-foreground">
                Configuración completa del asistente (AI_MODE, KB, costos, auditoría):{" "}
                <a
                  href={withBase("/admin/settings/assistant")}
                  className="text-brand underline-offset-2 hover:underline"
                >
                  Asistente IA
                </a>
              </p>
              <SettingsRow label="OpenAI API Key">
                {configuredLabel(env.OPENAI_API_KEY)}
              </SettingsRow>
              <p className="text-xs text-muted-foreground">
                Fuera de horario: AI_AUTO. Dentro: AI_ASSIST (sin auto-reply salvo
                config). Mensaje humano → HUMAN_ACTIVE inmediato.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="tracking" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tracking y analytics</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <SettingsRow label="GA4">
                {env.NEXT_PUBLIC_GA4_ID ?? "No configurado"}
              </SettingsRow>
              <SettingsRow label="GTM">
                {env.NEXT_PUBLIC_GTM_ID ?? "No configurado"}
              </SettingsRow>
              <SettingsRow label="Meta Pixel">
                {env.NEXT_PUBLIC_META_PIXEL_ID ?? "No configurado"}
              </SettingsRow>
              <SettingsRow label="Meta CAPI Token">
                {configuredLabel(env.META_CAPI_ACCESS_TOKEN)}
              </SettingsRow>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
