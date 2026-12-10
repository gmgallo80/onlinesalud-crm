import type { Metadata } from "next";
import Link from "next/link";

import { LegalContact } from "../legal-contact";

export const metadata: Metadata = {
  title: "Eliminación de datos personales",
  description: "Cómo solicitar la eliminación de los datos personales almacenados por Opciones de Salud.",
};

export default function DataDeletionPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 md:px-8">
      <h1 className="font-display text-3xl font-semibold">Eliminación de datos personales</h1>
      <p className="mt-2 text-sm text-muted-foreground">Última actualización: noviembre 2026</p>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <p>
            Podés pedir que Opciones de Salud elimine los datos personales que guardamos sobre vos: datos de contacto,
            consultas, cotizaciones y mensajes de WhatsApp vinculados a nuestro CRM.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">Solicitud de eliminación de datos</h2>
          <p>
            Escribinos a <LegalContact subject="Solicitud de eliminación de datos" /> desde el teléfono o email con el
            que te contactaste e indicá tu nombre. Podemos pedirte información razonable solo para verificar tu
            identidad.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">Qué hacemos</h2>
          <p>
            Una vez validada la solicitud, vamos a eliminar o anonimizar tus datos en un plazo razonable, salvo la
            información que debamos conservar por obligaciones legales o por una gestión de alta en curso con una
            prepaga, que te informaremos.
          </p>
          <p>
            Más información en la <Link href="/legal/privacy" className="text-brand underline">política de privacidad</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
