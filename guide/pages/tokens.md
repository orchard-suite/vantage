You need a token only for a script or a program that you write. To let a coding agent in, [connect it](view:connect-agents) instead. It is easier and safer.

## Make a token {#personal-token}

Do it here first. Then do it for real.

![Make a token for a script](pictures/practices/make-a-token.json)

1. Press your face at the bottom left, then **Tokens and connections**.
2. Go to **Tokens**.
3. Type what it is for, such as "release pipeline".
4. Pick when it ends.
5. Press **Make the token**.

   ![Making a token](pictures/token-make.webp)

6. Copy it now and put it in a safe place. Vantage shows it only once.

Anyone who has the token can act as you. Treat it like a password. Never put it in a page, an item, or a conversation.

## Take it back

Press **Revoke** beside it. It stops working at once. Do this if you think that somebody has seen it.

---

## Use it in a script

Send it with each call, like this:

```text
Authorization: Bearer <your token>
```

Every call that a script can make is listed on the [API page](/api). The first page of this guide links to it too, at the foot.

![The API page](pictures/api-page.webp)

Press a call to see what it needs and what it answers. If an agent writes your script, give it the address under **OpenAPI document**. That file has the whole list in a form a program can read.

## Limit what a token can do

A token you make on this page can do everything that you can. For a script that runs on a server, that is often too much. An automation token is smaller:

- It reaches the spaces you name, and no others.
- It can read only, or also write.

Ask Sprout or your agent for one: "Make an automation token that can only read Beacon and Comet, for 90 days." It tells you which call to make if it may not do this itself.

## Let your agents do more for you

A few acts are kept for your own hands, such as publishing a status. The list is on the same page, under **Acts your agents take for you**.

![Acts that you can hand to your agents](pictures/token-acts.webp)

Press **Let them** to hand one over. From then on your agents do it without asking. Each time is written down here, and **Revoke** takes it back.

The text under the list says what you can never hand over, such as approving work.

## When a token stops working

| What the script gets | Why | What to do |
|---|---|---|
| 401 | The token ended or was revoked | Make a new one |
| 403 | You may not do this yourself, or the token is too small | Ask for access, or make a token that reaches further |
| 404 | It is not there, or you cannot open it | Check the address, then ask its owner |

Vantage does not warn you before a token ends. Put the day in your calendar, or make a new one early.

## For admins

**Admin**, then **Keys and secrets**, shows the tokens of everyone. You can give one an end date, or revoke it. You can also say that a new token always ends after some time.

![Every token, for an admin](pictures/keys-tokens.webp)

Start with the ones at the top. They have no end date, so nobody will notice if they leak.

```quiz
- ask: 'What do you need a token for?'
  right: 'A script or a program that you write'
  wrong:
    - 'To sign in on your phone'
    - 'To connect a coding agent'
  why: 'For a coding agent, connect it. That is easier and safer.'
- ask: 'You did not copy your new token, and the page is closed. What now?'
  right: 'Make a new one'
  wrong:
    - 'Open the page again to read it'
    - 'Ask an admin to read it to you'
  why: 'Vantage shows a token only once.'
  part: 'personal token'
- ask: 'You think somebody has seen your token. What do you do?'
  right: 'Press Revoke beside it'
  wrong:
    - 'Wait until it ends'
    - 'Give it another name'
  why: 'It stops working at once. Anyone who has it can act as you.'
  part: 'Take it back'
- ask: 'A script only has to read one space. Which token is best?'
  right: 'An automation token that can only read that space'
  wrong:
    - 'Your own token'
    - 'A token with no end date'
  why: 'A token you make on this page can do everything that you can.'
  part: 'Limit what a token can do'
```
