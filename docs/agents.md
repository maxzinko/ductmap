# AI agents

An AI assistant can work on your board through Ductmap's MCP server. It can read the roadmap, requests and
changelog, and with a read-and-write key it can triage requests, move roadmap items, draft and publish changelog
posts, and change the board's settings. It goes through the same checks as the admin, what it does to items,
requests and posts shows in their history as "via API key ‘Name’", and the emails it causes are the ones a teammate's change would send.

It works with any client that speaks the Model Context Protocol over Streamable HTTP: Claude Code, Claude Desktop,
Cursor, and others.

## 1. Make a key

In the admin, open **Settings → AI agents**, give the key a name (the assistant that will use it, like "Claude") and
pick what it can do:

- **Read only**: looks at the roadmap, requests and changelog. It can't change anything.
- **Read and write**: also accepts, merges, declines and deletes requests, replies, moves and edits items, drafts
  and publishes posts, and changes the board's settings. Settings need a key made by the owner or an admin: a key whose
  maker is now an editor can do the rest, but not that.

The key looks like `dm_live_` and 48 characters. Ductmap shows it once and keeps only a hash, so copy it then. Owners
and admins can make keys. A board can have 20.

A key works on its own board only. It stops working the moment you revoke it, or for good when the person who made it is
removed from the team.

## 2. Connect your assistant

The server address is your Ductmap address with `/api/mcp` on the end:

- Ductmap Cloud: `https://ductmap.com/api/mcp`, for every board. The key decides which board.
- Self-hosted: your `APP_URL` with `/api/mcp`, like `https://roadmap.example.com/api/mcp`.

Settings → AI agents shows the commands below with your real address filled in. Replace `dm_live_…` with your key.

### Claude Code

```sh
claude mcp add --transport http ductmap https://ductmap.com/api/mcp --header "Authorization: Bearer dm_live_…"
```

Add `--scope user` to have it in every project, or `--scope project` to share it through `.mcp.json` in the repo.
In a shared `.mcp.json`, keep the key out of the file with an environment variable:

```json
{
  "mcpServers": {
    "ductmap": {
      "type": "http",
      "url": "https://ductmap.com/api/mcp",
      "headers": { "Authorization": "Bearer ${DUCTMAP_KEY}" }
    }
  }
}
```

Check it with `claude mcp list`, or `/mcp` inside Claude Code.

### Cursor

Add this to `.cursor/mcp.json` in a project, or `~/.cursor/mcp.json` for all of them:

```json
{
  "mcpServers": {
    "ductmap": {
      "url": "https://ductmap.com/api/mcp",
      "headers": { "Authorization": "Bearer dm_live_…" }
    }
  }
}
```

### Claude Desktop, and apps that only start local servers

