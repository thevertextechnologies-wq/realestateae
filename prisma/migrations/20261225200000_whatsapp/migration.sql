-- CreateEnum
CREATE TYPE "Delivery" AS ENUM ('HELD', 'PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "LinkStatus" AS ENUM ('WAITING', 'SCAN', 'CONNECTED', 'RECONNECTING', 'STOPPING', 'OFF');

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "delivery" "Delivery",
ADD COLUMN     "waId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "whatsappAutoAdd" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappLive" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "WhatsAppLink" (
    "userId" TEXT NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'WAITING',
    "qr" TEXT,
    "problem" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppLink_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "WhatsAppKey" (
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" BYTEA NOT NULL,

    CONSTRAINT "WhatsAppKey_pkey" PRIMARY KEY ("userId","name")
);

-- CreateTable
CREATE TABLE "WhatsAppServer" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "instance" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppServer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnknownSender" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnknownSender_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UnknownSender_userId_phone_key" ON "UnknownSender"("userId", "phone");

-- CreateIndex
CREATE INDEX "Message_delivery_idx" ON "Message"("delivery");

-- CreateIndex
CREATE UNIQUE INDEX "Message_chatId_waId_key" ON "Message"("chatId", "waId");

-- AddForeignKey
ALTER TABLE "WhatsAppLink" ADD CONSTRAINT "WhatsAppLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppKey" ADD CONSTRAINT "WhatsAppKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnknownSender" ADD CONSTRAINT "UnknownSender_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

