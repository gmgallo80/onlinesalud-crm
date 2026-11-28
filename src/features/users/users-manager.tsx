"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  createUserAction,
  resetPasswordAction,
  updateUserAction,
} from "@/features/users/actions";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { USER_ROLES, type UserRole } from "@/lib/auth/types";
import { formatDate } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import type { SafeUserRow } from "@/services/users-admin";

const ROLE_OPTIONS: readonly UserRole[] = USER_ROLES;

type UsersManagerProps = {
  initialUsers: SafeUserRow[];
};

export function UsersManager({ initialUsers }: UsersManagerProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<SafeUserRow | null>(null);
  const [resetUser, setResetUser] = useState<SafeUserRow | null>(null);
  const [deactivateUser, setDeactivateUser] = useState<SafeUserRow | null>(null);

  const activeAssignees = useMemo(
    () =>
      initialUsers
        .filter((u) => u.isActive)
        .map((u) => ({ id: u.id, fullName: u.fullName })),
    [initialUsers]
  );

  function refresh() {
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="size-4" />
          Agregar usuario
        </Button>
      </div>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Mobile cards */}
      <ul className="space-y-3 md:hidden">
        {initialUsers.length === 0 ? (
          <li className="rounded-lg border border-border bg-white p-6 text-center text-sm text-muted-foreground">
            Sin usuarios
          </li>
        ) : (
          initialUsers.map((u) => (
            <li
              key={u.id}
              className={cn(
                "rounded-lg border border-border bg-white p-4",
                !u.isActive && "opacity-60"
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-zinc-900">{u.fullName}</p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">
                    {u.email}
                  </p>
                </div>
                {u.isActive ? (
                  <Badge className="shrink-0">Activo</Badge>
                ) : (
                  <Badge variant="outline" className="shrink-0">
                    Inactivo
                  </Badge>
                )}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Rol</dt>
                  <dd>
                    <Badge variant="secondary">{ROLE_LABELS[u.role]}</Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Leads</dt>
                  <dd>{u.assignedLeadsCount}</dd>
                </div>
              </dl>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    setError(null);
                    setEditUser(u);
                  }}
                >
                  Editar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    setError(null);
                    setResetUser(u);
                  }}
                >
                  Contraseña
                </Button>
                {u.isActive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="col-span-2 min-h-11"
                    onClick={() => {
                      setError(null);
                      setDeactivateUser(u);
                    }}
                  >
                    Desactivar
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="col-span-2 min-h-11"
                    disabled={pending}
                    onClick={() => {
                      setError(null);
                      startTransition(async () => {
                        const result = await updateUserAction({
                          userId: u.id,
                          fullName: u.fullName,
                          email: u.email,
                          role: u.role,
                          isActive: true,
                        });
                        if (!result.ok) {
                          setError(result.error ?? "Error");
                          return;
                        }
                        refresh();
                      });
                    }}
                  >
                    Reactivar
                  </Button>
                )}
              </div>
            </li>
          ))
        )}
      </ul>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-white md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Leads asignados</TableHead>
              <TableHead>Creado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {initialUsers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground">
                  Sin usuarios
                </TableCell>
              </TableRow>
            ) : (
              initialUsers.map((u) => (
                <TableRow key={u.id} className={!u.isActive ? "opacity-60" : undefined}>
                  <TableCell className="font-medium">{u.fullName}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {u.email}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{ROLE_LABELS[u.role]}</Badge>
                  </TableCell>
                  <TableCell>
                    {u.isActive ? (
                      <Badge>Activo</Badge>
                    ) : (
                      <Badge variant="outline">Inactivo</Badge>
                    )}
                  </TableCell>
                  <TableCell>{u.assignedLeadsCount}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatDate(u.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setError(null);
                          setEditUser(u);
                        }}
                      >
                        Editar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setError(null);
                          setResetUser(u);
                        }}
                      >
                        Contraseña
                      </Button>
                      {u.isActive ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setError(null);
                            setDeactivateUser(u);
                          }}
                        >
                          Desactivar
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => {
                            setError(null);
                            startTransition(async () => {
                              const result = await updateUserAction({
                                userId: u.id,
                                fullName: u.fullName,
                                email: u.email,
                                role: u.role,
                                isActive: true,
                              });
                              if (!result.ok) {
                                setError(result.error ?? "Error");
                                return;
                              }
                              refresh();
                            });
                          }}
                        >
                          Reactivar
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <CreateUserDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        pending={pending}
        onSubmit={(data) => {
          setError(null);
          startTransition(async () => {
            const result = await createUserAction(data);
            if (!result.ok) {
              setError(result.error ?? "Error");
              return;
            }
            setCreateOpen(false);
            refresh();
          });
        }}
      />

      {editUser && (
        <EditUserDialog
          user={editUser}
          open={Boolean(editUser)}
          onOpenChange={(open) => !open && setEditUser(null)}
          pending={pending}
          assignees={activeAssignees.filter((a) => a.id !== editUser.id)}
          onSubmit={(data) => {
            setError(null);
            startTransition(async () => {
              const result = await updateUserAction({
                userId: editUser.id,
                ...data,
              });
              if (!result.ok) {
                setError(result.error ?? "Error");
                return;
              }
              setEditUser(null);
              refresh();
            });
          }}
        />
      )}

      {resetUser && (
        <ResetPasswordDialog
          user={resetUser}
          open={Boolean(resetUser)}
          onOpenChange={(open) => !open && setResetUser(null)}
          pending={pending}
          onSubmit={(newPassword) => {
            setError(null);
            startTransition(async () => {
              const result = await resetPasswordAction({
                userId: resetUser.id,
                newPassword,
              });
              if (!result.ok) {
                setError(result.error ?? "Error");
                return;
              }
              setResetUser(null);
              refresh();
            });
          }}
        />
      )}

      {deactivateUser && (
        <DeactivateUserDialog
          user={deactivateUser}
          open={Boolean(deactivateUser)}
          onOpenChange={(open) => !open && setDeactivateUser(null)}
          pending={pending}
          assignees={activeAssignees.filter((a) => a.id !== deactivateUser.id)}
          onSubmit={(opts) => {
            setError(null);
            startTransition(async () => {
              const result = await updateUserAction({
                userId: deactivateUser.id,
                fullName: deactivateUser.fullName,
                email: deactivateUser.email,
                role: deactivateUser.role,
                isActive: false,
                confirmWithAssignedLeads: opts.confirmWithAssignedLeads,
                reassignToUserId: opts.reassignToUserId,
              });
              if (!result.ok) {
                setError(result.error ?? "Error");
                return;
              }
              setDeactivateUser(null);
              refresh();
            });
          }}
        />
      )}
    </div>
  );
}

