This page is for people who connect Vantage to other software. You need to know a little about how programs talk to each other.

## Let a program read what changed {#changes}

The simplest way is to ask Vantage from time to time.

1. Make a [token](view:tokens) for the program.
2. Call `/api/v1/changes`.
3. Keep the value of `next` from the answer.
4. Next time, send that value as `after`. You get only what is new.

```text
GET /api/v1/changes?after=48213&limit=100
Authorization: Bearer <your token>
```

You get the changes in order, and none twice. The program sees only what the token's owner can open.

The [API page](/api) has all the details.

![The API page](pictures/api-page.webp)

## Which way to choose

| You want | Use |
|---|---|
| A script that runs now and then | The list of changes, above |
| To react within a second | Events on your message broker |
| Your service catalog to know what is in Vantage | The catalog feed |
| Vantage to know facts from a system it cannot reach | A push |

---

## Send events to your message broker {#events}

A message broker is software that passes messages between programs. If you have one, Vantage can put a message on it for each change: an item that moves, a permission that was given to an agent, a status that was published.

The people who run Vantage set this up, because it needs a restart. They name the broker in the setting `BROKER`. Azure Service Bus works, and so does any address that takes web requests.

- Each message follows the CloudEvents format.
- If the broker is down, the messages wait and are sent later. Nobody's work is held up.
- Each message has an id. If you get the same id twice, ignore the second one.

## Tell your catalog what is here {#catalog}

If your organization uses a catalog such as Orrery, Vantage can tell it about spaces, decisions, and work. Then people can find them there.

**Admin**, then **Connectors and drift**, then **Drift** shows if it is on.

![What goes to the catalog](pictures/conn-catalog.webp)

It sends each change when it happens. Every night it counts everything once more, so that nothing is missed.

## Let a system send its own facts {#push}

Use this when Vantage cannot reach a system, but the system can reach Vantage.

1. Ask your agent to add a connector of the kind `push` to the space.
2. Give the system its own sign-in. It can send to this one connector and do nothing else.
3. Send the facts as one batch.

```yaml
source: warehouse
observed: 2027-03-01T10:00:00Z
entities:
  - id: scanner-12
    type: device
    name: Scanner 12
    facts: { place: Door 3, version: 2.1 }
relations:
  - from: scanner-12
    to: label-server
    label: sends scans to
```

- Send everything each time. What you leave out is taken as gone.
- Vantage checks the batch first. If something is wrong, it keeps nothing and tells you which line.
- If your system cannot read its own data, send that too. Then the connector turns red, and people know that the facts are old.

After that, it works like every other [connector](view:connectors). You can tie boxes to these things.

```quiz
- ask: 'A script runs now and then, and needs what changed. What is the simplest way?'
  right: 'Ask Vantage for the list of changes'
  wrong:
    - 'Read every page again'
    - 'Put a message on a broker'
  why: 'Call it with the last value of next, and you get only what is new.'
  part: 'Which way to choose'
- ask: 'You read the list of changes. Which value do you keep for next time?'
  right: 'The value of `next`'
  wrong:
    - 'The time on your clock'
    - 'The number of changes you got'
  why: 'Send it as `after`, and nothing comes twice.'
  part: 'changes'
- ask: 'Your message broker is down for an hour. What happens to the messages?'
  right: 'They wait, and are sent later'
  wrong:
    - 'They are lost'
    - 'Work in Vantage stops'
  why: 'Nobody''s work is held up.'
  part: 'events'
- ask: 'A system pushes a batch and leaves one thing out. What does Vantage think?'
  right: 'That thing is gone'
  wrong:
    - 'Nothing has changed'
    - 'The batch is broken'
  why: 'Send everything each time.'
  part: 'push'
```
