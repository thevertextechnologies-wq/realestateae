import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const create = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL?.replace("sslmode=require", "sslmode=verify-full") }) });
// Reused across reloads in development, so connections do not pile up.
const store = globalThis as unknown as { estateDb?: PrismaClient };
export const db = (store.estateDb ??= create());
export type Tx = Prisma.TransactionClient;
