// Author: ninjaGurung
// GitHub: https://github.com/ninjaGurung

import { app } from "../../../scripts/app.js";
import { ComfyWidgets } from "../../../scripts/widgets.js";
import { mountTagSuggestions, removeTagSuggestions } from "./tag_suggestions.js";
import { setupGuideMenu, removeGuideMenu } from "./prompt_guides.js";
import "./settings.js";
import "./context.js";

const generatorTypes = new Set(["GOATUniversalTextGenerator", "UniversalLLM"]);
const socketlessInputs = new Set(["context_session", "context_reset", "negative_before_info"]);
const inputOrderPending = Symbol("goatInputOrderPending");
const configuringInputs = Symbol("goatConfiguringInputs");
const textAreaControl = Symbol("goatTextArea");
const copyResetTimer = Symbol("goatCopyResetTimer");
const areaTitles = { prompt_idea: "Prompt Idea", system_prompt: "System Prompt", generated_text: "Output", negative_prompt: "Negative Prompt" };
const aspectRatios = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "5:7", "7:5", "9:16", "16:9", "9:21", "21:9", "1:2", "2:1", "1:3", "3:1"];

function setupAspectReference(node, widget) {
    // ComfyUI refreshes combo presets independently of the node's connections.
    let ratios = aspectRatios;
    widget.options = {
        ...widget.options,
        get values() {
            const images = [];
            for (const [index, input] of node.inputs.entries()) {
                const match = /^(?:images\.)?image(\d+)$/.exec(input.name);
                if (match && node.isInputConnected(index)) images.push(Number(match[1]));
            }
            images.sort((a, b) => a - b);
            return ["None", ...images.map(number => "@image" + number), ...ratios];
        },
        set values(presets) {
            if (!Array.isArray(presets)) return;
            const refreshed = presets.filter(value => /^\d+:\d+$/.test(value));
            if (refreshed.length) ratios = refreshed;
        },
    };
    widget.serializeValue = () => widget.value === "None" ? "" : widget.value;
}

function syncAspectReference(node) {
    const widget = node.widgets?.find((item) => item.name === "aspect_reference");
    if (!widget) return;
    // A restored widget may have a plain copy of its original options.
    if (!Object.getOwnPropertyDescriptor(widget.options, "values")?.get) setupAspectReference(node, widget);
    const saved = String(widget.value ?? "").trim();
    const value = /^@?image\d+$/i.test(saved) ? "@" + saved.toLowerCase().replace(/^@/, "") : saved;
    widget.value = widget.options.values.includes(value) ? value : "None";
}

function hasInputLink(node, index) {
    return node.getInputLink(index) || [...(node.graph?.floatingLinks?.values() ?? [])]
        .some((link) => link.target_id === node.id && link.target_slot === index);
}

function syncImagePairs(node) {
    // Keep indices stable when disconnecting an earlier image or mask.
    let last = 0;
    const pairs = new Map();
    for (const [index, input] of node.inputs.entries()) {
        const match = /^(?:images\.image|masks\.mask)(\d+)$/.exec(input.name);
        if (!match) continue;
        const number = Number(match[1]);
        pairs.set(input.name, number);
        if (hasInputLink(node, index)) last = Math.max(last, number);
    }
    if (!pairs.size) return;
    const count = Math.min(10, last + 1);
    const shape = node.inputs.find((input) => pairs.has(input.name)).shape;
    for (let i = node.inputs.length - 1; i >= 0; i--) {
        if (pairs.get(node.inputs[i].name) > count && !hasInputLink(node, i)) node.removeInput(i);
    }
    for (let i = 1; i <= count; i++) {
        for (const kind of ["image", "mask"]) {
            const label = `${kind}${i}`;
            const name = `${kind}s.${label}`;
            if (!pairs.has(name)) node.addInput(name, kind.toUpperCase(), { localized_name: label, shape });
        }
    }
}

function trimUnusedMediaInputs(node) {
    for (const group of ["videos", "audios"]) {
        const inputs = node.inputs.filter((input) => input.name.startsWith(`${group}.`));
        const lastConnected = inputs.findLastIndex((input) => hasInputLink(node, node.inputs.indexOf(input)));
        for (const input of inputs.slice(lastConnected + 2).reverse()) {
            node.removeInput(node.inputs.indexOf(input));
        }
    }
}

