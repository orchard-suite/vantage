## Find a document

Press **Library** on the bar at the left. It lists the pages, slides, and diagrams from every space you can open.

![The Library, with starred documents above the newest ones](pictures/library-list.webp)

- **Recent** puts what changed last at the top. **Mine** shows only what you made.
- **Diagrams**, **Pages**, and **Decks** show one kind each.
- Type in the box to narrow the list. It looks at names and at the space a document is in.

Press a row to open it.

## Look at one space

Open the space and press **Docs** in its menu. The list is the same, for that space alone.

![The documents of one space, with its folders](pictures/library-folder.webp)

## Star what you open often

Point at a document and press its star. It moves to **Starred**, at the top of the Library, and to the list of spaces.

![Star what you open often](pictures/practices/star-a-document.json)

---

## See pictures in place of rows

Press **Tiles** at the right of the search box. Each document shows its first page or slide.

![Documents drawn as tiles](pictures/library-tiles.webp)

## Put documents in folders

A folder groups documents inside one space.

1. Open the space's **Docs**.
2. Press **Every folder**, then **New folder**. Type a name, and press **Make it**.
3. Press **Tiles**. Point at a document and press the three dots.
4. Under **Move to**, press the folder.

   ![The menu of one document, with a folder to move it to](pictures/library-more.webp)

A folder can hold folders, as deep as you like. The order is yours too: folders and documents stay in the order you give them, and a new one goes last. You can say it to [Sprout](view:sprout): "Put How a release starts first in the Releases folder."

Old links keep working when you move something, because its address does not change.

A document is in one folder or in none. A folder does not change who can open what is in it.

### Give a folder a template {#folder-template}

A folder can say what its pages look like. Give a folder of meeting notes the template **Meeting notes**, and each page in it can say its date, its attendees, and its series under the title.

1. Open the space's **Docs**, press **Every folder**, and press the folder.
2. The button now has the folder's name. Press it.
3. Beside **Page template**, pick one. It is saved at once.

   ![A folder, with the page template it gives its pages](pictures/library-template.webp)

A new page you make in the folder starts from that template. The pages already there get the fields and keep their words. A folder inside it takes the same template, until you give it one of its own.

[Fill in the fields](view:pages#page-fields) on each page.

## Find what is not in the list {#not-listed}

Pages that were [archived or replaced, and pages for agents](view:pages#archive-a-page), are not in the list. When a space has some, a line under the list says how many. Press it to see them.

You can also type `is: archived` or `is: agents` in the box.

To archive a page from here, press **Tiles**, press its three dots, and press **Archive**.

## Filter by more than a name

The search box takes the same words as the big search. Put a colon after the first one.

| Type | You get |
|---|---|
| `kind: deck` | Only slides |
| `space: beacon` | One space |
| `owner: me` | What you made |
| `is: starred` | What you starred |
| `is: archived` | What was archived or replaced |
| `is: agents` | What is for agents only |
| `updated: -7d` | What changed in the last seven days |

## Move a document to another space

Ask Sprout: "Move this page to the Payments space." You must be able to edit both spaces. Old links to it keep working.

## Delete a document

Point at it in **Tiles**, press the three dots, and press **Delete**. Its history, its comments, and its guest links go with it, so be sure. Who may delete is the [space owner's choice](view:who-can-open).

## Your Office files

If your organization connected Microsoft 365, the Library has a tab called **Your files**. It lists your OneDrive and SharePoint files, the newest first.

- Press a file to read it, and to see where your work mentions it.
- Drag one into Sprout to ask about it, or to have it changed. **Undo** on the file's page takes back a change Sprout made.
- **Make a copy** turns a Vantage page into Word or PDF, or slides into PowerPoint, and saves it in your OneDrive. It tells you when the copy no longer matches.

Vantage opens files as you. A file you cannot open in OneDrive does not open here.

A link to one of these files works anywhere in Vantage. See [Look at a file before you open it](view:pages#file-links).

## Put documents together for one group of readers

A bundle is a set of spaces, documents, or single pages, made for people who do not work in those spaces. An example is a handbook for all stores.

| Part of a bundle | What it does |
|---|---|
| What it holds | Each thing in it stays where it is kept. Readers always see the newest words. |
| Audience | Who can read it, who can ask to, and who can join by themselves |
| Edition | A numbered copy from one day, for when everyone must read the same words |
| Follow | Tells you when a new edition is out |
| Public site | Puts it on the web, for people with no account. An admin decides if this is allowed. AI agents can read it too: add `.md` to a page's address for its plain text, or open `/llms.txt` for a list of every page. |

Ask Sprout or an agent to make one: "Make a bundle of the store handbook and the price rules, for all store managers." It then shows in the Library under **Shared knowledge**. The people who look after it can change it from its page. A document marked sensitive shows as withheld, even inside a bundle.

```quiz
- ask: 'You put a page in a folder. Who can open it now?'
  right: 'The same people as before'
  wrong:
    - 'Only people who own the folder'
    - 'Everyone'
  why: 'A folder groups documents. It does not change who can open them.'
  part: 'Put documents in folders'
- ask: 'You type `updated: -7d` in the Library. What do you get?'
  right: 'What changed in the last seven days'
  wrong:
    - 'What is seven days old or more'
    - 'What will be deleted in seven days'
  why: 'Put a colon after the first word, as in the big search.'
  part: 'Filter by more than a name'
- ask: 'You move a page to another space. What happens to old links to it?'
  right: 'They keep working'
  wrong:
    - 'They break'
    - 'They open an empty page'
  why: 'You must be able to edit both spaces to move it.'
  part: 'Move a document to another space'
- ask: 'A bundle holds a page, and someone changes that page. What do readers of the bundle see?'
  right: 'The newest words'
  wrong:
    - 'The words from the day it was added'
    - 'Nothing, until the bundle is made again'
  why: 'Each thing stays where it is kept. An edition is the numbered copy from one day.'
  part: 'Put documents together for one group of readers'
```
