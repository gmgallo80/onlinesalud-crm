import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Términos y condiciones",
  description: "Términos y condiciones de uso de los canales de Opciones de Salud.",
};

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 md:px-8">
      <h1 className="font-display text-3xl font-semibold">Términos y condiciones</h1>
      <p className="mt-2 text-sm text-muted-foreground">Última actualización: noviembre 2026</p>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
        <section>
          <h2 className="text-lg font-semibold text-foreground">1. Servicio</h2>
          <p>
            Opciones de Salud asesora sobre planes de medicina prepaga y gestiona solicitudes de alta ante las prepagas.
            Las cotizaciones son orientativas: los valores, coberturas y la aceptación del alta los define cada
            prepaga.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">2. Asistente virtual</h2>
          <p>
            Las respuestas del asistente virtual son informativas, no constituyen asesoramiento médico ni legal y no
            reemplazan la confirmación de un asesor.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">3. Comunicaciones</h2>
          <p>
            Al contactarnos aceptás que te respondamos por el mismo canal y por email o WhatsApp para enviarte la
            cotización y el seguimiento. Podés pedir que dejemos de escribirte en cualquier momento.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-foreground">4. Cambios</h2>
          <p>Opciones de Salud puede actualizar estos términos; la versión vigente es la publicada en esta página.</p>
        </section>
      </div>
    </main>
  );
}
