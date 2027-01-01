<img src="docs/icon.svg" alt="" width="72">

# Hyper Mode

A mod for Claude Code and the Claude desktop app. It adds one row above the message box and one side panel, so you can choose how Claude works, see the next step, and approve it with a button.

This repository has two things:

- **Hyper Mode**, the mod itself.
- **Hyper Mode workshop**, an optional desktop app for changing the mod in plain words, and for designing how it looks.

## Install the mod

Pick one way. Do not use two at once, or you get two rows.

### Windows, with the installer

Choose this one if you also want the workshop.

1. Download `hyper-mode-windows-installer.zip` from the [latest release](https://github.com/omar-184/Hyper-Mode/releases/latest).
2. Right-click it and choose **Extract All**.
3. Open the extracted folder and double-click **Install Hyper Mode**.
4. Quit Claude from the system tray (right-click its icon, **Quit**), then open it again.

Windows may warn you because the installer is not signed. It is a short script you can read first: [install.ps1](installer/install.ps1). It copies the mod to `.claude\mods\hyper-mode`, adds one line to `.claude\settings.json`, and keeps a copy of what was there in `.claude\backups`.

### Windows, Mac or Linux, with two commands

Needs [Claude Code](https://code.claude.com/docs) in a terminal. Tested on Windows 11 only: on Mac and Linux it should work, but nobody has checked yet.

```
claude plugin marketplace add omar-184/Hyper-Mode
claude plugin install hyper-mode@hyper-mode
```

Then restart Claude.

### Cloud chats on claude.ai

1. Download `hyper-mode.plugin` from the [latest release](https://github.com/omar-184/Hyper-Mode/releases/latest).
2. Upload it at [claude.ai/customize/plugins](https://claude.ai/customize/plugins).

It does not update itself. For a new version, upload the new file in place of the old one.

## Use it

Start a new chat. The row above the message box shows the modes. Press one, or type a command:

| Press or type | What Claude does |
|---|---|
| `/hyper` | Opens the side panel |
| **Plan** `/hyper plan` | Reads and plans, and changes nothing until you approve |
| **Run** `/hyper run` | Goes on to the next step by itself. It still stops before anything that sends, publishes, pays or deletes |
| **Check** `/hyper check` | Proves each result before it says "done" |
| **Off** `/hyper off` | No mode |
| **Clinical** `/hyper clinical` | For health work: cites every fact, UK guidelines first, and flags doses for you to check |
| **Design** `/hyper design` | Lets Claude pick from 209 design skills. Choose the types in the panel |
| **ADHD** `/hyper adhd` | Short replies that start with your next action |

To switch off Clinical, Design or ADHD, press it again or add `off`, such as `/hyper design off`.

**Every switch belongs to one chat.** A new chat starts with everything off except ADHD.

**ADHD mode is on by default.** It tells Claude that you have ADHD and want replies shaped for it. To switch it off, press **ADHD** in the row, or type `/hyper adhd off`. You need to do this in each new chat.

Clinical mode does not make Claude a clinician. Check every dose and every recommendation against the source yourself.

### What else it does

- **Next step.** After a reply, the row shows the one next action, with a button to do it, approve it or answer it.
- **Finish.** Tick commit, merge, push, release or tidy in the panel. One press approves only those.
- **Handoff.** Saves where you are. The next chat in the same folder offers to load it.
- **Prompt check.** Cuts passwords and keys out of your message before it is sent, and points out blanks you forgot. It is a safety net and cannot catch every secret.
- **Usage limit.** When you hit the limit, it carries on after the reset.

## Install the workshop

The workshop changes the mod for you: say what you want, read the differences, and install. It installs only if the mod's own tests pass, and it keeps the version you had.

You need Windows, the Claude desktop app, Claude Code in a terminal, and the mod installed with the **Windows installer** above. Python is needed only for its "Build the cloud copy" button, and Git only for adding skills from GitHub.

1. Download `hyper-mode-workshop.zip` from the [latest release](https://github.com/omar-184/Hyper-Mode/releases/latest) and extract it.
2. In the Claude desktop app, start a Claude Code chat in the extracted folder and send: `Read index.html in this folder, then publish it unchanged as an artifact called Hyper Mode workshop. Declare the desktop and sample capabilities for it. Then give me the link.`
3. Open the link in the Claude desktop app and press **Install the app**.
4. Open **Hyper Mode workshop** from your apps, press **Open the mod**, and allow access.

It asks for full access because it edits files and runs the mod's tests on your PC. The artifact is private to you. Read [index.html](workshop/index.html) first if you want to see all it does.

### Design how the mod looks

![The Design tab of the workshop: a preview of the chat row and side panel, with the style of the selected button on the right](docs/design-tab.png)

1. In the workshop, open the **Design** tab and choose **New look…**. You can save several looks.
2. Click a part to change its colors, border, spacing and text. Double-click words to rewrite them.
3. Drag a part anywhere. Green bars suggest places to drop it, and **Undo** takes back any step.
4. Press **Use this look**, **Review and install**, then **Check and install**.
5. Quit Claude from the system tray and open it again.

The preview is a close drawing, so spacing and corners may differ a little in Claude. The mode, the next step and its button cannot be hidden, and approval questions cannot be reworded.

## Update or remove

| Installed with | Update | Remove |
|---|---|---|
| Windows installer | Download the new zip and run **Install Hyper Mode** again | Run **Uninstall Hyper Mode** |
| Two commands | `claude plugin marketplace update hyper-mode`, then `claude plugin update hyper-mode@hyper-mode` | `claude plugin uninstall hyper-mode@hyper-mode` |
| claude.ai | Upload the new file | Remove it at [claude.ai/customize/plugins](https://claude.ai/customize/plugins) |

To update the workshop, download its new zip, then ask Claude in the extracted folder to read `index.html` and publish it unchanged as a new version of your Hyper Mode workshop artifact.

Restart Claude afterwards. Changes you made with the workshop, your looks included, are replaced by an update, and the version you had is kept in `.claude\backups`.

## If it does not show

1. Quit Claude fully and open it again. Open chats keep the version they started with.
2. Run `claude --version`. Hyper Mode was tested on 2.1.358. Run `claude update` if yours is older.
3. Still nothing? [Open an issue](https://github.com/omar-184/Hyper-Mode/issues) with your version and how you installed it.

## Licence

Hyper Mode and the workshop are under the [MIT licence](LICENSE).

The design skills were written by other people and keep their own licences. [THIRD-PARTY.md](THIRD-PARTY.md) lists all 218 with a link to each author's repository: 209 are included, and 9 are link only. Hyper Mode is not made or endorsed by Anthropic.
