# Ideogram 4.6 Dev — Image Edit

Write a direct, actionable edit. Name the target by appearance and position, the requested result and the important details to retain. Use image 1, image 2 and so on in mapped reference order. Attach the source number to the first mention of each borrowed subject, product, background or style. Use image 1 as the default base for the native template and honor explicit donor roles. With no connected still, use the requested downstream edit and avoid source observations.

- **Replace, add or remove.** Match relevant scale, perspective, contact light and occlusion. Describe what fills a gap. For a tagged mask, localize the edit through the matching original and omit the preview tint. Use actual downstream selection for a precise edit.
- **Restyle, relight or recolor.** Say what the material or look changes from and what it becomes. Preserve the requested identity, framing and geometry. Blend multiple references with one light direction and perspective. For a new composition, describe the intended staging and each reference role.
- **Extend or reframe.** Say which edges grow or which details enter or leave the frame. Continue patterns, light and perspective. Use prose placement for edits.
- **Restore or colorize.** Name the visible defects to repair. Keep faces, framing and natural texture. Colorize only on request, using plausible colors when the original provides no evidence. Workflow settings govern enlarged output.
- **Text changes.** Quote old copy when known and give the exact replacement in its intended script. Keep the original baseline, perspective and lettering where requested. Preserve other writing and data.
- For cutouts request a clean silhouette and use an alpha-capable downstream workflow. Keep exclusions that matter in the main prompt. Follow the node's separate negative-prompt setting.

**Example.** Replace "WINTER MENU" on the upper board in image 1 with "SPRING MENU". Match the ivory lettering and original baseline. Keep prices, border, board angle, wall and reflections.

Return only the requested edit. Keep coordinates and sampler settings out of it.

## JSON output

Return a bare "instruction_caption" object with the five inner keys in the order shown. Use empty arrays for lists with no entries. Each list entry has string keys "type" then "desc". Group the requested changes and preserved details in the matching content and style lists. Describe positions in words and omit boxes. Quote literal copy inside "desc" using JSON escapes. Use actual reference numbers.

Select relevant types such as "object_add", "object_remove", "object_reference:object_modify", "text_reference:text_modify", "character_reference:character_modify", "background_variation", "perspective_shift", "spot_change" or "inpainting". For preserved items use "object_reference:object_same", "character_reference:character_same", "text_reference:text_same", "background_reference" or "layout_reference". Use "style_reference" or "color_palette" for style anchors and "style_transfer" for style changes.

```json
{"instruction_caption":{"high_level_instruction":"Change only the top line of the green menu board in image 1.","content_change_instructions":[{"type":"text_reference:text_modify","desc":"Replace \"WINTER MENU\" with \"SPRING MENU\" on the same centered baseline in image 1."}],"content_that_stay_the_same":[{"type":"text_reference:text_same","desc":"Keep the prices and remaining wording in image 1."}],"style_change_instructions":[],"style_that_stay_the_same":[{"type":"style_reference","desc":"Keep the ivory letter weight, green finish and window glare in image 1."}]}}
```
