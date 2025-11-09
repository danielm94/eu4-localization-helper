import * as vscode from 'vscode';
import * as path from 'path';

/* =========================================
   EU4 Localization Helper - extension.ts
   ========================================= */

export function activate(context: vscode.ExtensionContext) {
  // Command: Create Localization From File
  const createLocFileCmd = vscode.commands.registerCommand(
    'eu4.createLocalizationFromFile',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor.');
        return;
      }

      const doc = editor.document;
      if (doc.isUntitled) {
        vscode.window.showErrorMessage('Please save the file before running this command.');
        return;
      }

      const ext = path.extname(doc.uri.fsPath).toLowerCase();
      if (ext !== '.txt') {
        vscode.window.showErrorMessage('This command only works on .txt files.');
        return;
      }

      const wsFolder = vscode.workspace.getWorkspaceFolder(doc.uri);
      if (!wsFolder) {
        vscode.window.showErrorMessage('File is not inside an open workspace folder.');
        return;
      }

      try {
        const targetFile = await getOrCreateLocalizationFile(doc, wsFolder.uri);
        const locDoc = await vscode.workspace.openTextDocument(targetFile);
        await vscode.window.showTextDocument(locDoc, { preview: false });
      } catch (e) {
        vscode.window.showErrorMessage(`Failed to create/open localisation file: ${String(e)}`);
      }
    }
  );

  // Command: Create Localization Key From Selection
  const createKeyFromSelectionCmd = vscode.commands.registerCommand(
    'eu4.createLocalizationKeyFromSelection',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor.');
        return;
      }

      const sourceDoc = editor.document;
      if (sourceDoc.isUntitled) {
        vscode.window.showErrorMessage('Please save the file before running this command.');
        return;
      }

      const ext = path.extname(sourceDoc.uri.fsPath).toLowerCase();
      if (ext !== '.txt') {
        vscode.window.showErrorMessage('This command only works on .txt files.');
        return;
      }

      const wsFolder = vscode.workspace.getWorkspaceFolder(sourceDoc.uri);
      if (!wsFolder) {
        vscode.window.showErrorMessage('File is not inside an open workspace folder.');
        return;
      }

      // 1) Extract key from selection/caret
      const key = extractKeyFromSelectionOrWord(editor);
      if (!key) {
        vscode.window.showErrorMessage('No key could be extracted from the selection/caret.');
        return;
      }

      try {
        // 2) Find or create the localisation file for this document
        const locFileUri = await getOrCreateLocalizationFile(sourceDoc, wsFolder.uri);

        // 3) Open the localisation file
        const locDoc = await vscode.workspace.openTextDocument(locFileUri);
        const locEditor = await vscode.window.showTextDocument(locDoc, { preview: false });

        // 4) If the main key already exists, jump to it
        const currentText = locDoc.getText();
        const keyRegex = new RegExp(`^\\s*${escapeRegex(key)}\\s*:`, 'm');
        const existingMain = keyRegex.exec(currentText);
        if (existingMain) {
          const keyPos = locDoc.positionAt(existingMain.index);
          const lineStart = new vscode.Position(keyPos.line, 0);
          locEditor.selection = new vscode.Selection(lineStart, lineStart);
          locEditor.revealRange(new vscode.Range(lineStart, lineStart), vscode.TextEditorRevealType.InCenter);
          vscode.window.setStatusBarMessage(`Found key: ${key}`, 3000);
          return;
        }

        // 5) Decide secondary key policy
        const rootFsPath = wsFolder.uri.fsPath;
        const fileFsPath = sourceDoc.uri.fsPath;
        const inCommon = isUnderCommon(rootFsPath, fileFsPath);
        const inEventModifiers = isUnderEventModifiers(rootFsPath, fileFsPath);
        const inMissions = isUnderMissions(rootFsPath, fileFsPath);
        const inOpinionModifiers = isUnderOpinionModifiers(rootFsPath, fileFsPath);

        // Only files within "common" qualify for any "desc" behavior
        let primaryKey = key
        let secondaryKey: string | undefined;
        const isKeyATooltip = isTooltip(primaryKey);
        if (!isKeyATooltip) {
          if (inCommon) {
            secondaryKey = inEventModifiers ? `desc_${key}` : `${key}_desc`;
            // Avoid duplicate secondary key if it already exists
            const secondaryRegex = new RegExp(`^\\s*${escapeRegex(secondaryKey)}\\s*:`, 'm');
            if (inOpinionModifiers || secondaryRegex.test(currentText)) {
              secondaryKey = undefined;
            }
          }
          else if (inMissions) {
            primaryKey = `${key}_title`
            secondaryKey = `${key}_desc`
            const secondaryRegex = new RegExp(`^\\s*${escapeRegex(secondaryKey)}\\s*:`, 'm');
            if (secondaryRegex.test(currentText)) {
              secondaryKey = undefined;
            }
          }
        }

        // 6) Append main key (and secondary key if applicable) in the correct order, atomically
        const { caretPos } = await appendKeysAtBottom(locEditor, primaryKey, secondaryKey);

        // Restore caret to the main key’s quotes
        locEditor.selection = new vscode.Selection(caretPos, caretPos);
        locEditor.revealRange(new vscode.Range(caretPos, caretPos), vscode.TextEditorRevealType.InCenter);
        vscode.window.setStatusBarMessage(
          `Added key: ${primaryKey}${secondaryKey ? ` (and ${secondaryKey})` : ''}`,
          3000
        );
      } catch (e) {
        vscode.window.showErrorMessage(`Error handling localisation key: ${String(e)}`);
      }
    }
  );

  // Command: EU4 Text Color Tool (YML only) — whitespace-only boundaries
  const textColorToolCmd = vscode.commands.registerCommand(
    'eu4.textColorTool',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor.');
        return;
      }

      const doc = editor.document;
      const ext = path.extname(doc.uri.fsPath).toLowerCase();
      if (ext !== '.yml') {
        vscode.window.showErrorMessage('EU4 Text Color Tool only works in .yml files.');
        return;
      }

      const extracted = extractTextForColorWhitespaceOnly(editor);
      if (!extracted) {
        vscode.window.showErrorMessage('No text found at the cursor to colorize.');
        return;
      }

      const snippet = new vscode.SnippetString(
        `§\${1}${escapeForSnippet(extracted.text)}§!$0`
      );

      const ok = await editor.insertSnippet(snippet, extracted.range, { undoStopBefore: true, undoStopAfter: true });
      if (!ok) {
        vscode.window.showErrorMessage('Failed to insert color snippet.');
      }
    }
  );

  // Command: Wrap selection/line with NOT block (TXT only)
  const wrapWithNotCmd = vscode.commands.registerCommand(
    'eu4.wrapWithNot',
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('No active editor.');
        return;
      }

      const doc = editor.document;
      const ext = path.extname(doc.uri.fsPath).toLowerCase();
      if (ext !== '.txt') {
        vscode.window.showErrorMessage('Wrap With NOT only works in .txt files.');
        return;
      }

      const extracted = extractForNot(editor);
      if (!extracted) {
        vscode.window.showErrorMessage('No text found to wrap with NOT.');
        return;
      }

      const block = `NOT = {\n\t${extracted.text}\n}`;
      await editor.edit((eb) => {
        eb.replace(extracted.range, block);
      }, { undoStopBefore: true, undoStopAfter: true });
    }
  );

  context.subscriptions.push(
    createLocFileCmd,
    createKeyFromSelectionCmd,
    textColorToolCmd,
    wrapWithNotCmd
  );
}

