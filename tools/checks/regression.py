"""Run regression modules in separate processes with disposable external storage."""
import argparse
import ast
import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import shlex
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "platform"))
from storage_paths import initialize_storage

CHECK_GROUPS = (
    "all", "platform", "tools", "cards", "huiguan", "management", "ecology",
    "softie", "world-map", "activation-core", "www", "shell", "aeon",
)


def run_check(results, name, command, *, cwd=ROOT, env=None, capture=False, print_lock=None):
    """Run one check and append a JSON-safe result without exposing its environment."""
    command = [str(part) for part in command]
    command_text = shlex.join(command)
    header = [
        f"\n[{name}]",
        f"  command: {command_text}",
        f"  cwd: {Path(cwd).resolve()}",
    ]
    if not capture:
        for line in header:
            print(line, flush=True)
    started = time.monotonic()

    def elapsed():
        return round(time.monotonic() - started, 2)

    try:
        if capture:
            result = subprocess.run(
                command, cwd=cwd, env=env,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8", errors="replace",
            )
        else:
            result = subprocess.run(command, cwd=cwd, env=env)
    except Exception as error:
        # A missing executable is a failed check, not a batch-level crash.
        results.append({"check": name, "passed": False, "status": "failed",
                        "seconds": elapsed(), "command": command,
                        "command_text": command_text,
                        "cwd": str(Path(cwd).resolve()),
                        "error": f"{type(error).__name__}: {error}",
                        "diagnostic": "检查工具或其依赖未安装；请先完成 CI/工作区依赖安装"})
        if capture:
            with print_lock or threading.Lock():
                for line in header:
                    print(line, flush=True)
                print(f"  result: FAIL ({type(error).__name__}: {error})", flush=True)
        else:
            print(f"  result: FAIL ({type(error).__name__}: {error})", flush=True)
        return
    passed = result.returncode == 0
    item = {"check": name, "passed": passed, "status": "passed" if passed else "failed",
            "seconds": elapsed()}
    if not passed:
        item["command"] = command
        item["command_text"] = command_text
        item["cwd"] = str(Path(cwd).resolve())
        item["exit_code"] = result.returncode
        item["diagnostic"] = "检查进程已退出；查看上方同名模块的子进程输出，并可复制 command 重跑"
        footer = f"  result: FAIL (exit code {result.returncode})"
    else:
        footer = "  result: PASS"
    if capture:
        with print_lock or threading.Lock():
            for line in header:
                print(line, flush=True)
            if result.stdout:
                print(result.stdout, end="" if result.stdout.endswith("\n") else "\n", flush=True)
            print(footer, flush=True)
    else:
        print(footer, flush=True)
    results.append(item)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true", help="also run frontend, type, HTTP and mock-browser checks")
    parser.add_argument("--report", type=Path,
                        help="write the machine-readable JSON summary to this file")
    parser.add_argument("--modules", type=Path, help="built modules candidate for the all-roots portal routing check")
    parser.add_argument("--groups",
                        help=f"comma-separated check groups ({', '.join(CHECK_GROUPS)}); omit for all")
    parser.add_argument("--scope-report", type=Path, help="change-scope JSON to include in the regression report")
    parser.add_argument("--workers", type=int, default=1,
                        help="parallel worker count for independent huiguan checks (default: 1)")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be at least 1")
    requested = {group.strip() for group in (args.groups or "").split(",") if group.strip()}
    unknown = requested.difference(CHECK_GROUPS)
    if unknown:
        parser.error(f"unknown check groups: {', '.join(sorted(unknown))}")
    selected = requested if requested and "all" not in requested else None
    if selected is not None:
        full_only = selected & {"management", "ecology", "softie", "world-map", "www", "shell"}
        if full_only and not args.full:
            parser.error(f"check groups require --full: {', '.join(sorted(full_only))}")
        if "shell" in selected and args.modules is None:
            parser.error("the shell group requires --modules with a built modules candidate")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    scope = None
    if args.scope_report:
        try:
            scope = json.loads(args.scope_report.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            parser.error(f"cannot read scope report: {error}")
        if (not isinstance(scope, dict) or scope.get("head_sha") != head
                or not isinstance(scope.get("regression_groups"), list)
                or sorted(scope["regression_groups"], key=str) != sorted(selected or {"all"})):
            parser.error("scope report does not match the checkout and selected regression groups")

    def wants(*names):
        """Whether the selected groups overlap names; no --groups means every group."""
        return selected is None or not selected.isdisjoint(names)

    modules = None
    if args.modules:
        try:
            modules = args.modules.resolve(strict=True)
        except FileNotFoundError:
            parser.error(f"--modules path does not exist: {args.modules}")
        if not modules.is_dir():
            parser.error(f"--modules path is not a directory: {modules}")
    results = []
    with tempfile.TemporaryDirectory(prefix="iridescently-batch6-checks-") as temporary:
        env = {k: v for k, v in os.environ.items() if not k.startswith("IRIDESCENTLY_")}
        env.update(IRIDESCENTLY_STORAGE_ROOT=temporary, IRIDESCENTLY_ENVIRONMENT="test",
                   IRIDESCENTLY_PROJECT_ROOT=str(ROOT), PYTHONUTF8="1", PYTHONDONTWRITEBYTECODE="1",
                   HX_SSO_SECRET="batch6-disposable-test-secret", USSO_CLIENT_SECRET="mock-secret", ZSZM_CLIENT_SECRET="mock-secret")
        os.environ.update({k: v for k, v in env.items() if k.startswith("IRIDESCENTLY_")})
        for name in ("DATA", "ASSETS", "CACHE", "RELEASE", "BACKUP"):
            os.environ.pop(f"IRIDESCENTLY_{name}_ROOT", None)
        initialize_storage()

        def run(name, command, extra=None):
            run_check(results, name, command, cwd=ROOT, env={**env, **(extra or {})})

        print_lock = threading.Lock()
        worker_seq = 0

        def run_batch(items):
            nonlocal worker_seq
            if args.workers <= 1 or len(items) <= 1:
                for name, command in items:
                    run(name, command)
                return
            # Prepare an isolated storage root per concurrent check so SQLite/files never collide.
            prepared = []
            for name, command in items:
                worker_seq += 1
                sub_root = Path(temporary) / f"worker-{worker_seq}"
                sub_root.mkdir(parents=True, exist_ok=True)
                os.environ["IRIDESCENTLY_STORAGE_ROOT"] = str(sub_root)
                initialize_storage()
                prepared.append((name, command, {**env, "IRIDESCENTLY_STORAGE_ROOT": str(sub_root)}))
            os.environ["IRIDESCENTLY_STORAGE_ROOT"] = temporary

            def _exec(entry):
                item_name, item_cmd, item_env = entry
                local_results = []
                run_check(local_results, item_name, item_cmd, cwd=ROOT, env=item_env,
                          capture=True, print_lock=print_lock)
                return local_results

            with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
                for local_results in pool.map(_exec, prepared):
                    results.extend(local_results)

        # The sealed-runtime test bundles Cards and Softie services with their own dependencies;
        # without them it fails with an esbuild resolve error that hides the real cause.
        required = ["node_modules", "apps/cards/node_modules", "apps/softie/node_modules", "apps/activation-core/node_modules"]
        missing = [p for p in required if wants("platform") and not (ROOT / p).is_dir()]
        if selected is not None:
            # A scoped run does not need the whole workspace, only the groups it selected.
            for group, path in (("cards", "apps/cards/node_modules"), ("management", "apps/management/node_modules"),
                                ("ecology", "apps/ecology/node_modules"), ("softie", "apps/softie/node_modules"),
                                ("activation-core", "apps/activation-core/node_modules"),
                                ("www", "apps/www/gallery-engine/node_modules")):
                if wants(group) and path not in missing and not (ROOT / path).is_dir():
                    missing.append(path)
        if missing:
            print("\n[dependencies] missing: " + ", ".join(missing) + " -> install each (npm ci; pnpm install for activation-core; see docs/workspace.md)", flush=True)
            results.append({"check": "dependencies installed (" + ", ".join(missing) + ")",
                            "passed": False, "status": "failed", "seconds": 0,
                            "error": "missing: " + ", ".join(missing)})

        # Separate processes avoid modules leaking import caches/environment fixtures.
        for group, directory in (("platform", "services/platform/tests"), ("huiguan", "apps/huiguan/tests"),
                                 ("cards", "apps/cards/tests")):
            if not wants(group):
                continue
            py_items = [(str(file.relative_to(ROOT)), [sys.executable, "-X", "utf8", str(file)])
                        for file in sorted((ROOT / directory).glob("test_*.py"))]
            if group == "huiguan" and args.workers > 1:
                run_batch(py_items)
            else:
                for name, command in py_items:
                    run(name, command)
        node = shutil.which("node") or "node"
        npm_name = "npm.cmd" if os.name == "nt" else "npm"
        npm = shutil.which(npm_name) or npm_name
        if wants("tools"):
            run("CI change scope", [sys.executable, "-X", "utf8", "tools/checks/test_change_scope.py"])
            run("CI regression results", [sys.executable, "-X", "utf8", "tools/checks/test_regression.py"])
            run("release boundary and hash contracts", [node, "tools/release/test-release-artifacts.mjs"])
            publisher_check = ROOT / "tools/release/test-publish-release.mjs"
            if publisher_check.exists():
                run("immutable seal and rollback", [node, str(publisher_check)])
            run("Bilibili Toy package safety", [node, "--test", "tools/toy/test-toy-bundle.mjs"])
        # activation-core (pnpm install required): its `test` script runs the tsx suites and the
        # route/credential suites from the app directory, where its tsconfig path aliases resolve.
        if wants("activation-core"):
            run("activation-core", [npm, "test", "--prefix", "apps/activation-core"])
        # AEON has its own dedicated workflow (.github/workflows/aeon.yml); only run it in
        # regression.py when explicitly requested via --groups aeon to avoid duplicating ~53s on full runs.
        if selected is not None and "aeon" in selected:
            run("AEON regression and headless validation", [npm, "test", "--prefix", "apps/aeon"])
        if args.full:
            commands = []
            if wants("cards"):
                commands.extend([
                    ("Cards frontend", [npm, "test", "--prefix", "apps/cards"]),
                    ("Cards backend", [npm, "run", "test:backend", "--prefix", "apps/cards"]),
                    ("Cards game types", [npm, "run", "check:game", "--prefix", "apps/cards"]),
                    # Cards browser checks that used to run only by hand (#244).
                    *[("Cards " + test, [node, f"apps/cards/tests/{test}.cjs"])
                      for test in ("onboarding-browser", "opening-music", "orientation", "install-guide")],
                ])
            if wants("world-map"):
                commands.append(("World Map", [npm, "run", "check:world-map"]))
            for module in ("management", "ecology", "softie"):
                if wants(module):
                    commands.append((module, [npm, "test", "--prefix", "apps/" + module]))
            huiguan_commands = []
            if wants("huiguan"):
                huiguan_commands.extend([
                    ("OAuth return allowlist", [npm, "run", "test:huiguan-auth-next"]),
                    ("OAuth mock browser", [npm, "run", "test:oauth-mock"]),
                    ("OAuth existing-only browser", [node, "apps/huiguan/tests/oauth-e2e.cjs", "--existing-only"]),
                    ("Huiguan event data browser", [node, "apps/huiguan/tests/safe-event-data.cjs"]),
                    ("Gallery attribute escaping browser", [npm, "run", "test:huiguan-gallery-escape"]),
                    ("Official gallery search and pagination browser", [node, "--test", "apps/huiguan/tests/official-gallery-browser.cjs"]),
                ])
                # Hall checks that used to run only by hand (#236); each one starts its own temporary fixture.
                for test in ("character-text-draft", "coc-sheet-ui", "form-flow", "fan-dialog-focus", "fan-owner-status",
                             "fan-review-desk", "fan-review-sync", "member-action-wiring", "oc-revisions",
                             "poster-color-flow", "gallery-a11y-browser", "coc-sheet-browser"):
                    huiguan_commands.append(("Huiguan " + test, [node, f"apps/huiguan/tests/{test}.cjs"]))
            if wants("www"):
                commands.append(("Gallery engine", [npm, "test", "--prefix", "apps/www/gallery-engine"]))
            for name, command in commands:
                run(name, command)
            if huiguan_commands:
                run_batch(huiguan_commands)
            if modules and wants("shell", "platform"):
                modules = str(modules)
                run("Built modules contain no unreviewed own-domain URLs",
                    [sys.executable, "-X", "utf8", "tools/domains/check-domain-hardcodes.py", modules])
                run("Portal routing on every approved root", [sys.executable, "-X", "utf8", "services/platform/tests/verify_portal.py"],
                    {"IRIDESCENTLY_MODULES_ROOT": modules})
            elif selected is None:
                results.append({"check": "Portal routing on every approved root", "passed": False,
                                "status": "skipped", "seconds": 0,
                                "skipped": "pass --modules with a built modules candidate"})
        # Parse all changed/untracked Python without putting pyc files in source.
        changed = subprocess.check_output(["git", "diff", "--name-only", "HEAD"], cwd=ROOT).decode().splitlines()
        changed += subprocess.check_output(["git", "ls-files", "--others", "--exclude-standard"], cwd=ROOT).decode().splitlines()
        for relative in changed:
            file = ROOT / relative
            if file.suffix == ".py" and file.is_file():
                ast.parse(file.read_text(encoding="utf-8-sig"), filename=relative)
        if selected is not None and not results:
            print("Selected regression groups produced no checks", file=sys.stderr, flush=True)
        report = {"source_head": head, "groups": "all" if selected is None else ",".join(sorted(selected)),
                  "checks": results, "passed": bool(results) and all(item["passed"] for item in results)}
        if scope is not None:
            report["change_scope"] = scope
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2), flush=True)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
