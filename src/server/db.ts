import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const create = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL?.replace("sslmode=require", "sslmode=verify-full") }) });
// Reused across reloads in development, so connections do not pile up. After a schema change the old one does not know the new columns.
const store = globalThis as unknown as { estateDb?: PrismaClient; estateDbOf?: typeof PrismaClient };
if (store.estateDb && store.estateDbOf !== PrismaClient) { void store.estateDb.$disconnect().catch(() => {}); store.estateDb = undefined; }
store.estateDbOf = PrismaClient;
export const db = (store.estateDb ??= create());
export type Tx = Prisma.TransactionClient;
