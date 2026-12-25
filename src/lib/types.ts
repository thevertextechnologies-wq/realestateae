/** The shapes the API sends to the screens. */
export type Role = "OWNER" | "MANAGER" | "AGENT" | "COORDINATOR" | "ACCOUNTANT";

export type WhatsAppStatus = "CONNECTED" | "DISCONNECTED";
/** OFF: people write everything. SUGGEST: AI drafts, a person sends. AUTO: AI answers by itself. */
export type AiMode = "OFF" | "SUGGEST" | "AUTO";

/** Every user has their own number, inbox and AI settings. */
export type WhatsAppConnection = { status: WhatsAppStatus; number: string; connectedAt: number | null; /** A real phone is linked, not test mode. */ live: boolean };

export type User = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  jobTitle: string;
  /** RERA broker registration number. */
  brn: string;
  brnExpiry: string;
  active: boolean;
  whatsapp: WhatsAppConnection;
  aiMode: AiMode;
  /** The AI answers missed WhatsApp calls and voice messages with its voice. */
  aiCalls: boolean;
  /** The AI talks in live WhatsApp calls. */
  aiLive: boolean;
  aiRingSeconds: number;
};

export type ClientKind = "BUYER" | "TENANT" | "OWNER" | "INVESTOR";
export type Client = {
  id: string;
  name: string;
  phone: string;
  email: string;
  kind: ClientKind;
  nationality: string;
  language: string;
  agentId: string;
  notes: string;
  /** Agreed to WhatsApp messages. Without it we only answer, never write first. */
  optIn: boolean;
  /** Asked us to stop writing by ourselves. */
  noFollowUps: boolean;
  createdAt: number;
};

export type LeadStage = "NEW" | "CONTACTED" | "VIEWING" | "OFFER" | "WON" | "LOST";
export type Purpose = "SALE" | "RENT";
export type Source = "PROPERTY_FINDER" | "BAYUT" | "DUBIZZLE" | "WHATSAPP" | "WEBSITE" | "REFERRAL" | "WALK_IN";
export type Lead = {
  id: string;
  clientId: string;
  agentId: string;
  stage: LeadStage;
  source: Source;
  purpose: Purpose;
  area: string;
  propertyType: string;
  beds: number;
  budget: number;
  listingId: string | null;
  followUpOn: string | null;
  notes: string;
  createdAt: number;
  firstReplyMinutes: number | null;
};

export type ListingStatus = "DRAFT" | "PUBLISHED" | "RESERVED" | "CLOSED";
export type Listing = {
  id: string;
  ref: string;
  title: string;
  purpose: Purpose;
  propertyType: string;
  area: string;
  building: string;
  beds: number;
  baths: number;
  sizeSqft: number;
  price: number;
  offPlan: boolean;
  handover: string;
  permitNumber: string;
  permitExpiry: string;
  portals: Source[];
  status: ListingStatus;
  agentId: string;
  ownerId: string | null;
  description: string;
  createdAt: number;
};

export type ViewingStatus = "PLANNED" | "DONE" | "CANCELLED" | "NO_SHOW";
export type Viewing = {
  id: string;
  leadId: string;
  listingId: string;
  agentId: string;
  startsAt: number;
  status: ViewingStatus;
  feedback: string;
};

export type DealStage = "OFFER" | "FORM_F" | "NOC" | "TRANSFER" | "COMPLETED";
export type DealDocument = { name: string; done: boolean };
export type Instalment = { id: string; label: string; percent: number; dueOn: string; paid: boolean };
export type Deal = {
  id: string;
  ref: string;
  leadId: string;
  listingId: string;
  agentId: string;
  purpose: Purpose;
  price: number;
  commissionPercent: number;
  /** The agent's share of the commission; the rest is the brokerage's. */
  agentSharePercent: number;
  stage: DealStage;
  documents: DealDocument[];
  instalments: Instalment[];
  commissionReceived: boolean;
  createdAt: number;
  closedOn: string | null;
};

