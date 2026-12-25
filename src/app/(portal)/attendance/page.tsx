import type { Metadata } from "next";
import { AttendanceView } from "@/features/attendance";

export const metadata: Metadata = { title: "Attendance" };

export default function Page() {
  return <AttendanceView />;
}
