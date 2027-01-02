## Find the thing you know

| In Jira | In Vantage | What is different |
|---|---|---|
| Project | [Space](view:spaces) | It also holds pages, slides, and decisions. |
| Issue | [Item](view:items) | It lists what must be true when it is done. |
| Epic | [Epic](view:epics) | It always ends. A part of the product that lasts is a domain. |
| Component | [Domain and feature](view:epics) | A feature is one thing a person can do. An item names the feature it changes. A copy that follows Jira keeps your components too, in a **Component** field. |
| Sprint | [Sprint](view:plans) | It is a plan with dates. A plan can also have no dates. |
| Status | [Stage](view:items) | Vantage sets it from proof, such as a release. |
| Assignee | [Owner](view:items) | The owner answers for the work. An agent may do the building. |
| Board | [Board](view:lists) | It shows the same work. You rarely move a card yourself. |
| Filter | [Saved view](view:lists) | You can put it on a dashboard or inside a page. |
| Dashboard | [Dashboard](view:dashboards) | A copy that follows Jira brings the shared ones along. |
| JQL | [Query](view:lists) | The words are close to plain English: `owner: @me state: open`. |
| Automation rule | [Rule](view:kinds#let-a-rule-do-the-next-step) | It works inside Vantage. It sends no email and calls no other system. |
| Service desk | [Service desk](view:service-desk) | One space holds the requests and the work they lead to. See [each part of it](#service-desk). |
| Queue | [Requests](view:work-the-desk#queue), a view that is already there | The one with the least time left is at the top. You can [save your own](view:lists) too. |
| Confluence page | [Page](view:pages) | It is in the same space as the work, and each can link to the other. |

## Three habits that change

1. **Do not move a card to report progress.** The stage moves when there is proof. A merged change, a passed check, and a release each count as proof.
2. **Do not keep an epic open for years.** If it will never be finished, make it a domain.
3. **Do not write the reason in a comment.** Write it as a [decision](view:decisions). People find it there, and the work can link to it.

## Use a board if you like boards

1. Open the space and press **Work**.
2. Press **Board**.

   ![A space's work as a board, one column for each stage](pictures/start-board.webp)

Press a card to open the item. The columns are the stages.

## Look up an item by its number

Items have a key like an issue does, such as `BCN-10`. Press the **/** key on any page, type the key, and press Enter.

---

## Where a field went

| In Jira | In Vantage |
|---|---|
| Story points | **Size**, from XS to XL. [Forecasts](view:forecasts) use how long each size really took. |
| Priority | **Priority**. |
| Labels | **Tags**. |
| Version | A [milestone](view:epics), when you [keep a copy that follows Jira](view:move-work-in#keep-a-copy-that-follows-jira). For work done here, Vantage reads the release that carried the change and shows it on the item. |
| Linked issues | [Links](view:items#link-it-to-other-things): **Blocked by**, **Duplicates**, and **Relates to**. |
| Sub-task | A line of **Done when**, or an item under the item when it needs its own owner. |
| Resolution | The last stage says it: shipped, or not done, with a reason. |
| A field a new ticket must have | A field a [new item](view:kinds#ask-for-fields-on-a-move) must have. |
| Transition screen | The [form of a move](view:kinds#ask-for-fields-on-a-move). It opens when you drop the card. |
| Request type | What the person picks when they [ask for something](view:requests). |
| SLA | What each group of people is [promised](view:set-up-a-desk#promises), in working hours. |
| Reporter of a service desk ticket | The person who asked. If your team filed it for a caller, it is the caller. |
| Watchers | Press the three dots on the item, then **Watch**. |

## Where each part of a Jira service desk is {#service-desk}

| In Jira | In Vantage |
|---|---|
| Portal, where people ask | The [form](view:requests#ask-a-team-for-something). It finds the team by itself |
| Request type, with its own form | A [type](view:set-up-a-desk#types), with its own form and its own owner |
| Customer | Anyone in your organization. They do not need to be added |
| Organization, or a group of customers | A [group](view:set-up-a-desk#who-asks) of people who ask |
| Queue | **Work**, then [Requests](view:work-the-desk#queue) |
| Public reply, and internal note | [Reply to the asker, and note for the team](view:work-the-desk#write-a-note) |
| Canned response | A [help page](view:work-the-desk#write-a-note) you send with one press, or a [step](view:playbook#steps) that Sprout writes the answer from |
| Knowledge base, in Confluence | The [help pages](view:set-up-a-desk#help-pages) of your space |
| SLA | What you [promise](view:set-up-a-desk#promises), for the first answer and for the finish |
| Approval step | [Who must say yes](view:set-up-a-desk#approvers), on the type |
| Email channel | The space's own [address](view:set-up-a-desk#by-email) |
| Request participants | People who [asked for it too](view:requests#add-a-person) |
| Linked issue in a software project | The [work it became](view:work-the-desk#what-happens-after-you-accept). The request closes when that is done |
| Automation that does the work | An [action](view:set-up-a-desk#by-action) that starts when you accept |
| Automation rule | A [rule](view:kinds#let-a-rule-do-the-next-step) of the space |
| Chat in Slack or Teams, or a widget | [Sprout](view:requests#ask-in-chat). It answers, or sends the request |
| Incident, problem, and change | A [type](view:set-up-a-desk#types) for each |
| Reports on SLA | Ask your agent for the [targets](view:set-up-a-desk#promises) of your request list |
| Assets | Nothing. Keep the list where it is, and link to it from a request |
| Waiting for customer | No state. Put a [question](view:work-the-desk#ask-the-asker) on the request, and the clock stops |
| Satisfaction score | Each person is asked if it is solved. Your desk can [ask for a rating](view:playbook#ask-when-solved) from 1 to 5 too |

[Come from another help desk](view:from-another-desk) shows the daily jobs side by side, and how to switch.

## Words Jira does not have

- The **Inbox** holds what waits for you. You do not have to search for it.
- A **request** is an ask from outside the team. It becomes an item when the team says yes.
- A **program** is the whole product. Its domains and features are listed once, and every item points to them.
- **Sprout** is the agent beside every page. Ask it where something is.

## Bring your work over

You can keep a live, read-only copy of a Jira project in Vantage, or move the work in for good. [Bring work from another tool](view:move-work-in) has the steps for both. When you stop using Jira, the copy [moves into your team's space](view:move-work-in#stop-using-jira-later), and the old Jira keys still find each item. An admin connects Jira first.

```quiz
- word: sprint
  means: 'A plan with dates'
- word: stage
  means: 'How far a piece of work is. Vantage sets it from proof'
- ask: 'In Jira you kept a component. What is the closest thing in Vantage?'
  right: 'A domain, and the features in it'
  wrong:
    - 'A sprint'
    - 'A tag'
  why: 'A domain is a lasting part of the product, and a feature is one thing a person can do in it.'
  part: 'Find the thing you know'
- ask: 'You finished some work. What do you do to the card on the board?'
  right: 'Usually nothing. It moves when there is proof'
  wrong:
    - 'Drag it to the last column each time'
    - 'Write a comment that says it is done'
  why: 'A merged change, a passed check, and a release each count as proof.'
  part: 'Three habits that change'
- ask: 'Your team chose one way over another. Where does the reason go?'
  right: 'In a decision'
  wrong:
    - 'In a comment on the item'
    - 'In the title of the item'
  why: 'People find a decision again, and the work can link to it.'
  part: 'Three habits that change'
- ask: 'What takes the place of story points?'
  right: 'A size, from XS to XL'
  wrong:
    - 'A priority'
    - 'A count of comments'
  why: 'Forecasts use how long each size really took.'
  part: 'Where a field went'
```
