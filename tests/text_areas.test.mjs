import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

function setup() {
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
    const document = { createElement: (tag) => new Element(tag) };
    let extension;
    const synced = [];
    let scheduled;
    const source = readFileSync(new URL("../web/goat_text_generator.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/gm, "");
    const LiteGraph = { vueNodesMode: false, INPUT: 1 };
    const context = { document, Event, setTimeout, clearTimeout, LiteGraph,
        app: { registerExtension(value) { extension = value; } },
        ComfyWidgets: { STRING(node, name) { const widget = node.textWidget(name); node.widgets.push(widget); return { widget }; } },
        setupGuideMenu() {}, removeGuideMenu() {}, mountTagSuggestions(node, widget) { synced.push(widget.name); }, removeTagSuggestions() {},
        getComputedStyle: () => ({ position: "static" }), requestAnimationFrame(callback) { scheduled = callback; return 1; }, cancelAnimationFrame() {},
    };
    vm.runInNewContext(source, context);
    class Node {
        constructor() {
            this.widgets = [this.textWidget("prompt_idea"), this.textWidget("system_prompt"), { name: "prompt_guide", value: "None" }];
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
    extension.beforeRegisterNodeDef(Node, { name: "GOATUniversalTextGenerator" });
    const node = new Node(); node.onNodeCreated();
    return { node, synced, LiteGraph, app: context.app, orderInputs: context.orderGeneratorInputs, flushFrame: () => scheduled(), widget: (name) => node.widgets.find((widget) => widget.name === name) };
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
    assert.deepEqual(node.inputs, [image, spare, settings]);
});

test("classic DOM panels use the node width after switching renderers", () => {
    const { widget, LiteGraph } = setup();
    for (const name of ["prompt_idea", "system_prompt", "generated_text"]) {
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
        { name: "clip" }, { name: "settings" }, { name: "videos.video2" },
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
        "prompt_idea", "images.image1", "images.image2", "images.image10",
        "videos.video1", "videos.video2", "audios.audio1", "clip", "settings",
    ]);
    for (const [name, link] of assigned) assert.equal(node.inputs[link.target_slot].name, name);
    assert.equal(node.inputs[floating.target_slot].name, "images.image10");
    orderInputs(node);
    for (const [name, link] of assigned) assert.equal(node.inputs[link.target_slot].name, name);
});
