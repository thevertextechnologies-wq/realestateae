CREATE TYPE "OfficeKind" AS ENUM ('OFFICE', 'BRANCH');

ALTER TABLE "Company" ADD COLUMN "workStart" TEXT NOT NULL DEFAULT '';

CREATE TABLE "Office" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "OfficeKind" NOT NULL DEFAULT 'OFFICE',
    "address" TEXT NOT NULL DEFAULT '',
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "radiusM" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Office_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workStart" TEXT NOT NULL DEFAULT '',
    "inAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inOffice" TEXT NOT NULL DEFAULT '',
    "inPlace" JSONB,
    "note" TEXT NOT NULL DEFAULT '',
    "outAt" TIMESTAMP(3),
    "outOffice" TEXT NOT NULL DEFAULT '',
    "outPlace" JSONB,
    "corrected" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Office_companyId_idx" ON "Office"("companyId");
CREATE INDEX "Attendance_companyId_inAt_idx" ON "Attendance"("companyId", "inAt");
CREATE INDEX "Attendance_userId_inAt_idx" ON "Attendance"("userId", "inAt");
ALTER TABLE "Office" ADD CONSTRAINT "Office_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
