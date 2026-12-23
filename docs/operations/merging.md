# Merging pull requests

This repository has no CI, so no pull request gets a `ntpo-ci-result` check (see
[CI](../../structure/ci.md)). Its default branch is `main`; there is no `dev` branch.

`scripts/merge-pr.ts` merges only when a ntpo-ci pull request run on the exact head ended with a
successful `ntpo-ci-result`, and its default `--repo` is not `ntroppo/ntpo`. It reads the runs of
`ntpo-ci.yml`, which does not exist here, so it cannot merge a pull request in this repository.

Run the checks in [Development](./development.md#checks) before merging. Do not rebase just because
`main` moved; rebase only when GitHub reports the pull request as `CONFLICTING`.

For stacked pull requests, retarget the next one onto `main` before merging the one below it, and
do not delete the merged branch while anything is based on it: deleting a base branch closes the
pull requests stacked on it, and a closed pull request cannot be retargeted.
