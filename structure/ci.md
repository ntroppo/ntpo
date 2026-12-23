# CI

The repository checks in `.github/workflows/ci.yml` run on pushes and pull requests. They install the locked dependencies with pnpm and run formatting, lint, type checking, the agent surface audit, the context budget check and Knip. The job has read access to repository contents. It cannot publish a release.

Use `.github/ISSUE_TEMPLATE/bug_report.yml` or `.github/ISSUE_TEMPLATE/feature_request.yml` to report public issues. Follow [SECURITY.md](../SECURITY.md) for private reports. The review checklist is in `.github/PULL_REQUEST_TEMPLATE.md`.

See the [local checks](../docs/operations/development.md#checks) and [merge instructions](../docs/operations/merging.md).
