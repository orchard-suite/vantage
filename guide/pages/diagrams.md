## Read a diagram

![A diagram with three boxes and the arrows between them](pictures/diagram-read.webp)

A box is a thing, such as an app or a group of people. An arrow says what one does with the other. Read the first one as "Shoppers buy from the Shop API".

The question at the top left is what this picture answers.

## Look at one box

Press a box. A panel opens with what it is and everything it is joined to.

![See what a box is](pictures/practices/open-a-box.json)

![One box, pressed, with its details beside it](pictures/diagram-box.webp)

Press a line under **Connections** to go to that box. Press Esc to close the panel.

## Move around

- Drag the picture to move it. Scroll to zoom in and out.
- Press **F** to see all of it again.
- Press **/** and type a name to find a box.
- If the diagram has more than one picture, they are listed along the top left. Press **V** to show the list with names.

## Make one

You never place a box by hand. You say what there is and what talks to what, and Vantage places it.

1. Press **Sprout** on the bar at the left.
2. Describe the system in plain words: "Shoppers buy from the shop. The shop writes orders to a database and sends the money to the bank."
3. Open the link in the answer, and say what is missing.

## Change it on the picture

You can fix a small thing right where you see it. Press a box, and three buttons show over it.

![A pressed box, with Rename, Link, and Remove over it](pictures/diagram-hands.webp)

- **Rename** it: type the new name and press Enter. Pages that point to the box still find it.
- **Link** it to another box: drag the round handle at its right edge onto the other box, or press **Link** and then the other box. Type what the first one does to the second, such as "sends receipts", and press **Add link**.
- **Remove** it: you first see what names the box, such as pages, other diagrams, and records. Press **Remove box** to go on, or **Keep it** to stop.

To take out an arrow, press the arrow, then **Remove link**.

After each change Vantage saves a new version under your name and draws the picture again. If you change your mind, open **History** and press **Restore** on the version before.

You see these buttons only if you may edit the diagram. A box that comes from another diagram is renamed and removed there.

---

## Write a diagram yourself

If you like to write it out, use the editor.

1. Press **New**, then **Diagram**, then **Open the full editor**.

   ![The editor for a new diagram: the text on the left, the picture on the right](pictures/diagram-new.webp)

2. Pick an example at the top, or start from **Blank**.
3. Write each box under `nodes`, and each arrow under `relations`. The picture redraws as you type.
4. Pick a space under **Save to**, and press **Create diagram**.

To change one later, press the button with the two angle brackets at the top right. Write a few words in **What changed** and press **Save**.

![A diagram open for editing, with its text beside it](pictures/diagram-edit.webp)

## Read the score

The number beside **Score** is how clear the picture is, out of 100. It goes down when lines cross, words touch, or a line runs through a box. The note under the text says what to try.

If the score is low, the picture usually holds too much. Split it into two pictures that each answer one question.

An error is different. It means the text cannot be read, such as an arrow to a box that does not exist. The editor marks the line and says how to fix it.

## Change the layout without changing the text

1. Press the first button at the top right, then **Steer**.

   ![Steer, open beside a diagram](pictures/diagram-steer.webp)

2. Press a box to put it first, fold it, hide it, or keep it beside another one.
3. Or change the whole picture: its question, the note under it, and which way it runs.

## Walk through it step by step

Some diagrams have a path through them. The card at the foot of the picture shows one step at a time, and the boxes for that step light up.

![A walkthrough at its first step](pictures/diagram-story.webp)

Press the arrow on the card, or the right arrow key, for the next step.

You can record your voice over it:

1. Press **Record** on the card and allow the microphone.
2. Talk, and move through the steps as you do.
3. Stop. Anyone who can open the diagram can now press **Play**. The picture moves along with your voice.

If the diagram changes later, steps whose boxes are gone are skipped.

## Say if a box is right

Press a box, then the thumb, **Looks wrong**, or the question mark. Add a sentence if you can. The owner sees the boxes with the most marks first.

## Use your own icons

Vantage has icons for common things and for the large cloud companies. To add your own, give the picture file to Sprout or your agent and ask it to add the icon to the space. Diagrams in that space can then use it by name. If you replace an icon, every diagram that uses it changes.

## Light, dark, and full screen

The moon at the foot of the picture switches between light and dark for this picture. Press **P** to fill the screen, and **?** to see every key.

A box can also follow a real system, such as a server or an app, and show when it no longer matches. [Connect your systems](view:connectors) explains how.

```quiz
- ask: 'How do you place the boxes in a diagram?'
  right: 'You do not. Vantage places them'
  wrong:
    - 'Drag each one where it should go'
    - 'Type a row and a column for each'
  why: 'Say what there is and what talks to what.'
  part: 'Make one'
- ask: 'A diagram has a low score. What is the usual reason?'
  right: 'It holds too much for one picture'
  wrong:
    - 'It has too many colors'
    - 'Nobody has read it'
  why: 'Split it into two pictures that each answer one question.'
  part: 'Read the score'
- ask: 'You press a box. What do you see?'
  right: 'What it is, and everything it is joined to'
  wrong:
    - 'The history of every change'
    - 'Its color settings'
  why: 'Press a line under Connections to go to that box.'
  part: 'Look at one box'
- ask: 'How do you join two boxes on the picture?'
  right: 'Drag the handle on one box onto the other'
  wrong:
    - 'Move the boxes until they touch'
    - 'Draw a line with the pen'
  why: 'Then type what the first one does to the second.'
  part: 'Change it on the picture'
- ask: 'What does the question at the top left of a picture tell you?'
  right: 'What the picture answers'
  wrong:
    - 'What the author still has to find out'
    - 'Which box is wrong'
  why: 'Each picture answers one question.'
  part: 'Read a diagram'
```