function orderGeneratorInputs(node) {
    const inputs = node.inputs ?? [];
    const ordered = [
        ...inputs.filter((input) => input.widget),
        ...[/^(images|masks)\./, /^videos\./, /^audios\./].flatMap((group) => inputs
            .filter((input) => !input.widget && group.test(input.name))
            .sort((a, b) => Number(a.name.match(/\d+$/)[0]) - Number(b.name.match(/\d+$/)[0]) || a.name.localeCompare(b.name))),
        ...inputs.filter((input) => !input.widget && !/^(images|masks|videos|audios)\./.test(input.name) && input.name !== "clip" && input.name !== "settings"),
        ...inputs.filter((input) => !input.widget && input.name === "clip"),
        ...inputs.filter((input) => !input.widget && input.name === "settings"),
    ];
    // LiteGraph excludes explicitly positioned inputs from its vertical stack.
    const height = LiteGraph.NODE_SLOT_HEIGHT;
    let y = 0.7 * height + (node.constructor.slot_start_y || 0);
    for (const input of ordered) {
        if (input.widget || Object.hasOwn(node.comfyDynamic?.autogrow ?? {}, input.name)) continue;
        input.pos = input.name.startsWith("masks.") ? [height / 2 + 10, y - 4] : [height / 2, y];
        y += height;
    }
    if (inputs.every((input, index) => input === ordered[index])) return;
    const indices = new Map(inputs.map((input, index) => [index, ordered.indexOf(input)]));
    const links = [...(node.graph?.links.values() ?? [])]
        .filter((link) => link.target_id === node.id && indices.has(link.target_slot))
        .map((link) => ({ link, slot: indices.get(link.target_slot) }))
        .filter(({ link, slot }) => link.target_slot !== slot);

    // Vacate occupied targets before moving links to their reordered slots.
    links.forEach(({ link }, index) => { link.target_slot = inputs.length + index; });
    inputs.splice(0, inputs.length, ...ordered);
    links.forEach(({ link, slot }) => { link.target_slot = slot; });
    for (const link of node.graph?.floatingLinks?.values() ?? []) {
        if (link.target_id === node.id && indices.has(link.target_slot)) {
            link.target_slot = indices.get(link.target_slot);
        }
    }
    node.setDirtyCanvas(true, true);
}

function scheduleInputOrder(node) {
    if (node[inputOrderPending] != null) return;
    node[inputOrderPending] = requestAnimationFrame(() => {
        // Saved slots can precede their links by several frames during workflow loading.
        if (app.configuringGraph) {
            node[inputOrderPending] = null;
            scheduleInputOrder(node);
            return;
        }
        try {
            // Classic can create sockets for hidden widgets at the top of the node.
            for (let index = node.inputs.length - 1; index >= 0; index--) {
                const { name } = node.inputs[index];
                if (socketlessInputs.has(name) && !hasInputLink(node, index)) {
                    node.removeInput(index);
                }
            }
            syncImagePairs(node);
            trimUnusedMediaInputs(node);
            // Grow a missing spare slot after the saved references have been restored.
            for (const [group, limit] of [["videos", 4], ["audios", 6]]) {
                const input = node.inputs.filter((input) => input.name.startsWith(`${group}.`)).at(-1);
                if (!input || Number(input.name.match(/\d+$/)[0]) >= limit) continue;
                const index = node.inputs.indexOf(input);
                const link = node.getInputLink(index);
                if (link) node.onConnectionsChange(LiteGraph.INPUT, index, true, link, input);
            }
            orderGeneratorInputs(node);
            syncAspectReference(node);
        } finally {
            node[inputOrderPending] = null;
        }
    });
}

function syncTextAreas(node) {
    for (const widget of node.widgets ?? []) {
        if (["prompt_idea", "system_prompt"].includes(widget.name)) mountTagSuggestions(node, widget);
    }
}

