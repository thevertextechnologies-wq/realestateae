"use client";
import Link from "next/link";
import { aiModeHelp, aiModeLabels } from "@/lib/config";
import { actions, currentUser, useDb } from "@/lib/store";
import type { AiMode } from "@/lib/types";
import { attempt, buttonClass, Card, Checkbox, Field, Form, Input, PageHeader, Segmented, Select, Textarea, toast } from "@/components/ui";
import { PhoneLinkCard } from "./phone-link";

export function SettingsView() {
  const data = useDb();
  const me = currentUser(data);
  const { company } = data;
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-5 lg:grid-cols-2">
        <PhoneLinkCard />
        <Card title="My AI" section="/assistant" tour="ai">
          <p className="mb-2 text-sm font-medium">Replies on my number</p>
          <Segmented label="AI replies" options={Object.entries(aiModeLabels) as [AiMode, string][]} value={me.aiMode} onChange={(aiMode) => attempt(() => actions.setMyAi({ aiMode }), "Saved")} />
          <p className="mb-3 mt-2 text-sm text-muted">{aiModeHelp[me.aiMode]} You can choose differently inside each chat.</p>
          <Checkbox checked={me.aiCalls} onChange={(e) => attempt(() => actions.setMyAi({ aiCalls: e.target.checked }), "Saved")} label="The AI answers my missed WhatsApp calls and voice messages with its voice" />
          <Checkbox checked={me.aiLive} disabled={!data.voiceReady} onChange={(e) => attempt(() => actions.setMyAi({ aiLive: e.target.checked }), "Saved")} label="Live calls: the AI talks with my clients in WhatsApp calls" />
          {me.aiLive ? <div className="ms-7 mt-1"><Field label="The AI picks up when I have not answered for" hint="Only for CRM clients in chats where the AI answers by itself. It says that it is an AI and that the talk is written down."><Select value={me.aiRingSeconds} onChange={(e) => attempt(() => actions.setMyAi({ aiRingSeconds: Number(e.target.value) }), "Saved")}>{[5, 10, 15, 20, 25].map((n) => <option key={n} value={n}>{n} seconds</option>)}</Select></Field></div>
            : <p className="ms-7 text-sm text-muted">{data.voiceReady ? "When it is on, the AI picks up calls you do not answer, and can call clients for you." : "Needs the ElevenLabs key on the server."}</p>}
          <div className="mt-4 border-t border-line pt-4"><Form submitLabel="Save instructions" onSubmit={async (v) => { await actions.setMyInstructions(v.aiInstructions); toast("Saved"); }}><Field label="My own instructions for the AI" hint="Only for my number, on top of the company's. Do not write private client details here."><Textarea name="aiInstructions" rows={4} maxLength={2000} defaultValue={data.myInstructions} placeholder="Sign with my first name. Offer viewings only in the afternoon." /></Field></Form></div>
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
    </>
  );
}
