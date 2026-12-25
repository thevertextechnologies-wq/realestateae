import type { User } from "@/generated/prisma/client";

export const isManager = (u: User) => u.role === "OWNER" || u.role === "MANAGER";
export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (day: string | null | undefined) => (day ? new Date(`${day}T00:00:00Z`) : null);
