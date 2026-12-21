import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";

function setup(crypto = webcrypto) {
    let extension;
    const source = readFileSync(new URL("../web/context.js", import.meta.url), "utf8").replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
    const context = { app: { registerExtension(value) { extension = value; } }, crypto, Event, queueMicrotask };
    vm.runInNewContext(source, context);
    const settings = { widgets: [{ name: "context_window", value: 0 }] };
    class Node {
        constructor() {
            this.widgets = Object.entries({ prompt_idea: "Idea", system_prompt: "Keep", prompt_guide: "Guide", context_session: "", context_reset: 0 })
                .map(([name, value]) => ({ name, value }));
            this.inputs = [{ name: "settings" }];
            this.outputs = [{ name: "Positive prompt" }, { name: "info" }, { name: "Negative prompt" }];
            this.size = [560, 800];
            this.properties = { goat_generated_text: "Output" };
            this.id = 5;
            this.graph = { _nodes: [this], links: new Map(), floatingLinks: new Map() };
            this.widgets.push({ name: "negative_before_info", value: false });
        }
        addWidget(type, name, value, callback, options) {
            return this.addCustomWidget({ type, name, value, callback, options });
        }
        addCustomWidget(widget) { this.widgets.push(widget); return widget; }
        addOutput(name, type) { this.outputs.push({ name, type }); }
        removeOutput(index) {
            this.outputs.splice(index, 1);
            for (const [id, link] of this.graph.links) {
                if (link.origin_id !== this.id) continue;
                if (link.origin_slot === index) this.graph.links.delete(id);
                else if (link.origin_slot > index) link.origin_slot--;
            }
        }
        getInputNode() { return settings; }
        computeSize() { return [560, this.widgets.reduce((height, widget) => height + (widget.computeSize?.()[1] ?? 24) + 4, 0)]; }
        setSize(size) { this.size = size; }
        setDirtyCanvas() {}
    }
    extension.beforeRegisterNodeDef(Node, { name: "GOATUniversalTextGenerator" });
    const node = new Node();
    node.onNodeCreated();
    node.widgets.push({ name: "generated_text", value: "Output", serialize: false });
    return { node, Node, settings, app: context.app, refresh: () => context.refreshContextControls(node), widget: (name) => node.widgets.find((widget) => widget.name === name) };
}

test("context controls only show with a positive limit and reserve footer after output", () => {
    const { node, settings, widget } = setup();
    node.onConfigure();
    assert.equal(widget("New context").hidden, true);
    assert.match(widget("New context").tooltip, /clear prior turns, Prompt Idea, Output and Negative Prompt\. Keep System Prompt and Prompt Guide/);
    assert.equal(widget("context_session").hidden, true);
    assert.ok(widget("context_session").value);
    settings.widgets[0].value = 1024;
    node.onConfigure();
    assert.equal(widget("New context").hidden, false);
    assert.equal(node.widgets.at(-1).name, "context_usage");
    assert.ok(node.widgets.indexOf(widget("New context")) < node.widgets.indexOf(widget("prompt_idea")));
    const strings = [];
    const ctx = new Proxy({ fillText(text) { strings.push(text); } }, { get: (target, key) => target[key] ?? (() => {}) });
    widget("context_usage").callback = () => widget("context_usage").draw(ctx, node, 560, 20, 24);
    node.onExecuted({ context_usage: [{ used: 320, limit: 1024 }] });
    assert.match(strings[0], /320.*1,024/);
    widget("New context").callback();
    assert.match(strings.at(-1), /Context ~0.*1,024/);
    settings.widgets[0].value = 0;
    node.onConfigure();
    assert.equal(widget("New context").hidden, true);
});

test("new context clears idea/output but preserves system and guide", () => {
    const { node, widget } = setup();
    const events = [];
    for (const name of ["prompt_idea", "generated_text"]) {
        const textarea = { dispatchEvent: (event) => events.push([name, event.type]) };
        widget(name).element = { querySelector: () => textarea };
    }
    widget("New context").callback();
    assert.equal(widget("context_reset").value, 1);
    assert.equal(widget("prompt_idea").value, "");
    assert.equal(widget("generated_text").value, "");
    assert.equal(node.properties.goat_generated_text, "");
    assert.equal(widget("system_prompt").value, "Keep");
    assert.equal(widget("prompt_guide").value, "Guide");
    assert.deepEqual(events, [["prompt_idea", "input"], ["generated_text", "input"]]);
});

test("clones configured before graph attachment get separate sessions on addition", () => {
    const { node, Node, widget } = setup();
    const session = widget("context_session").value;
    node.onConfigure();
    assert.equal(widget("context_session").value, session);
    const clone = new Node();
    clone.onNodeCreated();
    clone.widgets.find((item) => item.name === "context_session").value = session;
    clone.graph = null;
    clone.onConfigure();
    clone.graph = node.graph;
    node.graph._nodes.push(clone);
    clone.onAdded();
    assert.notEqual(clone.widgets.find((item) => item.name === "context_session").value, session);
});