function setupTextArea(node, widget, defaultHeight) {
    if (widget[textAreaControl]) return;
    const textarea = widget.element;
    const panel = document.createElement("div");
    Object.assign(panel.style, {
        position: "relative", display: "flex", flexDirection: "column", width: "100%",
        boxSizing: "border-box", overflow: "hidden", flex: "none",
    });
    const header = document.createElement("div");
    Object.assign(header.style, {
        height: "28px", flex: "0 0 28px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "0 8px", boxSizing: "border-box",
    });
    const title = document.createElement("div");
    title.textContent = areaTitles[widget.name];
    title.setAttribute("role", "heading");
    title.setAttribute("aria-level", "3");
    Object.assign(title.style, {
        fontSize: "12px", fontWeight: "600", color: "var(--input-text, #ddd)",
    });
    header.appendChild(title);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "⧉";
    const label = `Copy ${widget.name.replaceAll("_", " ")}`;
    button.title = label;
    button.setAttribute("aria-label", label);
    Object.assign(button.style, {
        width: "24px", height: "24px", padding: "0", cursor: "pointer",
        borderRadius: "4px", border: "1px solid var(--border-color, #555)",
        background: "var(--comfy-input-bg, #222)", color: "var(--input-text, #ddd)",
        pointerEvents: "auto",
    });
    button.onpointerdown = (event) => event.stopPropagation();
    button.onclick = async (event) => {
        event.stopPropagation();
        try {
            await navigator.clipboard.writeText(String(widget.value ?? ""));
            if (!button.parentElement) return;
            clearTimeout(widget[copyResetTimer]);
            button.textContent = "✓";
            button.title = "Copied";
            widget[copyResetTimer] = setTimeout(() => {
                button.textContent = "⧉";
                button.title = label;
                widget[copyResetTimer] = null;
            }, 5000);
        } catch {
            button.textContent = "⧉";
            button.title = "Clipboard unavailable. Select and copy the text.";
        }
    };
    const clear = document.createElement("button");
    clear.type = "button";
    clear.textContent = "×";
    const clearLabel = `Clear ${areaTitles[widget.name]}`;
    clear.title = clearLabel;
    clear.setAttribute("aria-label", clearLabel);
    clear.style.cssText = button.style.cssText;
    Object.assign(clear.style, { marginLeft: "auto", marginRight: "4px" });
    clear.onpointerdown = (event) => event.stopPropagation();
    clear.onclick = (event) => {
        event.stopPropagation();
        widget.value = "";
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        if (textarea.readOnly) {
            node.properties ??= {};
            node.properties[`goat_${widget.name}`] = "";
        }
        clearTimeout(widget[copyResetTimer]);
        widget[copyResetTimer] = null;
        button.textContent = "⧉";
        button.title = `Copy ${widget.name.replaceAll("_", " ")}`;
        textarea.focus();
        node.setDirtyCanvas(true, true);
    };
    header.append(clear, button);
    const handle = document.createElement("div");
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "horizontal");
    handle.setAttribute("aria-label", `Resize ${areaTitles[widget.name]}`);
    handle.setAttribute("aria-valuemin", "80");
    handle.tabIndex = 0;
    handle.title = "Drag to resize vertically, or use Up/Down arrows";
    Object.assign(handle.style, {
        flex: "0 0 12px", cursor: "ns-resize", touchAction: "none",
        display: "flex", alignItems: "center", justifyContent: "center",
    });
    const grip = document.createElement("span");
    Object.assign(grip.style, { width: "28px", height: "3px", borderRadius: "2px", background: "var(--border-color, #666)", pointerEvents: "none" });
    handle.appendChild(grip);
    Object.assign(textarea.style, {
        flex: "1 1 0", width: "100%", height: "0", minHeight: "0", margin: "0",
        boxSizing: "border-box", resize: "none", overflowY: "auto", overscrollBehavior: "contain",
    });
    textarea.setAttribute("aria-label", areaTitles[widget.name]);
    textarea.setAttribute("data-capture-wheel", "true");
    textarea.setAttribute("data-goat-textarea", "true");
    panel.append(header, textarea, handle);
    // A custom DOM type keeps the same controls in classic and Nodes 2.0.
    widget.type = "goat_text_area";
    widget.element = panel;
    widget.options ??= {};
    widget.options.getValue = () => textarea.value;
    widget.options.setValue = (value) => { textarea.value = value; };
    widget.options.margin = 0;
    widget.options.selectOn = ["focusin", "click"];
    const onDraw = widget.options.onDraw;
    widget.options.onDraw = function (area) {
        onDraw?.call(this, area);
        if (!LiteGraph.vueNodesMode) area.width = undefined;
    };
    let height = defaultHeight;
    widget.options.getMinHeight = widget.options.getMaxHeight = () => height;
    widget.computeSize = (width) => {
        // A linked editor still needs a row for its socket, clear of the next DOM panel.
        if (widget.connectionSuppressed) return [width, LiteGraph.NODE_WIDGET_HEIGHT];
        return [width, widget.hidden ? -4 : height];
    };
    function setHeight(value, save = false) {
        if (!Number.isFinite(value)) return;
        const previous = height;
        height = Math.max(80, Math.round(value));
        Object.assign(panel.style, { height: `${height}px`, minHeight: `${height}px`, maxHeight: `${height}px` });
        handle.setAttribute("aria-valuenow", String(height));
        if (save) {
            node.properties ??= {};
            node.properties.goat_text_heights ??= {};
            node.properties.goat_text_heights[widget.name] = height;
            const minimum = node.computeSize();
            node.setSize([node.size[0], Math.max(minimum[1], node.size[1] + height - previous)]);
            node.setDirtyCanvas(true, true);
        }
    }
    let drag;
    handle.onpointerdown = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        drag = { y: event.clientY, height, scale: panel.getBoundingClientRect().height / panel.offsetHeight || 1, id: event.pointerId };
        handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = (event) => {
        event.stopPropagation();
        if (drag && event.pointerId === drag.id) setHeight(drag.height + (event.clientY - drag.y) / drag.scale, true);
    };
    handle.onpointerup = handle.onpointercancel = (event) => {
        event.stopPropagation();
        if (!drag || event.pointerId !== drag.id) return;
        drag = null;
        handle.releasePointerCapture(event.pointerId);
    };
    handle.onlostpointercapture = () => { drag = null; };
    handle.onkeydown = (event) => {
        if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        setHeight(height + (event.key === "ArrowDown" ? 20 : -20), true);
    };
    widget[textAreaControl] = { panel, setHeight };
    setHeight(node.properties?.goat_text_heights?.[widget.name] ?? defaultHeight);
    if (!textarea.readOnly) mountTagSuggestions(node, widget);
}

