## Open your week

Type "timesheet" in the search box and press Enter.

![A week on the time sheet, with its parts numbered](pictures/time-week.webp)

1. Each line is something you charge time to. Its hours are in the boxes, one for each day.
2. **Logged** adds up each day. **Expected**, under it, is how many hours the day should have.
3. **Submit week** sends the week when you are done.

## Fill it in

Do it here first. Then do it for real.

![Fill in a day on the time sheet](pictures/practices/fill-in-a-day.json)

1. Press a box, type the hours, and press Tab. You can type `7.5` or `7:30`.
2. Go on until **Logged** and **Expected** match.

Vantage saves each box when you leave it.

## Take the hours Vantage suggests

Vantage knows which items you worked on, and for how long.

1. Change any number that is wrong.
2. Press **Confirm** on a line, or **Confirm all**.

![Suggested hours, with the button Confirm all marked](pictures/time-suggested.webp)

A suggestion counts for nothing until you confirm it.

## Send the week

Press **Submit week**. The week goes to your organization's time system. The line at the top changes from "Not submitted" to what happened to it.

---

## Add a line that is not there

1. Pick the day.
2. Pick **An item** and type its key, such as `BCN-37`. For time that is not on an item, pick a kind, such as meetings, administration, or leave.
3. Type the hours, a note if you want one, and press **Add**.

![The row that adds time: a day, what it was, hours, and a note](pictures/time-add.webp)

## Copy an earlier week

Press **Copy from week** and pick one. Only empty boxes are filled. Hours you already typed stay as they are.

## Read the plan beside the hours

A line may say "8 of 6". You logged 8 hours, and the plan was 6. **Planned**, at the far right, is the plan for the whole week.

## See a month

Press **Month** at the top. Each day shows how many hours you logged. Press a day to open its week.

## Fix a mistake

- To remove an hour, type `0` over it.
- If the time system sent a week back, the reason is at the top of the week. Fix it, then press **Submit week** again.

## Set when a working day runs {#working-day}

An admin can do this. Ask your agent to change the **working day** in the time settings, such as from 8:00 to 16:00. The same settings hold how many hours each weekday expects. A weekday with no hours is not a working day.

Vantage uses these hours to work out [how long a team has to answer a request](view:requests#promises). Days off come from the calendar of your time system, if one is connected.

## Who can see it

You see your own time sheet. An admin of the hub can read everyone's. **Submit week** works only after an admin connects a time system.

```quiz
- ask: 'Vantage suggests three hours on an item. When do they count?'
  right: 'When you confirm them'
  wrong:
    - 'At midnight'
    - 'When the item is done'
  why: 'A suggestion counts for nothing until you confirm it.'
  part: 'Take the hours Vantage suggests'
- ask: 'You copy an earlier week into this one. What happens to hours you already typed?'
  right: 'They stay as they are'
  wrong:
    - 'They are replaced'
    - 'They are added up with the old ones'
  why: 'Only empty boxes are filled.'
  part: 'Copy an earlier week'
- ask: 'How do you take an hour out of a box?'
  right: 'Type 0 over it'
  wrong:
    - 'Delete the line'
    - 'Press Submit week again'
  why: 'A box with 0 has no time in it.'
  part: 'Fix a mistake'
- ask: 'A line says "8 of 6". What does it tell you?'
  right: 'You logged 8 hours, and the plan was 6'
  wrong:
    - 'You logged 6 hours out of 8'
    - 'Two people logged time'
  why: 'The second number is the plan for that line.'
  part: 'Read the plan beside the hours'
```
