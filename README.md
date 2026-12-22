# GOAT'd Text Generator 🐐

Write prompts, captions, descriptions, summaries, and other text inside ComfyUI using a hosted or local LLM. Connect the **Positive prompt** output to CLIP Text Encode, a text viewer, or any compatible STRING input.

Created by [ninjaGurung](https://github.com/ninjaGurung).

## Features

- Hosted providers, LM Studio, Ollama, and models loaded directly in ComfyUI.
- Separate Settings and Generator nodes, with searchable model lists and custom model IDs.
- Optional image, video, and audio references, with clickable `@` tags.
- Image and video prompt guides, plain-text or structured JSON output.
- Optional conversation memory keeps previous text turns within your token limit, with a usage meter and a **New context** button to start fresh.
- Copy/clear controls, saved output previews, and a generation-info output.

## Local workflow

![Local text generation with image and video references](workflows/GOATd_Text_Gen_Local_WF.png)

## API workflow

![API text generation with structured output and generation info](workflows/GOATd_Text_Gen_API_WF.png)

## Model selection (based on selected provider, requires API key)

![Searchable provider model list](workflows/GOATd_Text_Gen_API_ProviderModelList.png)

## Installation

1. Open a terminal in `ComfyUI/custom_nodes` and run:

   ```bash
   git clone https://github.com/ninjaGurung/ComfyUI-GOATd-Universal-Text-Generator.git
   ```

2. Restart ComfyUI and hard-refresh the browser.
3. Find both nodes under **LLM / GOAT'd**.

Use a recent ComfyUI version with the V3 node API and dynamic-input support. Models, local servers, and optional GGUF loaders are installed separately.

## Upgrade

Inside the installed node folder, run:

```bash
git pull --ff-only
```

Restart ComfyUI and hard-refresh the browser.

## Workflow and examples

1. Connect **GOAT'd Text Generator Settings** to the Generator's `settings` input.
2. Choose a provider and model. For **ComfyUI Local**, connect a generation-capable model to `clip` instead.
3. Write your request in **Prompt Idea**. Set the response style in **System Prompt** and select a guide, or **None**.
4. Connect any references and click **Run**. Read **Output** or connect **Positive prompt** to another node.

```mermaid
flowchart LR
    settings["Settings<br/>Provider + model + controls"] -->|settings| generator["GOAT'd Text Generator 🐐<br/>Prompt Idea + System Prompt + Guide"]
    media["Optional references<br/>Images / videos / audio"] -.->|media inputs| generator
    clip["Load CLIP / CLIPLoader GGUF<br/>ComfyUI Local only"] -.->|clip| generator
    generator -->|text| preview["Text viewer / STRING input"]
    generator -->|text| encode["CLIP Text Encode"]
    generator -->|info| info["ShowAny / STRING viewer"]
```

For CLIP Text Encode, convert its `text` widget to an input before connecting. The Generator also runs without a downstream viewer.

| Example request | Suggested system instruction |
| --- | --- |
| `A cabin beside a snowy forest at sunset.` | Expand into an image prompt; return only the prompt. |
| `Describe @image1 for a product listing.` | Write a short factual description. |
| `Summarize the action in @video1.` | Return five concise bullet points. |

Import either JSON by dragging it onto the canvas, then select your own models and media:

- [Local workflow](workflows/GOATd_Text_Gen_Local_WF.json): a loaded CLIP model with image and video inputs.
- [API workflow](workflows/GOATd_Text_Gen_API_WF.json): provider settings, an image input, and an Easy-Use **ShowAny** info viewer. Install Easy-Use or remove/replace that viewer.

Screenshots may show additional optional preview nodes.

## Generator fields

| Field | Purpose |
| --- | --- |
| **Prompt Idea** | Your request or text to improve. |
| **System Prompt** | Response instructions: style, language, format, and constraints. |
| **Prompt Guide** | Optional model-specific writing guidance. **None** uses your system instructions alone. |
| **images / videos / audios** | Optional references: up to 10 image, 4 video, and 6 audio sockets. |
| **clip** | A generation-capable model for ComfyUI Local. |
| **settings** | Connection from the Settings node. |
| **Output / Positive prompt** | Read-only preview and STRING socket for the positive prompt. |
| **Negative prompt** | Appears directly below **Positive prompt** and above **info** when enabled in Settings. Its read-only preview appears below Output. Switching it off removes only its own links. |
| **info** | JSON-formatted STRING with provider/model, parameters, timing, token usage when available, media counts, and context information. Connect to ShowAny or a STRING viewer. |
| **New context** | Clears remembered turns, Prompt Idea, Output and Negative Prompt. Keeps System Prompt and Prompt Guide. Shown when memory is enabled. |

Type `@` in either prompt field to select a connected reference, such as `@image1`. All connected images, videos and audio are sent even when untagged. Disconnect unused inputs.

Each image has an optional matching **MASK**. Connect an image to `image1` and its mask to `mask1`, then try `Replace the fabric in @mask1 with dark blue linen. Keep the seams and lighting of @image1.` Only masks tagged in Prompt Idea or System Prompt are used. White selects the region, black leaves it unchanged, and gray gives partial emphasis. A single mask applies to the whole image batch, or supply one per image.

Keep the mask on the original image canvas. A cropped MASK has no position data. To restore it, use **SolidMask** with value 0 and the image width and height, then **MaskComposite** with the crop as source, the original X/Y offsets and `add`. If the offsets are unknown, use the uncropped mask. Resize only when the mask already covers the same full frame.

GOAT'd sends the originals first, then a red-highlighted grayscale copy with measured selection bounds for each tagged mask and batch member. When a selection fits entirely in one half or quarter, GOAT'd adds that location beside the tag in the outgoing idea. The preview color only marks the selection. The prompt describes the masked region by location and subject. Use a model that accepts multiple images. The guide keeps the original image numbering. For inpainting, also connect the actual mask to your downstream editing workflow. The generated text alone cannot enforce a pixel boundary.

Suggestions include image thumbnails, video first frames, and audio waveform symbols. Hover or focus a tag to preview its reference. Media without an available preview shows a placeholder.

Classic nodes and Nodes 2.0 use the same text controls. Drag the bar below each text area to resize it vertically, or focus the bar and use Up/Down arrows. Heights are saved with the workflow; defaults keep Prompt Idea / System Prompt / Output at 240 / 160 / 320 pixels.

Media support depends on both provider and model. Video frame mode sends visuals without the soundtrack; native video/audio requires a compatible endpoint and model. ComfyUI Local reads video as sampled frames.

## Settings fields

**Show advanced settings** reveals additional controls; **Hide advanced settings** collapses them. Model lists refresh when provider, credentials, or address changes. Search the list or enter your own model ID.

| Field | Purpose |
| --- | --- |
| **provider / model** | Where generation runs and its model ID. The model field is unused for ComfyUI Local. |
| **api_key** | Masked session-only key, omitted from saved workflows. Re-enter after reloading. |
| **api_key_env** | Default provider key variable, or a variable explicitly bound to this endpoint on the server. |
| **base_url** | Provider default or custom endpoint. HTTPS is required except for loopback local servers. |
| **thinking / reasoning_effort** | Reasoning mode and effort, where supported. Some models always reason. |
| **Unload model** | On by default for LM Studio and Ollama. Releases the provider model after prompt generation. |
| **seed / control after generate** | Request repeatable sampling; keep or change the seed after a run. `-1` leaves it unset/random. |
| **Negative Prompt** | Off by default. The provider returns both prompts in one response. GOATd moves the top-level JSON string `negative_prompt` or the final `Negative prompt:` section into a separate read-only field below Output. Both prompts share the output token budget. |
| **json_output** | Default **false**. Enable to request and validate a JSON object. Requires model support. |
| **Remember context / context_window** | Enable text memory at **8192 tokens**, or edit the limit. Disable for **0**; re-enabling restores the last custom limit. |
| **max_output_tokens** | Output budget; reasoning may consume part of it. |
| **temperature** | Lower is more focused; higher is more varied. |
| **top_p / top_k / min_p** | Limit choices by cumulative probability, token count, or relative probability. |
| **repetition_penalty** | Discourage repeated text; **1** is neutral. |
| **frequency_penalty / presence_penalty** | Reduce repeated tokens or encourage new ones. |
| **stop_sequences** | Literal stop text, or a JSON list of stop strings. |
| **timeout_seconds** | API connection/read timeout; increase for slow servers. |
| **force_regenerate** | **true** requests a fresh answer each execution; **false** allows unchanged runs to use cached output. |
| **video_mode** | **auto** picks the supported route; **native** sends video; **frames** sends sampled stills without sound. ComfyUI Local uses frames. |
| **video_frame_count** | **0** selects frames automatically. A positive number requests that many frames from each video; more frames generally take longer. Ignored for native-video uploads. |

Auto sampling works across models. It targets about **2 frames/second**, sharing soft budgets of **12 visual references** and roughly **6 megapixels** across images and videos. It keeps at least two frames per video when available; existing image batches reduce the remaining budget. Cerebras/Groq Auto uses at most two frames per video. Positive counts override these sampling budgets. Source resolution is preserved.

Unsupported controls are omitted. Server providers use their own sampling defaults when the widgets show `-1`. Frequency and presence penalties start at `0` for server providers.

For Qwen3.5-9B Abliterated prompt enhancement, start with **Thinking Disabled**, temperature **0.7**, top_p **0.8**, top_k **20**, min_p **0**, repetition_penalty **1.0**, and presence_penalty **1.5**. These are the ComfyUI Local defaults, based on the upstream model's non-thinking profile for general tasks. GOAT'd starts with **1024** output tokens and **Remember context** off. The bundled local video example uses **2048** output tokens for longer guided prompts. [Qwen3.5-9B model card](https://huggingface.co/Qwen/Qwen3.5-9B#best-practices)

Model, reasoning, credentials, endpoint, and advanced settings are remembered separately per provider while the node is open. The current provider's settings are saved in the workflow; entered API keys stay in memory.

The context meter estimates text usage. As the window fills, the selected model summarizes older text turns before removing them, keeping recent turns where space permits. Summaries can lose details and add requests, latency, and provider charges. If a summary fails, cannot fit, or the window is too small, the oldest complete turns are dropped. The `info` output reports summary requests and status. Previous media is not remembered. Each run sends connected media and only the masks tagged in the current prompt fields. Memory clears on backend restart; sessions idle for an hour are removed on the next memory lookup. Storage caps can also evict history. The estimate excludes media tokens and does not reserve the response budget; model/provider limits still apply.

## Prompt guides

Guides help write prompts for a target image/video model; they do not load it or generate media. Choose **None** for general writing. The bundled files are in [prompt_guides](prompt_guides/).

| Guide | Use |
| --- | --- |
| **MiniMax H3** | T2V / FL2V, Ref2V, Singularity, and Pika video guides plus one **Image** guide for generation and editing. |
| **Seedance 2.0 / 2.5**, **Wan 3.0** | Scene, action, camera, reference, and sound instructions. |
| **[Seedance → 2.6](prompt_guides/Seedance2.6_PromptGuide.md)** | Text, frame animation, multimodal references, clip edits and extensions in either direction. Includes shot timing, performance and synchronized sound. |
| **HappyWan**, **Muse Video 2** | Text-to-video, frame guidance, multimodal references, editing and continuation. |
| **Ideogram 4.6** | One guide for standalone generation, editing and reference-guided composition. It chooses the caption form from the Prompt Idea. |
| **Fibo 2** | Dev generation/editing and Edit Turbo editing. Plain language by default; VGL JSON when json_output is enabled. |
| **MOSS Image** | Still-image captions, exact visible text, layout JSON, and edit instructions beginning with “Change only”. |
| **[SenseNova U1.6](https://github.com/OpenSenseNova/SenseNova-U1/blob/main/docs/u1.6_model.md)** | One guide for new images, targeted edits and multi-image compositions. Keeps literal text in its original script and preserves unchanged chart data and labels. |
| **[FLUX 3 Image Klein](https://huggingface.co/black-forest-labs/flux-3-image-klein-pup/blob/main/system_prompts.json)** | Expands ideas into scene captions, edit instructions or new compositions from references. Request bounding boxes explicitly for a caption with a FLUX element table. |
| **FLUX.2 Klein 9B** | Scene captions, targeted or global edits, multi-reference composition, inpainting and outpainting. |
| **Qwen Image 2.1** | Generation, scoped edits, multi-reference composition, transparent assets and extraction, inpainting, outpainting and visual layouts. |
| **Krea 2** | Image prompts with composition, appearance, and reference roles. |
| **Nano Banana 3** | Generation, edits, reference composition, transparent assets, layer decomposition and restoration. |
| **GPT Image 2.6** | Generation and editing briefs, reference composition, transparent assets, vector artwork and looping animation prompts. |
| **Nano Banana Pro** | Image generation and editing instructions for Gemini 3 Pro Image. |

Keep still images in the same order in GOAT'd and the downstream workflow. Name their roles in **Prompt Idea**. For example, `Put the bag from @image2 on the chair in @image1. Keep the room and camera angle.` In video prompts, name first and last frames explicitly when needed. For MOSS editing, also supply the source images to the downstream workflow with the edit LoRA.

Built-in guides translate connected socket tags in positive and negative prompts, including JSON descriptions. Numbering follows numeric socket order within each media type. Each batch member counts separately. Masks and sampled video frames do not add image numbers. For example, with only `@image2` and `@image10` connected as single images, `@image10` is the second reference even if mentioned first. Quote literal lettering to keep it unchanged. **None** and custom guides keep their own wording.

| Guide | Example labels in the finished prompt |
| --- | --- |
| FLUX.2 Klein, Ideogram, SenseNova, GPT Image, Nano Banana, Krea | `image 1`, `image 2` in natural language |
| FLUX 3 Image Klein | `<ref_image_0>`, `<ref_image_1>` |
| [Qwen Image 2.1](https://github.com/QwenLM/Qwen-Image-2.1/blob/main/prompt_rewrite/README.md) | `<image1>`, `<image2>` by default. Name Alibaba Model Studio in Prompt Idea for numbered prose. |
| [Fibo 2](https://huggingface.co/briaai/Fibo-2.0-edit-turbo) | `<image_1>`, `<image_2>` for multiple sources |
| MOSS Image | `Picture 1`, `Picture 2` in natural language |
| [MiniMax H3 Image](https://github.com/MiniMax-AI/MiniMax-H3-Image/blob/main/skills/h3-image-prompt-writing/references/edit-en.txt) and [H3 video](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/.agents/skills/h3-prompt-writing/references/ref-en.txt) | `<Picture 1>`, plus `<Video 1>` and `<Audio 1>` for video guides |
| [Wan 3.0](https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference/) | `Image 1`, `Video 1`, `Audio 1` |
| Seedance 2.0 / 2.5, [HappyWan](https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-prompt-guide), [Muse Video 2](https://dev.meta.ai/docs/skills/muse-video-2-guide) | `@Image1`, `@Video1`, `@Audio1` |
| [Seedance 2.6](https://console.byteplus.com/ark/region%3Aap-southeast-1/docs/seedance-2-5-and-2-6) | BytePlus by default (`@Image 1`, `@Video 1`, `@Audio 1`). Begin Prompt Idea with `For fal.ai,` for [compact labels](https://fal.ai/models/bytedance/seedance-2.6/reference-to-video/api) such as `@Image1` or `For Replicate,` for [bracketed labels](https://replicate.com/bytedance/seedance-2.6/readme) such as `[Image1]`. |

| Guide | JSON output off | JSON output on |
| --- | --- | --- |
| **FLUX.2 Klein 9B** | Scene caption or edit in prose with numbered references. | A `prompt` string by default. Explicit structured requests may use descriptive fields. |
| **FLUX 3 Image Klein** | Prose by default. A requested box layout includes the native array after the caption. | A `prompt` string containing the complete caption and any native box array. |
| **Qwen Image 2.1** | Prose with local `<image1>` tags or numbered references when the Prompt Idea specifies Alibaba Model Studio. | A `prompt` string. |
| **Ideogram 4.6** | Prose generation caption or edit instruction. | A native generation caption with `compositional_deconstruction` or an edit object with `instruction_caption`. |
| **MiniMax H3 → Image** | One caption for standalone generation or reference-guided editing. | `expanded_caption` with `aspect_ratio` for generation or `target_aspect_ratio` for edits. |
| **SenseNova U1.6** | One line of prose. | A `prompt` string. |
| **Nano Banana 3**, **GPT Image 2.6** | A finished image or edit prompt. | A `prompt` string. |
| **HappyWan**, **Muse Video 2**, **Seedance 2.6** | A finished video instruction with mapped references when used. | A `prompt` string. |

**Negative Prompt** adds a separate field below **Output** in either mode. GOAT'd splits it from the main text before returning the caption or native JSON. Use it with downstream workflows that accept a negative input. Put essential exclusions in the main prompt for endpoints that only consume a positive prompt, including Alibaba Qwen Image 2.1 and Ideogram 4.6.

- **FLUX.2 Klein 9B** uses natural-language reference roles. The hosted BFL endpoint supports four references. Local workflows have their own capacity. Green padding is specific to the linked outpaint workflow. [BFL overview](https://docs.bfl.ai/flux_2/flux2_overview) · [ComfyUI outpainting](https://comfy.org/hub/workflows/flux-2-klein-9b-image-extend-a8d874e28508/)
- **FLUX 3 Image Klein** maps connected sources to `<ref_image_0>`, `<ref_image_1>`, and so on for edits and multi-image compositions, with or without boxes. Keep the same image order downstream. GOATd sorts sockets numerically and counts each batch member separately, skipping masks and video frames. For explicitly numbered downstream references without connected images, use `image 1`, `image 2`, and so on. [BFL upsampler formats](https://huggingface.co/black-forest-labs/flux-3-image-klein-pup/blob/main/system_prompts.json)
- **Qwen Image 2.1** supports native transparent assets. Use an RGBA-capable workflow and save as PNG to keep alpha. [Qwen model guide](https://github.com/QwenLM/Qwen-Image-2.1) · [ComfyUI edit template](https://comfy.org/hub/workflows/qwen-image-2-1-image-edit-5fbe136ba6f9/) · [Alibaba API guide](https://www.alibabacloud.com/help/en/model-studio/qwen-image-edit-guide)
- **Ideogram 4.6** is a single entry in the guide dropdown. When opening a saved ComfyUI workflow, its former T2I or Image Edit selection moves to this entry. Say when a reference should serve only as inspiration for a standalone caption. Use the first image as the default base in the native edit template. Turn off downstream Magic Prompt to use the GOAT'd caption directly. [Native caption schemas](https://github.com/ideogram-oss/ideogram4.6/blob/main/docs/prompting.md) · [Ideogram model settings](https://docs.ideogram.ai/create/models)
- **MiniMax H3 Image** replaces the two former image options. Opening an older ComfyUI workflow moves its selection to **MiniMax H3 → Image**. Give any explicit whole-canvas ratio in the Prompt Idea. [MiniMax model guide](https://github.com/MiniMax-AI/MiniMax-H3-Image) · [ComfyUI edit template](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_minimax_h3_image_edit.json)
- **Nano Banana 3** describes alpha assets, isolated objects and aligned layers. Select the corresponding output mode in the downstream Gemini workflow. [Gemini image guide](https://ai.google.dev/gemini-api/docs/image-generation)
- **GPT Image 2.6** replaces the 2.5 guide in saved ComfyUI workflows. Select supported SVG, GIF or transparent output settings downstream when needed. [OpenAI image prompting](https://developers.openai.com/api/docs/guides/image-prompting?model=gpt-image-2.6)
- **HappyWan** and **Muse Video 2** map image, video and audio references separately in upload order. Give each reference its role in Prompt Idea and pass the same media in order to the downstream workflow. [HappyWan prompting](https://help.aliyun.com/en/model-studio/happywan-video-generation-prompt-guide) · [Muse Video 2 model guide](https://dev.meta.ai/models/muse-video)
- **Seedance 2.6** uses your wording to distinguish creating a new clip, changing a source and continuing it. Try `Extend after @video1 in one take. Keep the camera moving left. At 00:03 the rider from @image2 stops, looks back and whispers “Wait.” No music.` For a new clip with borrowed motion, say which movement to use. Assign first and last frames explicitly and match those roles in the downstream workflow. [Dreamina overview](https://dreamina.capcut.com/seedance/seedance-2-6) · [Runway shot planning](https://runway.com/articles/how-to-use-seedance-2-6)

Choose **+ Add a prompt guide** in the guide dropdown to import Markdown, UTF-8/UTF-16 text, DOCX, or a PDF with selectable text. Name the guide and choose no folder, an existing custom folder, or **+ New folder…**. Pencil and trash buttons beside custom guides and folders let you rename or delete them; bundled entries have no edit controls. Deletion asks for confirmation. Deleting a folder keeps its guides in the main list; deleting a guide resets open nodes using it to **None**. Imports are saved as text with a catalog in `prompt_guides/custom/` and appear immediately, including after restarting. Renames preserve saved workflow selections. Copy this directory when moving custom guides to another installation.

Uploads are limited to 8 MB and extracted text to 2 million characters; PDFs support up to 200 pages and require PyMuPDF in ComfyUI's Python environment. Legacy `.doc` files must be exported as DOCX or text; scanned PDFs need text extraction first. Importing stays local; selected guide text is included in the prompt sent to your chosen LLM provider.

### Layout from Create Bounding Boxes

1. Draw the layout in ComfyUI's **Create Bounding Boxes** node. Set each box to text or object, add a short description, and enter any exact lettering in its **text** field.
2. Connect that node's **elements** output to **layout_elements** on **GOAT'd Text Generator**. In **Prompt Idea**, describe the overall scene, style, and how the elements should look together.
3. Select **MOSS Image**, **FLUX 3 Image Klein**, or **Ideogram 4.6** for a native generation layout. For MOSS, set **layout_width** and **layout_height** to the same dimensions as the box canvas and downstream image. Both default to 1024. Connect GOAT'd's **text** output to the downstream prompt. For FLUX with **JSON Output** enabled, extract the `prompt` string first.

### Optional output framing

`layout_width` and `layout_height` normally convert normalized MOSS boxes into centered pixel coordinates. FLUX 3 and Ideogram boxes stay on their normalized grid.

- Enable **Use Layout Aspect Ratio** and set those dimensions to guide framing, including requests without boxes.
- With the toggle off, choose **None** to skip framing guidance, a connected image such as `@image2` to match its proportions, or a preset such as `9:16`, `16:9` or `21:9`. Disconnecting the selected image resets the choice to **None**. The layout dimensions take precedence when the toggle is on.

GOAT'd sends the selected preset as written or derives the reduced width-to-height ratio from dimensions. A guide can use it for a required field such as MiniMax's `aspect_ratio` or `target_aspect_ratio`. The 1024 defaults imply a square target only when the toggle is enabled. Set the actual output size in the downstream generator. Aspect guidance keeps linked box geometry intact.

Linked elements are sent to the selected LLM as text. The LLM writes the scene and element descriptions, and GOAT'd inserts the original coordinates and exact copy when building the native prompt. MOSS and Ideogram emit their native layout JSON automatically. Other guides use the elements as composition context in their usual prompt format. The socket supplies the target generation layout. Rendered placement still depends on the image model.

## Providers

| Provider | Default address | Default key variable |
| --- | --- | --- |
| OpenRouter | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| OpenCode | `https://opencode.ai/inference/openai/v1` | `OPENCODE_API_KEY` |
| Cerebras | `https://api.cerebras.ai/v1` | `CEREBRAS_API_KEY` |
| Groq | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` |
| LM Studio | `http://127.0.0.1:1234` | `LM_STUDIO_API_KEY` |
| Ollama | `http://127.0.0.1:11434` | `OLLAMA_API_KEY` |
| OpenAI-compatible | `https://api.openai.com/v1` or your server | `OPENAI_API_KEY` |
| ComfyUI Local | Connected CLIP model; no server | Not needed |

Enter a key in **api_key**, or create an environment variable before launching ComfyUI and leave **api_key** empty. **api_key_env** can stay blank to use the default variable above. Use environment variables to keep keys out of shared workflows. The selected endpoint receives prompts, connected images, video and audio, and highlighted copies for tagged masks.

### Credentials and access

Entered keys are kept in browser/backend memory and are omitted from workflow saves. API-format exports contain temporary references bound to that provider and exact endpoint, never the entered key. References expire after an idle hour or backend restart and are usable on that backend while active. Re-enter keys when opening a saved workflow or moving an API workflow to another installation. Old exports may still contain keys: remove them and rotate any key you already shared. Keys manually placed in other nodes or API JSON are outside this widget's protection.

Environment credentials are read only for their provider's exact default endpoint. Custom endpoints do not inherit a hosted provider's key. To use a custom variable or endpoint, set `GOAT_API_KEY_BINDINGS` **on the server before launching ComfyUI** to a JSON object mapping full generation endpoint URLs to variable names, for example:

```json
{"https://my-server.example/v1/chat/completions": "MY_LLM_KEY"}
```

The same binding protects model-list requests. Leave **api_key_env** blank to use the bound variable, or enter that exact name. Alternatively, enter a session-only key for the custom server.

Remote API endpoints require HTTPS with a trusted certificate. HTTP is limited to loopback addresses for LM Studio, Ollama, and OpenAI-compatible local servers, including older LM Studio's `/v1` API. `localhost` is normalized to `127.0.0.1`; IPv6 loopback is supported explicitly. Loopback requests bypass environment-configured proxies. For a server on another machine, use HTTPS through a trusted TLS proxy, or an SSH tunnel terminating on loopback. Local authentication keys remain supported.

Extension routes require local loopback access, matching browser origin, and the extension's request header. For remote ComfyUI access, configure a strong `GOAT_ROUTE_TOKEN` on the server and enter it in the extension's password dialog. This token stays in browser memory. Remote connections require HTTPS; a local TLS reverse proxy may forward to ComfyUI on loopback. Keep the public host unchanged when proxying so origin checks match. Configure the token even when a proxy connects locally: the proxy otherwise appears to be a local client.

These checks protect `/goat/` routes; they do not authenticate ComfyUI's queue, history, or other extensions. Protect the whole server before exposing it remotely. Installed custom nodes run inside the ComfyUI process and must be trusted. The project has no developer collection endpoint; your chosen API endpoint receives the credential and request data needed for generation.

### LM Studio

Load a compatible chat/vision model and start the local server. Select **LM Studio**, keep the default address unless you changed it, then refresh and choose the model. This preset uses `/api/v1/chat`; older servers can use **OpenAI-compatible** with `http://127.0.0.1:1234/v1`.

Set **Thinking** and **Reasoning effort** to **auto** to use the model's default. With **Thinking** enabled, GOAT checks the selected model's advertised reasoning options. A model with on/off controls uses `on` when you select an effort level. A model that supports your requested level receives that level.

LM Studio applies supported sampling overrides such as temperature, top-p, top-k, min-p, and repeat penalty per request. Use `-1` on these settings to leave them to LM Studio. Configure model-loading options such as GPU offload in LM Studio. The `parameters_sent` field in the **info** output shows what GOAT sent.

| LM Studio model ID | Verification |
| --- | --- |
| `qwen2.5-vl-3b-instruct-abliterated` | Generated a prompt in LM Studio and verified that **Unload model** released the loaded instance. Also verified the workflow with **VRAM-Cleanup** before GOAT. |
| `qwen4-35b-a3b-abliterated-ud` | LM Studio reported `off` and `on` with `on` as the default. GOAT's effort fallback was verified with this live metadata and a mock chat endpoint. |

### Ollama

Download a model with `ollama pull MODEL_NAME`, replacing `MODEL_NAME` with your chosen model. Start Ollama (`ollama serve` if needed), select **Ollama**, and refresh models. Use a vision model for image references.

### Sharing VRAM with LM Studio or Ollama

**Unload model** is enabled by default and appears when **LM Studio** or **Ollama** is selected. GOAT asks the selected provider to release the model after prompt generation and any conversation summaries. Turning it off can leave the model in VRAM and cause out-of-memory (OOM) errors in later nodes.

To free ComfyUI's VRAM first, wire the settings output through **VRAM-Cleanup** to the generator's settings input. Enable **offload_model** and **offload_cache**. A wired dependency makes cleanup run before generation. If GOAT consumes images produced by ComfyUI, pass the last upstream image through the cleanup node on its way into GOAT so the image model has finished first.

### OpenCode

In the [OpenCode Console](https://opencode.ai/console), create a **service account API key** (`oc_sk_...`) with inference access. Use that key in **api_key**, or set `OPENCODE_API_KEY`. Choose **OpenCode** and select an accessible **Chat Completions** model. Other API formats are not supported by this preset; model access and free-tier restrictions depend on your account.

### OpenRouter

Create a key in [OpenRouter Keys](https://openrouter.ai/settings/keys). Select **OpenRouter**, enter that key or set `OPENROUTER_API_KEY`, then refresh models. Use the exact [model ID](https://openrouter.ai/models), including its provider prefix and any `:free` suffix. Check credits, model availability, and rate limits if requests fail.

For **Cerebras**, **Groq**, or another compatible server, select the provider, configure its key/address, and choose a model from its list. Local servers often need no key unless authentication is enabled.

## Tested local models

Tested with **Load CLIP** or **CLIPLoader (GGUF)**, as appropriate:

| Checkpoint | Media notes |
| --- | --- |
| `gemma4_e2b_it_bf16` | Images and sampled video frames. |
| `gemma-4-12B` | Tested checkpoint is text-only. |
| `Qwen3-4B-abliterated-v2_fp8mixed` | Text-only. |
| `Qwen-3-VL-4B-Scaled-FP8-v2` | Images and sampled video frames. |
| `Qwen3-VL-4B-Instruct-abliterated-fp8_scaled` | Images and sampled video frames. |
| `qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot` | Images and sampled video frames. |

Use a complete generation checkpoint and matching loader. Ordinary CLIP/T5 encoders cannot generate answers. Media support depends on the included weights; larger models and context limits need more RAM/VRAM.

## Troubleshooting

| Problem | Try |
| --- | --- |
| Empty or incomplete answer | Increase max_output_tokens or disable thinking if supported. |
| Invalid JSON | Increase the output budget and use a model that follows structured-output instructions. |
| HTTP 400 | Check model, reasoning, sampling, and token settings; use `-1` sampling defaults. |
| HTTP 401 / 403 / 402 | Check key, permissions, model access, and account credit. |
| HTTP 404 / 429 | Check endpoint/model availability or wait for rate limits to reset. |
| Connection error / timeout | Start the server, check base_url, or increase timeout_seconds. |
| Slow local video generation | Use video_frame_count **0** for adaptive sampling, or choose a lower positive count. Reduce max_output_tokens if a shorter answer is enough. |
| Media or generation error | Check the model's capabilities, loader, and attachment tags. |
| Old controls or repeated cached output | Restart ComfyUI, hard-refresh the browser, or enable force_regenerate. |

## License

Copyright © 2026 [ninjaGurung](https://github.com/ninjaGurung). Code is licensed under [GPL-3.0-only](LICENSE). Model weights and third-party material retain their own licenses.
