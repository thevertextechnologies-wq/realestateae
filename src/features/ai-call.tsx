"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { PhoneCall, PhoneOff } from "lucide-react";
import { actions, refresh, useVisible } from "@/lib/store";
import type { Call } from "@/lib/types";
import { Alert, attempt, Badge, Button, Field, Form, Modal, Textarea, toast } from "@/components/ui";

const words: Record<Call["state"], string> = { WAITING: "Starting, a few seconds", RINGING: "Ringing", TALKING: "Talking now", STOPPING: "Ending", DONE: "" };
/** Shows a call of the AI while it runs, with a button to end it. */
export function LiveCall({ call }: { call: Call }) {
  useEffect(() => {
    if (call.state === "DONE") return;
    const tick = setInterval(() => void refresh(), 2500);
    return () => clearInterval(tick);
  }, [call.state]);
  if (call.state === "DONE") return null;
  return <span className="inline-flex flex-wrap items-center gap-2"><Badge tone="green"><PhoneCall size={12} aria-hidden /> {words[call.state]}</Badge>{call.state !== "STOPPING" && <Button variant="danger" onClick={() => attempt(() => actions.endAiCall(call.id))}><PhoneOff size={15} /> End call</Button>}</span>;
}
/** Lets the AI call this client on WhatsApp now. */
export function AiCallButton({ clientId, name }: { clientId: string; name: string }) {
  const { calls, me } = useVisible();
  const [open, setOpen] = useState(false);
  const running = calls.find((c) => c.clientId === clientId && c.userId === me.id && c.state !== "DONE");
  if (running) return <LiveCall call={running} />;
  return (
    <>
      <Button variant="gold" onClick={() => setOpen(true)}><PhoneCall size={16} /> AI call</Button>
      {open && <Modal title={`AI calls ${name}`} onClose={() => setOpen(false)}>
        {!me.whatsapp.live || !me.aiLive ? <Alert tone="gold">{me.whatsapp.live ? "Live AI calls are off." : "Your phone is not linked."} <Link href="/settings" className="font-semibold underline">Open Settings</Link></Alert> : (
          <Form submitLabel="Call now" onCancel={() => setOpen(false)} onSubmit={async (v) => { await actions.aiCall(clientId, v.goal); setOpen(false); toast("The AI is calling"); }}>
            <p className="text-sm text-muted">The AI calls on WhatsApp from your number. It says that it is an AI, and the talk is written down under Calls.</p>
            <Field label="What should it reach?" hint="You can leave this empty."><Textarea name="goal" rows={3} maxLength={500} placeholder="Ask whether they liked the flat in Dubai Marina and offer a second viewing." /></Field>
          </Form>
        )}
      </Modal>}
    </>
  );
}
