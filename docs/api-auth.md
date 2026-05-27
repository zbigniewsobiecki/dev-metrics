# API authentication

All credentials are stored in the OS keychain via `@napi-rs/keyring`. They are never written to disk in plaintext.

## GitHub

**Type:** fine-grained Personal Access Token (recommended) or classic PAT.

**Create:** https://github.com/settings/tokens

**Scopes:**
- `repo` (or `public_repo` if only public repositories)
- `read:org` (for team / CODEOWNERS resolution)
- `read:user` (for user metadata)

**Setup:**
```bash
dev-metrics init
# paste token when prompted
```

On `init`, the tool calls `GET /user` to verify the token. A 401 surfaces with a link back here to regenerate.

**Rate limits:** 5000 req/hr with a PAT. If you sync more than ~10 active repos, consider upgrading to a GitHub App (not implemented in v1; roadmap).

## Jira

**Type:** API token + account email → Basic Auth.

**Create:** https://id.atlassian.com/manage-profile/security/api-tokens

**Base URL:** `https://<your-domain>.atlassian.net` (no trailing slash).

**Setup:**
```bash
dev-metrics init
# paste base URL, email, token when prompted
```

On `init`, the tool calls `/rest/api/3/myself` to verify.

**Rate limits:** Atlassian enforces a global points budget (default 65,000/hr) plus burst limits (100 rps). `Retry-After` is honored automatically.

**Scopes & permissions:** the account needs `Browse Projects` on every project listed under `jira.projects` in the config. Comments restricted to roles or groups the account doesn't belong to are silently invisible — this is a Jira-level limitation, not a tool bug.

## Rotation

To update a token:
```bash
dev-metrics init --force
```

This prompts again and overwrites the keychain entries.

## Storage location

- **macOS:** Keychain Access (search "dev-metrics")
- **Windows:** Credential Manager
- **Linux:** Secret Service (gnome-keyring / kwallet)

If no keychain backend is available, the tool falls back to an in-memory store (set `DEV_METRICS_CREDENTIAL_BACKEND=memory`) — not recommended for production use.
