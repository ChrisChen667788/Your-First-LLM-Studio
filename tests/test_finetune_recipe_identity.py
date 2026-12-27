import json
import subprocess
import unittest
from scripts.finetune_worker import recipe_digest


class TrainingIdentity(unittest.TestCase):
    def test_small_rates_match_node_without_ignoring_real_changes(self):
        plan = {"learningRate": 1e-5, "small": [1e-7, 1e-6, 0.0000125, 1e21, 0.0, -0.0],
                "nested": {"10": 10, "2": 2, "说明": "1e-05", "ratio": 1.0}}
        script = """
const crypto = require("node:crypto");
function ordered(v) {
  if (Array.isArray(v)) return v.map(ordered);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])]));
}
const value = ordered(JSON.parse(require("fs").readFileSync(0, "utf8")));
console.log(crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex"));
"""
        wanted = subprocess.check_output(["node", "-e", script], text=True,
                                         input=json.dumps({"recipe": None, "plan": plan})).strip()
        self.assertEqual(recipe_digest(None, plan), wanted)
        self.assertNotEqual(recipe_digest(None, dict(plan, learningRate=1.1e-5)), wanted)
        with self.assertRaises(ValueError):
            recipe_digest(None, {"rate": float("inf")})
