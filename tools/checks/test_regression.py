"""Focused tests for the regression runner's machine-readable results."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from io import StringIO
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "checks"))
import regression  # noqa: E402


class RegressionResultTests(unittest.TestCase):
    def test_failed_child_has_parseable_status_and_command(self):
        results = []
        with patch.object(regression.subprocess, "run",
                          return_value=subprocess.CompletedProcess(["fake-check"], 7)):
            regression.run_check(results, "broken", ["fake-check", "--case", "x"])

        summary = json.loads(json.dumps({"checks": results}))
        self.assertEqual(summary["checks"][0]["status"], "failed")
        self.assertFalse(summary["checks"][0]["passed"])
        self.assertEqual(summary["checks"][0]["command"], ["fake-check", "--case", "x"])
        self.assertEqual(summary["checks"][0]["exit_code"], 7)

    def test_runner_exception_is_recorded_as_failed(self):
        results = []
        with patch.object(regression.subprocess, "run", side_effect=OSError("not found")):
            regression.run_check(results, "missing", ["missing-check"])

        self.assertEqual(results[0]["status"], "failed")
        self.assertEqual(results[0]["command"], ["missing-check"])
        self.assertIn("not found", results[0]["error"])
        self.assertIn("检查工具或其依赖未安装", results[0]["diagnostic"])
        self.assertNotIn("SECRET", json.dumps(results))

    def test_failed_child_prints_module_command_and_working_directory(self):
        results = []
        output = StringIO()
        with patch.object(regression.subprocess, "run",
                          return_value=subprocess.CompletedProcess(["fixture-check"], 3)), redirect_stdout(output):
            regression.run_check(results, "fixture module", ["fixture-check", "--bad-input"])

        self.assertIn("[fixture module]", output.getvalue())
        self.assertIn("command:", output.getvalue())
        self.assertIn("result: FAIL (exit code 3)", output.getvalue())
        self.assertIn("cwd:", output.getvalue())
        self.assertEqual(results[0]["command_text"], "fixture-check --bad-input")
        self.assertEqual(results[0]["cwd"], str(regression.ROOT.resolve()))


    def test_unknown_group_is_rejected_before_a_suite_starts(self):
        stderr = StringIO()
        with patch.object(sys, "argv", ["regression.py", "--full", "--groups", "not-a-group"]), redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as raised:
                regression.main()
        self.assertEqual(raised.exception.code, 2)
        self.assertIn("unknown check groups: not-a-group", stderr.getvalue())

    def test_selected_group_that_runs_no_checks_cannot_pass(self):
        stdout, stderr = StringIO(), StringIO()
        with patch.object(os, "environ", dict(os.environ)), patch.object(sys, "argv", ["regression.py", "--groups", "tools"]), \
                patch.object(regression, "run_check"), redirect_stdout(stdout), redirect_stderr(stderr):
            self.assertEqual(regression.main(), 1)
        self.assertFalse(json.loads(stdout.getvalue())["passed"])
        self.assertIn("produced no checks", stderr.getvalue())

    def test_aeon_group_runs_the_existing_module_suite(self):
        commands = []

        def record_check(results, name, command, **kwargs):
            commands.append(command)
            results.append({"check": name, "passed": True})

        args = ["regression.py", "--full", "--groups", "aeon"]
        with patch.object(os, "environ", dict(os.environ)), patch.object(sys, "argv", args), \
                patch.object(regression, "run_check", side_effect=record_check), redirect_stdout(StringIO()):
            self.assertEqual(regression.main(), 0)
        self.assertEqual([command[1:] for command in commands], [["test", "--prefix", "apps/aeon"]])

    def test_full_run_skips_aeon_suite_because_dedicated_workflow_covers_it(self):
        commands = []

        def record_check(results, name, command, **kwargs):
            commands.append(command)
            results.append({"check": name, "passed": True})

        args = ["regression.py", "--groups", "all"]
        with patch.object(os, "environ", dict(os.environ)), patch.object(sys, "argv", args), \
                patch.object(regression, "run_check", side_effect=record_check), redirect_stdout(StringIO()):
            regression.main()
        self.assertTrue(commands)
        self.assertFalse(any(cmd[-2:] == ["--prefix", "apps/aeon"] for cmd in commands))

    def test_workers_validation_and_parallel_huiguan_order(self):
        stderr = StringIO()
        with patch.object(sys, "argv", ["regression.py", "--groups", "tools", "--workers", "0"]), \
                redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as raised:
                regression.main()
        self.assertEqual(raised.exception.code, 2)
        self.assertIn("--workers must be at least 1", stderr.getvalue())

        seen = []

        def record_check(results, name, command, **kwargs):
            seen.append(name)
            results.append({"check": name, "passed": True})

        args = ["regression.py", "--full", "--groups", "huiguan", "--workers", "2"]
        with patch.object(os, "environ", dict(os.environ)), patch.object(sys, "argv", args), \
                patch.object(regression, "run_check", side_effect=record_check), redirect_stdout(StringIO()):
            self.assertEqual(regression.main(), 0)
        report_names = seen
        self.assertGreater(len(report_names), 5)
        self.assertIn("OAuth return allowlist", report_names)
        self.assertIn("Huiguan coc-sheet-browser", report_names)

    def test_tools_cannot_hide_a_selected_group_with_missing_options(self):
        for options, message in (([], "require --full"), (["--full"], "requires --modules")):
            with self.subTest(options=options):
                args = ["regression.py", "--groups", "tools,shell", *options]
                stderr = StringIO()
                with patch.object(sys, "argv", args), redirect_stderr(stderr):
                    with self.assertRaises(SystemExit) as raised:
                        regression.main()
                self.assertEqual(raised.exception.code, 2)
                self.assertIn(message, stderr.getvalue())

    def test_report_keeps_scope_and_rejects_a_different_checkout_or_groups(self):
        with tempfile.TemporaryDirectory() as tmp:
            scope_file = Path(tmp) / "scope.json"
            head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
            scope = {"head_sha": head, "base_sha": None, "regression_groups": ["tools"]}
            args = ["regression.py", "--groups", "tools", "--scope-report", str(scope_file)]

            def pass_check(results, name, command, **kwargs):
                results.append({"check": name, "passed": True})

            scope_file.write_text(json.dumps(scope), encoding="utf-8")
            stdout = StringIO()
            with patch.object(os, "environ", dict(os.environ)), patch.object(sys, "argv", args), \
                    patch.object(regression, "run_check", side_effect=pass_check), redirect_stdout(stdout):
                self.assertEqual(regression.main(), 0)
            report = json.loads(stdout.getvalue())
            self.assertEqual(report["change_scope"], scope)
            self.assertEqual(report["groups"], "tools")
            self.assertTrue(report["passed"])

            for override in ({"head_sha": "bad"}, {"regression_groups": ["shell"]}):
                with self.subTest(override=override):
                    scope_file.write_text(json.dumps({**scope, **override}), encoding="utf-8")
                    with patch.object(sys, "argv", args), redirect_stderr(StringIO()):
                        with self.assertRaises(SystemExit) as raised:
                            regression.main()
                    self.assertEqual(raised.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
