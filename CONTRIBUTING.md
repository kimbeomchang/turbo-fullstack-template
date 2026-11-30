# Contributing

Use `main` as the single trunk.

1. Switch to `main` and update it with `git pull --ff-only`.
2. Create a short-lived branch, for example `git switch -c feat/health-check`.
3. Commit with a Conventional Commit subject. Run `pnpm check` and `pnpm api:check` before requesting review.
4. Open a pull request directly against `main`. Resolve CI failures and independent review feedback. If `main` advances, update the PR branch and rerun checks.
5. After approval and passing checks, squash merge and delete the branch.

In a generated GitHub repository, enable **Always suggest updating pull request branches** in **Settings → General → Pull Requests**. After the first CI run, create a `main` ruleset that requires a pull request, independent approval and the four check names listed in the [repository setup](README.md#repository-settings-after-creation). Select **Require branches to be up to date before merging** and leave bypass actors empty to block direct pushes.
