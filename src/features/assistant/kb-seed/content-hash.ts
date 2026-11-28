import { createHash } from "node:crypto";

/** Canonical hash for seed content identity (title + body). */
export function hashKbSeedContent(title: string, body: string): string {
  return createHash("sha256")
    .update(title, "utf8")
    .update("\n---\n", "utf8")
    .update(body, "utf8")
    .digest("hex");
}
