# Author: ninjaGurung
# GitHub: https://github.com/ninjaGurung
import base64
from bisect import bisect_left
from io import BytesIO
import math
import re
import wave

import av
import numpy as np
import torch
from PIL import Image

from comfy_api.latest import Types


_TAG = re.compile(r"(?<![\w@])@(image|video|audio)(\d+)(?!\w)")
_MASK_TAG = re.compile(r"(?<![\w@])@(mask(\d+))(?!\w)")
_IMAGE_ONLY = {"Cerebras", "LM Studio", "Ollama", "Groq", "OpenCode"}


def _connected(items, prefix, maximum):
    connected = {}
    for name, value in (items or {}).items():
        if value is None:
            continue
        if name not in {f"{prefix}{i}" for i in range(1, maximum + 1)}:
            raise ValueError(f"Unknown media input {name}. Use {prefix}1 through {prefix}{maximum}.")
        connected[name] = value
    return dict(sorted(connected.items(), key=lambda item: int(item[0][len(prefix):])))


def referenced_masks(prompt, system_prompt, images, masks):
    selected = {}
    for text in (prompt, system_prompt):
        for match in _MASK_TAG.finditer(text):
            name, number = match.groups()
            if (masks or {}).get(name) is None:
                raise ValueError(f"@{name} has no connected mask. Connect it or remove that reference.")
            if (images or {}).get("image" + number) is None:
                raise ValueError(f"@{name} needs its matching @image{number}.")
            selected[name] = masks[name]
    selected = _connected(selected, "mask", 10)
    hints = {}
    for name, mask in selected.items():
        source = "image" + name[4:]
        image = images[source]
        if image.ndim != 4 or image.shape[0] == 0:
            raise ValueError(f"@{source} requires a nonempty IMAGE batch [B,H,W,C].")
        if mask.ndim == 2:
            mask = mask.unsqueeze(0)
        if mask.ndim != 3 or mask.numel() == 0 or mask.shape[0] not in (1, image.shape[0]):
            raise ValueError(f"@{name} needs one nonempty mask or one per @{source} batch member.")
        if mask.shape[1:] != image.shape[1:3]:
            if (mask > 0).any():
                raise ValueError(
                    f"@{name} is {mask.shape[2]}×{mask.shape[1]}. @{source} needs a full-size {image.shape[2]}×{image.shape[1]} mask. "
                    "For a crop, use MaskComposite with the original X/Y on a black mask of the image size."
                )
            # Load Image returns a 64x64 empty mask for images without alpha.
            mask = mask.new_zeros((1, 1, 1))
        locations = [_mask_location(weight) for weight in mask]
        selected[name] = (mask, locations)
        sides = {side for side, _ in locations}
        if len(sides) == 1 and locations[0][0]:
            hints[name] = f"the masked area on the {locations[0][0]} (@{name})"

    # Small vision models can miss a position given only in attachment labels.
    prompt = _MASK_TAG.sub(lambda match: hints.get(match[1], match[0]), prompt)
    return prompt, selected


def _mask_location(weight):
    height, width = weight.shape
    active = weight > 0
    columns = active.any(dim=0).nonzero().flatten()
    if not columns.numel():
        return "", "empty mask"
    rows = active.any(dim=1).nonzero().flatten()
    left, right = int(columns[0]), int(columns[-1]) + 1
    top, bottom = int(rows[0]), int(rows[-1]) + 1
    horizontal = "left" if right <= width / 2 else "right" if left >= width / 2 else ""
    vertical = "upper" if bottom <= height / 2 else "lower" if top >= height / 2 else ""
    side = ""
    if horizontal and vertical:
        side = f"{vertical} {horizontal} quarter"
    elif horizontal or vertical:
        side = f"{horizontal or vertical} half"
    bounds = f"{left / width:.1%} to {right / width:.1%} from left, {top / height:.1%} to {bottom / height:.1%} from top"
    return side, f"red highlight, {side + ', ' if side else ''}bounds {bounds}"


