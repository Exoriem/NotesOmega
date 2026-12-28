# NotesOmega

A fast notebook for Windows that keeps text, pictures, videos, files and code in one place. Use it for everyday notes, to-do lists, project documentation, code snippets and anything you want to find again quickly.

Your notes stay on your computer in a normal folder. There is no account and no cloud.

## Download and run

1. Download `NotesOmega.exe` from the [latest release](https://github.com/Exoriem/NotesOmega/releases/latest).
2. Put it in any folder and run it. It is a single file, nothing is installed.

Requires 64-bit Windows 10 or 11 with .NET Framework 4.8 and the WebView2 Runtime. Both are usually already part of Windows; if WebView2 is missing, the program offers to open its download page. The file is not digitally signed, so Windows may show a warning on the first start. Choose **More info → Run anyway**.

**To update**, close the program and replace the old file. Your notes stay where they are.

## First steps

1. **Write**: **Ctrl+N** creates a note and **Ctrl+Shift+N** creates a code note. Notes are saved by themselves.
2. **Insert**: type `/` in a note to add a heading, list, task list, table, code block, quote or date.
3. **Add files**: drag pictures, videos and other files into the note, or paste them from the clipboard.
4. **Organize**: put notes into notebooks, add tags and pin the important ones.
5. **Find**: **Ctrl+P** searches all notes, **Ctrl+F** searches in the open one.

Press **F1** for the full list of shortcuts.

## Features

- **Tabs and layouts**: open notes in tabs, split the window in two and save a set of tabs as a layout
- **Pictures, videos and files**: place them freely on the page and let the text flow around them; videos load only when you click them
- **Files from your disk**: add a file, for example a configuration file, to a notebook. It stays in its place and the notebook keeps a shortcut to it
- **Code**: automatic language detection, syntax colors, formatting and separate indentation settings for every language
- **Undo everywhere**: **Ctrl+Z** works in notes, in the note list, in layouts and in settings, and every note has a version history
- **Save as** (**F12**): TXT, BAT, INI and other text formats, including your own. The program shows which formats can hold everything in the note
- **Export and import**: PDF, HTML, Markdown, TXT, and ZIP packages with notes and attachments
- **Look**: themes, accent color and fonts of your choice, English or Polish interface

## Where your notes are

- Notes and attachments: `Documents\NotesOmega`. You can choose another folder in the settings.
- A file added many times is stored only once.
- Permanently deleted notes leave the disk when the program closes. Until then **Ctrl+Z** brings them back.
- Window position, cache and video thumbnails: `%LOCALAPPDATA%\NotesOmega`.
- **Portable use**: create an empty folder named `NotesOmega-dane` next to the EXE and everything will be kept in it.

## Build from source

Requires Node.js and the .NET SDK. Run `build.bat`; the result is `dist\NotesOmega.exe`.

<details>
<summary>Files in the project</summary>

- `app\`: the Windows part in C#: window, files, clipboard and tray (`MainForm.cs`), storage (`Store.cs`), attachments and ZIP packages (`Transfer.cs`), video thumbnails (`Thumbs.cs`)
- `web\src\`: the interface: tabs and layouts (`main.js`), Save as (`saveas.js`), undo (`undo.js`), notes (`rich.js`), pictures and files on the page (`objects.js`), document preview (`minimap.js`), export and import (`transfer.js`), code (`code.js`), language detection (`lang.js`), themes (`themes.js`), English and Polish texts (`i18n.js`)
- Icon: `npm run icon` in the `web` folder

</details>

---

Made by [Exoriem](https://github.com/Exoriem)
