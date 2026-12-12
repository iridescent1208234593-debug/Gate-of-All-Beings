"""Focused tests for the path -> check-group selector used by CI."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tools" / "checks" / "change-scope.sh"
BASH = shutil.which("bash")
if os.name == "nt" and (git := shutil.which("git")):
    # Git for Windows can run this script directly even when PATH exposes a WSL alias.
    git_bash = Path(git).parent.parent / "bin" / "bash.exe"
    if git_bash.is_file():
        BASH = str(git_bash)

KEYS = {
    "full", "groups", "root_npm", "pnpm", "playwright", "pillow", "ffmpeg", "gallery_engine",
    "npm_modules", "build_modules", "build_homepage", "build_site", "portal", "shell_tests",
    "huiguan_register", "domain_scan", "module_lifecycle", "lifecycle_modules",
    "audit_root", "audit_gallery", "audit_cards",
    "cards_navigation", "real_navigation", "juling_navigation", "verify", "regression_groups", "lab", "reason",
}


@unittest.skipUnless(BASH, "change-scope.sh needs bash")
class ChangeScopeTests(unittest.TestCase):
    def run_scope(self, cwd, env, *args):
        ci_keys = {"BASE_SHA", "CHANGE_SCOPE_FILES", "GITHUB_OUTPUT", "GITHUB_STEP_SUMMARY",
                   "GITHUB_EVENT_NAME", "GITHUB_SHA", "GITHUB_REF"}
        process_env = {k: v for k, v in os.environ.items() if k not in ci_keys}
        return subprocess.run([BASH, str(SCRIPT), *map(str, args)], cwd=cwd,
                              env={**process_env, **env}, capture_output=True, text=True, encoding="utf-8")

    def scope(self, *paths):
        completed = self.run_scope(ROOT, {"CHANGE_SCOPE_FILES": "\n".join(paths)})
        self.assertEqual(completed.returncode, 0, completed.stderr)
        values = {}
        for line in completed.stdout.splitlines():
            key, separator, value = line.partition("=")
            if separator and key in KEYS:
                values[key] = value
        return values, completed.stdout

    def assert_groups(self, values, *expected):
        self.assertEqual(set(values["groups"].split()), set(expected))

    def test_markdown_only_keeps_the_light_path(self):
        values, output = self.scope("docs/development/CI_REGRESSION.md")
        self.assertEqual(values["full"], "false")
        self.assert_groups(values, "docs")
        self.assertEqual(values["regression_groups"], "")
        self.assertEqual(values["build_modules"], "")
        self.assertEqual(values["verify"], "")
        for flag in ("root_npm", "pnpm", "playwright", "pillow", "ffmpeg", "portal", "shell_tests", "juling_navigation", "lab"):
            self.assertEqual(values[flag], "false", flag)
        self.assertIn("selected groups: docs", output)
        for flag in ("audit_root", "audit_gallery", "audit_cards"):
            self.assertEqual(values[flag], "false", flag)

    def test_guild_and_toy_paths_do_not_trigger_all_game_tests(self):
        for path, group in (("apps/art-orders/project.mjs", "guild"),
                            ("apps/bilibili-toy/src/toy-page.js", "toy")):
            with self.subTest(group=group):
                values, _ = self.scope(path)
                self.assert_groups(values, group)
                self.assertEqual(values["full"], "false")
                self.assertEqual(values["regression_groups"], "tools")
                self.assertEqual(values["build_modules"], "")
                for flag in ("root_npm", "playwright", "lab", "audit_root", "audit_gallery", "audit_cards"):
                    self.assertEqual(values[flag], "false", flag)

    def test_audit_selects_the_affected_lockfile(self):
        for path, selected in (
            ("apps/cards/package-lock.json", {"audit_cards"}),
            ("apps/www/gallery-engine/package-lock.json", {"audit_gallery"}),
            ("package-lock.json", {"audit_root", "audit_gallery", "audit_cards"}),
        ):
            with self.subTest(path=path):
                values, _ = self.scope(path)
                self.assertEqual({flag for flag in ("audit_root", "audit_gallery", "audit_cards")
                                  if values[flag] == "true"}, selected)

    def test_scheduled_audit_does_not_build_or_run_regression(self):
        completed = self.run_scope(ROOT, {"GITHUB_EVENT_NAME": "schedule"})
        self.assertEqual(completed.returncode, 0, completed.stderr)
        for entry in ("full=false", "groups=audit", "audit_root=true", "audit_gallery=true",
                      "audit_cards=true", "lab=false", "root_npm=false"):
            self.assertIn(entry, completed.stdout.splitlines())
        self.assertIn("regression_groups=", completed.stdout.splitlines())

    def test_website_change_builds_only_the_homepage(self):
        values, _ = self.scope("apps/www/gallery/index.html")
        self.assert_groups(values, "www")
        self.assertEqual(values["full"], "false")
        self.assertEqual(values["gallery_engine"], "true")
        self.assertEqual(values["ffmpeg"], "true")
        self.assertEqual(values["build_homepage"], "true")
        self.assertEqual(values["build_modules"], "")
        self.assertEqual(values["root_npm"], "false")
        self.assertEqual(values["verify"], "homepage")
        self.assertEqual(values["domain_scan"], "true")
        self.assertEqual(values["regression_groups"], "tools,www")
        self.assertEqual(values["portal"], "false")

    def test_cards_change_builds_and_tests_only_cards(self):
        values, _ = self.scope("apps/cards/src/game.ts")
        self.assert_groups(values, "cards")
        self.assertEqual(values["full"], "false")
        self.assertEqual(values["root_npm"], "true")
        self.assertEqual(values["playwright"], "true")
        # The Cards/Slay navigation browser drives Cards, Slay and Management; Softie
        # is the anchor of the real mount harness. None of them runs its own tests.
        self.assertEqual(values["npm_modules"], "cards management softie")
        self.assertEqual(values["build_modules"], "cards slay management softie")
        self.assertEqual(values["lifecycle_modules"], "cards")
        self.assertEqual(values["module_lifecycle"], "true")
        self.assertEqual(values["cards_navigation"], "true")
        self.assertEqual(values["real_navigation"], "false")
        self.assertEqual(values["verify"], "modules")
        self.assertEqual(values["regression_groups"], "tools,cards")
        self.assertEqual(values["pillow"], "false")
        self.assertEqual(values["portal"], "false")

    def test_new_modules_keep_their_build_and_test_requirements(self):
        for module, change, builds, deps, checks, browser in (
            ("aeon", "src/sim/sim.js", "aeon", "", "tools,aeon", ""),
            ("slay", "public/index.html", "cards slay management", "cards management", "tools", "cards_navigation"),
            ("juling", "server.js", "juling", "", "tools", "juling_navigation"),
        ):
            with self.subTest(module=module):
                values, output = self.scope(f"apps/{module}/{change}")
                self.assert_groups(values, module)
                self.assertEqual(values["full"], "false")
                self.assertEqual(values["build_modules"], builds)
                self.assertEqual(values["npm_modules"], deps)
                self.assertEqual(values["regression_groups"], checks)
                self.assertEqual(values["verify"], "modules")
                self.assertEqual(values["domain_scan"], "true")
                self.assertEqual(values["playwright"], str(bool(browser)).lower())
                self.assertEqual(values["root_npm"], str(bool(browser)).lower())
                for flag in ("cards_navigation", "juling_navigation", "real_navigation", "shell_tests",
                             "module_lifecycle", "portal", "lab"):
                    self.assertEqual(values[flag], str(flag == browser).lower(), flag)
                skipped = next(line for line in output.splitlines() if line.startswith("skipped groups:"))
                self.assertNotIn(module, skipped)

    def test_new_module_groups_deduplicate_dependencies_with_cards(self):
        values, _ = self.scope("apps/aeon/src/sim/sim.js", "apps/slay/public/index.html",
                               "apps/juling/server.js", "apps/cards/src/game.ts")
        self.assert_groups(values, "aeon", "slay", "juling", "cards")
        for key, expected in (
            ("build_modules", {"cards", "aeon", "slay", "juling", "management", "softie"}),
            ("npm_modules", {"cards", "management", "softie"}),
        ):
            words = values[key].split()
            self.assertEqual(set(words), expected)
            self.assertEqual(len(words), len(expected))
        self.assertEqual(values["regression_groups"], "tools,cards,aeon")
        self.assertEqual(values["juling_navigation"], "true")
        self.assertEqual(values["cards_navigation"], "true")
        self.assertEqual(values["lifecycle_modules"], "cards")

    def test_shell_scope_preserves_full_module_build_with_new_groups(self):
        values, _ = self.scope("apps/shell/index.html", "apps/aeon/src/sim/sim.js",
                               "apps/slay/public/index.html", "apps/juling/server.js")
        self.assert_groups(values, "shell", "aeon", "slay", "juling")
        self.assertEqual(values["full"], "false")
        self.assertEqual(values["build_modules"], "all")
        for flag in ("portal", "juling_navigation", "cards_navigation", "module_lifecycle"):
            self.assertEqual(values[flag], "true", flag)

    def test_hall_change_installs_pillow_and_the_register_browser(self):
        values, _ = self.scope("apps/huiguan/server/app.py")
        self.assert_groups(values, "huiguan")
        self.assertEqual(values["pillow"], "true")
        self.assertEqual(values["huiguan_register"], "true")
        self.assertEqual(values["root_npm"], "true")
        self.assertEqual(values["build_modules"], "")
        self.assertEqual(values["build_homepage"], "false")
        self.assertEqual(values["regression_groups"], "tools,huiguan")

    def test_shared_package_selects_every_consumer(self):
        values, output = self.scope("packages/shared-ui/src/button.ts")
        self.assertEqual(values["full"], "true")
        self.assertEqual(values["groups"], "all")
        self.assertEqual(values["regression_groups"], "all")
        self.assertEqual(values["build_modules"], "all")
        self.assertEqual(values["verify"], "modules,homepage,site")
        for flag in ("root_npm", "pnpm", "playwright", "pillow", "ffmpeg", "portal", "juling_navigation", "lab"):
            self.assertEqual(values[flag], "true", flag)
        self.assertIn("unknown path", output)

    def test_unknown_path_fails_open(self):
        values, output = self.scope("scratch/notes.txt")
        self.assertEqual(values["full"], "true")
        self.assertEqual(values["groups"], "all")
        self.assertIn("scratch/notes.txt", output)

    def test_empty_diff_fails_open(self):
        values, _ = self.scope()
        self.assertEqual(values["full"], "true")
        self.assertEqual(values["groups"], "all")

    def test_multiple_groups_are_unioned(self):
        values, _ = self.scope("apps/cards/src/game.ts", "apps/huiguan/server/app.py")
        self.assert_groups(values, "cards", "huiguan")
        self.assertEqual(values["npm_modules"], "cards management softie")
        self.assertEqual(values["build_modules"], "cards slay management softie")
        self.assertEqual(values["regression_groups"], "tools,cards,huiguan")

    def test_markdown_next_to_code_does_not_change_the_selection(self):
        values, _ = self.scope("docs/guide.md", "apps/management/src/app.tsx")
        self.assert_groups(values, "docs", "management")
        # The real save/navigation browser drives Management, Softie and the three
        # expanded modules, so their builds and installs are pulled in too.
        self.assertEqual(values["npm_modules"], "management softie ecology")
        self.assertEqual(values["build_modules"], "management softie ecology aeon world-map")
        self.assertEqual(values["regression_groups"], "tools,management")
        self.assertEqual(values["real_navigation"], "true")

    def test_expanded_module_changes_run_the_save_navigation_but_not_the_mount_harness(self):
        for path, module in (
            ("apps/world-map/src/main.ts", "world-map"),
            ("apps/ecology/src/app.ts", "ecology"),
        ):
            with self.subTest(module=module):
                values, _ = self.scope(path)
                self.assert_groups(values, module)
                builds = values["build_modules"].split()
                self.assertIn(module, builds)
                for dependency in ("management", "softie", "ecology", "aeon", "world-map"):
                    self.assertIn(dependency, builds)
                self.assertEqual(values["real_navigation"], "true")
                self.assertEqual(values["module_lifecycle"], "false")
                self.assertEqual(values["lifecycle_modules"], "")

    def test_activation_core_readme_is_not_treated_as_documentation(self):
        values, _ = self.scope("apps/activation-core/README.md")
        self.assert_groups(values, "activation-core")
        self.assertEqual(values["pnpm"], "true")
        self.assertEqual(values["regression_groups"], "tools,activation-core")
        self.assertEqual(values["full"], "false")

    def test_lab_change_only_wakes_the_lab_job(self):
        values, output = self.scope("apps/huiguan-lab/client/tests/test_gateway.gd")
        self.assert_groups(values, "lab")
        self.assertEqual(values["lab"], "true")
        self.assertEqual(values["build_modules"], "")
        self.assertEqual(values["build_homepage"], "false")
        self.assertEqual(values["regression_groups"], "tools")
        skipped = next(line for line in output.splitlines() if line.startswith("skipped groups:"))
        self.assertNotIn("lab", skipped)

    @staticmethod
    def git(cwd, *args):
        return subprocess.check_output(
            ["git", "-c", "user.name=CI Fixture", "-c", "user.email=ci-fixture@example.invalid",
             "-c", "commit.gpgsign=false", *map(str, args)], cwd=cwd, encoding="utf-8",
        ).strip()

    def test_pr_scope_uses_the_first_parent_of_a_shallow_merge(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            repo = directory / "repo"
            self.git(directory, "init", "-q", "-b", "master", repo)
            self.git(repo, "commit", "-q", "--allow-empty", "-m", "Old base")
            old_base = self.git(repo, "rev-parse", "HEAD")
            self.git(repo, "branch", "feature")

            shared = repo / "packages" / "shared-ui" / "button.js"
            shared.parent.mkdir(parents=True)
            shared.write_text("// unrelated shared change\n", encoding="utf-8")
            self.git(repo, "add", ".")
            self.git(repo, "commit", "-qm", "Advance master")
            first_parent = self.git(repo, "rev-parse", "HEAD")

            self.git(repo, "checkout", "-q", "feature")
            for relative in ("apps/huiguan/member.html", "apps/huiguan/tests/member-action-wiring.cjs"):
                file = repo / relative
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text("// PR change\n", encoding="utf-8")
            self.git(repo, "add", ".")
            self.git(repo, "commit", "-qm", "Update members")
            self.git(repo, "checkout", "-q", "master")
            self.git(repo, "merge", "--no-ff", "-qm", "Test merge", "feature")
            head = self.git(repo, "rev-parse", "HEAD")
            env = {"GITHUB_EVENT_NAME": "pull_request", "GITHUB_REF": "refs/pull/306/merge",
                   "GITHUB_SHA": head, "BASE_SHA": old_base}

            for depth in (1, 2):
                with self.subTest(depth=depth):
                    checkout = directory / f"checkout-{depth}"
                    self.git(directory, "clone", "-q", "--depth", depth, repo.as_uri(), checkout)
                    self.git(checkout, "remote", "set-url", "origin", (directory / "offline").as_uri())
                    report, summary = checkout / "scope.json", checkout / "summary.md"
                    p = self.run_scope(checkout, {**env, "GITHUB_STEP_SUMMARY": str(summary)}, "--report", report)
                    self.assertEqual(p.returncode, 0, p.stderr)
                    scope = json.loads(report.read_text(encoding="utf-8"))
                    self.assertEqual(scope["head_sha"], head)
                    self.assertEqual(scope["base_sha"], first_parent)
                    self.assertEqual(scope["base_source"], "merge_first_parent")
                    self.assertIn(first_parent, summary.read_text(encoding="utf-8"))
                    if depth == 1:
                        self.assertIsNone(scope["changed_file_count"])
                        self.assertEqual(scope["selected_groups"], ["all"])
                    else:
                        self.assertEqual(scope["changed_file_count"], 2)
                        self.assertEqual(scope["selected_groups"], ["huiguan"])
                        self.assertEqual(scope["regression_groups"], ["tools", "huiguan"])
                        self.assertIn("lab", scope["skipped_groups"])
                        self.assertIn("lab=false", p.stdout)
                        self.assertIn("ffmpeg=false", p.stdout)

            wrong = self.run_scope(repo, {**env, "GITHUB_SHA": old_base})
            self.assertNotEqual(wrong.returncode, 0)
            self.assertIn("requires the merge commit", wrong.stderr)
            wrong_ref = self.run_scope(repo, {**env, "GITHUB_REF": "refs/heads/feature"})
            self.assertNotEqual(wrong_ref.returncode, 0)
            self.assertIn("requires the merge commit", wrong_ref.stderr)
            self.git(repo, "checkout", "-q", "feature")
            non_merge = self.run_scope(repo, {**env, "GITHUB_SHA": self.git(repo, "rev-parse", "HEAD")})
            self.assertNotEqual(non_merge.returncode, 0)
            self.assertIn("requires a two-parent merge commit", non_merge.stderr)

    def test_push_uses_the_local_before_commit_and_checks_both_rename_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            self.git(repo, "init", "-q", "-b", "master")
            previous = repo / "apps" / "www" / "example.js"
            previous.parent.mkdir(parents=True)
            previous.write_text("// moved\n", encoding="utf-8")
            self.git(repo, "add", ".")
            self.git(repo, "commit", "-qm", "Before")
            before = self.git(repo, "rev-parse", "HEAD")

            destination = repo / "apps" / "huiguan" / "example.js"
            destination.parent.mkdir(parents=True)
            self.git(repo, "mv", previous, destination)
            self.git(repo, "commit", "-qm", "Move across groups")
            report = repo / "scope.json"
            p = self.run_scope(repo, {"GITHUB_EVENT_NAME": "push", "BASE_SHA": before}, "--report", report)
            self.assertEqual(p.returncode, 0, p.stderr)
            scope = json.loads(report.read_text(encoding="utf-8"))
            self.assertEqual(scope["base_sha"], before)
            self.assertEqual(scope["base_source"], "push_before")
            self.assertEqual(scope["changed_file_count"], 2)
            self.assertEqual(set(scope["selected_groups"]), {"www", "huiguan"})

    def test_manual_dispatch_stays_full_even_with_a_base(self):
        completed = self.run_scope(ROOT, {"GITHUB_EVENT_NAME": "workflow_dispatch",
                                         "BASE_SHA": self.git(ROOT, "rev-parse", "HEAD")})
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertIn("full=true", completed.stdout)
        self.assertIn("manual dispatch selects everything", completed.stdout)

    def test_fixture_trailing_newline_does_not_inflate_changed_file_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = Path(tmp) / "scope.json"
            completed = self.run_scope(ROOT, {"CHANGE_SCOPE_FILES": "apps/juling/server.js\n"}, "--report", report)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            scope = json.loads(report.read_text(encoding="utf-8"))
            self.assertEqual(scope["base_source"], "fixture")
            self.assertEqual(scope["changed_file_count"], 1)
            self.assertEqual(scope["selected_groups"], ["juling"])


if __name__ == "__main__":
    unittest.main()
