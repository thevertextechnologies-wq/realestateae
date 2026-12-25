"use client";
import { useState } from "react";
import Link from "next/link";
import { MessageCircle, Unplug } from "lucide-react";
import { aiModeHelp, aiModeLabels } from "@/lib/config";
import { day, isoDay } from "@/lib/format";
import { actions, currentUser, useDb } from "@/lib/store";
import type { AiMode } from "@/lib/types";
import { attempt, Badge, Button, buttonClass, Card, Checkbox, Fact, Field, Form, Input, Modal, PageHeader, Segmented, toast } from "@/components/ui";

export function SettingsView() {
  const data = useDb();
  const me = currentUser(data);
  const { company } = data;
  const [open, setOpen] = useState<"connect" | "disconnect" | null>(null);
  const connected = me.whatsapp.status === "CONNECTED";
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="My WhatsApp" section="/inbox" tour="whatsapp" action={<Badge tone={connected ? "green" : "red"}>{connected ? "Test mode" : "Off"}</Badge>}>
          {connected ? <>
            <dl className="mb-4 grid grid-cols-2 gap-4"><Fact label="Number">{me.whatsapp.number}</Fact><Fact label="Turned on">{day(me.whatsapp.connectedAt ? isoDay(me.whatsapp.connectedAt) : null)}</Fact></dl>
            <Button variant="danger" onClick={() => setOpen("disconnect")}><Unplug size={16} /> Turn off</Button>
          </> : <><p className="mb-4 text-sm text-muted">Test mode lets you try the inbox and the AI. Nothing is sent to a real phone. The QR code to link your own WhatsApp comes with the WhatsApp server.</p><Button variant="primary" onClick={() => setOpen("connect")}><MessageCircle size={16} /> Turn on test mode</Button></>}
        </Card>
        <Card title="My AI" section="/assistant" tour="ai">
          <p className="mb-2 text-sm font-medium">Replies on my number</p>
          <Segmented label="AI replies" options={Object.entries(aiModeLabels) as [AiMode, string][]} value={me.aiMode} onChange={(aiMode) => attempt(() => actions.setMyAi({ aiMode }), "Saved")} />
          <p className="mb-3 mt-2 text-sm text-muted">{aiModeHelp[me.aiMode]} You can choose differently inside each chat.</p>
          <Checkbox checked={me.aiCalls} onChange={(e) => attempt(() => actions.setMyAi({ aiCalls: e.target.checked }), "Saved")} label="The AI answers my missed WhatsApp calls and voice messages with its voice" />
        </Card>
        {me.role === "OWNER" && <Card title="Company" section="/listings" className="lg:col-span-2">
          <Form submitLabel="Save company" onSubmit={async (v) => { await actions.saveCompany({ name: v.name, orn: v.orn, trn: v.trn, phone: v.phone, address: v.address, permitWarningDays: Number(v.permitWarningDays), defaultCommission: Number(v.defaultCommission), defaultAgentShare: Number(v.defaultAgentShare) }); toast("Company saved"); }}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Name"><Input name="name" required maxLength={100} defaultValue={company.name} /></Field><Field label="RERA office number (ORN)"><Input name="orn" maxLength={20} defaultValue={company.orn} /></Field>
              <Field label="Tax number (TRN)" hint="Only if VAT-registered"><Input name="trn" pattern="[0-9]{15}" title="15 digits" maxLength={15} defaultValue={company.trn} /></Field><Field label="Phone"><Input name="phone" type="tel" maxLength={30} defaultValue={company.phone} /></Field>
              <Field label="Address"><Input name="address" maxLength={200} defaultValue={company.address} /></Field><Field label="Warn before a permit ends (days)"><Input name="permitWarningDays" type="number" min={1} max={90} required defaultValue={company.permitWarningDays} /></Field>
              <Field label="Usual commission (%)"><Input name="defaultCommission" type="number" min={0} max={100} step="any" required defaultValue={company.defaultCommission} /></Field><Field label="Usual agent share (%)"><Input name="defaultAgentShare" type="number" min={0} max={100} step="any" required defaultValue={company.defaultAgentShare} /></Field>
            </div>
          </Form>
        </Card>}
        <Card title="Password" section="/settings"><p className="mb-4 text-sm text-muted">Changing it signs you out on all other devices.</p><Link href="/password" className={buttonClass()}>Change password</Link></Card>
      </div>
      {open === "connect" && <Modal title="Turn on test mode" onClose={() => setOpen(null)}>
        <Form submitLabel="Turn on" onCancel={() => setOpen(null)} onSubmit={async (v) => { await actions.connectWhatsApp(v.number); toast("Test mode is on"); setOpen(null); }}>
          <Field label="Your WhatsApp number" hint="Only a label for now. Your phone is not linked."><Input name="number" type="tel" required placeholder="+971 50 123 4567" defaultValue={me.phone} /></Field>
        </Form>
      </Modal>}
      {open === "disconnect" && <Modal title="Turn off WhatsApp" onClose={() => setOpen(null)}><Form submitLabel="Turn off" onCancel={() => setOpen(null)} onSubmit={async () => { await actions.disconnectWhatsApp(); toast("Turned off"); setOpen(null); }}><p className="text-sm">New messages stop arriving here and the AI stops replying. Old chats stay in the CRM.</p></Form></Modal>}
    </>
  );
}