export type TaskStatus = "TODO" | "DOING" | "DONE";
export type Priority = "LOW" | "MEDIUM" | "HIGH";
export type Task = { id: string; title: string; details: string; status: TaskStatus; priority: Priority; dueOn: string | null; assigneeId: string; createdAt: number };

export type MessageAuthor = "CLIENT" | "PERSON" | "AI" | "SYSTEM";
export type Message = { id: string; author: MessageAuthor; body: string; at: number; /** There is a sound to play. */ voice: boolean; /** Empty: received, or test mode. */ delivery: Delivery | null };
export type Delivery = "HELD" | "PENDING" | "SENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED";
export type PhoneLink = { status: "WAITING" | "SCAN" | "CONNECTED" | "RECONNECTING" | "STOPPING" | "OFF"; qr: string | null; problem: string; serverOnline: boolean; autoAdd: boolean };
/** Wrote on WhatsApp but is not in the CRM. */
export type Sender = { id: string; phone: string; name: string; at: number };
export type Chat = {
  id: string;
  /** Whose WhatsApp number this conversation is on. */
  userId: string;
  clientId: string;
  /** Empty: follow the user's own setting. */
  aiMode: AiMode | null;
  /** What the AI needs the agent for, or REPLIED. The AI goes on with the chat. */
  handover: string | null;
  draft: string | null;
  unread: number;
  clientWrote: boolean;
  /** What the AI keeps in mind about this client. */
  memory: { id: string; text: string; at: number }[];
  last: Message | null;
};

/** Only calls of the AI are ever something else than DONE. */
export type CallState = "WAITING" | "RINGING" | "TALKING" | "STOPPING" | "DONE";
export type CallOutcome = "ANSWERED" | "MISSED";
/** WEB is not used at the moment. */
export type CallChannel = "PHONE" | "WHATSAPP" | "WEB";
export type Call = {
  id: string;
  clientId: string;
  userId: string;
  direction: "IN" | "OUT";
  channel: CallChannel;
  handledBy: "PERSON" | "AI";
  outcome: CallOutcome;
  state: CallState;
  seconds: number;
  at: number;
  summary: string;
  transcript: { who: "AI" | "CLIENT" | "PERSON"; text: string }[];
};

export type Activity = { id: string; userId: string; text: string; at: number };

export type Assistant = {
  name: string;
  /** The company's own system prompt. */
  instructions: string;
  greeting: string;
  languages: string[];
  hoursFrom: string;
  hoursTo: string;
  /** "ALWAYS" or only outside working hours. */
  when: "ALWAYS" | "AFTER_HOURS";
  handoverWords: string;
  mayBookViewings: boolean;
  maySendListings: boolean;
  voice: string;
  knowledge: { id: string; question: string; answer: string }[];
};

export type OfficeKind = "OFFICE" | "BRANCH";
export type Office = { id: string; name: string; kind: OfficeKind; address: string; latitude: number; longitude: number; radiusM: number };
/** `away`: metres to the nearest office. */
export type Place = { latitude: number; longitude: number; away: number; near: string };
export type Attendance = {
  id: string; userId: string; inAt: number;
  /** Empty: not at an office. */
  inOffice: string; inPlace: Place | null; note: string;
  outAt: number | null; outOffice: string; outPlace: Place | null;
  /** Minutes after the start of the working day. */
  late: number;
  /** Forgot to check out. */
  forgot: boolean; corrected: boolean;
};

export type Company = { /** "09:00", or empty. */ workStart: string; name: string; orn: string; trn: string; phone: string; address: string; permitWarningDays: number; defaultCommission: number; defaultAgentShare: number };

