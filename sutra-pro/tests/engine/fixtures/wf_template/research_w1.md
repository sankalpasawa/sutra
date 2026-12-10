# Pulse research notes

## R-1: How Gmail, Slack and Windows Task Scheduler support Pulse

**Question.** What do the official Google, Slack and Microsoft documents say about the parts Pulse depends on?
- reading the five Google Workspace mailboxes read-only through the service account key (delegation and token signing)
- incremental Gmail sync, history expiry and quotas
- Slack scopes, whole threads with replies, rate limits, looking up the owner by email and the length of a direct message
- a daily Windows scheduled task that still runs after a missed start

I opened every source below in this run (2026-12-08). Everything here comes from those pages. Anything else is marked **Assumption**. I did not read the key or the token.

### Sources opened in this run (all official)
| # | Owner | Page |
|---|---|---|
| S1 | Google | https://developers.google.com/identity/protocols/oauth2/service-account |
| S2 | Google | https://developers.google.com/workspace/gmail/api/guides/sync |
| S3 | Google | https://developers.google.com/workspace/gmail/api/reference/quota |
| S4 | Google | https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get |
| S5 | Slack | https://docs.slack.dev/reference/methods/conversations.list |
| S6 | Slack | https://docs.slack.dev/reference/methods/conversations.history |
| S7 | Slack | https://docs.slack.dev/reference/methods/conversations.replies |
| S8 | Slack | https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps |
| S9 | Slack | https://docs.slack.dev/reference/methods/users.lookupByEmail |
| S10 | Slack | https://docs.slack.dev/reference/methods/chat.postMessage |
| S11 | Slack | https://docs.slack.dev/reference/methods/chat.getPermalink |
| S12 | Microsoft | https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/schtasks-create |
| S13 | Microsoft | https://learn.microsoft.com/en-us/windows/win32/taskschd/tasksettings-startwhenavailable |

### Findings

**Gmail: service account, delegation and token signing (S1)**
1. A Workspace super administrator must authorise the service account's Client ID under Domain-wide delegation in the Admin console and list the allowed scopes. For Pulse that is only `https://www.googleapis.com/auth/gmail.readonly`. The service account can reach only what the impersonated user can reach, and only within those scopes.
2. To read one mailbox, Pulse puts that user's email (for example `person@example.com`) in the JWT `sub` claim. Pulse needs one token for each of the five mailboxes.
3. The JWT claims are `iss` (service account email), `scope`, `aud` = `https://oauth2.googleapis.com/token`, `iat` and `exp`. `exp` can be at most 1 hour after `iat`. The header must be `"alg": "RS256"`, `"typ": "JWT"`. RS256 is the only algorithm supported.
4. Pulse POSTs the signed JWT to `https://oauth2.googleapis.com/token` with `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` and `assertion=<JWT>`. The doc's example token has `expires_in` 3600. When it runs out, Pulse signs a new JWT. Pulse keeps no refresh token.
5. A newly granted delegation can take a few minutes to start working, and in some cases up to 24 hours. An access failure right after setup is not proof the setup is wrong.

**Gmail: threads, sync and quotas (S2, S3, S4)**
6. `GET https://gmail.googleapis.com/gmail/v1/users/{userId}/threads/{id}` accepts the `gmail.readonly` scope. Formats:
   - `full` gives the bodies, which Pulse needs to judge whether a reply is substantive.
   - `metadata`, with `metadataHeaders[]`, gives only labels and headers.
   - `minimal` gives only IDs and labels.
   **Assumption:** a thread returns every message in it, including the ones labelled SENT. S4 does not say so. Pulse should check each message's labels and From header and should not rely on a separate Sent query.
7. **First connection:** run a full sync with `messages.list` (or `threads.list`) and then the get calls, and store the `historyId` of the newest message.
8. **Later runs:** run a partial sync with `history.list?startHistoryId=<stored>`. It returns the IDs of added messages and label changes.
9. If `startHistoryId` is too old, Gmail returns **HTTP 404** and the client must run a full sync again. History is "usually" kept for at least a week but "might be significantly shorter". Pulse must treat a 404 as "run a full 30-day resync for this mailbox", not as a failure.
10. Quota costs:
    - Limits: 6,000 units per user per minute and 1,200,000 per project per minute.
    - `messages.list` 5 units, `messages.get` 20 (60 in `full`), `threads.list` 10, `threads.get` 40 (120 in `full`), `history.list` 2, `users.getProfile` 1.
    - So a mailbox allows about 50 `full` thread fetches per minute. The first 30-day run must slow itself down or back off on HTTP 429.
    - `metadata` format is cheaper, so Pulse can use it to check whether a thread changed.

