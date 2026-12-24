import type { MemberRole } from './api.js';

/** Workspaces ("project" in code and in addresses), their members and invitations, as the dashboard and the API exchange them. */

export interface Workspace {
  id: string;
  name: string;
  /** The role of the person who asks. */
  role: MemberRole;
}

export interface NewWorkspace {
  name: string;
  /** Any page of the app. Its origin becomes the first allowed website. */
  website: string;
}

export interface WorkspaceChange {
  name: string;
}

export interface Member {
  accountId: string;
  email: string | null;
  name: string;
  role: MemberRole;
}

export interface MemberChange {
  role: MemberRole;
}

/** One that nobody accepted yet. It may have expired. */
export interface Invitation {
  id: string;
  email: string;
  role: MemberRole;
  expiresAt: string;
}

export interface NewInvitation {
  email: string;
  role: MemberRole;
}

export interface InvitationAnswer {
  /** From the link in the email: `/invitation#token=...`. */
  token: string;
}
