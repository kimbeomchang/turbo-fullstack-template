# React + NestJS fullstack template

The private `web` and `api` apps share one pnpm workspace. Vite proxies relative `/api` requests in real development. The built Nest app serves the SPA, API and Scalar documentation on one origin.

## Start a project

On GitHub, choose **Use this template → Create a new repository**, leave **Include all branches** off, then clone the new repository. For contributing to the template itself, clone this repository.

Install the exact Node version in `.node-version`. From the repository root, install the pnpm version pinned in `package.json`, verify the toolchain, then start development:

```sh
npm install --global "$(node -p 'require("./package.json").packageManager')"
node scripts/doctor.mjs
pnpm install --frozen-lockfile
pnpm dev
```

The doctor runs before dependencies are installed. It checks the active Node.js and the pnpm on `PATH` outside the project directory, so pnpm cannot switch to the pinned version before reporting. If either version differs or pnpm is missing, the doctor prints how to fix it.

Open [the web app](http://127.0.0.1:5173) and [the API reference](http://127.0.0.1:3000/api/docs).

## Development modes

| Command             | What runs                                        |
| ------------------- | ------------------------------------------------ |
| `pnpm dev`          | Web and API together                             |
| `pnpm dev:web`      | Web with the real API proxy                      |
| `pnpm dev:api`      | Nest API only                                    |
| `pnpm dev:web:mock` | Web with a fixed MSW health response             |
| `pnpm storybook`    | Component stories and MSW scenarios at port 6006 |

Optional overrides go in app-local `.env` files. See `apps/api/.env.example` and `apps/web/.env.example`. The API and Vite validate their settings at startup. The web app validates its public settings with T3 Env Core. All modes start with defaults and require no secrets.

| App             | Variable           | Default / use                               |
| --------------- | ------------------ | ------------------------------------------- |
| API             | `HOST`             | `127.0.0.1` locally, `0.0.0.0` in the image |
| API             | `PORT`             | `3000`, integer from 1 to 65535             |
| API             | `WEB_DIST`         | Optional path to the built SPA              |
| Vite dev server | `API_PROXY_TARGET` | `http://127.0.0.1:3000`, HTTP(S) only       |
| Web             | `VITE_APP_NAME`    | Optional nonempty public label              |

Treat all `VITE_*` values as public build inputs. Keep credentials on the API side and out of the repository and image.

## Optional Sentry observability

Set up two Sentry projects, one for React and one for NestJS. Use the React project's public DSN in `apps/web/.env` and the NestJS project's DSN in `apps/api/.env` or the API process environment. The two DSNs are independent. An absent or empty DSN leaves that SDK uninitialized, including in the standard local and CI workflows.

| Web build variable               | API runtime variable        | Default / use                                                          |
| -------------------------------- | --------------------------- | ---------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`                | `SENTRY_DSN`                | Unset. Use the respective project's DSN.                               |
| `VITE_SENTRY_ENVIRONMENT`        | `SENTRY_ENVIRONMENT`        | Vite mode for web, `NODE_ENV` or `development` for API.                |
| `VITE_SENTRY_RELEASE`            | `SENTRY_RELEASE`            | Optional. Set a deploy identifier, such as the Git commit SHA.         |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` | `SENTRY_TRACES_SAMPLE_RATE` | `0.1`. Use a value from 0 to 1. Use 0 to disable local trace sampling. |
| `VITE_SENTRY_ENABLE_LOGS`        | `SENTRY_ENABLE_LOGS`        | `false`. Set to `true` to send the scoped application logs.            |

Restart Vite or rebuild the SPA after changing a `VITE_` value. In Docker, pass public web values using `docker build --build-arg VITE_SENTRY_DSN=…` and configure the API when starting the container using `docker run --env-file path/to/api.env …`. The API resolves runtime variables before the app loads and gives them precedence over its app-local `.env`. Keep authentication tokens, including `SENTRY_AUTH_TOKEN`, out of Vite variables and the image.

The browser sends trace headers only to same-origin `/api` requests. The Vite proxy forwards them in development, and Nest continues the trace when both apps are enabled. When propagating between Sentry projects, configure them in the same organization. The API's generated request ID appears in its 5xx response, local diagnostic log, Sentry event and scoped error log, and in the request span when sampled. Browser warnings contain the operation and failure kind. Expected API 4xx and cancelled browser requests produce no error events. The local API failure log contains the request ID and HTTP status. Sentry omits request bodies, query values, headers, cookies, and breadcrumbs. Server spans label requests with registered route templates when available and omit raw URL attributes.

For readable production stacks, optionally upload private source maps using the Sentry tools for [Vite](https://docs.sentry.io/platforms/javascript/guides/react/sourcemaps/uploading/vite/) and [NestJS](https://docs.sentry.io/platforms/javascript/guides/nestjs/sourcemaps/uploading/). Use the same release identifiers at upload and runtime, supply the upload token through your CI secret store, and remove maps from the deployed SPA after upload. Source map generation and uploads are optional. The Chromium tests use fake DSNs and a loopback envelope collector.

## API contract

`GET /api/health` takes optional `check=basic` or `check=extended`. The basic check returns HTTP 200 and `{ "success": true, "error": null, "data": { "status": "ok" } }`. The extended check illustrates a documented HTTP 422 with `HEALTH.UNSUPPORTED_CHECK`. Health responses use `Cache-Control: no-store`.

`POST /api/health/{check}` demonstrates typed path parameters and the JSON request envelope. Send `{ "data": { "expectedStatus": "ok" } }`. An expectation of `unavailable` against a healthy service returns HTTP 409 with `HEALTH.STATUS_MISMATCH` and the expected and actual statuses.

JSON API failures carry `success: false`, `data: null`, and an error with a stable code, message and request ID. Documented codes may include typed details. Missing API routes return JSON 404. The SPA and API documentation use their own content types.

Edit the API routes, Zod schemas and error registry, then run `pnpm api:generate` and commit the generated OpenAPI JSON, client, schemas and MSW handlers. The generator builds its Nest application in process without binding a port. Scalar serves the same checked-in spec at `/api/openapi.json`. The documented error statuses come from the registry that sets runtime HTTP statuses.

In the web app, use `useQuery(healthOptions())` and `useMutation(healthAssertionOptions({ onError }))` from the health adapter. The adapter uses Orval's generated Fetch runtime, validates errors against their exact status schemas, and distinguishes transport errors from HTTP failures. Mutation callbacks receive successful HTTP 200 results in `onSuccess` and validated HTTP failures or transport errors in `onError`. Use the `HealthTransportError` class to narrow transport failures and the HTTP error's `response.status` or `response.data.error.code` to narrow documented error details.

Use `healthOptions()` when rendering, prefetching, or invalidating validated health reads. Its cache stores the full validated HTTP 200 envelope, and `select` exposes the health payload. The dedicated key isolates cached responses and in-flight requests from the raw generated GET options.

| Command                     | What it checks or produces                     |
| --------------------------- | ---------------------------------------------- |
| `pnpm api:check`            | Regenerated content and tracked file inventory |
| `pnpm check`                | Read-only Biome, TypeScript and test checks    |
| `pnpm lint` / `pnpm format` | Read-only Biome check / apply formatting       |
| `pnpm typecheck`            | App and contract type checks                   |
| `pnpm test`                 | Jest/Supertest API and Vitest/MSW web tests    |
| `pnpm build`                | Compiled API and SPA                           |
| `pnpm test:e2e`             | Chromium against the built Nest server         |
| `pnpm storybook:build`      | Static Storybook                               |

Before running Chromium tests locally, run `pnpm exec playwright install chromium`. Playwright retains traces from failing tests under `test-results/`. The install activates Lefthook for staged checks, Conventional Commit messages and pre-push verification.

## Single-container build

```sh
docker build -t fullstack-template .
docker run --rm -p 127.0.0.1:3000:3000 fullstack-template
```

Open [the built app](http://127.0.0.1:3000/health) and [Scalar](http://127.0.0.1:3000/api/docs). The image runs as the Node user. An optional public label can be set with `--build-arg VITE_APP_NAME="My App"`.

Docker checks `GET /api/health` on the runtime `HOST` and `PORT`. For wildcard binds, it uses the matching loopback address (`0.0.0.0` → `127.0.0.1`, `::` → `::1`). A healthy response is HTTP 200 with `success: true`, `error: null`, and `data.status: "ok"`. See the health status with `docker ps`. To change the container port, use matching runtime and publish settings, for example `-e PORT=3100 -p 127.0.0.1:3100:3100`.

## Repository settings after creation

Use `main` as the only long-lived branch. Branch from updated `main`, open a PR targeting `main`, wait for CI and independent review, then squash merge and delete the work branch. See [CONTRIBUTING.md](CONTRIBUTING.md) for the steps.

Under **Settings → General → Pull Requests**, enable **Allow squash merging** and disable **Allow merge commits** and **Allow rebase merging**. Enable automatic head branch deletion and **Always suggest updating pull request branches**. In the first pull request, open the **Checks** tab or the checks section of the **Conversation** tab to confirm the four GitHub Actions job names. After the first CI run, configure a ruleset targeting `main` under **Settings → Rules → Rulesets**, or use branch protection where available. Require PRs and independent approval, require the four CI checks below, and enable **Require branches to be up to date before merging**. Enforce the PR rule without bypass actors to block direct pushes. Block force pushes and branch deletion. After saving, return to the PR and confirm the merge box lists the required checks and blocks merging when any check is missing or the head branch is behind.

- Quality checks
- Chromium end-to-end
- Storybook build
- Container smoke

For release verification after the template implementation lands on `main`, use **Use this template** with **Include all branches** off in an owner-approved test repository. Confirm its default branch is `main`. Clone it into a path containing spaces, run the frozen install, `pnpm api:check`, `pnpm check`, Chromium, Storybook and the container smoke steps. Verify a PR against its `main` starts all four jobs before selecting them in the ruleset.