function restorePreview(node, name) {
    let widget = node.widgets.find((item) => item.name === name);
    if (!widget) {
        widget = ComfyWidgets.STRING(node, name, ["STRING", { multiline: true, default: "" }], app).widget;
        widget.options.serialize = false;
        widget.serialize = false;
        widget.element.readOnly = true;
        widget.element.placeholder = "Generated text appears here after execution.";
        setupTextArea(node, widget, name === "negative_prompt" ? 160 : 320);
        if (name === "negative_prompt") {
            widget.hidden = true;
            widget.element.style.display = "none";
        }
    }
    const saved = node.properties?.[`goat_${name}`];
    widget.value = typeof saved === "string" ? saved : "";
}

app.registerExtension({
    name: "ninjaGurung.GOATTextGenerator",
    setup() {
        const style = document.createElement("style");
        style.textContent = '[data-node-type="GOATUniversalTextGenerator"] .lg-slot--input[data-slot-type="MASK"] { position: relative; left: 10px; top: -4px; }';
        document.head.append(style);
        // Keep the canvas from handling wheel events over scrollable text areas.
        document.addEventListener("wheel", (event) => {
            const area = event.target;
            if (area.dataset?.goatTextarea && !event.ctrlKey && !event.metaKey
                && event.deltaY && area.scrollHeight > area.clientHeight) {
                event.stopPropagation();
            }
        }, { capture: true, passive: true });
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (!generatorTypes.has(nodeData.name)) return;
        const previews = { generated_text: "text" };
        if (nodeData.name === "GOATUniversalTextGenerator") previews.negative_prompt = "negative_prompt";

        if (nodeData.name === "GOATUniversalTextGenerator") {
            // Keep the backend STRING input so saved text values and string links still work.
            const optional = nodeData.input?.optional;
            if (optional?.aspect_reference) {
                optional.aspect_reference = ["COMBO", {
                    ...optional.aspect_reference[1], options: ["None", ...aspectRatios], default: "None",
                }];
            }
            const configure = nodeType.prototype.configure;
            nodeType.prototype.configure = function () {
                this[configuringInputs] = true;
                try {
                    return configure.apply(this, arguments);
                } finally {
                    this[configuringInputs] = false;
                }
            };
        }

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = onNodeCreated?.apply(this, arguments);
            if (nodeData.name === "GOATUniversalTextGenerator") {
                const aspect = this.inputs.find((input) => input.name === "aspect_reference");
                if (aspect) aspect.type = "STRING";
                const reference = this.widgets.find((widget) => widget.name === "aspect_reference");
                if (reference) setupAspectReference(this, reference);
                const connectionsChanged = this.onConnectionsChange;
                // Saved media slots also receive notifications during graph link realignment.
                this.onConnectionsChange = function (type, slot, connected) {
                    const name = this.inputs[slot]?.name;
                    if ((this[configuringInputs] || app.configuringGraph) && type === LiteGraph.INPUT
                        && /^(images|masks|videos|audios)\./.test(name)) return;
                    // Native Autogrow compacts each group independently on disconnect.
                    if (type === LiteGraph.INPUT && (/^masks\./.test(name) || (!connected && /^images\./.test(name)))) {
                        syncTextAreas(this);
                        scheduleInputOrder(this);
                        return;
                    }
                    return connectionsChanged?.apply(this, arguments);
                };
            }
            for (const widget of this.widgets ?? []) {
                if (widget.name === "prompt_idea") setupTextArea(this, widget, 240);
                if (widget.name === "system_prompt") setupTextArea(this, widget, 160);
            }
            for (const name of Object.keys(previews)) restorePreview(this, name);
            setupGuideMenu(this.widgets?.find((widget) => widget.name === "prompt_guide"), this);
            if (nodeData.name === "GOATUniversalTextGenerator") orderGeneratorInputs(this);
            const minimum = this.computeSize();
            this.setSize([Math.max(this.size[0], minimum[0], 560),
                Math.max(this.size[1], minimum[1])]);
            return result;
        };

        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function (ctx) {
            const result = onDrawForeground?.apply(this, arguments);
            syncTextAreas(this);
            // Classic skips the native row label for custom DOM widgets.
            if (!LiteGraph.vueNodesMode && !this.flags?.collapsed) {
                for (const widget of this.widgets) {
                    if (!widget[textAreaControl] || !widget.connectionSuppressed) continue;
                    ctx.save();
                    ctx.fillStyle = LiteGraph.WIDGET_TEXT_COLOR || "#ddd";
                    ctx.font = "12px sans-serif";
                    ctx.textAlign = "left";
                    ctx.textBaseline = "middle";
                    ctx.fillText(areaTitles[widget.name], LiteGraph.NODE_SLOT_HEIGHT, widget.y + LiteGraph.NODE_SLOT_HEIGHT / 2);
                    ctx.restore();
                }
            }
            return result;
        };

        const onAdded = nodeType.prototype.onAdded;
        nodeType.prototype.onAdded = function () {
            const result = onAdded?.apply(this, arguments);
            syncTextAreas(this);
            setupGuideMenu(this.widgets?.find((widget) => widget.name === "prompt_guide"), this);
            if (nodeData.name === "GOATUniversalTextGenerator") scheduleInputOrder(this);
            return result;
        };

        const onRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            if (this[inputOrderPending] != null) cancelAnimationFrame(this[inputOrderPending]);
            this[inputOrderPending] = null;
            for (const widget of this.widgets ?? []) {
                removeTagSuggestions(widget);
                removeGuideMenu(widget);
                clearTimeout(widget[copyResetTimer]);
                widget[copyResetTimer] = null;
                widget[textAreaControl]?.panel.remove();
            }
            return onRemoved?.apply(this, arguments);
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const result = onExecuted?.apply(this, arguments);
            if (message && Object.hasOwn(message, "text")) {
                this.properties ??= {};
                for (const [name, key] of Object.entries(previews)) {
                    const value = message[key];
                    this.properties[`goat_${name}`] = Array.isArray(value)
                        ? value.filter((item) => item != null).join("\n\n")
                        : String(value ?? "");
                    restorePreview(this, name);
                }
                this.setDirtyCanvas(true, true);
            }
            return result;
        };

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = onConfigure?.apply(this, arguments);
            for (const name of Object.keys(previews)) restorePreview(this, name);
            for (const widget of this.widgets ?? []) {
                const height = this.properties?.goat_text_heights?.[widget.name];
                if (height != null) widget[textAreaControl]?.setHeight(height);
            }
            syncTextAreas(this);
            if (nodeData.name === "GOATUniversalTextGenerator") {
                const guide = this.widgets?.find((widget) => widget.name === "prompt_guide");
                if (guide?.value === "MiniMax H3 - Image Edit" || guide?.value === "MiniMax H3 - Text 2 Image") {
                    guide.value = "MiniMax H3 - Image";
                } else if (guide?.value === "Ideogram 4.6 - T2I" || guide?.value === "Ideogram 4.6 - Image Edit") {
                    guide.value = "Ideogram 4.6";
                } else if (guide?.value === "GPT Image 2.5") {
                    guide.value = "GPT Image 2.6";
                }
                scheduleInputOrder(this);
            }
            return result;
        };

        const onConnectionsChange = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function () {
            const result = onConnectionsChange?.apply(this, arguments);
            syncTextAreas(this);
            if (nodeData.name === "GOATUniversalTextGenerator") scheduleInputOrder(this);
            return result;
        };

        if (nodeData.name === "GOATUniversalTextGenerator") {
            const onInputAdded = nodeType.prototype.onInputAdded;
            nodeType.prototype.onInputAdded = function () {
                const result = onInputAdded?.apply(this, arguments);
                scheduleInputOrder(this);
                return result;
            };
        }
    },
});
