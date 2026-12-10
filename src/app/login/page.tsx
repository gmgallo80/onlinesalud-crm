import Link from "next/link";
import { redirect } from "next/navigation";

import { loginDemo, loginWithPassword } from "@/app/login/actions";
import { BrandLogo } from "@/components/brand/brand-logo";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { getSession } from "@/lib/auth/session";
import { isDemoAuthAllowed } from "@/lib/env";

const ERROR_MESSAGES: Record<string, string> = {
  demo_disabled: "La autenticación demo no está habilitada.",
  invalid_role: "Seleccioná un rol válido.",
  unauthorized: "Debés iniciar sesión para continuar.",
  invalid_credentials: "Email o contraseña incorrectos.",
};

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const session = await getSession();
  if (session) {
    redirect("/admin");
  }

  const params = await searchParams;
  const errorKey = typeof params.error === "string" ? params.error : null;
  const errorMessage = errorKey ? ERROR_MESSAGES[errorKey] : null;
  const demoEnabled = isDemoAuthAllowed();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-brand-black px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md space-y-8">
        <div className="flex flex-col items-center text-center">
          <BrandLogo variant="light" priority className="h-10 w-auto md:h-12" />
          <p className="mt-6 text-sm font-light tracking-wide text-white/65">
            Accedé al panel comercial
          </p>
        </div>

        <Card className="border-white/10 bg-white shadow-none">
          <CardHeader>
            <CardTitle className="font-display text-xl font-bold tracking-tight">
              Iniciar sesión
            </CardTitle>
            <CardDescription>
              Ingresá con tu usuario de la organización.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {errorMessage ? (
              <div className="rounded-md border border-brand-red/30 bg-brand-red/5 px-3 py-2 text-sm text-brand-red">
                {errorMessage}
              </div>
            ) : null}

            <form action={loginWithPassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  placeholder="admin@onlinesalud.demo"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Contraseña</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </div>
              <Button type="submit" className="w-full min-h-11">
                Entrar
              </Button>
            </form>

            {demoEnabled ? (
              <div className="space-y-3 border-t border-border pt-4">
                <p className="text-xs text-muted-foreground">
                  Desarrollo local — acceso demo por rol (deshabilitado en
                  producción):
                </p>
                <form action={loginDemo} className="space-y-3">
                  <Select id="role" name="role" defaultValue="ADMIN" required>
                    <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
                    <option value="MANAGER">{ROLE_LABELS.MANAGER}</option>
                    <option value="CONTACT_MANAGER">
                      {ROLE_LABELS.CONTACT_MANAGER}
                    </option>
                    <option value="AGENT">{ROLE_LABELS.AGENT}</option>
                  </Select>
                  <Button type="submit" variant="outline" className="w-full min-h-11">
                    Entrar en modo demo
                  </Button>
                </form>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <p className="text-center text-xs text-white/50">
          <Link href="/" className="underline-offset-4 hover:text-brand-accent hover:underline">
            Volver al inicio
          </Link>
        </p>
      </div>
    </div>
  );
}
