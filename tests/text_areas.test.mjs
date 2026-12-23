import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

function setup(navigator = {}) {
    class Element {
        constructor(tag) { this.tagName = tag.toUpperCase(); this.style = {}; this.children = []; this.attributes = {}; this.offsetHeight = 240; }
        appendChild(child) { child.remove(); this.children.push(child); child.parentElement = this; return child; }
        append(...children) { children.forEach((child) => this.appendChild(child)); }
        remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this); this.parentElement = null; }
        setAttribute(name, value) { this.attributes[name] = String(value); }
        getBoundingClientRect() { return { height: this.offsetHeight / 2 }; }
        setPointerCapture() {}
        releasePointerCapture() {}
        dispatchEvent() {}
        focus() { this.focused = true; }
        querySelector(tag) { return this.children.find((child) => child.tagName === tag.toUpperCase()) ?? null; }
    }
    const document = { createElement: (tag) => new Element(tag), head: { append() {} },
        addEventListener(name, listener) { this[name] = listener; } };
    let extension;
    const synced = [];
    let scheduled;
    const source = readFileSync(new URL("../web/goat_text_generator.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/gm, "");
    const LiteGraph = { vueNodesMode: false, INPUT: 1, NODE_SLOT_HEIGHT: 20, NODE_WIDGET_HEIGHT: 20 };
    const context = { document, navigator, Event, setTimeout, clearTimeout, LiteGraph,
        app: { registerExtension(value) { extension = value; } },
        ComfyWidgets: { STRING(node, name) { const widget = node.textWidget(name); node.widgets.push(widget); return { widget }; } },
        setupGuideMenu() {}, removeGuideMenu() {}, mountTagSuggestions(node, widget) { synced.push(widget.name); }, removeTagSuggestions() {},
        getComputedStyle: () => ({ position: "static" }), requestAnimationFrame(callback) { scheduled = callback; return 1; }, cancelAnimationFrame() {},
    };
    vm.runInNewContext(source, context);
    class Node {
        constructor() {
            this.widgets = [this.textWidget("prompt_idea"), this.textWidget("system_prompt"), { name: "prompt_guide", value: "None" }];
            this.widgets.push({ name: "aspect_reference", type: "combo", options: { values: ["None", "1:1"] }, value: "None" });
            this.inputs = []; this.size = [560, 900]; this.properties = {}; this.notified = [];
        }
        textWidget(name) {
            const element = document.createElement("textarea");
            const options = { getValue: () => element.value, setValue: (value) => { element.value = value; } };
            return { name, element, options, type: "customtext", get value() { return this.options.getValue(); }, set value(value) { this.options.setValue(value); } };
        }
        computeSize() { return [560, this.widgets.reduce((sum, widget) => sum + (widget.computeSize?.(560)[1] ?? 24) + 4, 100)]; }
        setSize(size) { this.size = size; }
        setDirtyCanvas() {}
        getInputLink(index) { return this.inputs[index]?.link; }
        isInputConnected(index) { return this.getInputLink(index) != null; }
        addInput(name, type, options) { this.inputs.push({ name, type, ...options }); this.onInputAdded(); }
        removeInput(index) { this.inputs.splice(index, 1); }
        onConnectionsChange(type, index, connected, link, input) {
            if (!input) return;
            this.notified.push(input.name);
            if (input.name.includes(".")) this.size[1] += 20;
        }
        configure(info) {
            this.size = [...info.size];
            for (const [index, input] of this.inputs.entries()) {
                this.onConnectionsChange(LiteGraph.INPUT, index, true, input.link, input);
            }
            this.onConfigure(info);
        }
    }
    extension.setup();
    extension.beforeRegisterNodeDef(Node, { name: "GOATUniversalTextGenerator" });
    const node = new Node(); node.onNodeCreated();
    return { node, synced, LiteGraph, document, app: context.app, orderInputs: context.orderGeneratorInputs, flushFrame: () => scheduled(), widget: (name) => node.widgets.find((widget) => widget.name === name) };
}

const pointer = (clientY, extra = {}) => ({ clientY, pointerId: 1, button: 0, preventDefault() {}, stopPropagation() {}, ...extra });

test("text panels mount before drawing and reserve their own headers and resize handles", () => {
    const { node, widget } = setup();
    for (const [name, height] of [["prompt_idea", 240], ["system_prompt", 160], ["generated_text", 320]]) {
        const area = widget(name);
        assert.equal(area.type, "goat_text_area");
        assert.equal(area.element.tagName, "DIV");
        assert.equal(area.element.children.length, 3);
        assert.equal(area.element.children[1].tagName, "TEXTAREA");
        assert.equal(area.element.children[1].style.resize, "none");
        assert.equal(area.element.children[1].attributes["data-capture-wheel"], "true");
        assert.equal(area.computeSize(560)[1], height);
        assert.equal(area.options.getMinHeight(), height);
        assert.equal(area.options.getMaxHeight(), height);
    }
    assert.equal(widget("generated_text").element.children[1].readOnly, true);
    assert.equal(node.widgets[2].name, "prompt_guide");
});

test("linked prompt sockets keep a clickable row above the next editor and restore their height", () => {
    const { node, widget, LiteGraph } = setup();
    const labels = [];
    const ctx = { save() {}, restore() {}, fillText(text, x, y) { labels.push([text, y]); } };
    for (const name of ["prompt_idea", "system_prompt"]) {
        const area = widget(name);
        const height = area.computeSize(560)[1];
        // LiteGraph reports linked controls as hidden while retaining their input row.
        area.connectionSuppressed = area.hidden = true;
        area.y = 160;
        assert.equal(area.computeSize(560)[1], LiteGraph.NODE_WIDGET_HEIGHT);
        node.onDrawForeground(ctx);
        area.connectionSuppressed = area.hidden = false;
        assert.equal(area.computeSize(560)[1], height);
    }
    assert.deepEqual(labels, [["Prompt Idea", 170], ["System Prompt", 170]]);
    assert.equal(widget("negative_prompt").computeSize(560)[1], -4);
});

test("dragging one text area at 50% zoom leaves the other heights and node position alone", () => {
    const { node, widget } = setup();
    const area = widget("prompt_idea");
    const handle = area.element.children[2];
    const initialHeight = node.size[1];
    handle.onpointerdown(pointer(100));
    handle.onpointermove(pointer(140));
    handle.onpointerup(pointer(140));
    assert.equal(area.computeSize(560)[1], 320);
    assert.equal(widget("system_prompt").computeSize(560)[1], 160);
    assert.equal(widget("generated_text").computeSize(560)[1], 320);
    assert.equal(node.size[1], initialHeight + 80);
    assert.equal(node.properties.goat_text_heights.prompt_idea, 320);
});

test("saved heights restore and resize handles support keyboard adjustment", () => {
    const { node, widget } = setup();
    node.properties.goat_text_heights = { prompt_idea: 300, system_prompt: 120, generated_text: 400 };
    node.onConfigure();
    assert.equal(widget("system_prompt").computeSize(560)[1], 120);
    const handle = widget("system_prompt").element.children[2];
    handle.onkeydown(pointer(0, { key: "ArrowDown" }));
    assert.equal(widget("system_prompt").computeSize(560)[1], 140);
    assert.equal(node.properties.goat_text_heights.system_prompt, 140);
    node.onExecuted({ text: ["Generated output"] });
    assert.equal(widget("generated_text").value, "Generated output");
    assert.equal(widget("generated_text").computeSize(560)[1], 400);
});

test("configured workflows migrate superseded image guides", () => {
    const { node, widget } = setup();
    for (const [previous, current] of [
        ["MiniMax H3 - Image Edit", "MiniMax H3 - Image"],
        ["MiniMax H3 - Text 2 Image", "MiniMax H3 - Image"],
        ["Ideogram 4.6 - T2I", "Ideogram 4.6"],
        ["Ideogram 4.6 - Image Edit", "Ideogram 4.6"],
        ["GPT Image 2.5", "GPT Image 2.6"],
    ]) {
        widget("prompt_guide").value = previous;
        node.configure({ size: node.size });
        assert.equal(widget("prompt_guide").value, current);
    }
    widget("prompt_guide").value = "MiniMax H3 - Ref2V";
    node.configure({ size: node.size });
    assert.equal(widget("prompt_guide").value, "MiniMax H3 - Ref2V");
});

test("wrapped textarea values and clear controls stay bound to the original input", () => {
    const { widget } = setup();
    const area = widget("prompt_idea");
    const textarea = area.element.children[1];
    textarea.value = "A cute dog";
    assert.equal(area.value, "A cute dog");
    area.element.children[0].children[1].onclick(pointer(0));
    assert.equal(textarea.value, "");
    assert.equal(area.value, "");
    area.value = "Another idea";
    assert.equal(textarea.value, "Another idea");
});

test("connections, configure and re-add refresh reference tags without canvas drawing", () => {
    const { node, synced } = setup();
    for (const refresh of [() => node.onConnectionsChange(), () => node.onConfigure(), () => node.onAdded()]) {
        synced.length = 0;
        refresh();
        assert.deepEqual(synced, ["prompt_idea", "system_prompt"]);
    }
});

test("hidden output ordering never leaves a Boolean socket above image1 on creation or reload", () => {
    const { node, flushFrame } = setup();
    const order = { name: "negative_before_info", hidden: true, value: true };
    node.widgets.push(order);
    const layout = { name: "use_layout_aspect_ratio", type: "BOOLEAN", widget: { name: "use_layout_aspect_ratio" } };
    const image = { name: "images.image1", type: "IMAGE", link: 7 };
    node.inputs = [layout, image];
    for (const restore of [false, true]) {
        node.inputs.push({ name: order.name, type: "BOOLEAN", widget: { name: order.name }, pos: [10, 10] });
        if (restore) node.configure({ size: node.size });
        else node.onAdded();
        flushFrame();
        assert.deepEqual(node.inputs.map(input => input.name), [layout.name, image.name, "masks.mask1", "images.image2", "masks.mask2"]);
        assert.equal(node.getInputLink(1), 7);
        assert.equal(node.widgets.find(widget => widget.name === order.name).value, true);
    }
});

test("loading a workflow drops unused legacy context sockets and keeps its references", () => {
    const { node, flushFrame } = setup();
    const image = { name: "images.image1", link: 1 };
    const spare = { name: "images.image2" };
    const settings = { name: "settings", link: 2 };
    node.inputs = [
        { name: "context_session", widget: { name: "context_session" } },
        { name: "context_reset", widget: { name: "context_reset" } },
        image, spare, settings,
    ];
    node.configure({ size: [600, 950] });
    flushFrame();
    const [, mask, , spareMask] = node.inputs;
    assert.deepEqual(node.inputs, [image, mask, spare, spareMask, settings]);
    assert.equal(mask.name, "masks.mask1");
    assert.equal(mask.type, "MASK");
    assert.equal(spareMask.name, "masks.mask2");
    assert.ok(mask.pos[0] > image.pos[0]);
    assert.ok(mask.pos[1] - image.pos[1] < spare.pos[1] - mask.pos[1]);
});

test("disconnecting one image keeps later pairs and saved masks on the same index", () => {
    const { node, flushFrame, LiteGraph } = setup();
    node.inputs = [{ name: "images.image1" }, { name: "images.image2", link: 2 }, { name: "masks.mask2", link: 3 }];
    node.onConnectionsChange(LiteGraph.INPUT, 0, false, null, node.inputs[0]);
    flushFrame();
    assert.deepEqual(node.notified, []);
    assert.deepEqual(node.inputs.map((input) => input.name), [
        "images.image1", "masks.mask1", "images.image2", "masks.mask2", "images.image3", "masks.mask3",
    ]);
    assert.equal(node.inputs[3].link, 3);
    node.inputs = JSON.parse(JSON.stringify(node.inputs));
    node.configure({ size: [600, 950] });
    flushFrame();
    assert.equal(node.inputs.length, 6);
    assert.equal(node.inputs[3].link, 3);
    for (const index of [2, 3]) {
        node.inputs[index].link = null;
        node.onConnectionsChange(LiteGraph.INPUT, index, false, null, node.inputs[index]);
        flushFrame();
    }
    assert.deepEqual(node.inputs.map((input) => input.name), ["images.image1", "masks.mask1"]);
});

test("aspect choices follow only connected images and reset stale selections", () => {
    const { node, widget, flushFrame } = setup();
    const aspect = widget("aspect_reference");
    aspect.value = "Image2";
    node.inputs = [{ name: "images.image2", link: 3 }, { name: "masks.mask1", link: 4 }, { name: "images.image1" }];
    node.configure({ size: node.size });
    flushFrame();
    assert.equal(aspect.value, "@image2");
    assert.deepEqual([...aspect.options.values.filter(value => value.startsWith("@"))], ["@image2"]);
    for (const ratio of ["None", "1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "9:21", "21:9"]) {
        assert.ok(aspect.options.values.includes(ratio));
    }
    const index = node.inputs.findIndex(input => input.name === "images.image2");
    node.inputs[index].link = null;
    node.onConnectionsChange(1, index, false, null, node.inputs[index]);
    flushFrame();
    assert.equal(aspect.value, "None");
    assert.ok(!aspect.options.values.includes("@image2"));
    aspect.value = "9:16";
    node.onConfigure();
    flushFrame();
    assert.equal(aspect.value, "9:16");
});

test("aspect choices survive delayed graph restoration and preset refresh in both renderers", () => {
    for (const mode of [false, true]) {
        const { node, widget, app, LiteGraph, flushFrame } = setup();
        LiteGraph.vueNodesMode = mode;
        const aspect = widget("aspect_reference");
        const presets = [...aspect.options.values];
        const images = () => [...aspect.options.values].filter(value => value.startsWith("@"));
        const first = { name: "images.image1", link: null };
        const later = { name: "images.image3", link: null };
        node.inputs = [first, { name: "masks.mask1", link: 9 }, later];
        app.configuringGraph = true;
        aspect.value = "@image3";
        aspect.options = { ...aspect.options };
        node.configure({ size: node.size });
        flushFrame();
        later.link = 12;
        app.configuringGraph = false;
        flushFrame();
        assert.deepEqual(images(), ["@image3"]);
        assert.equal(aspect.serializeValue(), "@image3");
        aspect.options.values = presets;
        assert.deepEqual(images(), ["@image3"]);
        first.link = 7;
        assert.deepEqual(images(), ["@image1", "@image3"]);
        assert.deepEqual([...setup().widget("aspect_reference").options.values], presets);
        later.link = null;
        node.onConnectionsChange(LiteGraph.INPUT, node.inputs.indexOf(later), false, null, later);
        flushFrame();
        assert.equal(aspect.serializeValue(), "");
        assert.deepEqual(images(), ["@image1"]);
    }
});

test("empty preset refreshes preserve the selected ratio and connected images", () => {
    const { node, widget, flushFrame } = setup();
    const aspect = widget("aspect_reference");
    node.inputs = [{ name: "images.image1", link: 7 }];
    aspect.value = "16:9";
    for (const presets of [[], ["None"], ["None", "@image2"]]) {
        aspect.options.values = presets;
        node.onConnectionsChange();
        flushFrame();
        assert.equal(aspect.serializeValue(), "16:9");
        assert.ok(aspect.options.values.includes("@image1"));
        assert.ok(!aspect.options.values.includes("@image2"));
    }
});

test("aspect choices use numeric socket order for plain and grouped image names", () => {
    const { node, widget } = setup();
    node.inputs = [
        { name: "images.image10", link: 10 }, { name: "image2", link: 2 },
        { name: "images.image3", link: null }, { name: "videos.video1", link: 6 },
    ];
    const aspect = widget("aspect_reference");
    assert.deepEqual([...aspect.options.values].slice(0, 4), ["None", "@image2", "@image10", "1:1"]);
});

test("all four areas retain the wheel in both renderers without swallowing zoom shortcuts", () => {
    const { document, widget, LiteGraph } = setup();
    for (const mode of [true, false]) {
        LiteGraph.vueNodesMode = mode;
        for (const name of ["prompt_idea", "system_prompt", "generated_text", "negative_prompt"]) {
            const area = widget(name).element.children[1];
            const target = { dataset: { goatTextarea: area.attributes["data-goat-textarea"] }, scrollHeight: 400, clientHeight: 120 };
            let stopped = 0;
            const event = { target, deltaY: 50, stopPropagation: () => stopped++ };
            document.wheel(event);
            document.wheel({ ...event, ctrlKey: true });
            document.wheel({ ...event, metaKey: true });
            target.scrollHeight = 120;
            document.wheel(event);
            assert.equal(stopped, 1);
        }
    }
});

test("classic DOM panels use the node width after switching renderers", () => {
    const { widget, LiteGraph } = setup();
    for (const name of ["prompt_idea", "system_prompt", "generated_text", "negative_prompt"]) {
        const area = widget(name);
        area.width = 300;
        LiteGraph.vueNodesMode = true;
        area.options.onDraw?.(area);
        assert.equal(area.width, 300);
        LiteGraph.vueNodesMode = false;
        area.options.onDraw?.(area);
        assert.equal(area.width, undefined);
    }
});

test("loading connected references preserves saved size and defers Autogrow notifications", () => {
    const { node, LiteGraph, app } = setup();
    node.inputs = [
        { name: "images.image1", link: 1 }, { name: "images.image2", link: 2 },
        { name: "videos.video1", link: 3 }, { name: "audios.audio1", link: 4 },
        { name: "clip", link: 5 }, { name: "settings", link: 6 },
    ];
    const handler = node.onConnectionsChange;
    node.configure({ size: [600, 950] });
    app.configuringGraph = true;
    node.onConnectionsChange(LiteGraph.INPUT, 0, true, 1, node.inputs[0]);
    app.configuringGraph = false;
    assert.deepEqual([...node.size], [600, 950]);
    assert.deepEqual(node.notified, ["clip", "settings"]);
    assert.equal(node.onConnectionsChange, handler);
    node.onConnectionsChange(LiteGraph.INPUT, 0, true, 1, node.inputs[0]);
    assert.equal(node.notified.at(-1), "images.image1");
});

test("reference ordering keeps numeric groups and link assignments together", () => {
    const { node, orderInputs } = setup();
    node.id = 1;
    node.inputs = [
        { name: "prompt_idea", widget: { name: "prompt_idea" } },
        { name: "images.image1" }, { name: "videos.video1" }, { name: "audios.audio1" },
        { name: "images.image10" }, { name: "images.image2" },
        { name: "clip" }, { name: "settings" }, { name: "videos.video2" }, { name: "masks.mask2" },
    ];
    node.graph = { links: new Map(), floatingLinks: new Map() };
    const assigned = new Map();
    for (const [index, input] of node.inputs.entries()) {
        if (input.widget) continue;
        const link = { target_id: node.id, target_slot: index, origin_id: index + 10 };
        node.graph.links.set(index, link);
        assigned.set(input.name, link);
    }
    const floating = { target_id: node.id, target_slot: 4 };
    node.graph.floatingLinks.set(20, floating);
    orderInputs(node);
    assert.deepEqual(node.inputs.map((input) => input.name), [
        "prompt_idea", "images.image1", "images.image2", "masks.mask2", "images.image10",
        "videos.video1", "videos.video2", "audios.audio1", "clip", "settings",
    ]);
    for (const [name, link] of assigned) assert.equal(node.inputs[link.target_slot].name, name);
    assert.equal(node.inputs[floating.target_slot].name, "images.image10");
    orderInputs(node);
    for (const [name, link] of assigned) assert.equal(node.inputs[link.target_slot].name, name);
});

test("negative preview scrolls, copies, restores and clears independently of Output", async () => {
    let copied;
    const { node, widget } = setup({ clipboard: { writeText(text) { copied = text; } } });
    const area = widget("negative_prompt");
    assert.equal(node.widgets.indexOf(area), node.widgets.indexOf(widget("generated_text")) + 1);
    assert.equal(area.hidden, true);
    assert.equal(area.computeSize(560)[1], -4);
    assert.equal(area.serialize, false);
    const [header, textarea] = area.element.children;
    assert.equal(textarea.readOnly, true);
    assert.equal(textarea.style.overflowY, "auto");
    assert.equal(textarea.attributes["data-capture-wheel"], "true");
    const [title, clear, copy] = header.children;
    assert.equal(title.textContent, "Negative Prompt");
    node.onExecuted({ text: ["Portrait"], negative_prompt: ["blur", "watermark"] });
    area.value = "";
    node.onConfigure();
    assert.equal(textarea.value, "blur\n\nwatermark");
    await copy.onclick(pointer(0));
    assert.equal(copied, textarea.value);
    clear.onclick(pointer(0));
    assert.equal(area.value, "");
    assert.equal(node.properties.goat_negative_prompt, "");
    assert.equal(widget("generated_text").value, "Portrait");
    node.onExecuted({ text: ["Landscape"], negative_prompt: ["fog"] });
    node.onExecuted({ text: ["New output"] });
    assert.equal(area.value, "");
    assert.equal(node.properties.goat_negative_prompt, "");
});
