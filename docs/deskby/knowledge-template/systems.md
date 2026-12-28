# Systems and repositories

Update this file when a service moves or an environment changes.

## Architecture

```mermaid
flowchart LR
  Client[Web / Mobile] --> API[Backend API]
  API --> Worker[Background Worker]
  Worker --> DB[(Database)]
```

## Repositories

| Repo             | Purpose       | Default branch | Notes                            |
| ---------------- | ------------- | -------------- | -------------------------------- |
| `service-api`    | Main HTTP API | `main`         | Auto-deploys to staging on merge |
| `service-worker` | Async jobs    | `main`         | Reads config from environment    |

## Environments

- **Staging:** `https://staging.example.com` — updated from `main`
- **Production:** `https://app.example.com` — deployed by release tag
