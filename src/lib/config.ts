import type { AiMode, CallChannel, ClientKind, DealStage, LeadStage, ListingStatus, OfficeKind, Priority, Role, Source, TaskStatus, TicketKind, TicketStatus, User, ViewingStatus } from "./types";

export const APP_NAME = "Vertex Estate";

export const roleLabels: Record<Role, string> = { OWNER: "Owner", MANAGER: "Manager", AGENT: "Agent", COORDINATOR: "Listing coordinator", ACCOUNTANT: "Accountant" };
export const roleHelp: Record<Role, string> = {
  OWNER: "Everything, including settings. Own WhatsApp chats only",
  MANAGER: "Everything except company settings",
  AGENT: "Their own leads, clients, deals, calls and WhatsApp",
  COORDINATOR: "Listings, permits, viewings and tasks. No money",
  ACCOUNTANT: "Deals, commission and reports. No client chats but their own",
};

const ALL: Role[] = ["OWNER", "MANAGER", "AGENT", "COORDINATOR", "ACCOUNTANT"];
const MANAGERS: Role[] = ["OWNER", "MANAGER"];
/** Who may open which screen. The API must check the same table. */
export const access: Record<string, Role[]> = {
  "/dashboard": ALL,
  "/inbox": ALL,
  "/calls": ALL,
  "/leads": [...MANAGERS, "AGENT"],
  "/follow-ups": [...MANAGERS, "AGENT"],
  "/clients": [...MANAGERS, "AGENT", "COORDINATOR"],
  "/listings": [...MANAGERS, "AGENT", "COORDINATOR"],
  "/viewings": [...MANAGERS, "AGENT", "COORDINATOR"],
  "/deals": [...MANAGERS, "AGENT", "ACCOUNTANT"],
  "/tasks": ALL,
  "/team-chat": ALL,
  "/boards": ALL,
  "/tickets": ALL,
  "/attendance": ALL,
  "/team": MANAGERS,
  "/reports": [...MANAGERS, "ACCOUNTANT"],
  "/assistant": MANAGERS,
  "/ai-log": ALL,
  "/settings": ALL,
};
export const canOpen = (role: Role, path: string) => access[`/${path.split("/")[1]}`]?.includes(role) ?? false;
export const isManager = (user: User) => MANAGERS.includes(user.role);
/** Agents work on their own records; everyone else who can open a screen sees all of it. */
export const seesAllRecords = (user: User) => user.role !== "AGENT";

export const sourceLabels: Record<Source, string> = { PROPERTY_FINDER: "Property Finder", BAYUT: "Bayut", DUBIZZLE: "Dubizzle", WHATSAPP: "WhatsApp", WEBSITE: "Website", REFERRAL: "Referral", WALK_IN: "Walk-in" };
export const portalSources: Source[] = ["PROPERTY_FINDER", "BAYUT", "DUBIZZLE"];
export const stageLabels: Record<LeadStage, string> = { NEW: "New", CONTACTED: "Contacted", VIEWING: "Viewing", OFFER: "Offer", WON: "Won", LOST: "Lost" };
export const clientKinds: Record<ClientKind, string> = { BUYER: "Buyer", TENANT: "Tenant", OWNER: "Property owner", INVESTOR: "Investor" };
export const listingLabels: Record<ListingStatus, string> = { DRAFT: "Draft", PUBLISHED: "Published", RESERVED: "Reserved", CLOSED: "Sold or rented" };
export const viewingLabels: Record<ViewingStatus, string> = { PLANNED: "Planned", DONE: "Done", CANCELLED: "Cancelled", NO_SHOW: "No-show" };
export const taskLabels: Record<TaskStatus, string> = { TODO: "To do", DOING: "In progress", DONE: "Done" };
export const ticketKinds: Record<TicketKind, string> = { IT: "Computer or CRM", CLIENT: "Client complaint", PROPERTY: "Property or maintenance", DOCUMENTS: "Documents", OTHER: "Other" };
export const ticketLabels: Record<TicketStatus, string> = { OPEN: "Open", WORKING: "In progress", WAITING: "Waiting", CLOSED: "Closed" };
export const officeKinds: Record<OfficeKind, string> = { OFFICE: "Main office", BRANCH: "Branch" };
export const priorityLabels: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
export const aiModeLabels: Record<AiMode, string> = { OFF: "Off", SUGGEST: "Suggest", AUTO: "Auto" };
export const aiModeHelp: Record<AiMode, string> = {
  OFF: "Only people reply.",
  SUGGEST: "AI writes a draft. Nothing goes out until a person sends it.",
  AUTO: "AI replies by itself and calls a person when it should.",
};

/** A sale and a tenancy have different steps and papers. */
export const dealStages: Record<DealStage, { SALE: string; RENT: string }> = {
  OFFER: { SALE: "Offer", RENT: "Offer" },
  FORM_F: { SALE: "Form F signed", RENT: "Contract signed" },
  NOC: { SALE: "Developer NOC", RENT: "Cheques received" },
  TRANSFER: { SALE: "DLD transfer", RENT: "Ejari" },
  COMPLETED: { SALE: "Completed", RENT: "Completed" },
};
export const dealDocuments = {
  SALE: ["Form A (seller)", "Form B (buyer)", "Form F / MoU", "Passport and Emirates ID", "Title deed", "Developer NOC", "10% deposit cheque"],
  OFF_PLAN: ["Reservation form", "Passport and Emirates ID", "Sale and purchase agreement", "Oqood registration", "Escrow payment receipt"],
  RENT: ["Tenancy contract", "Passport and Emirates ID", "Title deed", "Rent cheques", "Security deposit", "Ejari certificate"],
};
/** Dubai Land Department transfer fee on a sale. */
export const DLD_FEE_PERCENT = 4;
export const VAT_PERCENT = 5;

export const areas = ["Dubai Marina", "Downtown Dubai", "Business Bay", "Palm Jumeirah", "Jumeirah Village Circle", "Dubai Hills Estate", "Arabian Ranches", "Dubai Creek Harbour", "Jumeirah Lake Towers", "DIFC"];
export const propertyTypes = ["Apartment", "Villa", "Townhouse", "Penthouse", "Office"];
/** What people in Dubai speak, with the code the voice service uses. */
export const languageCodes: Record<string, string> = { Arabic: "ara", English: "eng", Urdu: "urd", Hindi: "hin", Russian: "rus", Chinese: "zho", French: "fra", Filipino: "fil", Persian: "fas", Malayalam: "mal", Tamil: "tam", Bengali: "ben", Punjabi: "pan", Pashto: "pus" };
export const languages = Object.keys(languageCodes);
/** After a person wrote, the AI stays quiet for a while. Then it goes on by itself. */
export const REPLIED = "you replied yourself", QUIET_MINUTES = 10;
export const channelLabels: Record<CallChannel, string> = { PHONE: "Phone", WHATSAPP: "WhatsApp", WEB: "Browser" };