function CreateUserDialog({
  open,
  onOpenChange,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pending: boolean;
  onSubmit: (data: {
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
  }) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("AGENT");

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setFullName("");
          setEmail("");
          setPassword("");
          setRole("AGENT");
        }
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Agregar usuario</DialogTitle>
          <DialogDescription>
            Creá un miembro del equipo. El rol más habitual para vendedores es
            Agente.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Nombre">
            <Input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Field label="Contraseña inicial">
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </Field>
          <Field label="Rol">
            <select
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => onSubmit({ fullName, email, password, role })}
          >
            Crear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({
  user,
  open,
  onOpenChange,
  pending,
  assignees,
  onSubmit,
}: {
  user: SafeUserRow;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pending: boolean;
  assignees: Array<{ id: string; fullName: string }>;
  onSubmit: (data: {
    fullName: string;
    email: string;
    role: UserRole;
    isActive: boolean;
    confirmWithAssignedLeads?: boolean;
    reassignToUserId?: string | null;
  }) => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState<UserRole>(user.role);
  const [reassignTo, setReassignTo] = useState("");
  const roleChanging = role !== user.role;
  const needsWarning = user.assignedLeadsCount > 0 && roleChanging;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar usuario</DialogTitle>
          <DialogDescription>{user.email}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Nombre">
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Rol">
            <select
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
          {needsWarning && (
            <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                Este usuario tiene <strong>{user.assignedLeadsCount}</strong>{" "}
                leads asignados.
              </p>
              <Field label="Reasignar leads a (opcional)">
                <select
                  className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm"
                  value={reassignTo}
                  onChange={(e) => setReassignTo(e.target.value)}
                >
                  <option value="">Conservar asignación actual</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              onSubmit({
                fullName,
                email,
                role,
                isActive: user.isActive,
                confirmWithAssignedLeads: needsWarning || undefined,
                reassignToUserId: reassignTo || null,
              })
            }
          >
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({
  user,
  open,
  onOpenChange,
  pending,
  onSubmit,
}: {
  user: SafeUserRow;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pending: boolean;
  onSubmit: (password: string) => void;
}) {
  const [password, setPassword] = useState("");

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setPassword("");
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restablecer contraseña</DialogTitle>
          <DialogDescription>
            Nueva contraseña para {user.fullName}. La anterior no es recuperable.
          </DialogDescription>
        </DialogHeader>
        <Field label="Nueva contraseña">
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
          />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending || password.length < 8}
            onClick={() => onSubmit(password)}
          >
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeactivateUserDialog({
  user,
  open,
  onOpenChange,
  pending,
  assignees,
  onSubmit,
}: {
  user: SafeUserRow;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pending: boolean;
  assignees: Array<{ id: string; fullName: string }>;
  onSubmit: (opts: {
    confirmWithAssignedLeads?: boolean;
    reassignToUserId?: string | null;
  }) => void;
}) {
  const [reassignTo, setReassignTo] = useState("");
  const hasLeads = user.assignedLeadsCount > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Desactivar usuario</DialogTitle>
          <DialogDescription>
            {user.fullName} no podrá iniciar sesión. El historial se conserva.
          </DialogDescription>
        </DialogHeader>
        {hasLeads ? (
          <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p>
              Este usuario tiene <strong>{user.assignedLeadsCount}</strong> leads
              asignados.
            </p>
            <Field label="Reasignar leads a">
              <select
                className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm"
                value={reassignTo}
                onChange={(e) => setReassignTo(e.target.value)}
              >
                <option value="">Conservar ownership temporalmente</option>
                {assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-xs">
              Si conservás el ownership, el usuario no aparecerá para nuevas
              asignaciones pero seguirá figurando en leads históricos.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No tiene leads asignados.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              onSubmit({
                confirmWithAssignedLeads: hasLeads || undefined,
                reassignToUserId: reassignTo || null,
              })
            }
          >
            Desactivar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
