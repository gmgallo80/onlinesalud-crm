import type { Metadata } from "next";

import { LegalContact } from "../legal-contact";

export const metadata: Metadata = {
  title: "Política de privacidad",
  description: "Política de privacidad y tratamiento de datos personales de Online Salud.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 md:px-8">
      <h1 className="font-display text-3xl font-semibold">Política de privacidad</h1>
      <p className="mt-2 text-sm text-muted-foreground">Última actualización: noviembre 2026</p>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <h2 className="text-lg font-semibold text-foreground">1. Responsable</h2>
          <p>
            Online Salud (&quot;Online Salud&quot;) es responsable de los datos personales que nos enviás cuando
            consultás por planes de medicina prepaga por WhatsApp, formularios web, email o teléfono.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">2. Qué datos tratamos</h2>
          <p>
            Datos de contacto (nombre, teléfono, email), datos para cotizar (edades de las personas a cubrir, zona,
            tipo de ingreso, sueldo bruto si querés derivar aportes, cobertura actual) y el historial de la
            conversación. Si vos decidís informarlos para la declaración jurada de la prepaga, también datos de
            salud, que son datos sensibles: los guardamos con acceso restringido al asesor que lleva tu caso y no
            los usamos para ningún otro fin.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">3. Para qué los usamos</h2>
          <p>
            Para responder tu consulta, preparar cotizaciones, gestionar el alta con la prepaga que elijas y hacer el
            seguimiento comercial. Un asistente virtual puede responder consultas generales por WhatsApp fuera de
            horario y pasar la conversación a un asesor; no toma decisiones sobre tu alta.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">4. Con quién los compartimos</h2>
          <p>
            Con la prepaga en la que decidas solicitar el alta, y con proveedores que nos prestan servicios técnicos
            (alojamiento, mensajería de WhatsApp de Meta, email y, cuando está activo, el proveedor del asistente
            virtual) bajo obligaciones de confidencialidad. No vendemos tus datos.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">5. Tus derechos</h2>
          <p>
            Podés pedir acceso, rectificación o supresión de tus datos (Ley 25.326) escribiendo a{" "}
            <LegalContact subject="Datos personales" />. La Agencia de Acceso a la Información Pública es el órgano de
            control de la Ley 25.326.
          </p>
        </section>
      </div>
    </main>
  );
}
