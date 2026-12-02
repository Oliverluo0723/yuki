"""Depth Anything V2 Small（ONNX）估一張圖的深度，存成灰階 PNG：白 = 近，黑 = 遠。

用法：python -I depth.py MODEL INPUT OUTPUT [crop_top]
crop_top：上面先裁掉多少（0–1），要跟習作四裡那張圖的 cropTop 一樣。

需要的東西（第一次）：
  python3 -m venv venv && ./venv/bin/pip install onnxruntime numpy pillow
  模型：https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx（99 MB）
例：./venv/bin/python -I spike4/depth.py model.onnx spike4/tree.png spike4/tree.depth.png 0
"""

import sys

import numpy as np
import onnxruntime as ort
from PIL import Image

SHORT = 644  # 短邊（14 的倍數）；比預設 518 大一點，細節多一點
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def round14(v: float) -> int:
    return max(14, int(round(v / 14)) * 14)


def main() -> None:
    model, src, dst = sys.argv[1:4]
    crop_top = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0

    img = Image.open(src).convert("RGB")
    w, h = img.size
    top = round(h * crop_top)
    img = img.crop((0, top, w, h))
    w, h = img.size

    s = SHORT / min(w, h)
    iw, ih = round14(w * s), round14(h * s)
    x = np.asarray(img.resize((iw, ih), Image.BICUBIC), dtype=np.float32) / 255.0
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]

    sess = ort.InferenceSession(model, providers=["CPUExecutionProvider"])
    name = sess.get_inputs()[0].name
    out = sess.run(None, {name: x})[0]
    d = np.squeeze(out).astype(np.float32)  # 相對的「近」：越大越近

    # 去掉最極端的 1%，拉到 0–1
    lo, hi = np.percentile(d, [1, 99])
    d = np.clip((d - lo) / (hi - lo + 1e-6), 0.0, 1.0)
    Image.fromarray((d * 255).round().astype(np.uint8), "L").save(dst)
    print(f"{src} -> {dst}  input {iw}x{ih}  out {d.shape[1]}x{d.shape[0]}")


if __name__ == "__main__":
    main()
