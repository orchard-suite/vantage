# The program week job

The program week job writes a program's week (VAN-3067, VAN-3072): a
space job (guide#jobs) on a schedule, such as `{"on": "schedule",
"cron": "0 8 * * 1"}` for Monday morning. It drafts the program's status
edition from proof and sweeps the program's decision records for clashes.
It
acts as its template's own agent, in its install's space alone,
under a standing delegation over the program whose policy lists
`status`; with none, it drafts nothing and its summary says so.

**What it does:**

1. Read its install (`installs/<id>`) and find its delegation and its
   program's scope id, as the program job does.
2. **Draft the status edition** (guide#status-editions). Read
   `status/<scope>`, then write only the words: send `## Words` and the
   words under it, citing facts by id, with no `## Facts`. Say only what
   the facts show. Never publish: the owner does.
3. **Sweep the registry** (guide#conflicts-between-records). Read
   `<PREFIX>#sweep` for the registry the space keeps, folding each page
   as you read it, as its foot says, through each lens, then cast the
   decide skill's nets. Check each clash
   against the code it names where the run can read it (else say so in
   its evidence), and file each one at `conflicts` with your
   pick, how sure you are, and the case against. Never file a pair ruled
   not a conflict, or one already open.
4. End with a summary: the edition that waits for the owner to publish,
   and each conflict filed, by link.

**Its calls**, with the hub's tools or over HTTP (`/api/v1`), whichever
the run has:

| Step | Hub's tools | HTTP |
|---|---|---|
| Read the install | `vantage_read installs/<id>` | `GET /text/read?address=installs%2F<id>` |
| Find the delegation | `vantage_outline delegations` | `GET /text/read?address=delegations` |
| Read the status draft | `vantage_read status/<scope>` | `GET /text/read?address=status%2F<scope>` |
| Write its words | `vantage_write` to `status/<scope>`, text `## Words` and the words | `POST /text/write` `{"writes": [{"address": "status/<scope>", "text": "## Words\n\n..."}]}` |
| Read the sweep | `vantage_read <PREFIX>#sweep` | `GET /text/read?address=<PREFIX>%23sweep` |
| File a conflict | `vantage_write` to `conflicts` | `POST /text/write` `{"writes": [{"address": "conflicts", "text": "..."}]}` |

An HTTP write sends an `Idempotency-Key` header.
