"""Replay the checked-in Python-only notebook from a clean interpreter without Jupyter."""
import json
from pathlib import Path
import subprocess
import sys
import unittest


class OfflineEda(unittest.TestCase):
    def test_saved_outputs_match_replay(self):
        path = Path(__file__).with_name("eda.ipynb")
        notebook = json.loads(path.read_bytes())
        cells = [c for c in notebook["cells"] if c["cell_type"] == "code"]
        self.assertTrue(cells)
        expected = []
        for i, cell in enumerate(cells, 1):
            self.assertEqual(cell["execution_count"], i)
            self.assertTrue(cell["outputs"])
            for output in cell["outputs"]:
                self.assertEqual((output["output_type"], output["name"]), ("stream", "stdout"))
                expected.extend(output["text"])

        source = "\n\n".join("".join(c["source"]) for c in cells)
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-X", "utf8", "-"],
            cwd=path.resolve().parents[2], input=source, capture_output=True, encoding="utf-8",
            timeout=120,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "".join(expected))
