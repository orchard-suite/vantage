## See if Vantage is well

Press **Admin**, then **Health**.

![The checks, and how many are normal](pictures/health-top.webp)

The number at the top is all you need on most days. Each small square is one check. A tick is normal, **!** is outside its normal, a cross is over its limit, and a line means there was not enough to judge.

If something is red:

1. Go to **Needs a look**, below the squares.
2. Read the worst one. It says what is slow or broken, why that costs, and what you can do.
3. If you cannot fix it yourself, press the check and send its page to the people who run Vantage for you.

## Find out who changed something {#changes}

Do it here first. Then do it for real.

![Find out who changed something](pictures/practices/find-who-changed-it.json)

1. Press **Admin**, then **Changes**.
2. Pick a person, a space, a kind of change, or a day.

![Changes by people, and changes by machines](pictures/changes-list.webp)

People are on the left. Machines are on the right, so that they do not hide what people did. If an agent made a change, the line names the person it worked for.

Nobody can change this list or take a line out of it.

## Bring back a space that was deleted {#restore}

1. Press **Admin**, then **Data lifecycle**.
2. Find it under **Archived and deleted spaces**.
3. Press **Restore**.

![Spaces that can still come back](pictures/data-back.webp)

It comes back with its pages, items, and members. After the day under **Purge date** it is gone, and only a backup can help.

---

## Know the difference between archived and deleted

| | Archived | Deleted |
|---|---|---|
| Who can see it | Only an admin, in this list | Only an admin, in this list |
| Can come back | Always | Until the purge date |
| Good for | A project that ended | Something made by mistake |

If you are not sure, archive it.

## Bring back one page or one item

You do not need an admin for this. Open the page and go back to an older version. [Versions](view:versions) shows how. If somebody discarded an item by mistake, ask Sprout to bring it back. It needs the item's number.

## See how long things are kept {#kept}

![What is kept, for how long, and what clears it](pictures/data-keep.webp)

You change the first number and the days for deleted spaces in [Hub settings](view:hub-settings#change-a-setting-for-everyone).

Cleaning happens by itself each night. **Clean up now** and **Purge now** do it at once. Each one says what would go before you press it. You cannot undo this.

## Look closer at what is slow

On **Health**, **Where the time goes** has a bar for each hour. Press a bar to see what Vantage was busy with. The parts are named: answering people, answering agents, taking in data, and so on.

**Every check** has all the numbers with their limits. **How a check is judged** explains the colors.

## See the changes of one space

If you own a space, you do not have to be an admin. Open its **Settings** and go to **Activity**.
