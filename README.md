# EU4 Localization Helper

I vibe coded this so use at your own peril.

VS Code extension to speed up **Europa Universalis IV** modding workflows:

* Create mirrored **localisation `.yml`** files for any `.txt` script.
* Jump to (or create) **localisation keys** from your selection/caret, with smart `desc` handling.
* Colorize text in `.yml` using EU4’s `§X…§!` codes via a single chord.
* New `.yml` files are saved as **UTF-8 with BOM** (required by EU4).

---

## Installation (local .vsix)

1. Build and package:

   ```bash
   npm install
   npm run compile
   npx @vscode/vsce package
   ```

   You’ll get: `eu4-localization-helper-<version>.vsix`

2. Install:

   * UI: Extensions panel → ⋯ → **Install from VSIX…**
   * CLI: `code --install-extension eu4-localization-helper-<version>.vsix`

> Updating? Bump `"version"` in `package.json`, re-package, and reinstall with `--force`.

---

## Commands & Keybindings

| Command                                | ID                                       | Keybinding         | Works In     |
| -------------------------------------- | ---------------------------------------- | ------------------ | ------------ |
| Create Localization From File          | `eu4.createLocalizationFromFile`         | **Ctrl+K, Ctrl+L** | `.txt` files |
| Create Localization Key From Selection | `eu4.createLocalizationKeyFromSelection` | **Ctrl+K, L**      | `.txt` files |
| EU4: Text Color Tool                   | `eu4.textColorTool`                      | **Ctrl+K, Ctrl+Q** | `.yml` files |

> macOS users: replace `Ctrl` with `Cmd` in keybindings if desired by adding platform-specific bindings to `package.json`.

---

## Features

### 1) Create Localization From File

* Trigger from any **saved** `.txt` in your workspace.
* Locates the **project root** (your workspace folder), ensures a `localisation/` folder exists.
* **Mirrors the path** of the source file under `localisation/`.

  * Example:
    Source: `PROJECT_ROOT/common/religion/my_modded_file.txt`
    Target dir: `PROJECT_ROOT/localisation/common/religion/`
* Creates the file:

  ```
  PROJECT_ROOT/localisation/common/religion/my_modded_file_l_english.yml
  ```
* Writes a single starter line:

  ```yml
  l_english:
  ```
* **Encoding:** New `.yml` files are written as **UTF-8 with BOM**.

### 2) Create Localization Key From Selection

* Works in `.txt` files only.

* Put the caret on a word or select text; the extension **extracts the key** by expanding left/right until a boundary (whitespace, newline, or these stop chars: `= { } [ ] ( ) : ; , " ' # § !`). Surrounding punctuation/whitespace is trimmed.

* Finds the corresponding localisation file using the same mirroring logic as above:

  * If missing, it **creates** it (with `l_english:` and UTF-8 BOM).

* Behavior:

  * If the key **exists**, your caret jumps to that key’s line.
  * If the key **doesn’t exist**, it appends at the bottom:

    ```
     <key>: ""
    ```

    and places the caret **between the quotes**.

* **Smart `desc` key rule (only for files under `common/`):**

  * If the source `.txt` is in `common/event_modifiers/`, it also appends:

    ```
     desc_<key>: ""
    ```

    (on the line immediately after).
  * For any other folder under `common/`, it appends:

    ```
     <key>_desc: ""
    ```
  * If the corresponding `desc` key already exists, it **won’t** duplicate it.
  * Order is guaranteed: **main key first**, then the `desc` line.

### 3) EU4 Text Color Tool

* Works in `.yml` files only.

* With a word selected **or** the caret on/near a word, press **Ctrl+K, Ctrl+Q**.

* The tool replaces the text with a **snippet**:

  ```
  §${1}<extracted_text>§!$0
  ```

  Which behaves like:

  1. Cursor appears between `§` and `<text>` → type your color code (e.g., `Y`).
  2. Press **Tab** → the caret jumps to **after** `§!`.

* **Whitespace-only boundaries:** When expanding from the caret, the “word” is the contiguous run of **non-whitespace** characters. If you’re on whitespace, it grabs the nearest run (prefers left, otherwise right). No punctuation trimming—your exact run is preserved.

---

## Examples

**Create localization file**

```
[Ctrl+K, Ctrl+L] on:
PROJECT_ROOT/common/religion/my_modded_file.txt
→ creates/open:
PROJECT_ROOT/localisation/common/religion/my_modded_file_l_english.yml
(contents start with: l_english:)
```

**Create key from selection**

```
Source (.txt):
[po_tickle_the_boieri] = {

→ Appended to the .yml:
 po_tickle_the_boieri: ""
 po_tickle_the_boieri_desc: ""     # if source under common/<not event_modifiers>
# or
 desc_po_tickle_the_boieri: ""     # if source under common/event_modifiers
```

**Text color tool**

```
Before (.yml):
Hello [world]

After chord (Ctrl+K, Ctrl+Q):
Hello §|world§!

Type Y, then Tab:
Hello §Yworld§!|
```

---

## Notes & Tips

* **Saved files only:** Commands that work on `.txt` require the file to be saved on disk (not untitled).
* **Multi-root workspaces:** Mirroring is relative to the **workspace folder** the file belongs to.
* **Encoding:** Only new localisation files are written as UTF-8 with BOM. Further edits use VS Code’s normal save.
* **Key search:** Key lookup is regex-based on `^\\s*<key>\\s*:` (YAML line start); duplicate keys in the same file are not recommended.

---

## Troubleshooting

* **Command not found:** Reload the window after updating `package.json`. Make sure the command IDs exist under both `contributes.commands` and `activationEvents`.
* **Keybindings not firing:** Ensure the file extension condition matches (`resourceExtname` is `.txt` or `.yml`) and that your editor focus is in the correct file.
* **Permissions/creation errors:** Verify you have write access to `localisation/` and its mirrored directories.

---

## License

MIT
