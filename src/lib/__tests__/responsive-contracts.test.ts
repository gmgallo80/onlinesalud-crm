import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const srcRoot = join(process.cwd(), "src");

function readSrc(relativePath: string): string {
  return readFileSync(join(srcRoot, relativePath), "utf8");
}

describe("responsive contracts", () => {
  it("admin shell uses drawer navigation on small screens", () => {
    const shell = readSrc("components/admin/admin-shell.tsx");
    expect(shell).toContain("hidden h-full shrink-0 md:flex");
    expect(shell).toContain("onMenuClick");
    expect(shell).toContain("md:hidden");
    expect(shell).toContain("safe-area-inset-bottom");
  });

  it("leads/users/campaigns expose mobile card layouts", () => {
    const leads = readSrc("app/admin/leads/page.tsx");
    const users = readSrc("features/users/users-manager.tsx");
    const campaigns = readSrc("app/admin/campaigns/page.tsx");
    expect(leads).toContain("md:hidden");
    expect(leads).toContain("Ver lead");
    expect(users).toContain("md:hidden");
    expect(campaigns).toContain("lg:hidden");
    expect(campaigns).toContain("Ver campaña");
  });

  it("pipeline uses stage selector on mobile and board on desktop", () => {
    const board = readSrc("features/leads/pipeline-board.tsx");
    expect(board).toContain("lg:hidden");
    expect(board).toContain("hidden gap-4 overflow-x-auto pb-4 lg:flex");
    expect(board).toContain("setMobileStage");
  });

  it("inbox keeps list/chat mobile panes and safe composer", () => {
    const inbox = readSrc("features/inbox/inbox-view.tsx");
    const page = readSrc("app/admin/inbox/page.tsx");
    expect(inbox).toContain('mobilePane === "list"');
    expect(inbox).toContain('mobilePane === "chat"');
    expect(inbox).toContain("safe-area-inset-bottom");
    expect(inbox).toContain("initialConversationId");
    expect(page).toContain("conversation?: string");
    expect(page).toContain("-m-4");
    expect(page).toContain("md:-m-6");
    expect(inbox).not.toContain("-mx-4 -mt-4");
  });

  it("lead WhatsApp primary action routes through CRM inbox", () => {
    const lead = readSrc("app/admin/leads/[id]/page.tsx");
    const bridge = readSrc("app/admin/leads/[id]/whatsapp/page.tsx");
    const cta = readSrc("features/leads/lead-whatsapp-contact-button.tsx");
    expect(cta).toContain("contactLeadViaWhatsApp");
    expect(cta).toContain("Contactar por WhatsApp");
    expect(cta).toContain("Abrir conversación");
    expect(lead).toContain("LeadWhatsAppContactButton");
    expect(bridge).toContain("buildInboxConversationUrl");
    expect(bridge).toContain("ensureWhatsAppConversationForLead");
    expect(bridge).toContain("canViewLead");
    // Legacy wa.me fallback may still exist as secondary; primary CTA is CRM
    expect(lead.indexOf("LeadWhatsAppContactButton")).toBeLessThan(
      lead.indexOf("https://wa.me/")
    );
  });

  it("root layout exports a mobile viewport", () => {
    const layout = readSrc("app/layout.tsx");
    expect(layout).toContain("viewportFit: \"cover\"");
    expect(layout).toContain("device-width");
  });

  it("settings rows stack on narrow viewports", () => {
    const settings = readSrc("app/admin/settings/page.tsx");
    expect(settings).toContain("SettingsRow");
    expect(settings).toContain("flex-col gap-1 sm:flex-row");
  });

  it("brand system uses the Opciones de Salud logo and tokens", () => {
    const logo = readSrc("components/brand/brand-logo.tsx");
    const globals = readSrc("app/globals.css");
    const layout = readSrc("app/layout.tsx");
    const sidebar = readSrc("components/admin/sidebar.tsx");
    expect(logo).toContain('aria-label="Opciones de Salud"');
    expect(logo).toContain("--font-logo");
    expect(layout).toContain("--font-logo");
    expect(logo).not.toContain("brightness-0");
    expect(globals).toContain("--brand-accent");
    expect(globals).toContain("--brand-red");
    expect(globals).toContain("--brand: #0e7c7b");
    expect(layout).toContain("Nunito_Sans");
    expect(layout).toContain("Montserrat");
    expect(sidebar).toContain("BrandLogo");
    expect(sidebar).toContain('variant="dark"');
    expect(sidebar).toContain("--brand");
  });
});
