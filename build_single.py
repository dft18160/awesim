"""Build dist/awesim.html: the whole game in one file to share.

Inlines the kite data, the physics, the game, three.js (vendor/) and the scenery (web/scenery.js and its layout) as data:
URL modules in the import map, the scenery's images (web/scenery/) and the fonts (web/fonts/) as data: URLs, so the file
runs by double-click from disk, offline, in any current browser, and can be hosted as a single static page.

    python build_single.py
"""
import base64
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
THREE = HERE / "vendor" / "three-0.170.0"
OUT = HERE / "dist" / "awesim.html"


def inline_js(path: Path) -> str:
    # a literal "</script" would end the inline element
    return path.read_text(encoding="utf-8").replace("</script", "<\\/script")


MIME = {".js": "text/javascript", ".jpg": "image/jpeg", ".png": "image/png"}


def data_url(path: Path) -> str:
    return f"data:{MIME[path.suffix]};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def main() -> None:
    html = (WEB / "index.html").read_text(encoding="utf-8")

    def sub(pattern: str, repl: str) -> None:
        nonlocal html
        html, n = re.subn(pattern, lambda _m: repl, html, flags=re.S)
        if n != 1:
            raise SystemExit(f"index.html: expected one match for {pattern!r}, got {n}")

    for k in ("v3", "ap2", "megawes"):            # the kites' data (web/kites/)
        sub(f'<script src="kites/{k}.js"></script>', f"<script>\n{inline_js(WEB / 'kites' / (k + '.js'))}\n</script>")
    sub(r'<script src="physics.js"></script>', f"<script>\n{inline_js(WEB / 'physics.js')}\n</script>")
    sub(r'<script src="references.js"></script>', f"<script>\n{inline_js(WEB / 'references.js')}\n</script>")
    sub(r'<script src="autopilot.js"></script>', f"<script>\n{inline_js(WEB / 'autopilot.js')}\n</script>")
    importmap = ('<script type="importmap">\n{ "imports": {\n'
                 f'    "three": "{data_url(THREE / "three.module.js")}",\n'
                 f'    "three/addons/controls/OrbitControls.js": "{data_url(THREE / "OrbitControls.js")}",\n'
                 f'    "awesim/scenery": "{data_url(WEB / "scenery.js")}",\n'
                 f'    "awesim/timeofday": "{data_url(WEB / "timeofday.js")}",\n'
                 f'    "awesim/night": "{data_url(WEB / "night.js")}",\n'
                 f'    "awesim/battery": "{data_url(WEB / "battery.js")}",\n'
                 f'    "awesim/workshop": "{data_url(WEB / "workshop.js")}",\n'
                 f'    "awesim/parts": "{data_url(WEB / "parts.js")}",\n'
                 f'    "awesim/station": "{data_url(WEB / "station.js")}",\n'
                 f'    "awesim/kite": "{data_url(WEB / "kite.js")}",\n'
                 f'    "awesim/trails": "{data_url(WEB / "trails.js")}",\n'
                 f'    "awesim/views": "{data_url(WEB / "views.js")}",\n'
                 f'    "awesim/showcase": "{data_url(WEB / "showcase.js")}",\n'
                 f'    "awesim/wind": "{data_url(WEB / "wind.js")}",\n'
                 f'    "awesim/kcucam": "{data_url(WEB / "kcucam.js")}",\n'
                 f'    "awesim/rover": "{data_url(WEB / "rover.js")}",\n'
                 f'    "awesim/tutorial": "{data_url(WEB / "tutorial.js")}",\n'
                 f'    "awesim/flightlog": "{data_url(WEB / "flightlog.js")}",\n'
                 f'    "awesim/recorder": "{data_url(WEB / "recorder.js")}",\n'
                 f'    "awesim/replay": "{data_url(WEB / "replay.js")}",\n'
                 f'    "awesim/plots": "{data_url(WEB / "plots.js")}",\n'
                 f'    "awesim/review": "{data_url(WEB / "review.js")}",\n'
                 f'    "awesim/layout": "{data_url(WEB / "scenery" / "layout.js")}"\n'
                 '} }\n</script>')
    # the images the scenery loads (asset("...") in scenery.js; a larger land image for recording stays out)
    names = re.findall(r'\bload\("([\w.]+)"', (WEB / "scenery.js").read_text(encoding="utf-8"))
    names += dict.fromkeys(re.findall(r'"(\w+\.jpg)"', (WEB / "timeofday.js").read_text(encoding="utf-8")))   # the skies and land images of each time of day
    assets = ",\n".join(f'"{n}": "{data_url(WEB / "scenery" / n)}"' for n in names)
    sub(r'<script type="importmap">.*?</script>', f"<script>globalThis.AWESIM_ASSETS = {{\n{assets}\n}};</script>\n{importmap}")
    for f in sorted((WEB / "fonts").glob("*.woff2")):   # Barlow Semi Condensed (@font-face in index.html)
        font = "data:font/woff2;base64," + base64.b64encode(f.read_bytes()).decode("ascii")
        sub(re.escape(f'url("fonts/{f.name}")'), f'url("{font}")')
    sub(r'<script type="module" src="game.js"></script>', f'<script type="module">\n{inline_js(WEB / "game.js")}\n</script>')
    html = html.replace("<head>", "<head>\n<!-- AWESim, single-file build (build_single.py). AWESim: MIT licence, (c) 2026 Oriol Cayon, Delft University of Technology (LICENSE). three.js r170: MIT licence, (c) three.js authors. Barlow Semi Condensed: SIL Open Font License 1.1, (c) The Barlow Project Authors (web/fonts/OFL.txt). Sky photos: Poly Haven, kloofendal_48d_partly_cloudy_puresky and belfast_sunset_puresky, CC0. -->", 1)

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
