import { describe, expect, it } from "vitest";

import { canManageUsers } from "@/lib/auth/policies";
import {
  assertCanManageUsers,
  toAssigneeOption,
  toSafeUser,
} from "@/services/users-admin";

describe("users admin authorization", () => {
  it("ADMIN can manage users", () => {
    expect(canManageUsers("ADMIN")).toBe(true);
    expect(() => assertCanManageUsers("ADMIN")).not.toThrow();
  });

  it("MANAGER cannot manage users", () => {
    expect(canManageUsers("MANAGER")).toBe(false);
    expect(() => assertCanManageUsers("MANAGER")).toThrow("FORBIDDEN_USERS");
  });

  it("AGENT cannot manage users", () => {
    expect(canManageUsers("AGENT")).toBe(false);
    expect(() => assertCanManageUsers("AGENT")).toThrow("FORBIDDEN_USERS");
  });
});

describe("safe user serialization", () => {
  it("never includes password_hash in safe user shape", () => {
    const safe = toSafeUser({
      id: "u1",
      fullName: "María González",
      email: "maria@onlinesalud.demo",
      role: "AGENT",
      isActive: true,
      createdAt: new Date("2026-01-01"),
      assignedLeadsCount: 3,
    });

    expect(safe).toEqual({
      id: "u1",
      fullName: "María González",
      email: "maria@onlinesalud.demo",
      role: "AGENT",
      isActive: true,
      createdAt: new Date("2026-01-01"),
      assignedLeadsCount: 3,
    });
    expect(safe).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(safe)).not.toMatch(/password/i);
  });

  it("assignee options expose only id and name", () => {
    const option = toAssigneeOption({
      id: "a1",
      fullName: "Agente Demo",
    });
    expect(option).toEqual({ id: "a1", fullName: "Agente Demo" });
    expect(Object.keys(option)).toEqual(["id", "fullName"]);
  });
});

describe("inactive agent assignment rules", () => {
  it("active agents are eligible for assignment lists", () => {
    const active = { id: "1", fullName: "Activo", isActive: true as const };
    const inactive = { id: "2", fullName: "Inactivo", isActive: false as const };
    const forAssignment = [active, inactive]
      .filter((u) => u.isActive)
      .map((u) => toAssigneeOption(u));

    expect(forAssignment).toEqual([{ id: "1", fullName: "Activo" }]);
    expect(forAssignment.find((u) => u.id === "2")).toBeUndefined();
  });

  it("deactivation keeps historical identity (soft delete)", () => {
    const before = toSafeUser({
      id: "agent-1",
      fullName: "Vendedor",
      email: "v@onlinesalud.demo",
      role: "AGENT",
      isActive: true,
      createdAt: new Date(),
      assignedLeadsCount: 5,
    });
    const after = toSafeUser({
      ...before,
      isActive: false,
      assignedLeadsCount: 5,
    });

    expect(after.isActive).toBe(false);
    expect(after.id).toBe(before.id);
    expect(after.assignedLeadsCount).toBe(5);
  });
});

describe("users admin capability matrix", () => {
  it("ADMIN can list/create/edit/deactivate/reset conceptually", () => {
    expect(canManageUsers("ADMIN")).toBe(true);
  });

  it("MANAGER denied users access", () => {
    expect(canManageUsers("MANAGER")).toBe(false);
  });

  it("AGENT denied users access", () => {
    expect(canManageUsers("AGENT")).toBe(false);
  });
});
