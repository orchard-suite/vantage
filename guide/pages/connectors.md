## See which systems a space reads

Open the space, then **Settings**, then **Connectors**.

![The connectors of a space](pictures/conn-space.webp)

Each card is one system. It says how many things Vantage found there, when it last looked, and when it looks again. A red card has stopped, and says why.

A connector only reads. It never changes anything in the other system.

## Add one

Ask Sprout or your agent, in the space where you want it:

```prompt
Connect our Azure subscription to Beacon, and read it every hour.
```

It asks you what it needs to know, such as the address and which part to read. A new connector waits until an admin says yes. An admin can turn that off for the ones that you run yourself, but never for one that Vantage runs with its own keys.

| It can read | You get |
|---|---|
| Azure, Kubernetes, Cloudflare | What is really running |
| A service catalog, such as Orrery or Backstage | Services, with their owners and their health |
| GitHub or another git server | Repositories, open pull requests, and releases |
| Jira or YouTrack | Issues, and work that moves here. See [Move work in](view:move-work-in) |
| Any web address that answers with data | What you tell it to read |

## Tie a box to a real thing {#match}

A box in a diagram is only a drawing until you tie it to something.

1. Open the diagram and ask Sprout: "Tie the Checkout box to the real checkout service."
2. Sprout finds it among the things the connector read, and adds one line to the box.
3. Press the box. It now shows facts from the real thing, such as its version.

These facts stay up to date. You never type them again. If there is an open issue or an alert, the box has a small number on its corner.

## See where a diagram is wrong {#drift}

When the real world and the picture do not agree, that is called drift. In the Library, the diagram says **drifted**. An admin finds all of them in **Admin**, **Connectors and drift**, **Drift**.

![Diagrams that do not agree with what was read](pictures/conn-drift.webp)

| It says | What it means | What to do |
|---|---|---|
| A box nothing real backs | You drew it, but it is not there | Take the box out, or fix its name |
| A thing no box shows | It is there, but you did not draw it | Add it, or leave it out on purpose |
| A fact that differs | Both are there, but the picture has an old fact | Take out the fact you typed |

Ask Sprout to fix the simple ones: "Fix the drift on this diagram, and show me before you save."

---

## Fix a connector that has stopped {#stopped}

An admin sees every connector in one place. Each square is one of them.

1. Press a red square.
2. Read the last line under **Recent reads**.
3. Fix the cause, and press **Read now**.

![Every connector, with the one that failed open](pictures/conn-all.webp)

| It says | What usually helps |
|---|---|
| 401, or the token was revoked | Give it a new password. See below |
| 403 | The account is known, but may not read this. Ask the owner of that system |
| Could not be reached | The system is down, or Vantage cannot get to it. See the last part of this page |

The diagrams keep the last facts they had. A box that has not heard anything for a while turns pale.

## Match many boxes at once {#mappings}

If you have a hundred boxes, do not tie them one by one. A mapping is a rule, such as "every app service becomes an app, and its place becomes Region". Ask your agent to write one. It can first show you what the rule would match.

You can also let a diagram draw itself from what a connector read. Then new things appear in it by themselves.

## Keep passwords safe {#secrets}

A connector often needs a password or a key. It is kept as a secret with a name. The connector only knows the name.

![Secrets, by name only](pictures/conn-secrets.webp)

An admin can replace a secret or delete it. Nobody can read it back, also not an admin. When you delete one, everything that uses it fails at its next run.

Never write a password in a page, an item, or a conversation. If an agent needs one from you, it makes a card with a box for it. What you type there does not reach the agent.

## Read a system that Vantage cannot reach

Some systems are inside your own network. There are two ways.

- Run a small program there, with the command `vantage connector`. It reads the system and sends the facts to Vantage. It takes its work from the same list as the others.
- Let the system send its facts by itself. See [Feeds](view:feeds#push).

```quiz
- word: connector
  means: 'What lets a space read another system'
- ask: 'What does a connector change in the other system?'
  right: 'Nothing. It only reads'
  wrong:
    - 'Only what you allow'
    - 'Its settings, once a day'
  why: 'It brings facts in, and never sends a change out.'
  part: 'See which systems a space reads'
- ask: 'You tie a box to a real thing. What does the box show then?'
  right: 'Facts from the real thing, kept up to date'
  wrong:
    - 'What you typed, in bold'
    - 'A picture of the thing'
  why: 'You never type those facts again.'
  part: 'match'
- ask: 'A diagram says "drifted". What does it mean?'
  right: 'The picture and the real world do not agree'
  wrong:
    - 'Someone moved a box by hand'
    - 'Nobody has opened it for a month'
  why: 'Ask Sprout to fix the simple ones, and to show you first.'
  part: 'drift'
- ask: 'A connector stops with 401. What usually helps?'
  right: 'Give it a new password'
  wrong:
    - 'Read it again every minute'
    - 'Draw the diagram again'
  why: '401 means its password is no longer good.'
  part: 'stopped'
```