Claude Desktop's config file starts local servers, so it reaches Ductmap through
[mcp-remote](https://github.com/geelen/mcp-remote), which needs Node.js. Open **Settings → Developer → Edit Config**
and add:

```json
{
  "mcpServers": {
    "ductmap": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://ductmap.com/api/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer dm_live_…" }
    }
  }
}
```

The key sits in `env`, and there's no space after `Authorization:`, because Claude Desktop on Windows breaks
arguments that contain spaces. Restart Claude Desktop after saving.

Other apps that take a command for an MCP server work the same way.

### ChatGPT and claude.ai

Connectors that sign in with OAuth can't use a Ductmap key yet. OAuth sign-in for the MCP server is planned. Until
then, use one of the clients above.

## What the assistant can do

| Tool | Key | What it does |
| --- | --- | --- |
| `get_board` | any | The board's statuses (with what each means), areas, and counts. |
| `list_items`, `get_item` | any | Roadmap items with status, area, target and votes; one item with its linked requests, posts and history. |
| `list_requests`, `get_request` | any | Requests by status, sorted by votes or newest; one request with its reply, decline reason and history. |
| `list_posts`, `get_post` | any | Changelog posts and their bodies. |
| `search` | any | Items and requests whose title or description has the words. |
| `create_item`, `update_item` | write | Add an item, or change its title, description, type, area, target or visibility. |
| `move_item` | write | Move an item to a status. To done, it ships today and its voters are emailed. |
| `archive_item` | write | Take an item off the roadmap, keeping its votes and history. |
| `accept_request` | write | Accept onto the roadmap: link to an item or create one. |
| `merge_request` | write | Merge a duplicate into another open request. Its votes move. |
| `decline_request` | write | Decline with a reason. The reason is public and emailed to the author. |
| `delete_request` | write | Delete a request for good, with its votes, history and the duplicates merged into it. Nobody is emailed, and it can't be undone. |
| `reply_to_request` | write | Set the team's public reply. Voters and the author are emailed. |
| `mark_under_review` | write | Tell voters and the author the team is looking. |
| `draft_post`, `update_post` | write | Write or edit a changelog post. |
| `publish_post` | write | Publish now or schedule. Subscribers and voters are emailed. |
| `get_settings` | any | The board's settings, as Settings shows them (below). |
| `update_settings` | write, made by an owner or admin | Change some of those settings. Returns them after, with the fields that changed. |

Statuses and areas can be named instead of given by id: `move_item` takes `done`, `planned` or a label like
`Shipped`.

### Settings

`get_settings` and `update_settings` share one shape. A change passes only the fields it changes, and what
`get_settings` returns can be sent back as it is:

```json
{
  "name": "Harbor",
  "tagline": "Docks for your boats",
  "website": "https://harbor.app",
  "brandColor": "#6d5efc",
  "badge": true,
  "badgeShows": true,
  "sections": { "roadmap": true, "requests": true, "changelog": true },
  "display": { "showVotes": true, "showBugs": true, "showAreas": true, "showFilterCounts": true },
  "requests": {
    "whoCanPost": "verified",
    "notifyTeam": true,
    "suggestDuplicates": true,
    "duplicateMethod": "keywords",
    "declineTemplates": [{ "name": "Out of scope", "body": "…" }]
  },
  "changelog": { "digest": "weekly", "defaultArt": "shapes" },
  "emailFooter": "minimal",
  "statuses": [{ "id": "…", "kind": "planned", "label": "Planned", "description": "On the list. Starting soon.", "color": "violet", "hidden": false }]
}
```

`{ "requests": { "whoCanPost": "approve" } }` makes new requests wait for a teammate's approval. A status is found by
its id or its kind: `{ "statuses": [{ "id": "done", "label": "Released" }] }`. `declineTemplates` replaces the whole
list. Three fields only describe: a status's `id` and `kind` (which name it), and `badgeShows`, whether the badge
really shows (always on Free, whatever `badge` says). A patch may repeat them as they are, but not change them.

A change goes through the admin's own Save, so the same rules apply (a name up to 60 characters, at least one
section on, only Pro boards hide the badge), and the public page changes at once. Each change is recorded under the
key's name in the board's activity log, which the data export (Settings → Data) includes; the admin doesn't show it
on a page. A patch that matches what's there, spaces and a website's spelling aside, saves nothing. The board's address, custom domain, plan and billing, team, keys, logo,
areas, email server and AI stay in the admin: a field `update_settings` can't change is refused by name, never
silently dropped. A good assistant asks you before it changes who can post or turns a section off.

### Emails

An assistant's changes send the same emails as the admin's: "It shipped" and "It's on the roadmap" to voters,
"Under review", the decline reason to the author, replies, and changelog posts to subscribers. Emails wait a minute
in the outbox before they go out, and nobody hears the same news twice. Emails from an assistant are signed by the
team ("The Harbor team"), not by a person.

Tools that email people say so in their descriptions, so a good assistant asks you before it uses them, and before
it deletes a request. You can also turn the emails off per call (`email_voters: false` on `move_item` and
`accept_request`).

### Limits

Each key may send 120 requests and make 30 changes a minute. Over that, the server answers with a sentence saying
how long to wait. Twenty wrong keys from one address in ten minutes make that address wait too (counted per server process, so on
serverless hosting it's a light brake, not a wall).

## Security

- Only a SHA-256 hash of each key is stored, with its first characters (`dm_live_ab12cd34`) to find and recognise it.
  Logs show only that prefix.
- Every id a tool gets is looked up on the key's board, so a key can never read or change another board.
- In the cloud the server answers on `ductmap.com` only, never on a board's own address.
- Revoking a key, or removing the person who made it from the team, stops it with the next request.

## Checking a server by hand

`scripts/mcp-check.mts` connects with the official MCP client, lists the tools and calls `get_board`:

```sh
DUCTMAP_MCP_URL=https://ductmap.com/api/mcp DUCTMAP_KEY=dm_live_… npx tsx scripts/mcp-check.mts
```
