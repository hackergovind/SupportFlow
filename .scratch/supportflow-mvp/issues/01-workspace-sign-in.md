# 01: Sign in, create, and switch Workspaces

**What to build:** A User signs in through managed authentication, creates a Workspace, and switches between Workspaces they belong to. The Workspace they select determines the data and role available to them.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

## Acceptance criteria

- [ ] A signed-in User can create a Workspace and becomes its Owner.
- [ ] A User with two Memberships can switch Workspaces and sees the selected Workspace on reload.
- [ ] The backend validates active Membership on each scoped request and derives the Workspace from the authenticated session.
- [ ] A signed-out User or a User without Membership cannot access the Workspace through the UI or API.
- [ ] Workspace selection and current role are verified at the public application boundary.

[SupportFlow MVP specification](../../../SPEC.md)
