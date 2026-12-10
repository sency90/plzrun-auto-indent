"use strict";
const path = require("path");
const vscode = require("vscode");

// 파일 시작부터 lineIndex 직전까지의 '미닫힌 중괄호' 개수(블록 깊이)를 센다.
// 문자열/문자리터럴/라인주석/블록주석 안의 { } 는 무시.
function braceDepthBefore(doc, lineIndex) {
    let depth = 0;
    let inBlockComment = false;
    const upto = Math.min(lineIndex, doc.lineCount);
    for (let i = 0; i < upto; i++) {
        const text = doc.lineAt(i).text;
        let inStr = false, inChr = false, j = 0;
        while (j < text.length) {
            const c = text[j], n = text[j + 1];
            if (inBlockComment) {
                if (c === "*" && n === "/") { inBlockComment = false; j += 2; continue; }
                j++; continue;
            }
            if (inStr) {
                if (c === "\\") { j += 2; continue; }
                if (c === '"') inStr = false;
                j++; continue;
            }
            if (inChr) {
                if (c === "\\") { j += 2; continue; }
                if (c === "'") inChr = false;
                j++; continue;
            }
            if (c === "/" && n === "/") break;            // 라인 주석
            if (c === "/" && n === "*") { inBlockComment = true; j += 2; continue; }
            if (c === '"') { inStr = true; j++; continue; }
            if (c === "'") { inChr = true; j++; continue; }
            if (c === "{") depth++;
            else if (c === "}") depth = Math.max(0, depth - 1);
            j++;
        }
    }
    return depth;
}

// 현재 커서 줄의 들여쓰기를 '블록 깊이'에 맞게 다시 설정 (빈 줄 포함).
async function fixIndent() {
    const ed = vscode.window.activeTextEditor;
    if (!ed) return;
    const doc = ed.document;
    const line = ed.selection.active.line;

    let d = braceDepthBefore(doc, line);
    const curText = doc.lineAt(line).text;
    if (/^\s*\}/.test(curText)) d = Math.max(0, d - 1); // '}' 로 시작하면 여는 짝과 같은 깊이

    const opt = ed.options;
    const tabSize = typeof opt.tabSize === "number" ? opt.tabSize : 4;
    const useSpaces = opt.insertSpaces !== false;
    let indent = useSpaces ? " ".repeat(d * tabSize) : "\t".repeat(d);
    if (/^\s*#/.test(curText)) indent = ""; // 전처리기 지시문(#if/#endif/#define...)은 항상 0열

    const lead = (curText.match(/^[ \t]*/) || [""])[0].length;
    await ed.edit(
        (eb) => eb.replace(new vscode.Range(line, 0, line, lead), indent),
        { undoStopBefore: false, undoStopAfter: false }
    );
    const pos = new vscode.Position(line, indent.length);
    ed.selection = new vscode.Selection(pos, pos);
}

// 선택 영역의 각 줄을, 파일 전체 브래킷 깊이에 맞게 재들여쓰기 (vim '=' 처럼).
// 선택 밖은 절대 안 건드리되, 깊이는 '파일 처음부터'의 미닫힌 { 개수로 계산하므로
// 바깥 블록 맥락(들여쓰기)이 그대로 반영된다. (들여쓰기만 손대고 토큰 간격은 안 건드림)
async function reindentSelection() {
    const ed = vscode.window.activeTextEditor;
    if (!ed) return;
    const doc = ed.document;

    const lineSet = new Set();
    for (const sel of ed.selections) {
        let a = sel.start.line, b = sel.end.line;
        // 줄 단위 선택(V)에서 끝이 다음 줄 0열이면 그 줄은 제외
        if (b > a && sel.end.character === 0) b -= 1;
        for (let l = a; l <= b; l++) lineSet.add(l);
    }
    const lines = [...lineSet].sort((x, y) => x - y);
    if (lines.length === 0) return;

    const opt = ed.options;
    const tabSize = typeof opt.tabSize === "number" ? opt.tabSize : 4;
    const useSpaces = opt.insertSpaces !== false;

    await ed.edit((eb) => {
        for (const line of lines) {
            const txt = doc.lineAt(line).text;
            if (txt.trim() === "") {                 // 빈 줄은 비운 채로(공백만 제거)
                const lead0 = (txt.match(/^[ \t]*/) || [""])[0].length;
                if (lead0 > 0) eb.replace(new vscode.Range(line, 0, line, lead0), "");
                continue;
            }
            let d = braceDepthBefore(doc, line);
            if (/^\s*[}\])]/.test(txt)) d = Math.max(0, d - 1);
            let indent = useSpaces ? " ".repeat(d * tabSize) : "\t".repeat(d);
            if (/^\s*#/.test(txt)) indent = ""; // 전처리기 지시문은 항상 0열
            const lead = (txt.match(/^[ \t]*/) || [""])[0].length;
            eb.replace(new vscode.Range(line, 0, line, lead), indent);
        }
    }, { undoStopBefore: true, undoStopAfter: true });
}

const conditionalJumps = new WeakMap();

