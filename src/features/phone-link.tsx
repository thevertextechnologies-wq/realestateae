"use client";
import { useEffect, useState } from "react";
import { MessageCircle, QrCode, Unplug } from "lucide-react";
import { day, isoDay } from "@/lib/format";
import { canOpen } from "@/lib/config";
import { actions, currentUser, refresh, useDb } from "@/lib/store";
import { Alert, attempt, Badge, Button, Card, Checkbox, Fact, Field, Form, Input, Modal, TextButton, toast } from "@/components/ui";

/** Links this person's own phone with a QR code, or turns on test mode. */
export function PhoneLinkCard() {
  const data = useDb();
  const me = currentUser(data), { link } = data;
  const [open, setOpen] = useState<"test" | "off" | null>(null);
  const linking = link.status === "WAITING" || link.status === "SCAN", busy = linking || link.status === "STOPPING";
  const on = me.whatsapp.status === "CONNECTED", live = me.whatsapp.live;
  useEffect(() => {
    if (!busy) return;
    const every = setInterval(() => void refresh(), 2000);
    return () => clearInterval(every);
  }, [busy]);
  const badge = live ? (link.status === "RECONNECTING" || !link.serverOnline ? (["gold", "Reconnecting"] as const) : (["green", "Linked"] as const)) : on ? (["gold", "Test mode"] as const) : (["red", "Off"] as const);
  return (
    <Card title="My WhatsApp" section="/inbox" tour="whatsapp" action={<Badge tone={badge[0]}>{badge[1]}</Badge>}>
      <div className="space-y-4">
        {link.problem && !linking && <Alert>{link.problem}</Alert>}
        {on && <dl className="grid grid-cols-2 gap-4"><Fact label="Number">{me.whatsapp.number}</Fact><Fact label={live ? "Linked since" : "Turned on"}>{day(me.whatsapp.connectedAt ? isoDay(me.whatsapp.connectedAt) : null)}</Fact></dl>}
        {live && !link.serverOnline && <Alert tone="gold">The WhatsApp server is not running, so nothing arrives and nothing is sent. Double-click “start-whatsapp.cmd” on the office computer. Messages you write wait until it is back.</Alert>}
        {linking && <div className="inset-panel rounded-2xl p-4 text-sm">
          {link.qr ? <div className="flex flex-wrap items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture made on the spot, not a file */}
            <img src={link.qr} alt="QR code to link your phone" width={220} height={220} className="rounded-xl bg-white" />
            <ol className="min-w-48 flex-1 list-decimal space-y-2 ps-5"><li>Open WhatsApp on your phone.</li><li>Tap <b>Linked devices</b>, then <b>Link a device</b>.</li><li>Point the phone at this code. It changes every few seconds.</li></ol>
          </div> : <p role="status">{link.serverOnline ? "Getting your QR code…" : "The WhatsApp server is not running. Double-click “start-whatsapp.cmd” in the project folder on the office computer, and the QR code shows up here by itself."}</p>}
          <TextButton className="mt-3" onClick={() => attempt(() => actions.disconnectWhatsApp())}>Cancel</TextButton>
        </div>}
        {link.status === "STOPPING" && <p role="status" className="text-sm text-muted">Ending the link…</p>}
        {!live && !busy && <>
          <p className="text-sm text-muted">Link your own WhatsApp, as in WhatsApp Web. Your phone keeps working as before. Only chats with CRM clients come here, and only you can read them.</p>
          <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => attempt(() => actions.linkWhatsApp())}><QrCode size={16} /> Link my phone</Button>{!on && <Button onClick={() => setOpen("test")}><MessageCircle size={16} /> Only test mode</Button>}</div>
        </>}
        {canOpen(me.role, "/clients") && <Checkbox checked={link.autoAdd} onChange={(e) => attempt(() => actions.setAutoAdd(e.target.checked), "Saved")} label="Add every new number that writes to me as a client. Only for a number you do not use privately." />}
        {on && !linking && <Button variant="danger" onClick={() => setOpen("off")}><Unplug size={16} /> {live ? "Unlink" : "Turn off"}</Button>}
      </div>
      {open === "test" && <Modal title="Turn on test mode" onClose={() => setOpen(null)}>
        <Form submitLabel="Turn on" onCancel={() => setOpen(null)} onSubmit={async (v) => { await actions.connectWhatsApp(v.number); toast("Test mode is on"); setOpen(null); }}>
          <Field label="Your WhatsApp number" hint="Only a label. Your phone is not linked and nothing is sent."><Input name="number" type="tel" required placeholder="+971 50 123 4567" defaultValue={me.phone} /></Field>
        </Form>
      </Modal>}
      {open === "off" && <Modal title={live ? "Unlink your phone" : "Turn off WhatsApp"} onClose={() => setOpen(null)}><Form submitLabel={live ? "Unlink" : "Turn off"} onCancel={() => setOpen(null)} onSubmit={async () => { await actions.disconnectWhatsApp(); toast("Turned off"); setOpen(null); }}><p className="text-sm">New messages stop arriving here and the AI stops replying. {live && "The saved login is deleted. "}Old chats stay in the CRM, where only you can read them.</p></Form></Modal>}
    </Card>
  );
}
