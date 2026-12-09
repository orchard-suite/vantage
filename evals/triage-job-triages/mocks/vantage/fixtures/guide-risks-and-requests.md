### Risks and requests

A program keeps its risks and its front door beside its work, in kinds
built on the shipped `risk` and `request`. A space keeps one kind for
each of request, risk, insight, proposal, goal, unknown, and follow-up: before you add one,
outline the space, and add your labels to the kind it has. The hub
refuses a second and names the first.

```yaml
kind: { name: Payments risks, base: risk }
```

- A risk's labels are `likelihood` and `impact`, each 1 to 5, and
  `trigger`, the day to look at it again; its body is the mitigation.
  The hub works out its exposure, likelihood times impact (1 to 25), and
  shows it on the card (`exposure: 12 (likelihood 3 × impact 4)`) and
  each row (`exposure 12`). It links `threatens` to the items and
  milestones it puts at risk. Its lifecycle: `open`, `mitigating`,
  `accepted` (its owner carries it, a person's move), `closed`, and
  `realized`, which needs a `became` link to the item or
  `incident:<id>` it turned into.
- A request is a program's front door. The space's members and the
  filers it names file one, with a title and a body: at `/request/<space>` on the hub (the
  Work tab links it), with a `vantage_write` to the kind's list, or a module's
  put. Only someone who writes the workspace sets its labels, owner, or
  scope when filing.
- A filer (VAN-2027) is a role a space gives like any member's, with
  `vantage_workspaces {"action": "members", "slug": "shop", "members":
  [{"who": "lead@example.com", "role": "filer"}]}`: a person, a
  `team:<slug>`, or a `group:<name>`. A filer files requests into the
  space and opens nothing else in it: they see only the requests they
  asked. A subject holds one role, so naming a member a filer takes
  their grant away. A space gets the organization as a filer with its
  first request kind; that row is the open door, and removing it on the
  Members page closes the door to everyone who is not a member or a
  named filer. A refusal names whom to ask.
- A request's card says how its asker stands, worked out when it is
  read: `asker stands: member`, `filer`, or `neither` (their way in was
  taken away after they filed). A member's request may go straight to
  work. One from anyone else is aligned first (VAN-3148,
  guide#alignment): the hub refuses to accept it until an alignment
  that fits stands on it. Its lifecycle: `new`, `triaging` (with the
  triage agent), `triaged`, `accepted`, `declined`, and `duplicate`.
  Its asker hears when it is accepted, declined, or marked a duplicate,
  and may answer a decline back to `new` with a note. A question on a
  request goes to the person who filed it, in whatever state it stands
  (VAN-3137).
- With no triage agent installed in the space, nothing of triage shows
  there. A person sets the request's owner, scope, and `size` as on any
  item, and accepts it (note), declines it (note), marks it a duplicate
  (`link:duplicates`), or asks the asker, straight from `new`. A
  request from outside the team is aligned first, by the person's own
  agent or with Align it with Sprout on its page.
- Where a triage agent is installed (VAN-3134, guide#the-triage-job), a
  request goes to it: by itself when the install says so, or with one
  press of Triage, which needs nothing from the person; one asked from
  outside the team goes to it by itself either way. In `triaging`
  only the agent moves it: to `triaged` (owner, scope, and size set), to
  `duplicate`, to `declined` when it quotes the line the request goes
  against (VAN-3149), or back to `new` with what it tried and what it
  needs. It
  may ask the asker and stop; their answer sends the request to it
  again. A person then makes only the decision, accept or
  decline, from the agent's pick. The work a request becomes links
  `came-from` it, and then the request is `accepted`.
- Under a standing delegation every change to a request is the `triage`
  act and accepting one is `file`; every change to a risk is the `risk`
  act. Either kind may be a base for an estate's own.
- The program read (`program/<scope>#risks` and `#requests`) lists a
  scope's open risks (open, mitigating, or accepted), the most exposed
  first, and its requests nobody triaged (new, with or without a question to the asker),
  oldest first. A module or the estate's broker files a request through
  the event door (guide#events-on-the-broker).
