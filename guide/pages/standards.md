## Read the rules for your space

1. Open the space and press **Standard** in the list on the left.

   ![Standard, in the list of a space](pictures/standard-open.webp)

2. Read down the page. The rules are sorted into the same groups as [decision records](view:decisions).

   ![The standard for one space](pictures/standard-page.webp)

You see the rules your own team made and the rules from the levels above it. You do not have to look anywhere else.

If the page says **No rules yet**, nobody has made a decision that sets a rule here.

## Read one rule

![One rule of a standard](pictures/standard-line.webp)

1. How strict it is.
2. The record it came from, and the space that made it.
3. Who has to follow it: people, agents, or systems.

| The word | What it means |
|---|---|
| **MUST** | Follow it. The only way out is an exception |
| **SHOULD** | Follow it unless you have a good reason, and write the reason down |
| **MAY** | You are allowed to. You do not have to |

To see why a rule is there, press its number. The record opens.

## Add a rule

You never write on the standard itself. You make a decision, and the rule comes from it.

![Propose a rule](pictures/practices/propose-a-rule.json)

1. Press **Propose a rule** on the standard's page.

   ![The form that proposes a rule](pictures/standard-propose.webp)

2. Write the rule as the title, in one sentence. Say in the box why you want it.
3. Press **Create**.
4. Ask your agent to finish the record. Tell it how strict the rule is and who must follow it.

When the record is accepted, the rule shows on the standard at once.

You can also skip the form and say it all to Sprout or your agent:

```prompt
Every service in Platform must keep its logs for 30 days. Make it a rule for systems.
```

---

## See every standard

Press **Every standard** at the top of the page. You get the whole organization on the right. Pick any part of it to read the rules there.

![The rules that bind one program, with every other area on the right](pictures/standards-all.webp)

Each rule has a word that tells you where it came from:

| The word | Where the rule came from |
|---|---|
| **Its own** | A decision of this team or program |
| **Inherited** | A level above it, such as the department |
| **By domain** | A team that looks after one subject for everyone, such as security |

**Reaches** lists each part of the organization that has to follow the rule.

**House lines** are the rules a team made for itself. **Domain** lines come from the team that looks after that subject. [The organization](view:organization) explains how a team gets a subject to look after.

## See what changed

Each change to the rules makes a new version, with a number.

1. Press **Compare versions**.
2. Pick an older version.

   ![What changed since an older version](pictures/standard-versions.webp)

The list at the top shows the rules that were added, changed, or removed. The panel on the right lists all the versions.

## Change or remove a rule

Change the record it came from. The rule changes when the record does. To remove a rule, ask your agent to mark the record as **Deprecated**, or to take the rule out of it.

If you cannot change the record, [challenge it](view:decisions#say-that-a-record-is-wrong).

## Ask for leave to break a rule {#exceptions}

Sometimes you cannot follow a rule yet. Ask for an **exception**. Tell Sprout or your agent three things:

```prompt
We need an exception to PLT-3001 for Payments. Our tests need a machine we do not have until March. Until then, two people read each change. End it on March 31.
```

- **Why** you cannot follow the rule.
- **What keeps it safe** until you can. This is the safeguard.
- **The last day** of the exception. It can be no more than a year away.

It goes to the person who looks after the rule. When they say yes, a mark on the rule tells everyone that it is bent, and until when.

## Read, renew, or end an exception

Press the mark on the rule to open the exception.

![An exception, with its reason and its last day](pictures/exception-page.webp)

- An exception ends by itself on its last day. The rule holds again.
- To keep it longer, the person who gave it presses **Renew** and picks a new last day.
- To stop it now, press **End now**. You cannot undo this. You would have to ask again.

A rule can be locked. Nobody can have an exception to a locked rule.

## How agents use the standard

An agent gets the rules of the space when it starts to work there. It follows them without being told. If something you ask for goes against a rule, it tells you and does not do it quietly.

An agent also checks the rules again before it saves. If a rule changed while it worked, it finds out then.

```quiz
- word: standard
  means: 'All the rules a space has to follow, on one page'
- ask: 'A rule says SHOULD. When may you not follow it?'
  right: 'When you have a good reason, and write it down'
  wrong:
    - 'Never'
    - 'Whenever you like'
  why: 'MUST has only one way out, which is an exception.'
  part: 'Read one rule'
- ask: 'How do you add a rule to the standard?'
  right: 'Make a decision, and the rule comes from it'
  wrong:
    - 'Type it on the standard''s page'
    - 'Send it to an admin by mail'
  why: 'You never write on the standard itself.'
  part: 'Add a rule'
- ask: 'What must an exception have, besides the reason?'
  right: 'What keeps it safe, and a last day'
  wrong:
    - 'The names of three people'
    - 'A new rule in its place'
  why: 'It ends by itself on its last day, and the rule holds again.'
  part: 'exceptions'
- ask: 'How does an agent learn the rules of a space?'
  right: 'It gets them when it starts to work there'
  wrong:
    - 'You paste them in each time'
    - 'It does not know them'
  why: 'If something you ask for goes against a rule, it tells you.'
  part: 'How agents use the standard'
```
