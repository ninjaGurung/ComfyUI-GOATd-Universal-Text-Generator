import ast
import json
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

import requests

import test_context as context_contracts
from test_new_guides import guides


namespace = dict(context_contracts.namespace, json=json)
definitions = context_contracts.definitions + [node for node in context_contracts.SOURCE.body if isinstance(node, ast.FunctionDef) and node.name in {"_provider_metadata", "_validate_json", "_reject_json_constant"}]
exec(compile(ast.Module(body=definitions, type_ignores=[]), "llm_node.py", "exec"), namespace)
for class_name, method_name in (("UniversalLLM", "generate"), ("GOATUniversalTextGenerator", "execute")):
    cls = next(node for node in context_contracts.SOURCE.body if isinstance(node, ast.ClassDef) and node.name == class_name)
    method = next(node for node in cls.body if isinstance(node, ast.FunctionDef) and node.name == method_name)
    method.decorator_list = []
    exec(compile(ast.Module(body=[method], type_ignores=[]), "llm_node.py", "exec"), namespace)


class GenerationInfoTests(unittest.TestCase):
    def setUp(self):
        self.settings = dict(provider="OpenAI-compatible", model="test/model", base_url="", api_key="private-api-key", api_key_env="PRIVATE_KEY_ENV", context_window=0, max_output_tokens=1024, thinking="disabled", reasoning_effort="auto", temperature=0.7, top_p=-1.0, top_k=-1, min_p=-1.0, repetition_penalty=-1.0, frequency_penalty=0.0, presence_penalty=0.0, seed=42, json_output=False, unload_model=False, negative_prompt=False)
        fields = [SimpleNamespace(id=key, default=value) for key, value in self.settings.items()]
        namespace["GOATTextGeneratorSettings"] = SimpleNamespace(define_schema=lambda: SimpleNamespace(inputs=fields))
        namespace["combine_system_prompt"] = lambda system, guide, reference_names, **kwargs: system
        namespace["validate_guide_json"] = guides.validate_guide_json
        namespace["validate_guide_plain_text"] = guides.validate_guide_plain_text
        namespace["split_negative_prompt"] = guides.split_negative_prompt
        namespace["finalize_image_prompt"] = guides.finalize_image_prompt
        namespace["NATIVE_LAYOUT_GUIDES"] = guides.NATIVE_LAYOUT_GUIDES
        namespace["normalize_layout_elements"] = guides.normalize_layout_elements
        namespace["layout_instructions"] = guides.layout_instructions
        namespace["format_layout_prompt"] = guides.format_layout_prompt
        namespace["_CONTEXT_MEMORY"] = namespace["_ConversationMemory"]()
        namespace["UniversalLLM"] = SimpleNamespace(generate=lambda **kwargs: namespace["generate"](None, **kwargs))
        namespace["io"] = SimpleNamespace(NodeOutput=lambda *values, ui: SimpleNamespace(result=values, ui=ui))
        namespace["ui"] = SimpleNamespace(PreviewText=lambda text: {"text": (text,)})
        namespace["add_media"] = Mock()
        namespace["parse_stop_sequences"] = lambda value: []
        namespace["generate_local"] = Mock(return_value="generated output")
        self.hidden = SimpleNamespace(prompt=None, unique_id="generator")
        self.response = Mock(status_code=200)
        self.response.__enter__ = Mock(return_value=self.response)
        self.response.__exit__ = Mock(return_value=False)
        self.response.json.return_value = {"choices": [{"message": {"content": "generated output"}, "finish_reason": "length"}], "usage": {"prompt_tokens": 123, "completion_tokens": 45, "total_tokens": 168, "prompt_tokens_details": {"cached_tokens": 10}, "completion_tokens_details": {"reasoning_tokens": 5}}}
        self.post = Mock(return_value=self.response)
        namespace["requests"] = SimpleNamespace(post=self.post, exceptions=requests.exceptions)

    def execute(self, **kwargs):
        options = dict(prompt_idea="private prompt idea", system_prompt="private system prompt", prompt_guide="None", settings=self.settings, context_session="private-session-uuid")
        options.update(kwargs)
        return namespace["execute"](SimpleNamespace(hidden=self.hidden), **options)

    def test_first_text_output_and_zero_context_preview_are_preserved(self):
        output = self.execute()
        self.assertEqual(output.result[0], "generated output")
        self.assertEqual(output.ui, {"text": ("generated output",)})
        self.assertEqual(len(output.result), 3)
        self.assertEqual(output.result[2], "")
        info = json.loads(output.result[1])
        self.assertEqual(info["provider"], "OpenAI-compatible")
        self.assertEqual(info["model"], "test/model")
        self.assertEqual(info["endpoint"], "https://api.openai.com/v1/chat/completions")
        self.assertEqual(info["parameters_sent"]["seed"], 42)
        self.assertEqual(info["output_chars"], len(output.result[0]))
        self.assertGreaterEqual(info["elapsed_seconds"], 0)

    def test_negative_prompt_json_preserves_guide_fields_in_one_request(self):
        self.settings.update(negative_prompt=True, json_output=True, context_window=8192)
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        primary = {"expanded_caption": "A cabin.", "aspect_ratio": "4:3"}
        answer = json.dumps({**primary, "negative_prompt": "fog, power lines"})
        self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
        result = self.execute(prompt_guide="MiniMax H3 - Image")
        self.post.assert_called_once()
        body = self.post.call_args.kwargs["json"]
        self.assertIn('"negative_prompt"', body["messages"][0]["content"])
        self.assertEqual(body["response_format"], {"type": "json_object"})
        self.assertEqual(json.loads(result.result[0]), primary)
        self.assertEqual(result.ui["text"], [result.result[0]])
        self.assertEqual(result.ui["negative_prompt"], ["fog, power lines"])
        self.assertEqual(result.result[2], "fog, power lines")
        self.assertIn("context_usage", result.ui)
        self.assertNotIn("fog, power lines", result.result[1])

    def test_negative_prompt_local_plain_text_in_one_generation(self):
        self.settings.update(provider="ComfyUI Local", negative_prompt=True)
        local = namespace["generate_local"]
        local.return_value = "A sign reading Negative prompt: here.\r\n\r\nNegative prompt: crowds, glare"
        result = self.execute(clip=object())
        local.assert_called_once()
        self.assertIn("Negative prompt: ", local.call_args.args[2])
        self.assertEqual(result.ui, {"text": ["A sign reading Negative prompt: here."], "negative_prompt": ["crowds, glare"]})
        self.assertEqual(result.result[0], "A sign reading Negative prompt: here.")
        self.assertEqual(result.result[2], "crowds, glare")
        self.post.assert_not_called()

    def test_negative_prompt_rejects_missing_empty_or_ambiguous_sections(self):
        for answer in ("A cabin", "A cabin\nNegative prompt: ", "Negative prompt: fog",
                       "A cabin\nNegative prompt: fog\nNegative prompt: glare",
                       '{"prompt":"A cabin"}', '{"negative_prompt":"fog"}',
                       '{"prompt":"A cabin","negative_prompt":[]}',
                       '{"prompt":"A cabin","negative_prompt":"fog","negative_prompt":"glare"}'):
            with self.subTest(answer=answer), self.assertRaises(RuntimeError):
                guides.split_negative_prompt(answer, answer.startswith("{"))

    def test_old_settings_keep_single_generation(self):
        del self.settings["negative_prompt"]
        self.assertNotIn("negative_prompt", self.execute().ui)
        self.post.assert_called_once()

    def test_actual_provider_usage_and_finish_reason_are_reported(self):
        info = json.loads(self.execute().result[1])
        self.assertEqual(info["provider_usage"], {"input_tokens": 123, "output_tokens": 45, "total_tokens": 168, "cached_input_tokens": 10, "reasoning_tokens": 5})
        self.assertEqual(info["finish_reason"], "length")

    def test_minimax_h3_image_edit_uses_settings_format_and_connected_image_ratio(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        for enabled in (False, True):
            with self.subTest(json_output=enabled):
                self.settings["json_output"] = enabled
                answer = '{"expanded_caption":"The target image shows a cabin.","target_aspect_ratio":"7:5"}' if enabled else "The target image shows a cabin."
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                result = self.execute(prompt_guide="MiniMax H3 - Image", images={"image2": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3))})
                body = self.post.call_args.kwargs["json"]
                system = body["messages"][0]["content"]
                self.assertEqual(result.result[0], answer)
                self.assertIn("@image2 corresponds to <Picture 1>, aspect ratio 7:5.", system)
                self.assertEqual('"target_aspect_ratio"' in system, enabled)
                self.assertEqual("response_format" in body, enabled)

    def test_still_image_guides_follow_prompt_idea_and_order_still_images(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        images = {
            "image10": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)),
            "image2": SimpleNamespace(ndim=4, shape=(2, 5, 7, 3)),
        }
        for guide in ("SenseNova U1.6", "Qwen Image 2.1", "FLUX 3 Image Klein", "Nano Banana 3", "GPT Image 2.6"):
            with self.subTest(guide=guide):
                self.assertEqual(guides.get_guide_options().count(guide), 1)
                self.settings["json_output"] = False
                self.response.json.return_value = {"choices": [{"message": {"content": "Three pears."}}]}
                self.execute(prompt_guide=guide, prompt_idea="Three pears", videos={"video1": object()})
                system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                self.assertIn("T2I by default", system)
                self.assertNotIn("@image", system)
                self.assertNotIn("video1", system)
                self.assertNotIn("JSON output is enabled", system)

                self.settings["json_output"] = True
                answer = '{"prompt":"Use the third image as the base."}'
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                idea = "Use @image10 as the base and borrow the palette from @image2."
                result = self.execute(prompt_guide=guide, prompt_idea=idea, images=images)
                messages = self.post.call_args.kwargs["json"]["messages"]
                system = messages[0]["content"]
                self.assertEqual(messages[-1]["content"], idea)
                for index, label in enumerate(("@image2 image 1/2", "@image2 image 2/2", "@image10")):
                    token = {"FLUX 3 Image Klein": f"<ref_image_{index}>", "Qwen Image 2.1": f"<image{index + 1}>"}.get(guide, f"image {index + 1}")
                    self.assertIn(f"{label} corresponds to {token}.", system)
                self.assertNotIn("@imageN corresponds to <imageN>", system)
                self.assertIn("standalone prompt", system)
                self.assertIn('single "prompt" string', system)
                self.assertNotIn("T2I by default", system)
                expected = f"Use {token} as the base."
                self.assertEqual(json.loads(result.result[0]), {"prompt": expected})

    def test_all_builtins_translate_echoed_sockets_in_both_outputs(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        targets = {
            "FLUX.2 Klein 9B": "image {}", "FLUX 3 Image Klein": "<ref_image_{}>",
            "Qwen Image 2.1": "<image{}>", "Fibo 2": "<image_{}>", "Krea 2": "image {}",
            "MOSS Image": "Picture {}", "MiniMax H3 - Image": "<Picture {}>",
            "Ideogram 4.6": "image {}", "SenseNova U1.6": "image {}", "GPT Image 2.6": "image {}",
            "Nano Banana Pro": "image {}", "Nano Banana 3": "image {}", "Wan 3.0": "Image {}",
            "HappyWan": "@Image{}", "Muse Video 2": "@Image{}", "Seedance 2.0": "@Image{}", "Seedance 2.5": "@Image{}",
            "Seedance 2.6": "@Image {}",
        }
        for variant in ("T2V / FL2V", "Ref2V", "Pika", "Singularity"):
            targets["MiniMax H3 - " + variant] = "<Picture {}>"
        self.assertEqual(set(targets), set(guides.GUIDE_OPTIONS) - {"None"})
        images = {name: SimpleNamespace(ndim=4, shape=(1, 8, 8, 3)) for name in ("image10", "image2")}
        self.settings["negative_prompt"] = True
        for guide, pattern in targets.items():
            with self.subTest(guide=guide):
                start = 0 if guide == "FLUX 3 Image Klein" else 1
                first, second = pattern.format(start), pattern.format(start + 1)
                answer = 'Use @image10 with @image2. Print "@image2".' + "\nNegative prompt: artifacts from @image10"
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                output = self.execute(prompt_guide=guide, images=images)
                self.assertEqual(output.result[0], f'Use {second} with {first}. Print "@image2".')
                self.assertEqual(output.result[2], f"artifacts from {second}")
                self.assertIn(f"@image10 corresponds to {second}", self.post.call_args.kwargs["json"]["messages"][0]["content"])

    def test_reference_batches_and_literal_copy_in_json(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        self.settings.update(json_output=True, negative_prompt=True)
        images = {"image2": SimpleNamespace(ndim=4, shape=(2, 8, 8, 3)),
                  "image10": SimpleNamespace(ndim=4, shape=(1, 8, 8, 3))}
        literal = ' Print "@image2", “the first image” and keep the image 1:1 crop. a@image2.org https://x.test/?id=@image2'
        answer = {"prompt": "Use @image10 with @image2 image 2/2 and image 1." + literal, "negative_prompt": "blur in @image2"}
        self.response.json.return_value = {"choices": [{"message": {"content": json.dumps(answer)}}]}
        for idea, pattern in (("Combine them", "<image{}>"), ("For Alibaba Model Studio", "image {}")):
            result = self.execute(prompt_guide="Qwen Image 2.1", prompt_idea=idea, images=images)
            one, two, three = (pattern.format(i) for i in (1, 2, 3))
            self.assertEqual(json.loads(result.result[0])["prompt"], f"Use {three} with {two} and {one}." + literal)
            self.assertEqual(result.result[2], f"blur in {one} and {two}")
            self.assertIn(f"@image10 corresponds to {three}.", self.post.call_args.kwargs["json"]["messages"][0]["content"])

        answer = {"@image2": [{"desc": "Use @image10", "text": "@image10", "bbox": [1, 2, 3, 4]}],
                  "negative_prompt": "blur in @image2 image 1/2"}
        self.response.json.return_value = {"choices": [{"message": {"content": json.dumps(answer)}}]}
        result = self.execute(prompt_guide="FLUX.2 Klein 9B", images=images)
        self.assertEqual(json.loads(result.result[0]), {"@image2": [{"desc": "Use image 3", "text": "@image10", "bbox": [1, 2, 3, 4]}]})
        self.assertEqual(result.result[2], "blur in image 1")

    def test_video_reference_formats_preserve_existing_native_labels(self):
        names = ("audio6", "image2", "audio3", "video4", "image10")
        for guide, expected in (
            ("Wan 3.0", "Image 2 Video 1 Audio 3 Audio 2"),
            ("MiniMax H3 - Ref2V", "<Picture 2> <Video 1> <Audio 3> <Audio 2>"),
            ("Seedance 2.5", "@Image2 @Video1 @Audio3 @Audio2"),
            ("HappyWan", "@Image2 @Video1 @Audio3 @Audio2"),
        ):
            mapping = guides.reference_map(guide, names, audio_counts={"audio3": 2, "audio6": 1})
            raw = "@image10 @video4 @audio6 @audio3 audio 2/2"
            text, negative = guides.translate_references(guide, mapping, raw + " " + expected, raw, False)
            self.assertEqual((text, negative), (expected + " " + expected, expected))

    def test_layout_descriptions_translate_but_user_text_and_boxes_are_literal(self):
        images = {"image2": SimpleNamespace(ndim=4, shape=(1, 8, 8, 3))}
        bbox = [90, 100, 200, 700]
        layout = [{"type": "text", "bbox": bbox, "text": "@image2", "desc": "Headline"}]
        answer = {"caption": "Use @image2.", "background": "Sky", "elements": [{"desc": "Color from @image2."}]}
        self.response.json.return_value = {"choices": [{"message": {"content": json.dumps(answer)}}]}
        result = self.execute(prompt_guide="Ideogram 4.6", layout_elements=layout, images=images)
        obj = json.loads(result.result[0])
        self.assertEqual(obj["high_level_description"], "Use image 1.")
        row = obj["compositional_deconstruction"]["elements"][0]
        self.assertEqual((row["desc"], row["text"], row["bbox"]), ("Color from image 1.", "@image2", bbox))

    def test_flux2_klein_uses_transport_order_and_opt_in_structured_output(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        guide = "FLUX.2 Klein 9B"
        images = {
            "image10": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)),
            "image2": SimpleNamespace(ndim=4, shape=(2, 5, 7, 3)),
        }
        for use_json, answer in (
            (False, "Place the cup from the first image on the table in the third image."),
            (True, '{"instruction":"Place the cup from the first image on the table in the third image.","preserve":"Keep the table and crop."}'),
        ):
            with self.subTest(json_output=use_json):
                self.settings["json_output"] = use_json
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                idea = "Put the cup from the first member of @image2 on the table in @image10."
                if use_json:
                    idea += " Return structured JSON."
                result = self.execute(prompt_idea=idea, prompt_guide=guide, images=images)
                system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                self.assertIn("@image2 image 1/2 corresponds to image 1.", system)
                self.assertIn("@image2 image 2/2 corresponds to image 2.", system)
                self.assertIn("@image10 corresponds to image 3.", system)
                self.assertIn("standalone prompt", system)
                self.assertNotIn("@imageN corresponds to image N", system)
                self.assertEqual("## Optional structured JSON" in system, use_json)
                expected = answer.replace("the first image", "image 1").replace("the third image", "image 3")
                self.assertEqual(json.loads(result.result[0]) if use_json else result.result[0], json.loads(expected) if use_json else expected)

        self.settings["json_output"] = False
        self.response.json.return_value = {"choices": [{"message": {"content": "A watercolor of a harbor."}}]}
        self.execute(prompt_guide=guide, videos={"video1": object()})
        system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
        self.assertIn("T2I by default", system)
        self.assertNotIn("video1", system)

    def test_image_guides_require_one_nonempty_json_prompt(self):
        self.settings["json_output"] = True
        for guide in ("SenseNova U1.6", "FLUX 3 Image Klein", "Nano Banana 3", "GPT Image 2.6"):
            for answer in ('{}', '{"prompt":null}', '{"prompt":42}', '{"prompt":[]}', '{"prompt":"  "}',
                           '{"other":"hi"}', '{"prompt":"hi","extra":1}', '{"prompt":"hi","prompt":"bye"}'):
                with self.subTest(guide=guide, answer=answer), self.assertRaisesRegex(RuntimeError, "prompt"):
                    self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                    self.execute(prompt_guide=guide)

    def test_sensenova_flattens_lines_before_preview_and_history(self):
        self.settings["context_window"] = 4096
        for structured in (False, True):
            self.settings["json_output"] = structured
            prompt = 'Replace "A  B" with "東京".\r\n \n  Keep the border.'
            expected = 'Replace "A  B" with "東京". Keep the border.'
            answer = json.dumps({"prompt": prompt}) if structured else prompt
            self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
            result = self.execute(prompt_guide="SenseNova U1.6")
            text = result.result[0]
            self.assertEqual(json.loads(text)["prompt"] if structured else text, expected)
            self.assertNotIn("\n", text)
            self.assertEqual(result.ui["text"][0], text)
            self.assertEqual(json.loads(result.result[1])["output_chars"], len(text))
            self.execute(prompt_guide="SenseNova U1.6")
            self.assertEqual(self.post.call_args.kwargs["json"]["messages"][-2]["content"], text)

    def test_flux3_layout_validation_in_plain_and_json_output(self):
        images = {"image10": SimpleNamespace(ndim=4, shape=(2, 5, 7, 3))}
        cup = {"id": "cup_1", "bbox": [0, 100, 900, 1000], "desc": "A blue cup."}
        move = {"id": "cup_1", "from": "ref_image_1", "src_bbox": cup["bbox"], "tgt_bbox": [20, 40, 70, 90], "desc": cup["desc"]}
        for structured in (False, True):
            self.settings["json_output"] = structured

            def run(prompt):
                answer = json.dumps({"prompt": prompt}) if structured else prompt
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                result = self.execute(prompt_guide="FLUX 3 Image Klein", images=images)
                self.assertEqual(result.result[0], answer)

            run('A sign reads "<cup_1>" beside a label reading "[{}]".')
            run("A cup <cup_1>. " + json.dumps([cup]))
            run("Move <cup_1> from <ref_image_1>. " + json.dumps([move]))
            run("Remove <cup_1> from <ref_image_1>. " + json.dumps([{**move, "tgt_bbox": None}]))
            run("Add <cup_1>. " + json.dumps([{**move, "from": "target", "src_bbox": None}]))
            with self.assertRaisesRegex(RuntimeError, "FLUX"):
                run("Move <cup_1> from <ref_image_0>. " + json.dumps([move]))
            for prompt in ("A cup <cup_1>.", "A cup <cup_1>. [{", "A cup <cup_1>. []",
                           "A cup. " + json.dumps([cup]), "A cup <cup_1> <cup_1>. " + json.dumps([cup])):
                with self.subTest(prompt=prompt), self.assertRaisesRegex(RuntimeError, "FLUX"):
                    run(prompt)
            for rows in ([cup, cup], [{**cup, "id": "cup_2"}], [{**cup, "desc": ""}], [None],
                         [{"id": "cup_1"}], [{**move, "from": "target", "src_bbox": None, "tgt_bbox": None}],
                         [{**move, "from": "ref_image_2"}], [{**move, "from": "target"}], [{**move, "src_bbox": None}]):
                with self.subTest(rows=rows), self.assertRaisesRegex(RuntimeError, "FLUX"):
                    run("A cup <cup_1>. " + json.dumps(rows))
            for box in ([0, 1, 2], [-1, 0, 3, 4], [0, 0, 1, 1001], [2, 1, 1, 3], [0, 2, 3, 2], [False, 0, 3, 4], [0.5, 0, 3, 4]):
                with self.subTest(box=box), self.assertRaisesRegex(RuntimeError, "FLUX"):
                    run("A cup <cup_1>. " + json.dumps([{**cup, "bbox": box}]))

    def test_flux3_requested_reference_tags_use_a_multi_image_box_edit(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        guide = "FLUX 3 Image Klein"
        prompt = "Place the vase <vase_1> from <ref_image_0> on the table <table_1> from <ref_image_1>. " + json.dumps([
            {"id": "vase_1", "from": "ref_image_0", "src_bbox": [240, 380, 760, 620], "tgt_bbox": [335, 535, 645, 665], "desc": "Clear vase."},
            {"id": "table_1", "from": "ref_image_1", "src_bbox": [625, 75, 920, 925], "tgt_bbox": [625, 75, 920, 925], "desc": "Low walnut table."},
        ])
        images = {
            "image10": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)),
            "image2": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)),
        }
        idea = "Move the vase from @image2 onto the table in @image10. Use <ref_image_0> and <ref_image_1> tags."
        for structured in (False, True):
            with self.subTest(json_output=structured):
                self.settings["json_output"] = structured
                answer = json.dumps({"prompt": prompt}) if structured else prompt
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                output = self.execute(prompt_guide=guide, prompt_idea=idea, images=images)
                messages = self.post.call_args.kwargs["json"]["messages"]
                self.assertEqual(messages[-1]["content"], idea)
                self.assertIn("@image2 corresponds to <ref_image_0>.", messages[0]["content"])
                self.assertIn("@image10 corresponds to <ref_image_1>.", messages[0]["content"])
                self.assertIn("even without boxes", messages[0]["content"])
                self.assertEqual(output.result[0], answer)

    def test_flux3_multi_reference_caption_and_numeric_fallback(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        guide = "FLUX 3 Image Klein"
        images = {name: SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)) for name in ("image10", "image2")}
        copy = ' Preserve "the first image", “image 2” and the image 1:1 crop.'
        expected = "Use <ref_image_1> with <ref_image_0>." + copy
        for structured in (False, True):
            self.settings.update(json_output=structured, negative_prompt=True)
            for sources in ("the second image with the first image", "Image 2 with image 1",
                            "@image10 with @image2", "ref_image_1 with ref_image_0",
                            "<ref_image_1> with <ref_image_0>"):
                prompt = f"Use {sources}." + copy
                negative = "the first image"
                answer = json.dumps({"prompt": prompt, "negative_prompt": negative}) if structured else prompt + "\nNegative prompt: " + negative
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                result = self.execute(prompt_guide=guide, images=images, negative_before_info=True)
                text, exclusions, info = result.result
                self.assertEqual(json.loads(text)["prompt"] if structured else text, expected)
                self.assertEqual(result.ui["text"], [text])
                self.assertEqual(exclusions, negative)
                self.assertEqual(json.loads(info)["output_chars"], len(text))
        self.assertEqual(guides.finalize_image_prompt(guide, "Use the second image with the first image.", False, {}),
                         "Use image 2 with image 1.")
        self.assertEqual(guides.finalize_image_prompt(guide, "Use @image2 image 2/2 with @image10.", False,
                                                     {"image10": (1, 5, 7), "image2": (2, 5, 7)}),
                         "Use <ref_image_1> with <ref_image_2>.")
        with self.assertRaisesRegex(RuntimeError, "unavailable source"):
            guides.finalize_image_prompt(guide, "Use <ref_image_2>.", False, {"image1": (2, 5, 7)})

    def test_ideogram_chooses_one_caption_format_and_keeps_negative_output_separate(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        guide = "Ideogram 4.6"
        self.assertEqual([name for name in guides.get_guide_options() if name.startswith(guide)], [guide])
        images = {
            "image10": SimpleNamespace(ndim=4, shape=(1, 5, 7, 3)),
            "image2": SimpleNamespace(ndim=4, shape=(2, 5, 7, 3)),
        }
        t2i = {"compositional_deconstruction": {"background": "Blue sky above a ferry.", "elements": []}}
        edit = {"instruction_caption": {
            "high_level_instruction": "Replace the title in image 3.",
            "content_change_instructions": [{"type": "text_reference:text_modify", "desc": 'Use "SPRING MENU" in image 3.'}],
            "content_that_stay_the_same": [],
            "style_change_instructions": [],
            "style_that_stay_the_same": [],
        }}
        for idea, caption, plain, refs in (
            ("Create a poster of a night ferry.", t2i, "A poster of a night ferry.", {}),
            ("Use @image2 for inspiration only. Write a standalone ferry poster.", t2i, "A poster of a night ferry.", images),
            ("Replace the title in @image10 with SPRING MENU.", edit, 'Replace the title in image 3 with "SPRING MENU".', images),
        ):
            for enabled in (False, True):
                for negative in (False, True):
                    with self.subTest(idea=idea, json_output=enabled, negative=negative):
                        self.settings.update(json_output=enabled, negative_prompt=negative)
                        if enabled:
                            answer = json.dumps({**caption, **({"negative_prompt": "stray letters"} if negative else {})})
                        else:
                            answer = plain + ("\nNegative prompt: stray letters" if negative else "")
                        self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                        result = self.execute(prompt_guide=guide, prompt_idea=idea, images=refs)
                        system, user = self.post.call_args.kwargs["json"]["messages"]
                        self.assertEqual(user["content"], idea)
                        self.assertIn("Choose standalone generation or reference-guided editing from the Prompt Idea", system["content"])
                        for key in ("## JSON output", "instruction_caption", "compositional_deconstruction"):
                            self.assertEqual(key in system["content"], enabled)
                        self.assertEqual("@image2 image 2/2 corresponds to image 2." in system["content"], bool(refs))
                        self.assertEqual("@image10 corresponds to image 3." in system["content"], bool(refs))
                        self.assertEqual(json.loads(result.result[0]) if enabled else result.result[0], caption if enabled else plain)
                        self.assertEqual(result.ui.get("negative_prompt"), ["stray letters"] if negative else None)

    def test_ideogram_rejects_mixed_and_incomplete_json_and_respects_plain_mode(self):
        guide = "Ideogram 4.6"
        for enabled, answer, error in (
            (True, '{"compositional_deconstruction":{"background":"Night sky"}}', "elements array"),
            (True, '{"instruction_caption":{}}', "five ordered edit fields"),
            (True, '{"instruction_caption":{},"compositional_deconstruction":{"background":"Sky","elements":[]}}', "five ordered edit fields"),
            (False, '```json\n{"compositional_deconstruction":{"background":"Night sky","elements":[]}}\n```', "JSON output was disabled"),
        ):
            with self.subTest(json_output=enabled, answer=answer):
                self.settings["json_output"] = enabled
                self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                with self.assertRaisesRegex(RuntimeError, error):
                    self.execute(prompt_guide=guide)

    def test_new_image_guides_replace_only_the_old_gpt_image_option(self):
        options = guides.get_guide_options()
        self.assertNotIn("GPT Image 2.5", options)
        self.assertIn("Nano Banana Pro", options)
        for guide in ("Nano Banana 3", "GPT Image 2.6"):
            self.assertEqual(options.count(guide), 1)
            self.assertIn(guide, guides.GUIDE_SOURCES)
            self.response.json.return_value = {"choices": [{"message": {"content": '{"prompt":"A blue cup."}'}}]}
            with self.assertRaisesRegex(RuntimeError, "JSON output was disabled"):
                self.execute(prompt_guide=guide)

    def test_rewritten_image_guides_keep_negative_output_separate(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        prompt = 'A pale mug with the words "TEA HOUSE".'
        flux_box = 'A mug <mug_1>. [{"id":"mug_1","bbox":[200,240,840,750],"desc":"Pale ceramic mug."}]'
        answers = {
            "FLUX.2 Klein 9B": {"prompt": prompt},
            "FLUX 3 Image Klein": {"prompt": flux_box},
            "Qwen Image 2.1": {"prompt": prompt},
            "Nano Banana 3": {"prompt": prompt},
            "GPT Image 2.6": {"prompt": prompt},
            "MiniMax H3 - Image": {"expanded_caption": prompt, "aspect_ratio": "1:1"},
        }

        for guide, main in answers.items():
            plain = flux_box if guide == "FLUX 3 Image Klein" else prompt
            for enabled in (False, True):
                with self.subTest(guide=guide, json_output=enabled):
                    self.settings.update(json_output=enabled, negative_prompt=True)
                    reply = json.dumps({**main, "negative_prompt": "stray lettering, glare"}) if enabled else plain + "\nNegative prompt: stray lettering, glare"
                    self.response.json.return_value = {"choices": [{"message": {"content": reply}}]}
                    output = self.execute(prompt_guide=guide)
                    self.assertEqual(json.loads(output.result[0]) if enabled else output.result[0], main if enabled else plain)
                    self.assertEqual(output.ui["negative_prompt"], ["stray lettering, glare"])
                    system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                    self.assertIn('"negative_prompt"' if enabled else "Negative prompt: ", system)

    def test_aspect_ratio_uses_only_opted_in_dimensions_or_selected_reference(self):
        images = {"image2": SimpleNamespace(ndim=4, shape=(1, 900, 1200, 3))}
        for settings, expected in (
            ({}, None),
            ({"layout_width": 1920, "layout_height": 1080}, None),
            ({"layout_width": 1920, "layout_height": 1080, "use_layout_aspect_ratio": True}, "16:9"),
            ({"use_layout_aspect_ratio": True}, "1:1"),
            ({"aspect_reference": "@image2"}, "4:3"),
            ({"aspect_reference": "Image2"}, "4:3"),
            ({"aspect_reference": "None"}, None),
            ({"aspect_reference": "21:9"}, "21:9"),
            ({"aspect_reference": "9:16"}, "9:16"),
            ({"aspect_reference": "9:16", "use_layout_aspect_ratio": True}, "1:1"),
            ({"aspect_reference": "image2", "use_layout_aspect_ratio": True}, "1:1"),
        ):
            with self.subTest(settings=settings):
                self.execute(images=images, **settings)
                system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                if expected:
                    self.assertIn(f"Compose for a {expected} width-to-height ratio", system)
                else:
                    self.assertNotIn("Output framing context", system)
                if expected in ("21:9", "9:16"):
                    self.assertNotIn("pixels", system)
        for value in ("0:4", "4:-3", "1:2:3", "4:3 extra"):
            with self.assertRaisesRegex(ValueError, "width:height"):
                self.execute(aspect_reference=value)
        with self.assertRaisesRegex(ValueError, "connected IMAGE socket"):
            self.execute(aspect_reference="image10", images=images)
        with self.assertRaisesRegex(ValueError, "positive width and height"):
            self.execute(use_layout_aspect_ratio=True, layout_height=0)

    def test_aspect_context_keeps_native_boxes_and_user_text_in_plain_mode(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        self.settings["negative_prompt"] = True
        bbox = [125, 90, 350, 820]
        layout = [{"type": "text", "bbox": bbox, "text": "User's text", "desc": "Headline"}]
        answer = {"caption": "A poster with <layout_1>.", "elements": [{"desc": "Large lettering."}], "negative_prompt": "blur"}
        self.response.json.return_value = {"choices": [{"message": {"content": json.dumps(answer)}}]}
        result = self.execute(prompt_guide="FLUX 3 Image Klein", layout_elements=layout,
                              layout_width=1296, layout_height=768, use_layout_aspect_ratio=True)
        body = self.post.call_args.kwargs["json"]
        self.assertIn("27:16 width-to-height ratio", body["messages"][0]["content"])
        self.assertIn("response_format", body)
        self.assertTrue(result.result[0].startswith("A poster with <layout_1>. "))
        row = json.loads(result.result[0].split(". ", 1)[1])[0]
        self.assertEqual(row["bbox"], bbox)
        self.assertIn("User's text", row["desc"])
        self.assertEqual(result.result[2], "blur")

    def test_seedance_26_uses_target_labels_without_rewriting_spoken_or_subtitled_tags(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        images = {"image2": SimpleNamespace(ndim=4, shape=(2, 8, 8, 3)),
                  "image10": SimpleNamespace(ndim=4, shape=(1, 8, 8, 3))}
        audio = {"audio5": {"waveform": SimpleNamespace(shape=(1, 1, 8))}}
        copy = " At 00:03 she says in English {Find @image10} 〖@image10〗 <click> (strings)."
        for idea, image, video, voice in (
            ("Replicate the motion of @video4.", "@Image 3", "@Video 1", "@Audio 1"),
            ("For fal.ai, edit @video4.", "@Image3", "@Video1", "@Audio1"),
            ("For Replicate, extend @video4.", "[Image3]", "[Video1]", "[Audio1]"),
        ):
            for structured in (False, True):
                with self.subTest(idea=idea, structured=structured):
                    self.settings.update(json_output=structured, negative_prompt=True)
                    raw = "Use @image10, camera from @video4 and voice from @audio5." + copy
                    answer = json.dumps({"prompt": raw, "negative_prompt": "drift from @image10"}) if structured else raw + "\nNegative prompt: drift from @image10"
                    self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                    output = self.execute(prompt_guide="Seedance 2.6", prompt_idea=idea, images=images, videos={"video4": object()}, audios=audio)
                    system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                    self.assertIn(f"@image10 corresponds to {image}.", system)
                    self.assertIn(f"@video4 corresponds to {video}.", system)
                    self.assertIn(f"@audio5 corresponds to {voice}.", system)
                    text = json.loads(output.result[0])["prompt"] if structured else output.result[0]
                    self.assertEqual(text, f"Use {image}, camera from {video} and voice from {voice}." + copy)
                    self.assertEqual(output.result[2], f"drift from {image}")
                    mapping = guides.reference_map("Seedance 2.6", ("image2", "image10", "video4", "audio5"),
                                                   image_shapes={"image2": (2, 8, 8)}, prompt_idea=idea)
                    aliases = "@Image3 @Video 1 [Audio1]"
                    self.assertEqual(guides.translate_references("Seedance 2.6", mapping, aliases, "", False)[0],
                                     f"{image} {video} {voice}")

    def test_seedance_26_without_media_and_output_contract(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        guide = "Seedance 2.6"
        self.assertEqual(guides.get_guide_options().count(guide), 1)
        self.assertTrue(guides.GUIDE_SOURCES[guide])
        self.execute(prompt_guide=guide)
        system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
        self.assertIn("No media are connected", system)
        self.assertNotIn("@Image", system)
        for structured, answer in ((True, '{"shots":[]}'), (False, '{"prompt":"Cut to black."}')):
            self.settings["json_output"] = structured
            self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
            with self.assertRaisesRegex(RuntimeError, "Seedance 2.6"):
                self.execute(prompt_guide=guide)

    def test_video_guides_map_each_modality_and_honor_output_toggles(self):
        namespace["combine_system_prompt"] = guides.combine_system_prompt
        pictures = {"image10": SimpleNamespace(ndim=4, shape=(1, 8, 8, 3)), "image2": SimpleNamespace(ndim=4, shape=(2, 8, 8, 3))}
        videos = {"video4": object(), "video2": object()}
        audios = {"audio4": {"waveform": SimpleNamespace(shape=(2, 1, 8))}, "audio5": {"waveform": SimpleNamespace(shape=(1, 1, 8))}}
        idea = "Use @video4 for motion and the voice from @audio5. Do not add dialogue."
        prompt = "Use @Video2 for motion and @Audio3 for voice characteristics. Leave dialogue unspecified."
        for guide in ("HappyWan", "Muse Video 2"):
            self.assertEqual(guides.get_guide_options().count(guide), 1)
            for structured in (False, True):
                with self.subTest(guide=guide, json_output=structured):
                    self.settings.update(json_output=structured, negative_prompt=True)
                    answer = json.dumps({"prompt": prompt, "negative_prompt": "flicker"}) if structured else prompt + "\nNegative prompt: flicker"
                    self.response.json.return_value = {"choices": [{"message": {"content": answer}}]}
                    output = self.execute(prompt_guide=guide, prompt_idea=idea, images=pictures, videos=videos, audios=audios)
                    system = self.post.call_args.kwargs["json"]["messages"][0]["content"]
                    self.assertIn("@image10 corresponds to @Image3.", system)
                    self.assertIn("@video4 corresponds to @Video2.", system)
                    self.assertIn("@audio4 audio 2/2 corresponds to @Audio2.", system)
                    self.assertIn("@audio5 corresponds to @Audio3.", system)
                    self.assertEqual(json.loads(output.result[0])["prompt"] if structured else output.result[0], prompt)
                    self.assertEqual(output.result[2], "flicker")

    def test_info_contains_no_credentials_session_or_prompt_contents(self):
        output = self.execute(images={"image1": object(), "image2": None}, videos={"video1": object()})
        info_text = output.result[1]
        for secret in ("private-api-key", "PRIVATE_KEY_ENV", "private prompt idea", "private system prompt", "private-session-uuid", "generated output"):
            self.assertNotIn(secret, info_text)
        info = json.loads(info_text)
        self.assertEqual(info["media"], {"image_sockets": 1, "video_sockets": 1, "audio_sockets": 0})

    def test_context_info_tracks_history_and_new_generation(self):
        self.settings["context_window"] = 1024
        self.execute()
        second = json.loads(self.execute(prompt_idea="next").result[1])
        self.assertEqual(second["context"]["history_turns_sent"], 1)
        self.assertEqual(second["context"]["history_turns_remembered"], 2)
        self.assertEqual(second["context"]["turn_in_retained_context"], 2)
        fresh = json.loads(self.execute(context_reset=1).result[1])
        self.assertEqual(fresh["context"]["history_turns_sent"], 0)
        self.assertEqual(fresh["context"]["history_turns_remembered"], 1)
        self.assertEqual(fresh["context"]["reset_index"], 1)

    def test_local_unknown_random_seed_and_usage_are_not_fabricated(self):
        self.settings.update(provider="ComfyUI Local", seed=-1)
        info = json.loads(self.execute().result[1])
        self.assertEqual(info["model"], "connected CLIP")
        self.assertIsNone(info["provider_usage"])
        self.assertIsNone(info["seed"]["effective"])
        self.assertFalse(info["seed"]["sent"])
        self.assertIsNone(info["endpoint"])

    def test_local_model_name_comes_from_connected_clip_loader(self):
        self.settings["provider"] = "ComfyUI Local"
        for loader_type, model in (("CLIPLoader", "gemma_4.safetensors"), ("CLIPLoaderGGUF", "Qwen3-Q4_K_M.gguf")):
            with self.subTest(loader=loader_type):
                self.hidden.prompt = {
                    "generator": {"inputs": {"clip": ["loader", 0]}},
                    "loader": {"class_type": loader_type, "inputs": {"clip_name": model, "type": "gemma4"}},
                    "unconnected": {"inputs": {"clip_name": "wrong-model.safetensors"}},
                }
                output = self.execute(clip=object())
                self.assertEqual(json.loads(output.result[1])["model"], model)
                self.assertNotIn("wrong-model", output.result[1])

    def test_local_model_name_follows_clip_through_patching_nodes(self):
        self.settings["provider"] = "ComfyUI Local"
        self.hidden.prompt = {
            "generator": {"inputs": {"clip": ["patch", 1]}},
            "patch": {"inputs": {"clip": ["loader", 0], "lora_name": "adapter.safetensors"}},
            "loader": {"inputs": {"clip_name": "models/gemma_4.safetensors"}},
        }
        self.assertEqual(json.loads(self.execute(clip=object()).result[1])["model"], "models/gemma_4.safetensors")

    def test_local_unknown_loader_and_cyclic_links_keep_fallback(self):
        self.settings["provider"] = "ComfyUI Local"
        for inputs in ({}, {"clip": ["loader", 0]}):
            with self.subTest(inputs=inputs):
                self.hidden.prompt = {
                    "generator": {"inputs": {"clip": ["loader", 0]}},
                    "loader": {"inputs": inputs},
                }
                self.assertEqual(json.loads(self.execute(clip=object()).result[1])["model"], "connected CLIP")

    def test_ollama_usage_and_stop_text_redaction(self):
        self.settings["provider"] = "Ollama"
        namespace["parse_stop_sequences"] = lambda value: ["private-stop-text"]
        self.response.json.return_value = {"message": {"content": "generated output"}, "prompt_eval_count": 20, "eval_count": 5, "prompt_eval_cached_count": 7, "done_reason": "stop"}
        output = self.execute()
        info = json.loads(output.result[1])
        self.assertEqual(info["provider_usage"], {"input_tokens": 20, "output_tokens": 5, "cached_input_tokens": 7, "total_tokens": 25})
        self.assertEqual(info["finish_reason"], "stop")
        self.assertEqual(self.post.call_args.kwargs["json"]["options"]["stop"], ["private-stop-text"])
        self.assertNotIn("private-stop-text", output.result[1])

    def test_lm_studio_native_usage_and_unsupported_seed(self):
        self.settings["provider"] = "LM Studio"
        self.response.json.return_value = {"output": [{"type": "message", "content": "generated output"}], "stats": {"input_tokens": 20, "total_output_tokens": 5, "reasoning_output_tokens": 2, "unexpected_secret": "private"}}
        info = json.loads(self.execute().result[1])
        self.assertEqual(info["provider_usage"], {"input_tokens": 20, "output_tokens": 5, "reasoning_tokens": 2, "total_tokens": 25})
        self.assertFalse(info["seed"]["sent"])
        self.assertNotIn("seed", info["parameters_sent"])

    def test_malformed_provider_metadata_does_not_escape_into_info(self):
        self.response.json.return_value["usage"] = {"prompt_tokens": "secret", "completion_tokens": -3, "total_tokens": True, "system_prompt": "private"}
        self.response.json.return_value["choices"][0]["finish_reason"] = "secret arbitrary server text"
        info = json.loads(self.execute().result[1])
        self.assertIsNone(info["provider_usage"])
        self.assertIsNone(info["finish_reason"])

    def test_legacy_public_generate_still_returns_one_text_value(self):
        self.assertEqual(namespace["generate"](None, provider="OpenAI-compatible", model="test", prompt_idea="idea", system_prompt="system"), ("generated output",))


if __name__ == "__main__":
    unittest.main()
