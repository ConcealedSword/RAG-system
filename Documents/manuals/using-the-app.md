# Manual — Using the App (plain-English guide)

Open **http://localhost:3110**. The top bar has five pages (**Ask, Files, Logs, Health, Concepts**), a box to
choose which AI answers your questions, and a moon/sun button for **dark and light mode** (it follows your
computer until you choose, then remembers).

You never need to type a command to use the app. Everything below is done with clicks.

---

## 1. Ask — chat with your documents

**The layout, left to right:** your chats · the conversation (with the map above it) · the document viewer
(appears when you open a source).

1. Type a question at the bottom and press **Enter** (Shift + Enter starts a new line).
2. Wait. A local AI takes one to a few minutes; a timer shows it is still working.
3. Your question appears as a green bubble on the right. The answer appears on the left, with small **numbered
   markers** after the statements that are backed by a file.
4. Under the answer, **source chips** list the files it used. A teal bar beside the answer and the words
   "Showing on map" tell you which answer the map is currently showing.
5. Two collapsed sections give the detail: **How it searched** (each search the AI made and why) and
   **All passages found** (every passage, best match first).
6. Under each answer: copy, 👍 / 👎 (you can add a note after rating), ask again, and **Show on map**.
7. A yellow "may be incomplete" note means the AI searched several times and still wasn't sure it found
   everything.

**The star map (top of the chat).** Every file you've shared is a star; files about similar things sit close
together, and each folder forms a constellation (outline). When an answer is shown, a line runs from
**Your question** to the files it used: gold = used in the answer, blue = looked at but not used. Scroll to
zoom, drag to pan, hover a star for its name, click a star to open that file. **Folders** turns the outlines
on/off, **Hide map** gives a pure chat view.

**The document viewer.** Click a numbered marker, a source chip, a passage's *Open*, or a star. The chat list
slides away and the real document opens on the right, scrolled to where the passage is, with the **exact
words highlighted** and tagged "Used in this answer". A line at the top says which statement it supports. Use the
numbered tabs to jump between the answer's sources, the arrows to turn pages, **Jump to highlight** to come back,
and **Open original** to open the file itself. Press **Esc** or **×** to close. A file that was only looked at
opens with a "Not used in this answer" note and no highlight. The first time a Word or PowerPoint file is
opened it is converted to pages, which can take a few seconds.

**Chats.** Every conversation is saved in the list on the left (grouped Today / Yesterday / This week).
Click one to reopen it, **New chat** starts fresh, and hover a chat and click the bin to delete it (you'll be asked
to confirm). Deleting removes the chat from the list and its memory; the questions and answers stay on the Logs page as a
record. The app remembers your last 15 messages word for word and summarizes older ones.

**AI model.** Choose it in the top bar. Models marked *Reasoning* show their thinking under "How it searched".

---

## 2. Files — choose what the app can search

- The big **map** shows all your files; the list on the right groups them by folder with their status. Click a
  file in either to select it; **Open** shows the document.
- A pink banner appears when new files have been found but not approved yet. **Review files** takes you to the
  approval list.
- **Manage files** (below the map): add a folder, choose the picture-reading AI (it offers to re-read documents if
  you switch), check for changes and approve or decline each new file, and fine-tune single files (open, view chunks,
  disable/enable, remove). *Nothing is read without your approval.*

## 3. Logs — what has the system done?

A time-ordered record, newest first. Filter by **Files, System, Questions, Searches, Feedback**, search, open a row
for detail, or open a question's **full trace** (answer, reasoning, rankings, sources). **Download as spreadsheet**
exports a CSV.

## 4. Health — is everything running?

One card per service (database, search index, image store, AI engine, documents drive). The row of bars is a real
history: one bar per check, oldest on the left, height = how long it took to answer, red = it failed. A check runs
about every minute, even when this page is closed, so the history builds up over time.

## 5. Concepts — how does it all work?

Plain-English explanations of every idea behind the app, with where to see each one. Tick **Show technical details**
for names and numbers.

---

## When something looks wrong

| What you see | What to do |
|---|---|
| Chat says it couldn't reach Ollama | Start Portable Ollama (`M:\Personal Projects\Portable-Ollama\launch.bat`). |
| Chat says the model took too long | Try again, or pick a smaller model in the top bar. |
| Answers say there isn't enough information | Check the Files page: are your files approved and *Active*? |
| The map says "No readable files yet" | Add a folder under *Manage files* and approve some files. |
| The viewer says it couldn't show a file | Use **Open original** instead. Some formats can't be converted. |
| Page won't load / containers keep restarting with "package.json not found" or "No module named …" | The **M: drive (VeraCrypt) must be unlocked before Docker Desktop starts.** Unlock it, restart Docker Desktop, run `launch.bat` again. |
| The page looks unstyled or shows old content after an update | Hard-refresh (Ctrl+F5). If it persists: `docker compose restart frontend`. |
