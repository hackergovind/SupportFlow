# 02: Invite an Agent

**What to build:** An Owner or Admin emails an invitation. The invitee signs in or creates a User account to join the intended Workspace as an Agent.

**Blocked by:** [01: Sign in, create, and switch Workspaces](./01-workspace-sign-in.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] An Owner or Admin can invite an Agent by email and see their Membership once accepted.
- [ ] An invitee can accept after signing in or creating an account, including a User who already belongs to another Workspace.
- [ ] Accepting an invitation only grants the intended account a Membership in the intended Workspace. Repeated acceptance does not create duplicate Memberships.
- [ ] An Agent cannot issue invitations. Verify the restriction at the API boundary.
- [ ] Acceptance appears in the Workspace Audit history with the actor and time.

[SupportFlow MVP specification](../../../SPEC.md)
