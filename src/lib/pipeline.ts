/** Follow-up pipelines: what the screens and the server both need. */
import { addDays, fromDubai, isoDay } from "./format";
import type { Pipeline, PipelineStep, PipelineTrigger } from "./types";

export const triggerLabels: Record<PipelineTrigger, string> = { NEW_LEAD: "New lead", NO_REPLY: "Client went quiet", AFTER_VIEWING: "After a viewing", MANUAL: "Only by hand" };
export const triggerHelp: Record<PipelineTrigger, string> = {
  NEW_LEAD: "Starts for every lead that comes in from now on and has not written on WhatsApp yet. The client must have agreed to messages.",
  NO_REPLY: "Starts when the client has not answered your last message for 24 hours.",
  AFTER_VIEWING: "Starts when a viewing is marked as done.",
  MANUAL: "Starts only when you choose it on a lead.",
};
export const stepLabels: Record<PipelineStep["kind"], string> = { MESSAGE: "WhatsApp message", VOICE: "Voice message", CALL: "AI call on WhatsApp", TASK: "Task for the agent" };
export const unitLabels: Record<PipelineStep["unit"], string> = { MINUTES: "minutes", HOURS: "hours", DAYS: "days" };
/** AI messages of this kind that one number sends in a day. More looks like spam to WhatsApp. */
export const DAILY_LIMIT = 20;

export const waitOf = (s: PipelineStep) => s.wait * { MINUTES: 60_000, HOURS: 3_600_000, DAYS: 86_400_000 }[s.unit];
export const waitText = (s: PipelineStep) => (s.wait ? `after ${s.wait} ${s.wait === 1 ? unitLabels[s.unit].slice(0, -1) : unitLabels[s.unit]}` : "at once");
/** The first moment from `at` on that is inside the sending hours, in Dubai. */
export function insideHours(at: number, { hoursFrom, hoursTo }: Pick<Pipeline, "hoursFrom" | "hoursTo">) {
  const today = isoDay(at), from = fromDubai(today, hoursFrom);
  return at < from ? from : at < fromDubai(today, hoursTo) ? at : fromDubai(addDays(today, 1), hoursFrom);
}

type Template = Pick<Pipeline, "name" | "trigger" | "prompt" | "hoursFrom" | "hoursTo"> & { steps: Omit<PipelineStep, "id">[] };
const ai = (kind: "MESSAGE" | "VOICE" | "CALL", wait: number, unit: PipelineStep["unit"], text: string) => ({ kind, wait, unit, exact: false, text });
const task = (wait: number, unit: PipelineStep["unit"], text: string) => ({ kind: "TASK" as const, wait, unit, exact: true, text });
const hours = { hoursFrom: "09:00", hoursTo: "18:00" };
export const templates: Template[] = [
  { name: "New lead", trigger: "NEW_LEAD", ...hours, prompt: "Goal: find out what the client needs (area, bedrooms, budget, when they want to move) and offer a viewing. Be friendly and short, never pushy.", steps: [
    ai("MESSAGE", 0, "MINUTES", "Say hello, mention what they asked for, and ask one simple question about what matters most to them."),
    ai("VOICE", 1, "DAYS", "Ask kindly whether they saw the first message, and offer to send matching properties."),
    ai("CALL", 2, "DAYS", "Ask what they are looking for and offer a viewing. If it is a bad time, ask when the agent may call."),
    ai("MESSAGE", 4, "DAYS", "Last message: say you will not write again, and that they can write any time."),
  ] },
  { name: "Client went quiet", trigger: "NO_REPLY", ...hours, prompt: "Goal: bring the conversation back to life. Refer to what the client asked for before. Give one useful fact or property, then ask one question.", steps: [
    ai("MESSAGE", 0, "MINUTES", "Pick up the last topic and ask whether they are still looking."),
    ai("VOICE", 3, "DAYS", "Mention one property that fits their wishes, and offer a viewing."),
    ai("CALL", 3, "DAYS", "Ask kindly whether they are still looking, and what would help them most now."),
  ] },
  { name: "After a viewing", trigger: "AFTER_VIEWING", ...hours, prompt: "Goal: hear what the client thought of the property and find the next step: a second viewing, other properties, or a talk with the agent about an offer.", steps: [
    ai("MESSAGE", 2, "HOURS", "Thank them for coming and ask what they liked and what they did not like."),
    ai("MESSAGE", 2, "DAYS", "Ask whether they want to see something similar."),
    task(2, "DAYS", "Call this client about the viewing"),
  ] },
];
