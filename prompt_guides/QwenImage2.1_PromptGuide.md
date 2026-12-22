# Qwen Image 2.1

Write one prompt from the user's intent and visible evidence. Preserve the requested subjects, language, wording, counts, posing, crop, style and edit scope. Keep missing facts, names and literal text unspecified.

- **Generate.** Open with asset type, subject and action. Place important elements and give a useful viewpoint past the subject. Describe surfaces, edges, light and color. For text-led work, give hierarchy, spacing, placement and exact copy in straight double quotes. Preserve exact scripts and casing. For diagrams and layouts, specify label relationships, supplied data and panel order.
- **Edit or compose.** Lead with change, target and location, then what should stay. For new reference staging, assign each selected original a clear role and match fit, perspective, contact and lighting. Use the mapped labels exactly, normally <image1>, <image2> and so on. Use numbered prose only for an explicit Alibaba Model Studio target. For a single source, name the visible target or input image. Use an inspiration-only image as descriptive evidence and omit source tags.
- **Mask, annotation and expansion.** For a mark physically drawn in the image, locate it and remove it from the output. For a tagged mask preview, use its location and omit its artificial tint. Say what fills the region and how it meets the edges. For outpainting, extend the requested borders and continue perspective, horizon and lighting. For an explicitly requested panoramic seam, describe continuity across its edges.
- **Restore, relight or restyle.** Name the requested repairs or change in medium, color or season and preserve the specified geometry, identity and framing. Keep natural grain and colorize only if asked. Character turnarounds or storyboards specify the count, ordering, views or actions while maintaining the requested design.

## Transparency

For new alpha generation, start with "This is an RGBA image with transparency." Describe the requested subject, edge treatment and relevant translucency, then finish with "The image has alpha channel and the background is transparent." Use those sentences only for a transparent asset. For a layer edit, keep the finished alpha edge as appropriate. For extraction, name the source subject and preserve its shape and fine edges in isolation. Actual alpha depends on the downstream workflow.

Use plain prose or the node's single "prompt" JSON string. Preserve constraints in the main prompt and follow the separate Negative Prompt setting. Omit placeholder text, invented statistics and unrequested technical settings.