def _image_frames(images, masks):
    for name, image in images.items():
        if image.ndim != 4 or image.shape[0] == 0:
            raise ValueError(f"@{name} requires a nonempty IMAGE batch [B,H,W,C].")
        for index, frame in enumerate(image):
            label = f"@{name}" if image.shape[0] == 1 else f"@{name} image {index + 1}/{image.shape[0]}"
            yield label, frame

    # Keep original picture numbering intact for downstream prompt guides.
    for name, (mask, locations) in (masks or {}).items():
        source = "image" + name[4:]
        image = images[source]
        for index, frame in enumerate(image):
            member = 0 if mask.shape[0] == 1 else index
            weight = mask[member].to(frame).clamp(0, 1)
            # A grayscale background keeps the marker visible even on red objects.
            gray = frame[..., :3].mean(dim=-1, keepdim=True)
            preview = frame.clone()
            preview[..., :3] = torch.lerp(gray, frame.new_tensor([1, 0, 0]), weight.unsqueeze(-1) * 0.65)
            if frame.shape[-1] == 4:
                preview[..., 3] = torch.maximum(frame[..., 3], weight)
            label = f"@{name} on @{source}"
            if image.shape[0] > 1:
                label += f" image {index + 1}/{image.shape[0]}"
            yield f"{label} ({locations[member][1]})", preview


