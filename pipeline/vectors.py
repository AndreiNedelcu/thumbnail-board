"""What the pictures look like, as vectors. Three models that see different things:
siglip2 (what is in it, shares its space with text), csd (style), dinov2 (composition: the whole + a 2x3 grid of regions)."""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import torch
import torch.nn.functional as F
from huggingface_hub import snapshot_download, try_to_load_from_cache
from PIL import Image

DEV = "mps" if torch.backends.mps.is_available() else "cpu"
HALF = torch.float16 if DEV == "mps" else torch.float32
REPO = {"siglip2": "google/siglip2-so400m-patch14-384", "csd": "yuxi-liu-wired/CSD", "dinov2": "facebook/dinov2-with-registers-large"}


def folder(model):
    """The model's folder in the Hugging Face cache; only the weights and settings are ever downloaded."""
    here = isinstance(try_to_load_from_cache(REPO[model], "model.safetensors"), str)
    return snapshot_download(REPO[model], allow_patterns=["model.safetensors", "*.json"], local_files_only=here)


def pixels(images, size, mean, std):
    x = torch.stack([torch.from_numpy(np.asarray(i.resize(size, Image.BICUBIC)).copy()).permute(2, 0, 1) for i in images]).float() / 255
    return (x - torch.tensor(mean).view(1, 3, 1, 1)) / torch.tensor(std).view(1, 3, 1, 1)


class Siglip2:
    def __init__(self):
        from transformers import AutoModel, AutoProcessor
        self.m = AutoModel.from_pretrained(folder("siglip2"), dtype=HALF).to(DEV).eval()
        self.p = AutoProcessor.from_pretrained(folder("siglip2"))

    def images(self, images):
        out = self.m.get_image_features(**self.p(images=images, return_tensors="pt").to(DEV, HALF))
        return F.normalize((out if torch.is_tensor(out) else out.pooler_output).float(), dim=-1)

    @torch.inference_mode()
    def texts(self, texts, batch=64):
        out = []
        for k in range(0, len(texts), batch):
            t = self.p(text=[x.lower() for x in texts[k:k + batch]], padding="max_length", max_length=64, truncation=True, return_tensors="pt").to(DEV)
            v = self.m.get_text_features(**t)
            out.append(F.normalize((v if torch.is_tensor(v) else v.pooler_output).float(), dim=-1).cpu())
        return torch.cat(out).numpy()


class Csd:
    def __init__(self):
        import open_clip
        from safetensors.torch import load_file
        weights = load_file(folder("csd") + "/model.safetensors")
        v = open_clip.create_model("ViT-L-14-quickgelu", pretrained=None).visual
        body = {k[9:]: x for k, x in weights.items() if k.startswith("backbone.")}; body.pop("proj", None)
        r = v.load_state_dict(body, strict=False)
        if set(r.missing_keys) - {"proj"}: raise RuntimeError(f"CSD: missing weights {r.missing_keys[:3]}")
        v.proj = None
        self.m, self.style = v.to(DEV).float().eval(), weights["last_layer_style"].float().to(DEV)

    def images(self, images):
        x = pixels(images, (224, 224), (.48145466, .4578275, .40821073), (.26862954, .26130258, .27577711))
        return F.normalize(self.m(x.to(DEV)) @ self.style, dim=-1)


class Dinov2:
    def __init__(self):
        from transformers import AutoModel
        self.m = AutoModel.from_pretrained(folder("dinov2"), dtype=HALF).to(DEV).eval()

    def images(self, images):
        # The frame keeps its 16:9 shape: composition is the point.
        x = pixels(images, (448, 252), (.485, .456, .406), (.229, .224, .225))
        h = self.m(pixel_values=x.to(DEV, HALF)).last_hidden_state.float().cpu()
        grid = h[:, 5:].reshape(len(images), 18, 32, -1).permute(0, 3, 1, 2)
        whole = F.normalize(h[:, 0], dim=-1)
        parts = F.normalize(F.adaptive_avg_pool2d(grid, (2, 3)).flatten(2).transpose(1, 2), dim=-1).flatten(1) / 6 ** .5
        return torch.cat([whole, parts], 1) * .5 ** .5


LOAD = {"siglip2": Siglip2, "csd": Csd, "dinov2": Dinov2}


@torch.inference_mode()
def run(model, jobs, batch=16):
    """model: a loaded one. jobs: [(hash, path)] → yields (hash, float16 bytes or None, error)."""
    def open_(job):
        try: return job[0], Image.open(job[1]).convert("RGB"), None
        except Exception as e: return job[0], None, f"{type(e).__name__}: {e}"
    with ThreadPoolExecutor(6) as pool:
        for k in range(0, len(jobs), batch):
            got = list(pool.map(open_, jobs[k:k + batch]))
            for h, im, e in got:
                if e: yield h, None, e
            good = [(h, im) for h, im, e in got if not e]
            if not good: continue
            X = model.images([im for _, im in good]).cpu().numpy()
            if not np.isfinite(X).all(): raise RuntimeError("a model answered with invalid numbers")
            for (h, _), v in zip(good, X): yield h, v.astype(np.float16).tobytes(), None
