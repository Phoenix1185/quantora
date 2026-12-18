"""Render QUANTORA brand artwork to PNG with headless Chromium.

Usage: python3 scripts/render_brand.py   (run from repo root)
"""
import json
import os
import shutil
import sys
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "packages" / "brand"
SVG = BRAND / "assets" / "svg"
PNG = BRAND / "assets" / "png"
TMP = ROOT / ".brand-tmp"
TOKENS = json.loads((BRAND / "tokens.json").read_text())

C = TOKENS["colors"]


def rgba(hex_color: str, alpha: float) -> str:
    value = hex_color.lstrip("#")
    red, green, blue = (int(value[i : i + 2], 16) for i in (0, 2, 4))
    return f"rgba({red},{green},{blue},{alpha})"


def page(body: str, w: int, h: int, bg: str = "transparent") -> str:
    return f"""<!doctype html><html><head><meta charset="utf-8">
<style>
@font-face {{ font-family: 'Sora'; src: url('sora-var-latin.woff2'); font-weight: 400 800; }}
@font-face {{ font-family: 'Inter'; src: url('inter-var-latin.woff2'); font-weight: 300 800; }}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {w}px; height: {h}px; background: {bg}; overflow: hidden; }}
</style></head><body>{body}</body></html>"""


def mark(size: int) -> str:
    svg = (SVG / "logo-mark.svg").read_text()
    return f'<div style="width:{size}px;height:{size}px">{svg}</div>'


ICON_BG = f"""
background:
  radial-gradient(120% 90% at 20% 0%, {rgba(C['violet'], 0.32)} 0%, {rgba(C['violet'], 0)} 55%),
  radial-gradient(100% 80% at 90% 100%, {rgba(C['mint'], 0.18)} 0%, {rgba(C['mint'], 0)} 60%),
  {C['ink']};
"""


def render():
    TMP.mkdir(exist_ok=True)
    for f in ("sora-var-latin.woff2", "inter-var-latin.woff2"):
        shutil.copy(BRAND / "fonts" / f, TMP / f)
    PNG.mkdir(parents=True, exist_ok=True)

    icon_html = page(
        f'<div style="width:1024px;height:1024px;display:flex;align-items:center;justify-content:center;{ICON_BG}'
        f'position:relative"><div style="filter:drop-shadow(0 0 70px {rgba(C["mint"], 0.38)});width:640px;height:640px">'
        + mark(640)
        + "</div></div>",
        1024,
        1024,
    )
    (TMP / "icon.html").write_text(icon_html)

    banner_html = page(
        f"""<div style="position:relative;width:1600px;height:600px;{ICON_BG}overflow:hidden;font-family:Inter,sans-serif">
  <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,0.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.05) 1px,transparent 1px);background-size:64px 64px;mask-image:linear-gradient(120deg,rgba(0,0,0,0.8),transparent 60%)"></div>
  <div style="position:absolute;left:96px;top:50%;transform:translateY(-50%);width:380px;height:380px">{mark(380)}</div>
  <div style="position:absolute;left:540px;top:150px;font-family:Sora;font-weight:800;font-size:132px;letter-spacing:10px;color:{C['text']};line-height:1">QUANTORA</div>
  <div style="position:absolute;left:548px;top:304px;font-weight:600;font-size:30px;letter-spacing:14px;color:{C['mint']}">AI AGENT</div>
  <div style="position:absolute;left:548px;top:372px;font-size:30px;color:{C['muted']};font-weight:500">{TOKENS['tagline']}</div>
  <div style="position:absolute;left:548px;top:448px;display:flex;gap:14px">
    <span style="padding:12px 22px;border:1px solid {rgba(C['mint'], 0.5)};border-radius:999px;color:{C['mint']};font-weight:600;font-size:22px">Telegram Mini App</span>
    <span style="padding:12px 22px;border:1px solid rgba(255,255,255,0.2);border-radius:999px;color:{C['text']};font-weight:600;font-size:22px">Farm &middot; Tasks &middot; Friends</span>
  </div>
</div>""",
        1600,
        600,
    )
    (TMP / "banner.html").write_text(banner_html)

    og_html = page(
        f"""<div style="position:relative;width:1200px;height:630px;{ICON_BG}overflow:hidden;font-family:Inter,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:36px">
  <div style="width:300px;height:300px;filter:drop-shadow(0 0 60px {rgba(C['mint'], 0.38)})">{mark(300)}</div>
  <div style="font-family:Sora;font-weight:800;font-size:104px;letter-spacing:10px;color:{C['text']};line-height:1">QUANTORA</div>
  <div style="font-weight:600;font-size:28px;letter-spacing:12px;color:{C['mint']}">AI AGENT &middot; TELEGRAM MINI APP</div>
  <div style="font-size:28px;color:{C['muted']}">{TOKENS['tagline']}</div>
</div>""",
        1200,
        630,
    )
    (TMP / "og-image.html").write_text(og_html)

    avatar_html = page(
        f'<div style="width:512px;height:512px;display:flex;align-items:center;justify-content:center;{ICON_BG}">{mark(330)}</div>',
        512,
        512,
    )
    (TMP / "avatar.html").write_text(avatar_html)

    logo_html = page(
        '<div style="width:720px;height:200px;display:flex;align-items:center">'
        + (SVG / "logo.svg").read_text().replace("<svg ", '<svg width="720" height="200" ')
        + "</div>",
        720,
        200,
    )
    (TMP / "logo-horizontal.html").write_text(logo_html)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), args=["--force-color-profile=srgb", "--no-sandbox", "--disable-dev-shm-usage"])
        pg = browser.new_page(device_scale_factor=1)

        def shot(name: str, w: int, h: int, transparent=False):
            pg.set_viewport_size({"width": w, "height": h})
            pg.goto(f"file://{TMP / name}.html")
            pg.wait_for_timeout(400)
            out = PNG / f"{name}.png"
            pg.screenshot(path=str(out), omit_background=transparent, clip={"x": 0, "y": 0, "width": w, "height": h})
            print("rendered", out.relative_to(ROOT))
            return out

        icon = shot("icon", 1024, 1024)
        shot("banner", 1600, 600)
        shot("og-image", 1200, 630)
        shot("avatar", 512, 512)
        shot("logo-horizontal", 720, 200, transparent=True)
        browser.close()

    # derived icon sizes
    img = Image.open(icon).convert("RGB")
    for name, size in {
        "app-icon-1024": 1024,
        "app-icon-512": 512,
        "app-icon-192": 192,
        "apple-touch-icon-180": 180,
        "favicon-64": 64,
        "favicon-32": 32,
    }.items():
        img.resize((size, size), Image.LANCZOS).save(PNG / f"{name}.png", optimize=True)
        print("resized", name)

    (PNG / "bot-avatar-512.png").write_bytes((PNG / "avatar.png").read_bytes())
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    try:
        render()
    except Exception as exc:  # pragma: no cover
        print("brand render failed:", exc, file=sys.stderr)
        sys.exit(1)