def _image_data(image):
    pixels = image.detach().cpu().float().numpy()
    pixels = np.clip(pixels * 255, 0, 255).astype(np.uint8)
    buffer = BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _audio_data(waveform, sample_rate):
    samples = waveform.detach().cpu().float().numpy()
    samples = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    buffer = BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(samples.shape[0])
        output.setsampwidth(2)
        output.setframerate(int(sample_rate))
        output.writeframes(samples.T.tobytes())
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _video_data(video):
    buffer = BytesIO()
    video.save_to(buffer, format=Types.VideoContainer.MP4, codec=Types.VideoCodec.H264)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _video_frame_counts(images, videos, count, max_per_video=12, masks=None):
    if count > 0 or not videos:
        return {name: count for name in videos}
    pictures = list(images.values()) + [images["image" + name[4:]] for name in masks or {}]
    image_count = sum(image.shape[0] for image in pictures)
    image_pixels = sum(image.shape[0] * image.shape[1] * image.shape[2] for image in pictures)
    frame_share = max(2, (12 - image_count) // len(videos))
    pixel_share = max(0, 6 * 1024 * 1024 - image_pixels) // len(videos)
    counts = {}
    for name, video in videos.items():
        width, height = video.get_dimensions()
        duration_count = max(2, math.ceil(video.get_duration() * 2))
        pixel_count = max(2, pixel_share // max(1, width * height))
        # Soft budgets retain at least two frames when the clip has them.
        counts[name] = max(1, min(duration_count, pixel_count, frame_share, max_per_video, video.get_frame_count()))
    return counts


def _video_frames(video, count, unique=False):
    duration = video.get_duration()
    frame_rate = float(video.get_frame_rate())
    if duration <= 0 or frame_rate <= 0:
        raise ValueError("Video has no readable frames.")
    video = video.as_trimmed(0.0, duration, strict_duration=False)
    if video is None:
        raise ValueError("Video has no readable frames.")
    start_time, _ = video.get_active_trim_window()
    timestamps = []
    with av.open(video.get_stream_source(), mode="r") as container:
        stream = container.streams.video[0]
        start_pts = int(start_time / stream.time_base)
        end_pts = int((start_time + duration) / stream.time_base)
        if start_pts:
            container.seek(start_pts, stream=stream)
        for frame in container.decode(stream):
            if frame.pts < start_pts:
                continue
            if frame.pts >= end_pts:
                break
            timestamps.append(float(frame.pts * stream.time_base) - start_time)
    if not timestamps:
        raise ValueError("Video has no readable frames.")
    frame_interval = 1 / frame_rate
    seen = set()
    for index in range(count):
        target = timestamps[0] + (timestamps[-1] - timestamps[0]) * index / (count - 1) if count > 1 else timestamps[0]
        timestamp = timestamps[min(bisect_left(timestamps, target), len(timestamps) - 1)]
        if unique and timestamp in seen:
            continue
        seen.add(timestamp)
        segment = video.as_trimmed(timestamp, min(frame_interval, duration - timestamp), strict_duration=False)
        if segment is None:
            raise ValueError(f"Could not read video frame at {timestamp:.3f}s.")
        frames = segment.get_components().images
        if frames.shape[0] == 0:
            raise ValueError(f"Could not read video frame at {timestamp:.3f}s.")
        yield timestamp, frames[0]


def add_media(body, provider, prompt_idea, system_prompt, images=None, videos=None, audios=None, video_mode="auto", video_frame_count=0, masks=None):
    images = _connected(images, "image", 10)
    videos = _connected(videos, "video", 4)
    audios = _connected(audios, "audio", 6)
    connected = images | videos | audios
    for prompt in (prompt_idea, system_prompt):
        for match in _TAG.finditer(prompt):
            tag = match.group(1) + match.group(2)
            if tag not in connected:
                raise ValueError(f"@{tag} has no connected media. Connect it or remove that reference.")
    if not connected:
        return
    if video_mode not in ("auto", "native", "frames"):
        raise ValueError("Choose auto, native, or frames for video_mode.")
    if audios and provider in _IMAGE_ONLY:
        raise ValueError(f"{provider} does not accept audio in this node. Use OpenRouter or an audio-capable OpenAI-compatible server.")
    native_video = video_mode == "native" or video_mode == "auto" and provider not in _IMAGE_ONLY
    if videos and native_video and provider in _IMAGE_ONLY:
        raise ValueError(f"{provider} does not accept native video. Choose frames for video_mode.")
    if videos and not native_video and (not isinstance(video_frame_count, int) or video_frame_count < 0):
        raise ValueError("video_frame_count must be 0 (automatic) or a positive integer.")

    parts = [{"type": "text", "text": prompt_idea}]
    ollama_images = []
    labels = []

    def append_image(label, data):
        labels.append(label)
        parts.extend([
            {"type": "text", "text": label},
            {"type": "image_url", "image_url": {"url": "data:image/png;base64," + data}},
        ])
        ollama_images.append(data)

    for label, frame in _image_frames(images, masks):
        append_image(label, _image_data(frame))
    frame_counts = _video_frame_counts(images, videos, video_frame_count, 2 if provider in ("Cerebras", "Groq") else 12, masks) if videos and not native_video else {}
    for name, video in videos.items():
        if native_video:
            parts.extend([
                {"type": "text", "text": f"@{name}"},
                {"type": "video_url", "video_url": {"url": "data:video/mp4;base64," + _video_data(video)}},
            ])
        else:
            for timestamp, frame in _video_frames(video, frame_counts[name], unique=video_frame_count == 0):
                append_image(f"@{name} frame at {timestamp:.3f}s (visual frames only)", _image_data(frame))
    for name, audio in audios.items():
        waveform = audio["waveform"]
        if waveform.ndim != 3 or waveform.shape[0] == 0:
            raise ValueError(f"@{name} requires a nonempty AUDIO batch [B,C,T].")
        for index, member in enumerate(waveform):
            label = f"@{name}" if waveform.shape[0] == 1 else f"@{name} audio {index + 1}/{waveform.shape[0]}"
            parts.extend([
                {"type": "text", "text": label},
                {"type": "input_audio", "input_audio": {"data": _audio_data(member, audio["sample_rate"]), "format": "wav"}},
            ])

    if provider == "LM Studio":
        body["input"] = [
            {"type": "text", "content": part["text"]} if part["type"] == "text"
            else {"type": "image", "data_url": part["image_url"]["url"]}
            for part in parts
        ]
    elif provider == "Ollama":
        user = body["messages"][-1]
        user["content"] = prompt_idea + "\n\nAttachments in order:\n" + "\n".join(labels)
        user["images"] = ollama_images
    else:
        body["messages"][-1]["content"] = parts
