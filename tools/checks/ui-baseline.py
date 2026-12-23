"""Check the portal's real browser entries, plus new pages and CSS on pull requests."""
import argparse
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
SHARED = ROOT / "packages/shared-ui"
HEX = re.compile(r"#[0-9a-fA-F]{6}\b")


def portal_entries():
    portal = json.loads((ROOT / "apps/shell/portal.json").read_text("utf-8"))
    yield "apps/shell/index.html"
    yield "packages/shared-ui/leaderboard/index.html"
    for item in portal["links"]:
        url = item.get("url", "")
        if url.startswith("/app/modules/"):
            name = url.strip("/").split("/")[-1]
            public = "public/" if name in {"juling", "slay"} else ""
            yield f"apps/{name}/{public}index.html"
        elif url.startswith("/playtest/"):
            yield f"apps/www{url.rstrip('/')}/index.html"
    for folder in ["apps/art-orders", "apps/huiguan-lab/web"]:
        for page in (ROOT / folder).glob("*.html"):
            yield page.relative_to(ROOT).as_posix()


class Styles(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()
        self.modules = set()

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == "script" and attr.get("type") == "module":
            self.modules.add((attr.get("src") or "").split("?")[0])
        if tag == "link" and "stylesheet" in (attr.get("rel") or "").split() and "disabled" not in attr:
            self.urls.add((attr.get("href") or "").split("?")[0])


def has_layout(path, html):
    links = Styles()
    links.feed(html)
    if path.startswith("apps/huiguan-lab/"):
        return "/static/entry.css" in links.urls
    if "/shared/shared-ui/entry.css" in links.urls:
        return True
    # A Vite dev server cannot serve ../../packages as a raw HTML URL. Follow
    # the actual script entry and let Vite resolve the workspace import.
    for src in links.modules:
        if not re.fullmatch(r"/src/[\w/-]+\.[jt]sx?", src):
            continue
        script = (ROOT / path).parent / src[1:]
        if script.is_file() and re.search(r"""^\s*import\s+['"]@lxh/shared-ui/entry\.css['"]""",
                                         script.read_text("utf-8"), re.M):
            return True
    return False


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT).decode("utf-8")


def literal_counts(css):
    # Compare counts per file so edits to other declarations on a legacy line are safe.
    css = re.sub(r"^.*?/\*\s*ui-color:\s*[^*\s].*?\*/.*$", "", css, flags=re.M)
    return Counter(x.lower() for x in HEX.findall(re.sub(r"/\*.*?\*/", "", css, flags=re.S)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Compare the current tree to the base commit of a pull request")
    parser.add_argument("--modules", type=Path, help="Verify styles linked by built module HTML")
    args = parser.parse_args()
    base = args.base
    entries = set(portal_entries())
    errors = []
    if base:
        # CI checks out the merge commit. Its first parent is the PR base.
        files = git("diff", "--no-renames", "--name-status", "--diff-filter=AM", "-z",
                    base, "--", "apps", "packages/shared-ui").split("\0")
        for status, path in zip(files[::2], files[1::2]):
            if path.endswith(".html") and status == "A":
                if not re.search(r"<!--\s*ui-standalone:\s*\S.+?-->", (ROOT / path).read_text("utf-8")):
                    entries.add(path)
            if not path.endswith(".css") or path in {"packages/shared-ui/lingxi.css", "packages/shared-ui/tokens.css"}:
                continue
            previous = git("show", f"{base}:{path}") if status == "M" else ""
            added = literal_counts((ROOT / path).read_text("utf-8")) - literal_counts(previous)
            if added:
                errors.append(f"{path}: new colours {dict(added)}, use tokens or explain with /* ui-color: reason */")
    for path in sorted(entries):
        source = ROOT / path
        if not source.is_file() or not has_layout(path, source.read_text("utf-8")):
            errors.append(f"{path}: expected the shared entry.css stylesheet")
    for sheet, dependency in [("entry.css", "tokens.css"), ("tokens.css", "lingxi.css")]:
        css = (SHARED / sheet).read_text("utf-8")
        if f"@import './{dependency}';" not in css:
            errors.append(f"{sheet} must load {dependency}")
    if args.modules:
        for entry in json.loads((ROOT / "apps/shell/portal.json").read_text("utf-8"))["links"]:
            url = entry.get("url", "")
            if not url.startswith("/app/modules/"):
                continue
            module = args.modules / entry["key"]
            links = Styles()
            links.feed((module / "index.html").read_text("utf-8"))
            if "/shared/shared-ui/entry.css" in links.urls:
                continue
            css = ""
            for href in links.urls:
                if href.startswith(url):
                    file = (module / href[len(url):]).resolve()
                    if file.is_relative_to(module.resolve()) and file.is_file():
                        css += file.read_text("utf-8")
            if not all(marker in css for marker in (".entry-state", "--page-action:", "--ling-tap:")):
                errors.append(f"{entry['key']}: shared UI missing from built styles")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Shared UI layout and tokens verified on {len(entries)} entries")


if __name__ == "__main__":
    main()
