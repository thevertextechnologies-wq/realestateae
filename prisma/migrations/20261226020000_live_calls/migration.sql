-- CreateEnum
CREATE TYPE "CallState" AS ENUM ('WAITING', 'RINGING', 'TALKING', 'STOPPING', 'DONE');

-- AlterEnum
ALTER TYPE "AiKind" ADD VALUE 'CALL';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "aiLive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "aiRingSeconds" INTEGER NOT NULL DEFAULT 15;

-- AlterTable
ALTER TABLE "Call" ADD COLUMN     "goal" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "state" "CallState" NOT NULL DEFAULT 'DONE';

-- CreateIndex
CREATE INDEX "Call_state_idx" ON "Call"("state");

