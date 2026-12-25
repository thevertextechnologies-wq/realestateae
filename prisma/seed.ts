/** Creates the company and its first owner. Safe to run again: it never changes an existing account. */
import { hashPassword, passwordSchema } from "../src/server/auth";
import { db } from "../src/server/db";
import { languages } from "../src/lib/config";
import type { Assistant } from "../src/lib/types";

const assistant: Assistant = {
  name: "Vera", instructions: "", greeting: "Hello {name}, I am the virtual assistant of {agent} at {company}.", languages, hoursFrom: "09:00", hoursTo: "18:00", when: "ALWAYS",
  handoverWords: "discount, best price, complaint, lawyer, refund, manager, human", mayBookViewings: true, maySendListings: true, voice: "Calm female",
  knowledge: [{ id: "dld", question: "What is the Dubai Land Department fee?", answer: "4% of the property price. The agent sends the full list of costs." }],
};

async function main() {
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase(), password = process.env.SEED_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD in .env.local");
  if (await db.user.findUnique({ where: { email } })) return console.log("The owner already exists. Nothing was changed.");
  await db.company.create({ data: {
    name: "Vertex Estate", assistant, rooms: { create: { name: "Everyone", everyone: true } },
    users: { create: { name: "Owner", email, role: "OWNER", jobTitle: "Owner", passwordHash: await hashPassword(passwordSchema.parse(password)), mustChangePassword: false } },
  } });
  console.log("Company and owner created.");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