export type Database = Workspace & {
  currentUserId: string;
  company: Company;
  assistant: Assistant;
  /** This person's own phone. */
  link: PhoneLink;
  senders: Sender[];
  /** What this person tells the AI. */
  myInstructions: string;
  pipelines: Pipeline[];
  followUps: FollowUp[];
  /** An AI key is set on the server. */
  aiReady: boolean;
  /** A voice key is set on the server. */
  voiceReady: boolean;
  users: User[];
  clients: Client[];
  leads: Lead[];
  listings: Listing[];
  viewings: Viewing[];
  deals: Deal[];
  tasks: Task[];
  chats: Chat[];
  calls: Call[];
  activity: Activity[];
  offices: Office[];
  /** Today and who is still at work. Managers get everyone, others only themselves. */
  present: Attendance[];
  /** Company totals for the reports, without any contents. */
  stats: { sentByAi: number; sentByPeople: number; missedCalls: Record<string, number> };
};

export type AiRunStatus = "RUNNING" | "ANSWERED" | "DRAFTED" | "HANDED_OVER" | "SKIPPED" | "FAILED";
export type AiRun = { id: string; kind: "TEXT" | "VOICE" | "CALL"; status: AiRunStatus; client: string; /** Whose number. */ person: string; chatId: string; question: string; reply: string; reason: string; model: string; modelCalls: number; toolCalls: number; tokensIn: number; tokensOut: number; ms: number; at: number };
export type AiStep = { id: string; type: "MODEL" | "TOOL" | "RULE" | "HEARING" | "SPEECH"; name: string; input: unknown; output: unknown; ok: boolean; ms: number; tokensIn: number; tokensOut: number; at: number };
export type AiRunDetails = AiRun & { steps: AiStep[] };
export type AiLog = { runs: AiRun[]; more: boolean; day: { total: number; answered: number; handedOver: number; failed: number; modelCalls: number; averageMs: number } };

export type PipelineTrigger = "NEW_LEAD" | "NO_REPLY" | "AFTER_VIEWING" | "MANUAL";
/** `wait` counts from the step before. `exact`: send the text as it is; otherwise it tells the AI what to write. */
export type PipelineStep = { id: string; kind: "MESSAGE" | "VOICE" | "CALL" | "TASK"; wait: number; unit: "MINUTES" | "HOURS" | "DAYS"; exact: boolean; text: string };
export type Pipeline = { id: string; /** For the whole team, not one person. */ shared: boolean; name: string; trigger: PipelineTrigger; prompt: string; steps: PipelineStep[]; hoursFrom: string; hoursTo: string; active: boolean };
export type FollowUp = { id: string; pipelineId: string; pipeline: string; steps: number; leadId: string; clientId: string; userId: string; step: number; status: "ACTIVE" | "DONE" | "REPLIED" | "STOPPED"; reason: string; nextAt: number; busy: boolean; log: { at: number; step: number; did: string }[]; createdAt: number };

/** Inside the company. */
export type Room = { id: string; name: string; kind: "EVERYONE" | "GROUP" | "DIRECT"; memberIds: string[]; unread: number; last: { body: string; userId: string; at: number } | null };
export type CardLabel = "red" | "gold" | "green" | "blue" | "violet";
export type BoardCard = { id: string; listId: string; title: string; details: string; assigneeId: string | null; dueOn: string | null; labels: CardLabel[]; checklist: { id: string; text: string; done: boolean }[]; comments: number };
export type Board = { id: string; name: string; createdById: string; lists: { id: string; name: string; cards: BoardCard[] }[] };
export type TicketKind = "IT" | "CLIENT" | "PROPERTY" | "DOCUMENTS" | "OTHER";
export type TicketStatus = "OPEN" | "WORKING" | "WAITING" | "CLOSED";
export type Ticket = { id: string; number: number; title: string; details: string; kind: TicketKind; priority: Priority; status: TicketStatus; createdById: string; assigneeId: string | null; comments: number; createdAt: number; updatedAt: number; closedAt: number | null };
export type Workspace = { rooms: Room[]; boards: Board[]; tickets: Ticket[] };
export type Comment = { id: string; userId: string; body: string; at: number };