test("context controls resolve settings through reroute nodes", () => {
    const { node, settings, widget } = setup();
    settings.widgets[0].value = 16384;
    node.getInputNode = () => ({ type: "Reroute", getInputNode: () => settings });
    node.onConfigure();
    assert.equal(widget("New context").hidden, false);
});

test("HTTP sessions load, restore, and clone without crypto.randomUUID", () => {
    const { node, Node, widget } = setup({ getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
    const session = widget("context_session").value;
    assert.match(session, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    node.onConfigure();
    assert.equal(widget("context_session").value, session);
    const clone = new Node();
    clone.onNodeCreated();
    clone.widgets.find((item) => item.name === "context_session").value = session;
    clone.graph = node.graph;
    node.graph._nodes.push(clone);
    clone.onConfigure();
    assert.notEqual(clone.widgets.find((item) => item.name === "context_session").value, session);
});

test("Nodes 2.0 context settings and connections update without foreground drawing", () => {
    const { node, settings, widget, refresh } = setup();
    node.onAdded();
    node.getInputNode = () => ({ type: "Reroute", getInputNode: () => settings });
    settings.widgets[0].value = 8192;
    refresh();
    assert.equal(widget("New context").hidden, false);
    assert.equal(widget("context_usage").hidden, false);
    node.getInputNode = () => null;
    node.onConnectionsChange(1, 0, false, null, node.inputs[0]);
    assert.equal(widget("New context").hidden, true);
    assert.equal(widget("context_usage").hidden, true);
});

test("restoring enabled memory preserves the saved node height", () => {
    const { node, settings, app, widget } = setup();
    settings.widgets[0].value = 8192;
    const savedHeight = node.size[1];
    app.configuringGraph = true;
    node.onConnectionsChange(1, 0, false, null, node.inputs[0]);
    node.onConfigure();
    node.onAdded();
    app.configuringGraph = false;
    node.onExecuted({ context_usage: [{ used: 320, limit: 8192 }] });
    assert.equal(node.size[1], savedHeight);
    assert.equal(widget("context_usage").hidden, false);
    settings.widgets[0].value = 0;
    node.onConnectionsChange(1, 0, false, null, node.inputs[0]);
    assert.equal(node.size[1], savedHeight - 60);
});

test("restoring an older workflow preserves info and negative links when outputs move", async () => {
    const { node, settings, app, refresh, widget } = setup();
    const toggle = { name: "negative_prompt", value: true };
    settings.widgets.push(toggle);
    const info = { origin_id: node.id, origin_slot: 1 };
    const negative = { origin_id: node.id, origin_slot: 2 };
    const other = { origin_id: 42, origin_slot: 1 };
    node.graph.links = new Map([[1, info], [2, negative], [3, other]]);
    app.configuringGraph = true;
    node.onConfigure();
    app.configuringGraph = false;
    await Promise.resolve();
    refresh();
    assert.equal(widget("negative_before_info").hidden, true);
    assert.equal(widget("negative_before_info").value, true);
    assert.equal(widget("negative_before_info").serializeValue(), true);
    assert.equal(node.outputs[info.origin_slot].name, "info");
    assert.equal(node.outputs[negative.origin_slot].name, "Negative prompt");
    assert.equal(other.origin_slot, 1);
    toggle.value = false;
    refresh();
    assert.equal(widget("negative_before_info").value, false);
    assert.equal(widget("negative_before_info").serializeValue(), false);
    assert.equal(info.origin_slot, 1);
    assert.equal(node.graph.links.has(2), false);
    toggle.value = true;
    refresh();
    assert.equal(info.origin_slot, 2);
});

test("negative preview follows rerouted settings with memory off and resets with context", () => {
    const { node, settings, refresh, widget } = setup();
    const area = { name: "negative_prompt", hidden: true, element: { style: {}, querySelector: () => null, dispatchEvent() {} },
        options: { getMinHeight: () => 160 } };
    node.widgets.push(area);
    const toggle = { name: "negative_prompt", value: false };
    settings.widgets.push(toggle);
    node.getInputNode = () => ({ type: "Reroute", getInputNode: () => settings });
    node.onAdded();
    const height = node.size[1];
    assert.deepEqual(node.outputs.map(({ name }) => name), ["Positive prompt", "info"]);
    toggle.value = true;
    refresh();
    assert.equal(area.hidden, false);
    assert.deepEqual(node.outputs.map(({ name }) => name), ["Positive prompt", "Negative prompt", "info"]);
    assert.equal(area.element.style.display, "flex");
    assert.equal(node.size[1], height + 164);
    assert.equal(node.widgets.at(-1).name, "context_usage");
    area.value = node.properties.goat_negative_prompt = "blur";
    widget("New context").callback();
    assert.equal(area.value, "");
    assert.equal(node.properties.goat_negative_prompt, "");
    node.getInputNode = () => null;
    node.onConnectionsChange(1, 0, false, null, node.inputs[0]);
    assert.equal(area.hidden, true);
    assert.deepEqual(node.outputs.map(({ name }) => name), ["Positive prompt", "info"]);
    assert.equal(area.element.style.display, "none");
    assert.equal(node.size[1], height);
});
