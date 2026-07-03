# Managed Service Relay — Endpoint Contract

In **managed mode**, customer sites never see your Anthropic API key. Instead
they call a small relay service **you** host. The relay:

1. Validates the customer's license key (their monthly subscription).
2. Forwards the request to the Anthropic Messages API using **your** API key.
3. Returns Anthropic's JSON response unchanged.

You can implement it in anything (a small Node/PHP/Python app, a Cloudflare
Worker, etc.) and wire the license check to your billing system (Stripe
subscriptions work well: license key = subscription lookup key or a key you
issue on `checkout.session.completed`).

The plugin's "Managed service URL" setting points at the base URL below
(default `https://api.your-service.com/claude-askbox/v1` — change it to your
real host in `cab_default_options()` before distributing the plugin).

---

## 1. `POST {base}/validate`

Called when the admin saves/validates their license, then re-checked every
12 hours (cached in a transient on the customer site).

**Request body (JSON):**

```json
{
  "license_key": "cak_xxxxxxxxxxxx",
  "site_url": "https://customersite.com"
}
```

**Response (200, JSON):**

```json
{
  "valid": true,
  "plan": "Pro Monthly",
  "expires": "2026-08-01"
}
```

Return `"valid": false` for unknown/cancelled/past-due subscriptions.
Binding the license to `site_url` on first validation prevents one
subscription being shared across many sites.

## 2. `POST {base}/ask`

Called for every visitor question.

**Headers:**

| Header              | Value                            |
| ------------------- | -------------------------------- |
| `Content-Type`      | `application/json`               |
| `X-CAB-License-Key` | the customer's license key       |
| `X-CAB-Site-URL`    | the customer's site URL          |

**Request body:** exactly the Anthropic Messages API body the plugin built —
`model`, `max_tokens`, `system`, `messages`. Your relay should:

1. Reject with `401`/`402`/`403` if the license is invalid or the
   subscription is inactive (the plugin clears its cached license status on
   these codes and shows the visitor a friendly error).
2. **Clamp** `model` and `max_tokens` server-side to what the customer's
   plan allows (never trust the client for billing-relevant values).
3. Forward to `https://api.anthropic.com/v1/messages` with headers
   `x-api-key: <YOUR key>` and `anthropic-version: 2023-06-01`.
4. Record usage per license (tokens are in `response.usage`) so you can
   enforce monthly quotas per plan.
5. Return Anthropic's response body and status code unchanged.

**Response:** the raw Anthropic Messages API response. The plugin parses
`content[].text` and handles `stop_reason: "refusal"` gracefully.

---

## Suggested plan enforcement

| Plan     | Model cap          | Monthly question cap |
| -------- | ------------------ | -------------------- |
| Starter  | claude-haiku-4-5   | 500                  |
| Pro      | claude-sonnet-5    | 3,000                |
| Business | claude-opus-4-8    | 10,000               |

Enforce caps in the relay and return `402 Payment Required` with
`{"error": {"message": "Monthly quota reached"}}` when exceeded.
