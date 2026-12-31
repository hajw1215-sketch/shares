"""One local inference call. Input and output are JSON on stdio."""
import base64
import io
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageFont, ImageDraw, ImageChops


def overlaps(spec):
    """Rasterize every label and confirm intersecting ink against the returned pixels."""
    with Image.open(io.BytesIO(base64.b64decode(spec["image"], validate=True)), formats=["WEBP"]) as frame:
        if frame.size != (416, 520) or frame.n_frames != 1:
            raise ValueError("Invalid canvas")
        rgb = frame.convert("RGB")
    labels, issues = [], []
    for kind, color, x, y, size, text in spec["layers"]:
        if kind != "text" or not (8 <= size <= 96 and -4096 <= x <= 4096 and -4096 <= y <= 4096):
            continue
        font = ImageFont.truetype(os.getenv("SHARES_VISION_FONT", "arialbd.ttf"), size)
        mask = Image.new("L", rgb.size)
        ImageDraw.Draw(mask).text((x, y), text, font=font, fill=255, anchor="ls")
        mask = mask.point(lambda v: 255 if v > 128 else 0)
        ink = bytes.fromhex(color[1:])
        for prev, under, other in labels:
            intersect = ImageChops.darker(mask, under)
            box = intersect.getbbox()
            if not box or intersect.histogram()[255] < 10:
                continue
            left, top, right, bottom = box
            zone = (max(0, left-5), max(0, top-5), min(416, right+5), min(520, bottom+5))
            pixels = rgb.crop(zone)
            def count(c):
                return sum(max(abs(a-b) for a, b in zip(px, c)) < 48
                           for px in pixels.get_flattened_data())
            if count(ink) >= 8 and count(other) >= 8:
                issues.append({"labels": [prev, text], "box": list(box),
                               "sharedInk": intersect.histogram()[255]})
            if len(issues) >= 8:
                return issues
        labels.append((text, mask, ink))
    return issues


class SmallFrames:
    """Per-handler options for a single 208-token UI frame on llama-cpp-python 0.3.37."""
    def __init__(self, backend):
        self.backend = backend

    def __getattr__(self, key):
        return getattr(self.backend, key)

    def mtmd_context_params_default(self):
        options = self.backend.mtmd_context_params_default()
        options.image_max_tokens = 256
        options.warmup = False
        return options


def main():
    spec = json.load(sys.stdin)
    if spec.get("measure"):
        print(json.dumps(overlaps(spec)))
        return
    from llama_cpp import Llama
    from llama_cpp.llama_chat_format import MTMDChatHandler

    folder = Path(os.environ["SHARES_VISION_DIR"])
    image = spec.get("image")
    handler = None
    content = spec["prompt"]
    if not image:
        # Derive size constraints for every label from the host font, without
        # passing expected screenshots, project-specific checks or patches.
        bounds = []
        boxes = []
        for kind, _, x, y, size, label in spec["layers"]:
            if kind != "text":
                continue
            try:
                font = ImageFont.truetype(os.getenv("SHARES_VISION_FONT", "arialbd.ttf"), 100)
            except OSError:
                break
            width = font.getlength(label) / 100
            scale = size / 100
            l, t, r, b = font.getbbox(label, anchor="ls")
            left, top, right, bottom = x + l * scale, y + t * scale, x + r * scale, y + b * scale
            for text, x0, y0, x1, y1 in boxes:
                if max(x0, left) < min(x1, right) and max(y0, top) < min(y1, bottom):
                    bounds.append(f"The later label {label!r} must be BELOW the baseline of {text!r}. "
                                  "A positive vertical gap should move downwards. Larger y is lower on the screen. "
                                  "Use the function parameters, without any numeric literals.")
            boxes.append((label, left, top, right, bottom))
            if width and x + width * size > 416:
                margin = x if 0 <= x <= 40 else 0
                limit = int((416 - x - margin) / width)
                bounds.append(f"Text {label!r}: current size {size} overflows. "
                              f"Maximum font size {limit}. Cap the calculated size using Math.min.")
        if bounds:
            content += "\nMeasured font constraints: " + " ".join(bounds)
        if "Rejected:" in content:
            content += "\nYour previous expression failed. Reconsider the operator. Preserve every numeric invariant. Prefer a short expression with only parameters, no magic constants."
    if image:
        handler = MTMDChatHandler(str(folder / "mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf"),
                                  verbose=False, use_gpu=False)
        if spec.get("low_memory"):
            handler._mtmd_cpp = SmallFrames(handler._mtmd_cpp)
        with Image.open(io.BytesIO(base64.b64decode(image, validate=True)), formats=["WEBP"]) as canvas:
            if canvas.size != (416, 520) or canvas.n_frames != 1:
                raise ValueError("Invalid canvas")
            png = io.BytesIO()
            canvas.convert("RGB").save(png, format="PNG")
        data = "data:image/png;base64," + base64.b64encode(png.getvalue()).decode()
        content = [{"type": "image_url", "image_url": {"url": data}},
                   {"type": "text", "text": content}]
    model = Llama(model_path=str(folder / "Qwen3VL-2B-Instruct-Q4_K_M.gguf"),
               chat_handler=handler, chat_format="chatml",
               n_ctx=spec.get("context", 1024 if image else 2048), n_batch=64, flash_attn=True,
               op_offload=False if spec.get("low_memory") else None,
               offload_kqv=not spec.get("low_memory", False),
               n_threads=5, n_threads_batch=5, n_gpu_layers=0,
               seed=177, verbose=True)
    try:
        result = model.create_chat_completion(
            messages=[{"role": "user", "content": content}],
            temperature=0, max_tokens=210,
            response_format={"type": "json_object", "schema": spec["schema"]})
        reply = result["choices"][0]["message"]["content"]
        print(json.dumps(json.loads(reply)))
    finally:
        model.close()


if __name__ == "__main__":
    main()
