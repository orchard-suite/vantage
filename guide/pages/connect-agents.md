An agent is a program that does work for you, such as Claude Code on your own computer. Sprout is built in, so it needs no connecting. Any other agent has to be let in once.

## Connect one

1. Press your face at the bottom left, then **Preferences**.
2. Press **Agents** on the left, then **Connect an agent**.

   ![The box that says how to connect an agent](pictures/agents-connect.webp)

3. Copy the line in the box.
4. Give it to your agent. Some lines are a command to run once in a terminal. If yours is an address, paste it where the agent keeps its MCP servers. MCP is the way agents talk to other programs.
5. The agent opens your browser. Check the name of the app, and say yes.

That is all. The agent can now do what you can do in Vantage, and nothing more. What it writes shows your name and its name.

## See all your agents

Go back to **Agents**. The new one is in the list.

![The list of agents](pictures/agents-list.webp)

Everything on one computer shares one line. The line shows:

- If it is working now, and on which items
- What it has cost this month
- When it last called Vantage

If you see one you do not know, press **Disconnect**. It is cut off at once.

---

## See what one agent is doing

Press an agent's name.

![One agent, with the items it holds](pictures/agent-holds.webp)

Each card on the left is an item it is working on.

- **Steer** sends it a message. It reads the message at its next step.
- **Stop** ends the work on that item.
- The small arrow opens its work, step by step.
- **Stop all runs**, at the top, ends everything it does.

The right side shows what it spent this week, and what it may do without asking you. [Let agents work alone](view:agents-alone) explains the second part.

## Sign in without a browser

Some machines have no browser, such as a server. There the agent shows a short code and an address.

1. Open the address on any computer where you are signed in.
2. Type the code.
3. Say yes.

## Start work on your own computer {#your-machines}

Your computer can also take work that you start from the browser. This needs the Vantage plugin on that computer.

1. Open **Preferences**, then **Tokens**.
2. Find the computer under **Your machines** and press **Make it a host**.

Now the computer is in two lists. You can pick it under **Start on** when you [start an item](view:start-work). You can also pick it when you begin a conversation with [Sprout](view:sprout#choose-where-it-runs).

A computer that sleeps cannot work. What you start waits until the computer is awake. Press **Stop hosting** to take it out of the lists.

Vantage runs your work there with a small program called the runner. You do not have to keep it up to date: an old one is updated by itself before it takes any work. If that fails, the computer takes nothing, and **Your machines** says why. It tries again every five minutes.

## What a connected agent can do {#addresses}

An agent does not press buttons. It uses a few simple calls. This table is for people who write instructions for one.

| Call | What it does |
|---|---|
| `vantage_outline` | Lists what is in a place, with sizes |
| `vantage_find` | Finds the lines that match some words |
| `vantage_read` | Reads one thing, or one part of it |
| `vantage_patch` | Changes one passage and leaves the rest alone |
| `vantage_write` | Saves a whole thing |
| `vantage_checkout` and `vantage_sync` | Copy many things into a folder, and send the changes back |

Each call names a thing by its address. An item's address is its key, such as `BCN-10`. A page's address is its path, such as `beacon/beacon-handbook`. Add `#` and a heading to get one part, such as `BCN-10#done-when`.

Two addresses are special. `help` is this guide, so your agent can look up how Vantage works. `guide` has the rules for writing pages and diagrams.

If two agents change the same lines, the second one is told so and has to read again. Nothing gets lost.

## When an agent cannot connect

| What you see | What to do |
|---|---|
| The browser never opens | Use a code, as above |
| It worked before and now it does not | Somebody pressed Disconnect, or it was not used for a long time. Connect it again |
| It cannot find a space | You cannot open that space either. Ask its owner |
| It is not in the list | It has not called Vantage yet. Ask it something about your work |

```quiz
- ask: 'What can an agent do in Vantage once you connect it?'
  right: 'What you can do, and nothing more'
  wrong:
    - 'Everything an admin can do'
    - 'Only read'
  why: 'What it writes shows your name and its name.'
  part: 'Connect one'
- ask: 'You see an agent in your list that you do not know. What do you press?'
  right: 'Disconnect'
  wrong:
    - 'Steer'
    - 'Make it a host'
  why: 'It is cut off at once.'
  part: 'See all your agents'
- ask: 'You start work on your own computer, and it is asleep. What happens?'
  right: 'The work waits until it is awake'
  wrong:
    - 'The work is lost'
    - 'Another person''s computer takes it'
  why: 'A computer that sleeps cannot work.'
  part: 'your machines'
- ask: 'A machine has no browser. How does an agent sign in there?'
  right: 'It shows a short code, and you type it on another computer'
  wrong:
    - 'It asks for your password'
    - 'It cannot'
  why: 'Open the address where you are signed in, type the code, and say yes.'
  part: 'Sign in without a browser'
```
