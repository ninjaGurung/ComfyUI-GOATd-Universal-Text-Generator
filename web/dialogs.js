let nextDialogId = 0;
let dialogStyles;

export function createDialog(title, description, variant = "") {
    if (!dialogStyles) {
        dialogStyles = document.createElement("style");
        dialogStyles.textContent = styles;
        document.head.append(dialogStyles);
    }
    const dialog = document.createElement("dialog");
    dialog.className = variant ? `goat-dialog goat-dialog--${variant}` : "goat-dialog";
    const form = document.createElement("form");
    const header = document.createElement("header");
    const heading = document.createElement("h2");
    heading.id = `goat-dialog-${++nextDialogId}`;
    heading.textContent = title;
    dialog.setAttribute("aria-labelledby", heading.id);
    header.append(heading);
    if (description) {
        const detail = document.createElement("p");
        detail.id = `${heading.id}-description`;
        detail.textContent = description;
        dialog.setAttribute("aria-describedby", detail.id);
        header.append(detail);
    }
    const body = document.createElement("div");
    body.className = "goat-dialog-body";
    form.append(header, body);
    dialog.append(form);
    return { dialog, form, body };
}

export function dialogActions(dialog, form, action) {
    const actions = document.createElement("div");
    actions.className = "goat-dialog-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.onclick = () => dialog.close();
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = action;
    actions.append(cancel, submit);
    form.append(actions);
    return { cancel, submit };
}

const styles = `
.goat-dialog {
    color-scheme: light;
    --panel: light-dark(#dce3ec, #283445);
    --header: light-dark(#cdd8e6, #303f54);
    --field: light-dark(#e7edf4, #202b3a);
    --text: light-dark(#172b40, #f2f6fd);
    --muted: light-dark(#485e72, #bac9db);
    --line: light-dark(#64788f, #687d96);
    --focus: light-dark(#1b65ae, #a4ceff);
    --action: light-dark(#20568e, #a7d0ff);
    --action-hover: light-dark(#184674, #c1deff);
    --action-text: light-dark(#fff, #122841);
    --highlight: light-dark(#c5d7eb, #394f6a);
    --error: light-dark(#a02738, #ffc0c7);
    position: fixed;
    inset: 0;
    margin: auto;
    box-sizing: border-box;
    width: min(28rem, calc(100% - 24px));
    max-width: none;
    max-height: calc(100% - 24px);
    padding: 0;
    overflow: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 20px 65px #0b172760;
    font: 400 14px/1.5 "Segoe UI", system-ui, sans-serif;
    text-align: left;
}
:is(.dark-theme, :root:has(.dark-theme)) .goat-dialog { color-scheme: dark; }
.goat-dialog::backdrop { background: rgb(14 25 42 / 58%); }
.goat-dialog--models { width: min(38rem, calc(100% - 24px)); }
.goat-dialog--upload { width: min(32rem, calc(100% - 24px)); }
.goat-dialog--danger {
    --action: #ad3547;
    --action-hover: #922638;
    --action-text: #fff;
}
.goat-dialog form { margin: 0; }
.goat-dialog header {
    padding: 20px 23px;
    border-inline-start: 4px solid var(--action);
    border-bottom: 1px solid var(--line);
    background: var(--header);
}
.goat-dialog h2 {
    margin: 0;
    color: var(--text);
    font: 650 23px/1.2 "Segoe UI", system-ui, sans-serif;
    letter-spacing: -.02em;
}
.goat-dialog header p {
    margin: 7px 0 0;
    color: var(--muted);
    overflow-wrap: anywhere;
}
.goat-dialog-body { display: grid; gap: 15px; padding: 20px 23px; }
.goat-dialog-body:empty { display: none; }
.goat-dialog label {
    display: grid;
    min-width: 0;
    gap: 6px;
    color: var(--text);
    font-weight: 600;
}
.goat-dialog [hidden] { display: none; }
.goat-dialog input, .goat-dialog select {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: 42px;
    margin: 0;
    padding: 8px 11px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--field);
    color: var(--text);
    font: inherit;
    font-weight: 400;
}
.goat-dialog input::placeholder { color: var(--muted); opacity: 1; }
.goat-dialog input[type="file"] { padding: 9px; border-style: dashed; }
.goat-dialog :is(button, input, select):focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
}
.goat-dialog button, .goat-dialog input::file-selector-button {
    box-sizing: border-box;
    min-height: 36px;
    margin: 0;
    padding: 6px 12px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--field);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
}
.goat-dialog input::file-selector-button { margin-inline-end: 10px; min-height: 30px; }
.goat-dialog button:hover, .goat-dialog input[type="file"]:hover::file-selector-button { background: var(--highlight); }
.goat-dialog button:disabled { opacity: .65; cursor: default; }
.goat-dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    padding: 13px 23px;
    border-top: 1px solid var(--line);
    background: var(--header);
}
.goat-dialog-actions button[type="submit"] {
    border-color: var(--action);
    background: var(--action);
    color: var(--action-text);
}
.goat-dialog-actions button[type="submit"]:hover:not(:disabled) {
    border-color: var(--action-hover);
    background: var(--action-hover);
}
.goat-dialog .goat-dialog-hint, .goat-dialog .goat-dialog-status {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    overflow-wrap: anywhere;
}
.goat-dialog .goat-dialog-hint { margin-top: -7px; }
.goat-dialog .goat-dialog-status--error { color: var(--error); }
.goat-dialog .goat-dialog-status:empty { position: absolute; }
.goat-dialog--danger .goat-dialog-body:has(.goat-dialog-status:empty) { padding: 0; }
.goat-model-list { display: grid; gap: 6px; }
.goat-model-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
}
.goat-model-toolbar .goat-dialog-status { flex: 1 1 11rem; }
.goat-model-results {
    overflow: auto;
    max-height: min(17rem, 35vh);
    overscroll-behavior: contain;
    scrollbar-color: var(--line) var(--field);
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--field);
}
.goat-model-results [role="option"] {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 36px;
    box-sizing: border-box;
    padding: 7px 11px;
    border-inline-start: 3px solid transparent;
    font: 13px/1.45 "Cascadia Code", Consolas, monospace;
    overflow-wrap: anywhere;
    cursor: pointer;
}
.goat-model-results [role="option"] + [role="option"] { border-top: 1px solid var(--panel); }
.goat-model-results [role="option"]:hover, .goat-model-results [aria-selected="true"] { background: var(--highlight); }
.goat-model-results [aria-selected="true"] { border-inline-start-color: var(--focus); }
.goat-model-results [aria-current="true"]::after {
    content: "Current";
    flex-shrink: 0;
    padding: 1px 7px;
    border-radius: 10px;
    background: var(--highlight);
    color: var(--text);
    font: 600 12px/1.6 "Segoe UI", system-ui, sans-serif;
}
.goat-model-empty { margin: 0; padding: 13px; color: var(--muted); overflow-wrap: anywhere; }
@media (max-width: 440px) {
    .goat-dialog header, .goat-dialog-body, .goat-dialog-actions { padding-inline: 16px; }
}
`;
