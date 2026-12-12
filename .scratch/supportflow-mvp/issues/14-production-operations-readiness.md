# 14: Prepare for production operations

**What to build:** Operators can restore SupportFlow data and follow a documented manual process for approved Workspace deletion requests before production launch.

**Blocked by:** [13: Run the MVP demo in staging](./13-staging-mvp-demo.md)

**Status:** ready-for-agent

## Acceptance criteria

- [ ] The chosen managed authentication and AI providers are documented with the deployment requirements they satisfy.
- [ ] An operator can restore a managed database backup in an isolated environment and verify representative Workspace data.
- [ ] The production retention period and deletion recovery window are agreed and documented.
- [ ] An operator rehearses the deletion workflow with disposable data. It preserves data during the recovery window, removes the target Workspace’s data afterward, and leaves other Workspaces intact.
- [ ] The procedure covers handling approved requests and the relevant backup retention behavior. No self-service deletion is required.

[SupportFlow MVP specification](../../../SPEC.md)
