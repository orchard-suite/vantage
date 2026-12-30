## Send a link to a teammate

Open the document and copy its address from your browser. Anyone who can open the space can open the link.

To check who that is, press the **Share** button at the top right, then **People**.

![The People part of Share, with a button to see who has access](pictures/share-people.webp)

## Show it to someone with no account

Do it here first. Then do it in your own space.

![Show it to someone with no account](pictures/practices/share-by-a-link.json)

1. Open the document and press **Share**.
2. Stay on **Guest link**. Leave the switch on to share only the picture you have open. Turn it off to share all of them.
3. Type a passcode if you want one, six characters or more. Send it to the person separately.
4. Pick how many days it should work.

   ![The box that makes a guest link](pictures/share-link.webp)

5. Press **Create link** and copy it.

The person sees that one document and nothing else. They cannot comment or change anything.

---

## End a guest link early

Open **Share** again. Every link to this document is listed, with the day it ends. Press **Revoke** beside one, and it stops at once.

Every guest link has a last day. A space's owner can turn guest links off for the whole space, and things in a restricted space can never have one.

### When someone guesses at the passcode

A wrong passcode is counted. After five wrong ones, everyone who opens that link has to wait before the next try, a little longer each time. After 30, the link closes for good, and you and the admins get a message. If that was only somebody who forgot it, make a new link and send the passcode again.

## Put it on another web page

1. Press **Share**, then **Embed**.

   ![The code that puts a picture on another page](pictures/share-embed.webp)

2. Press **Copy code** and paste it into the other page, such as a wiki.

The picture there always shows the newest version. People see it only if they can open the space. For anyone else, use a guest link.

## Keep a copy fresh somewhere else

A publication sends a copy to another place each time the document changes. That place can be SharePoint, a file store, a git repository, Confluence, or a Teams channel.

![The publications of a space](pictures/share-publish.webp)

The list is in the space's **Settings**, under **Publications**.

| Column | What it tells you |
|---|---|
| What | The document, and the form it is sent in, such as a picture or a web page |
| Where | The place it goes, and when: on each change, at set times, or only when asked |
| Last | When it last ran, and why it failed if it did |

Press **Run** to send it now. To set up a new one, ask an agent: "Publish the store map to our wiki as a picture, each time it changes." If the place needs a key, an admin always approves it first. For the others, an admin may have to.

Never edit the copy. The next run writes over it.

```quiz
- ask: 'You copy the address of a page and send it to a teammate. Who can open it?'
  right: 'Anyone who can open the space'
  wrong:
    - 'Anyone who has the link'
    - 'Only that teammate'
  why: 'For a person with no account, make a guest link.'
  part: 'Send a link to a teammate'
- ask: 'How long does a guest link work?'
  right: 'Until the last day you picked, or until you revoke it'
  wrong:
    - 'For ever'
    - 'Until it is opened once'
  why: 'Every guest link has a last day.'
  part: 'End a guest link early'
- ask: 'A wiki page gets a fresh copy from Vantage. Where do you fix a mistake in it?'
  right: 'In Vantage'
  wrong:
    - 'On the wiki page'
    - 'In both'
  why: 'The next run writes over the copy, so never edit it.'
  part: 'Keep a copy fresh somewhere else'
- ask: 'What can a person with a guest link do?'
  right: 'See that one document'
  wrong:
    - 'See it and comment on it'
    - 'See the whole space'
  why: 'They cannot comment or change anything.'
  part: 'Show it to someone with no account'
```
