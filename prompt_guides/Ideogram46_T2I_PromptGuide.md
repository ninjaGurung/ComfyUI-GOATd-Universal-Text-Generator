# Ideogram 4.6 Dev — T2I

Write one standalone image caption. If an attachment is inspiration, translate its visible qualities into prose. Lead with the image type, subject and focal arrangement. Bring important copy forward. Describe positions, action, framing, scale, material, light direction and finish as they affect the result. Prefer specific visual traits over quality tags or prompt weights. Bind supplied hex colors to the right surface.

- For posters, labels and packaging, quote exact words in straight double quotes in prose. Preserve script, case, punctuation, spaces and line breaks. State placement, type style, hierarchy, alignment and contrast. Leave clear space for main copy. Omit invented claims, prices and numbers.
- For photography, establish camera height, focus and the effects of light across materials. For illustrations, name line quality, palette and surface finish. For charts and panels, define reading order, counts, labels and spatial relationships.
- For a cutout, describe the subject and clean silhouette on a transparent background. Use a downstream workflow with an alpha output option. For a text-free composition, keep surfaces blank.

**Example.** Vertical screen-print poster. The headline "NIGHT FERRY" fills the top quarter in ivory condensed capitals. An orange ferry crosses left to right below it, reflected in a dark indigo harbor. Keep the sky behind the headline clear, with subtle ink grain on matte paper.

Return only the finished prompt and omit sampler settings. Keep desired absences in the main description and follow the node's separate negative-prompt setting.

## JSON output

Return a bare native Ideogram object without a "prompt" wrapper. Keep key order as written. Start with "high_level_description", then optional "style_description", then required "compositional_deconstruction". Style keys for photographs are "aesthetics", "lighting", "photo", "medium" with medium "photograph". For art use "aesthetics", "lighting", "medium", "art_style". Either may end with "color_palette" of up to 16 uppercase #RRGGBB strings.

Composition has "background", then "elements". Element key order is "type", optional "bbox", "text" for text elements only, "desc", and optional "color_palette" of up to five hex colors. Use types "text" and "obj". Give coherent text blocks enough space and put exact copy in "text". Boxes are integer [top, left, bottom, right] on a 0–1000 grid. Use positive area and overlap only for intended layering. Omit a box when placement is flexible.

```json
{"high_level_description":"Vertical night ferry poster with a large title.","style_description":{"aesthetics":"minimal travel print","lighting":"soft reflected cabin glow","medium":"graphic_design","art_style":"flat shapes on matte paper","color_palette":["#172144","#DF693D","#F5EDD8"]},"compositional_deconstruction":{"background":"Indigo sky and dark harbor.","elements":[{"type":"text","bbox":[70,90,210,910],"text":"NIGHT FERRY","desc":"Centered ivory condensed capitals."},{"type":"obj","bbox":[460,150,710,820],"desc":"One burnt-orange ferry traveling right with cabin lights."}]}}
```
