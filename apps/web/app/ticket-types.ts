export const ticketStatuses = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_ON_CUSTOMER: "Waiting on Customer",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
} as const;
export const categories = {
  BILLING: "Billing", TECHNICAL: "Technical", ACCOUNT: "Account", REFUND: "Refund",
  DELIVERY: "Delivery", GENERAL: "General", OTHER: "Other",
} as const;
export const priorities = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" } as const;
export const nextStatuses: Record<keyof typeof ticketStatuses, (keyof typeof ticketStatuses)[]> = {
  OPEN: ["IN_PROGRESS", "WAITING_ON_CUSTOMER"],
  IN_PROGRESS: ["WAITING_ON_CUSTOMER", "RESOLVED"],
  WAITING_ON_CUSTOMER: ["IN_PROGRESS", "RESOLVED"],
  RESOLVED: ["CLOSED", "OPEN"],
  CLOSED: ["OPEN"],
};
export const actions: Record<string, string> = {
  INVITATION_ACCEPTED: "Invitation accepted",
  ROLE_CHANGED: "Role changed",
  MEMBERSHIP_REVOKED: "Membership revoked",
  OWNERSHIP_TRANSFERRED: "Ownership transferred",
  STATUS_CHANGED: "Status changed",
  ASSIGNMENT_CHANGED: "Assignment changed",
  REPLY_RECORDED: "Reply recorded",
};
export type Customer = { id: string; name: string };
export type Assignee = { id: string; displayName: string };
export type TicketRow = {
  id: string;
  subject: string;
  status: keyof typeof ticketStatuses;
  category: keyof typeof categories;
  priority: keyof typeof priorities;
  assigneeId: string | null;
  customer: Customer;
  createdAt: string;
};
export type Activity = { id: string; actorName: string; action: string; detail: string | null; createdAt: string; recordId?: string };
export type Ticket = TicketRow & {
  description: string;
  messages: { id: string; body: string; authorName: string; visibility: "REPLY" | "INTERNAL_NOTE"; createdAt: string }[];
  activity: Activity[];
};
export type Notification = { id: string; ticketId: string; ticketName: string };