function indexConditionalJumps(doc) {
    const cached = conditionalJumps.get(doc);
    if (cached?.version === doc.version) return cached.jumps;

    // Remove line splices before recognizing tokens; remember how to map the
    // logical offsets back to the editor. Mask comments and literals in place.
    // A comment is whitespace, but a string before # prevents a directive.
    const tokens = /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|\b(?:u8|[uUL])?R"([^()\s\\]{0,16})\([\s\S]*?(?:\)\1"|$)|"(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])'/g;
    const splices = [];
    let removed = 0;
    const source = doc.getText().replace(/\\[ \t\f\v]*(?:\r\n|\n|\r)/g, (splice, offset) => {
        const logicalOffset = offset - removed;
        removed += splice.length;
        splices.push({ logicalOffset, removed });
        return "";
    }).replace(tokens, token => token.replace(/[^\r\n]/g, token.startsWith("/") ? " " : "~"));
    let nextSplice = 0;
    function positionAt(offset, includeSplice) {
        while (nextSplice < splices.length &&
                (splices[nextSplice].logicalOffset < offset ||
                    (includeSplice && splices[nextSplice].logicalOffset === offset))) {
            nextSplice++;
        }
        return doc.positionAt(offset + (splices[nextSplice - 1]?.removed ?? 0));
    }
    const directives = /^[ \t\f\v]*#[ \t\f\v]*(if|ifdef|ifndef|elif|elifdef|elifndef|else|endif)\b/gm;
    const groups = [];
    const jumps = new Map();
    for (const match of source.matchAll(directives)) {
        const start = positionAt(match.index + match[0].indexOf("#"), true);
        const end = positionAt(match.index + match[0].length, false);
        const directive = { start, end };
        switch (match[1]) {
            case "if":
            case "ifdef":
            case "ifndef":
                groups.push([directive]);
                break;
            case "endif": {
                const group = groups.pop();
                if (!group) break;
                group.push(directive);
                for (let i = 0; i < group.length; i++) {
                    jumps.set(group[i].start.line, {
                        end: group[i].end,
                        target: group[(i + 1) % group.length].start
                    });
                }
                break;
            }
            default:
                groups[groups.length - 1]?.push(directive);
        }
    }
    conditionalJumps.set(doc, { version: doc.version, jumps });
    return jumps;
}

function conditionalJump(doc, position) {
    if (doc.languageId !== "c" && doc.languageId !== "cpp") return;
    if (!doc.lineAt(position.line).text.includes("#")) return;
    const jump = indexConditionalJumps(doc).get(position.line);
    // On/before the keyword, match the directive; past it, e.g. at '(',
    // preserve VSCodeVim's ordinary bracket motion.
    if (jump && position.isBefore(jump.end)) return jump.target;
}

async function extendVimPercent(context) {
    const vim = vscode.extensions.getExtension("vscodevim.vim");
    if (!vim?.packageJSON.main) return;
    await vim.activate();

    // VSCodeVim has no public API for extending a motion. Use its loaded desktop
    // module, not a second instance. If the internal hook is gone, leave % alone.
    const entry = require.resolve(path.resolve(vim.extensionPath, vim.packageJSON.main));
    const getHandler = require.cache[entry]?.exports.getAndUpdateModeHandler;
    if (typeof getHandler !== "function") return;

    let editorListener;
    let patched = false;
    async function attach() {
        if (!vscode.window.activeTextEditor || patched) return;
        const handler = await getHandler();
        if (!handler || patched) return;
        const prototype = Object.getPrototypeOf(handler);
        const executeMovement = prototype.executeMovement;
        if (typeof executeMovement !== "function") return;

        // This runs after Vim has resolved mappings, modes, and counts. Keep
        // its cursor handling, jump history and multi-cursor behavior intact.
        prototype.executeMovement = async function (movement) {
            const state = this.vimState;
            const recorded = state?.recordedState;
            if (state?.currentMode !== 0 || recorded?.count !== 0 || recorded.operator ||
                    movement.keys?.length !== 1 || movement.keys[0] !== "%" ||
                    typeof movement.execAction !== "function") {
                return executeMovement.call(this, movement);
            }
            const original = movement.execAction;
            const ownAction = Object.prototype.hasOwnProperty.call(movement, "execAction");
            movement.execAction = function (position, vimState, ...args) {
                return conditionalJump(vimState.document, position) ??
                    original.call(this, position, vimState, ...args);
            };
            try {
                return await executeMovement.call(this, movement);
            } finally {
                if (ownAction) movement.execAction = original;
                else delete movement.execAction;
            }
        };
        patched = true;
        editorListener.dispose();
        context.subscriptions.push({
            dispose() {
                prototype.executeMovement = executeMovement;
            }
        });
    }

    const attachSafely = () => attach().catch(error => console.warn("plzrun: Vim % unchanged", error));
    editorListener = vscode.window.onDidChangeActiveTextEditor(attachSafely);
    context.subscriptions.push(editorListener);
    await attachSafely();
}

function activate(context) {
    context.subscriptions.push(
        vscode.commands.registerCommand("plzrun.fixIndent", fixIndent),
        vscode.commands.registerCommand("plzrun.reindentSelection", reindentSelection)
    );
    return extendVimPercent(context).catch(error => console.warn("plzrun: Vim % unchanged", error));
}
function deactivate() {}

module.exports = { activate, deactivate };