**Slack (S5 to S11)**
11. `conversations.list` needs `channels:read` / `groups:read` (and `im:read` / `mpim:read` for DMs). It takes `types=public_channel,private_channel` and `exclude_archived=true`, pages with `limit` and `cursor`, and is Tier 2 (20+ per minute). In the examples, channel objects carry `is_member`. A bot token can read only the conversations the bot is a member of (S6). So "the channels the bot token can access" means the channels where `is_member` is true. Pulse should list the others as "not checked".
12. `conversations.history` needs `channels:history` for public channels and `groups:history` for private ones. It takes `oldest`/`latest` Unix timestamps and `limit` (default 100, max 999, 200 recommended), with cursor paging. It returns channel-level messages. Replies come from `conversations.replies`.
13. `conversations.replies` takes `channel`, `ts` (the parent's ts), `oldest`, `latest`, `limit` and `cursor`, and needs the same history scopes. Pulse calls it for every parent message that has replies, so it sees the whole thread.
14. **Rate limits (S6, S7, S8):** for internal, customer-built ("Custom") apps, both history methods allow 50+ requests per minute with `limit` up to 1,000. Since 2025-05-29, non-Marketplace apps that are commercially distributed (apps created on or after that date, and new installs) are held to **1 request per minute and 15 objects per call** for both methods. **Assumption:** Testlify's bot is an internal app, so the higher limit applies. Pulse should still honour `Retry-After` on HTTP 429 and record a channel as "not checked" instead of failing the whole run.
15. `users.lookupByEmail` needs `users:read.email` and takes `email=person@example.com`. It is Tier 3. It returns `users_not_found` for an unknown or deactivated user.
16. `chat.postMessage` needs `chat:write`. Passing the owner's user ID (`U…`) as `channel` opens or uses the direct message with the owner. A DM between other users is not allowed, and `channel_not_found` means the bot may not DM that user. Message length:
    - `text` should stay within about 4,000 characters (longer messages may be split).
    - Messages over 40,000 characters are cut off and a `message_truncated` warning is returned.
    - Posting is about 1 message per second per channel.
17. `chat.getPermalink(channel, message_ts)` needs no scope and has special limits (hundreds per minute). It returns links like `https://<workspace>.slack.com/archives/C…/p…`, and links to a reply carry `?thread_ts=…&cid=…`. Pulse can use it for the Slack thread link, or build the same pattern locally to avoid one call per thread.
18. **Assumption:** the Gmail thread link `https://mail.google.com/mail/u/<mailbox>/#all/<threadId>` is a convention, not an API guarantee. No official page opened here documents it. It is only a link, so Pulse never calls that host.

**Windows Task Scheduler (S12, S13)**
19. `schtasks /create /sc daily /st HH:mm /tn "<name>" /tr "<command>" /f` creates a daily task at a set 24-hour time. `/f` replaces an existing task with the same name, so changing the run time means re-running with the new `/st`. `/rl LIMITED` is the default. `/tr` is limited to 262 characters.
20. `/it` runs the task only while the user is logged on. Without a stored password (`/rp`) or `/np`, schtasks may prompt for one. `schtasks /query /v` shows "Next Run Time", "Last Run Time" and "Last Result", which HANDOFF can use for "how to check it ran".
21. `StartWhenAvailable` (default **False**) lets a missed time-based start run later, queued with a default 10-minute delay. The `schtasks /create` switches cannot set it. It needs `/xml <file>` with a `<StartWhenAvailable>true</StartWhenAvailable>` element. S13 says it applies to time-based tasks "with an end boundary or … set to repeat infinitely". **Assumption:** a daily trigger counts as repeating. Either way, Pulse must catch up on its own: it ingests everything since the last successful run, so a missed day loses no data.

### What changes in the plan
Here is what changes:
- gmail_client.py signs RS256 JWTs per mailbox (`sub` = mailbox) with only the read-only scope. It syncs with `history.list` and falls back to a full 30-day resync on HTTP 404.
- slack_client.py reads only channels where `is_member` is true, fetches every thread with `conversations.replies`, looks up the owner with `users.lookupByEmail`, and keeps the digest under about 4,000 characters.
- Both clients back off on HTTP 429 and mark a source "not checked" rather than failing the run.
- schedule.py registers the task from XML with StartWhenAvailable=true, and Pulse itself catches up from the last successful run.