export function deactivate() { }

/* ---------------- Utilities ---------------- */

function safeSplit(relPath: string): string[] {
  if (!relPath) return [];
  return relPath.split(path.sep).filter(Boolean);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* ---- Key boundary / extraction helpers (for .txt localization keys) ---- */

/**
 * Characters that should stop expansion when extracting a key or text (for .txt).
 * Adjust as needed for EU4 scripting conventions.
 */
const STOP_CHARS = new Set<string>(['=', '{', '}', '[', ']', '(', ')', ':', ';', ',', '"', "'", '#', '§', '!']);

function isBoundaryChar(ch: string | undefined): boolean {
  if (ch === undefined) return true; // out of bounds
  if (/\s/.test(ch)) return true;    // whitespace/newline
  return STOP_CHARS.has(ch);         // explicit stop chars
}

/**
 * Extracts a key from the selection or expands from the caret across the current line,
 * stopping at whitespace/newline or any STOP_CHARS, then trims/cleans edges.
 * (Used by the .txt localization-key command.)
 */
function extractKeyFromSelectionOrWord(editor: vscode.TextEditor): string | null {
  const { document, selection } = editor;

  if (!selection.isEmpty) {
    const selected = document.getText(selection).trim();
    return selected.replace(/^[\s= {}\[\]():;,"'#§!]+|[\s= {}\[\]():;,"'#§!]+$/g, '') || null;
  }

  const pos = selection.active;
  const lineText = document.lineAt(pos.line).text;

  // Expand left until boundary
  let start = pos.character - 1;
  while (start >= 0 && !isBoundaryChar(lineText[start])) start--;
  start++; // first non-boundary

  // Expand right until boundary
  let end = pos.character;
  while (end < lineText.length && !isBoundaryChar(lineText[end])) end++;

  const token = lineText.slice(start, end).trim();
  const cleaned = token.replace(/^[\s= {}\[\]():;,"'#§!]+|[\s= {}\[\]():;,"'#§!]+$/g, '');
  return cleaned || null;
}

/* ---- Color tool extraction (WHITESPACE-ONLY boundaries) ---- */

/**
 * Extract selection or expand to a "word" for the color tool using WHITESPACE ONLY as boundaries.
 * If caret is on whitespace, it tries the nearest non-whitespace run: preferring left, otherwise right.
 */
function extractTextForColorWhitespaceOnly(
  editor: vscode.TextEditor
): { text: string; range: vscode.Range } | null {
  const { document, selection } = editor;

  // If user selected something, trim edges but keep interior punctuation
  if (!selection.isEmpty) {
    const raw = document.getText(selection);
    const text = raw.trim();
    if (!text) return null;
    return { text, range: selection };
  }

  const pos = selection.active;
  const lineText = document.lineAt(pos.line).text;

  const isWs = (ch: string | undefined) => (ch === undefined ? true : /\s/.test(ch));

  // If caret is on a non-whitespace, expand from caret outward until whitespace
  const atChar = lineText[pos.character];
  if (!isWs(atChar)) {
    let start = pos.character;
    while (start - 1 >= 0 && !isWs(lineText[start - 1])) start--;

    let end = pos.character;
    while (end + 1 <= lineText.length && !isWs(lineText[end])) end++;

    const text = lineText.slice(start, end);
    if (!text) return null;
    const range = new vscode.Range(new vscode.Position(pos.line, start), new vscode.Position(pos.line, end));
    return { text, range };
  }

  // Caret is on whitespace: prefer the run to the left, else the run to the right
  let left = pos.character - 1;
  while (left >= 0 && isWs(lineText[left])) left--;
  if (left >= 0) {
    let leftStart = left;
    while (leftStart - 1 >= 0 && !isWs(lineText[leftStart - 1])) leftStart--;
    const text = lineText.slice(leftStart, left + 1);
    if (text) {
      const range = new vscode.Range(new vscode.Position(pos.line, leftStart), new vscode.Position(pos.line, left + 1));
      return { text, range };
    }
  }

  // No left run; try right run
  let right = pos.character;
  while (right < lineText.length && isWs(lineText[right])) right++;
  if (right < lineText.length) {
    let rightEnd = right;
    while (rightEnd < lineText.length && !isWs(lineText[rightEnd])) rightEnd++;
    const text = lineText.slice(right, rightEnd);
    if (text) {
      const range = new vscode.Range(new vscode.Position(pos.line, right), new vscode.Position(pos.line, rightEnd));
      return { text, range };
    }
  }

  return null;
}

/* ---- NOT tool extraction (special line/brace rules) ---- */

/**
 * Extracts text for the NOT wrapper.
 * Rules:
 *  - If there is a selection, use it **as is** (no trimming/formatting).
 *  - Else, work on the current **line**:
 *      * Treat whitespace and braces { } [ ] as boundaries.
 *      * Ignore any trailing whitespace/braces at the end of the line.
 *      * Take everything **after the last '{' or '['** (if any) up to that trailing boundary.
 *      * If no opening brace exists on the line, take the whole (trimmed-right) line.
 */
function extractForNot(
  editor: vscode.TextEditor
): { text: string; range: vscode.Range } | null {
  const { document, selection } = editor;

  if (!selection.isEmpty) {
    // Use exactly what the user highlighted (as-is)
    const raw = document.getText(selection);
    if (raw.length === 0) return null;
    return { text: raw, range: selection };
  }

  const pos = selection.active;
  const line = document.lineAt(pos.line);
  const text = line.text;

  // Move end pointer left to skip trailing spaces and braces
  let end = text.length - 1;
  while (end >= 0 && (/\s/.test(text[end]) || text[end] === '}' || text[end] === ']')) {
    end--;
  }
  if (end < 0) return null; // empty line effectively

  // Find last opening brace '{' or '[' **before or at** end
  let lastOpen = -1;
  for (let i = 0; i <= end; i++) {
    const ch = text[i];
    if (ch === '{' || ch === '[') lastOpen = i;
  }

  let start = 0;
  if (lastOpen >= 0) {
    start = lastOpen + 1;
    // Skip leading whitespace after that brace
    while (start <= end && /\s/.test(text[start])) start++;
  } else {
    // No brace: take from first non-space to 'end'
    while (start <= end && /\s/.test(text[start])) start++;
  }

  if (start > end) return null;

  const slice = text.slice(start, end + 1);
  const range = new vscode.Range(
    new vscode.Position(pos.line, start),
    new vscode.Position(pos.line, end + 1)
  );
  return { text: slice, range };
}

/* Snippet escaping for $, }, \ */
function escapeForSnippet(s: string): string {
  return s.replace(/[$}\\]/g, (m) => `\\${m}`);
}

/* ---- Localisation file helpers ---- */

/**
 * Ensures the localisation file exists for the given source .txt document and returns its URI.
 * - Root is the workspace folder of the source document.
 * - Mirrors the source path under <root>/localisation.
 * - File name is <basename>_l_english.yml
 * - Creates folder(s) and file as needed; writes "l_english:\n" on new file with UTF-8 BOM.
 */
async function getOrCreateLocalizationFile(sourceDoc: vscode.TextDocument, rootUri: vscode.Uri): Promise<vscode.Uri> {
  const rootFsPath = rootUri.fsPath;
  const fileFsPath = sourceDoc.uri.fsPath;

  const fileDir = path.dirname(fileFsPath);
  const relDir = path.relative(rootFsPath, fileDir); // e.g., "common/religion"

  const localisationRoot = vscode.Uri.joinPath(rootUri, 'localisation');
  const localisationMirrorDir = vscode.Uri.joinPath(localisationRoot, ...safeSplit(relDir));

  await vscode.workspace.fs.createDirectory(localisationMirrorDir);

  const baseNameNoExt = path.basename(fileFsPath, path.extname(fileFsPath));
  const targetFile = vscode.Uri.joinPath(localisationMirrorDir, `${baseNameNoExt}_l_english.yml`);

  // Create the file if it doesn't exist — write as UTF-8 with BOM
  try {
    await vscode.workspace.fs.stat(targetFile);
  } catch {
    const content = utf8WithBom('l_english:\n');
    await vscode.workspace.fs.writeFile(targetFile, content);
    vscode.window.showInformationMessage(`Created: ${path.relative(rootFsPath, targetFile.fsPath)}`);
  }

  return targetFile;
}

/**
 * Returns a Uint8Array for the given UTF-8 text prefixed with a BOM (EF BB BF).
 */
function utf8WithBom(text: string): Uint8Array {
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const body = Buffer.from(text, 'utf8');
  return Buffer.concat([bom, body]);
}

/* ---- Insertion helpers ---- */

/**
 * Appends ` <mainKey>: ""` (and optionally ` <secondaryKey>: ""`) at the end of the localisation file
 * in the correct order and as a single edit, ensuring:
 *   mainKey first, then secondaryKey (if provided).
 * Returns caret position BETWEEN THE QUOTES of the main key.
 */
async function appendKeysAtBottom(
  editor: vscode.TextEditor,
  mainKey: string,
  secondaryKey?: string
): Promise<{ caretPos: vscode.Position }> {
  const doc = editor.document;
  const fullText = doc.getText();
  const needsLeadingNewline = !fullText.endsWith('\n');

  // Build insertion text atomically to guarantee order
  let toInsert = (needsLeadingNewline ? '\n' : '');
  toInsert += ` ${mainKey}: ""\n`;
  if (secondaryKey) {
    toInsert += ` ${secondaryKey}: ""\n`;
  }

  await editor.edit((editBuilder) => {
    const endPos = new vscode.Position(doc.lineCount, 0);
    editBuilder.insert(endPos, toInsert);
  });

  // Locate caret position right after the opening quote of the main key
  const updatedText = doc.getText();
  const keyRegex = new RegExp(`^\\s*${escapeRegex(mainKey)}\\s*:\\s*"`, 'm');
  const match = keyRegex.exec(updatedText);

  if (match) {
    const quoteOffset = match.index + match[0].length;
    const caretPos = doc.positionAt(quoteOffset);
    return { caretPos };
  } else {
    // Fallback: put the caret at the end
    const end = new vscode.Position(doc.lineCount - 1, doc.lineAt(doc.lineCount - 1).text.length);
    return { caretPos: end };
  }
}

/**
 * Determines whether a given key string represents a tooltip identifier.
 *
 * A key is considered a tooltip if it ends with either "_tt" or "_tooltip".
 *
 * @param key - The string key to check.
 * @returns `true` if the key ends with a tooltip suffix, otherwise `false`.
 *
 * @example
 * ```ts
 * isTooltip("submit_button_tt");       // true
 * isTooltip("submit_button_tooltip");  // true
 * isTooltip("submit_button");          // false
 * ```
 */
function isTooltip(key: string): boolean {
  return key.endsWith("_tt") || key.endsWith("_tooltip");
}

/* ---- Path predicates ---- */

/**
 * True if source file is under <root>/common
 */
function isUnderCommon(rootFsPath: string, fileFsPath: string): boolean {
  const rel = path.relative(rootFsPath, fileFsPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.length >= 1 && parts[0] === 'common';
}

/**
 * True if source file is under <root>/common
 */
function isUnderMissions(rootFsPath: string, fileFsPath: string): boolean {
  const rel = path.relative(rootFsPath, fileFsPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.length >= 1 && parts[0] === 'missions';
}

/**
 * True if source file is under <root>/common/event_modifiers
 */
function isUnderEventModifiers(rootFsPath: string, fileFsPath: string): boolean {
  const rel = path.relative(rootFsPath, fileFsPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.length >= 2 && parts[0] === 'common' && parts[1] === 'event_modifiers';
}
/**
 * True if source file is under <root>/common/opinion_modifiers
 */
function isUnderOpinionModifiers(rootFsPath: string, fileFsPath: string): boolean {
  const rel = path.relative(rootFsPath, fileFsPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.length >= 2 && parts[0] === 'common' && parts[1] === 'opinion_modifiers';
}
