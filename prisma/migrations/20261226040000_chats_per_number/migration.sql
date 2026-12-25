-- Every WhatsApp number has its own chats.
ALTER TABLE "Chat" ADD COLUMN "number" TEXT NOT NULL DEFAULT '';
ALTER TABLE "UnknownSender" ADD COLUMN "number" TEXT NOT NULL DEFAULT '';

-- Linked phones keep what they have. The chats of an unlinked phone are found again by their messages when it is linked.
UPDATE "Chat" c SET "number" = u."whatsappNumber" FROM "User" u WHERE u."id" = c."userId" AND u."whatsappNumber" IS NOT NULL;
UPDATE "UnknownSender" s SET "number" = u."whatsappNumber" FROM "User" u WHERE u."id" = s."userId" AND u."whatsappNumber" IS NOT NULL;

DROP INDEX "Chat_userId_clientId_key";
CREATE UNIQUE INDEX "Chat_userId_clientId_number_key" ON "Chat"("userId", "clientId", "number");
DROP INDEX "UnknownSender_userId_phone_key";
CREATE UNIQUE INDEX "UnknownSender_userId_phone_number_key" ON "UnknownSender"("userId", "phone", "number");
