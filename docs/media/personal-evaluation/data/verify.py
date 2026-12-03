"""Repeat the strict JSON checks on the published examples using Python 3."""
import hashlib
import json
import sys
from pathlib import Path


def unique_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate key")
        obj[key] = value
    return obj


def reject_non_json(value):
    raise ValueError("invalid JSON constant: " + value)


def strict_pass(answer, expected):
    try:
        obj = json.loads(answer, object_pairs_hook=unique_keys, parse_constant=reject_non_json)
    except ValueError:
        return False
    if not isinstance(obj, dict) or obj.keys() != expected.keys():
        return False
    for key, reference in expected.items():
        value = obj[key]
        if type(reference) is int:
            if type(value) not in (int, float) or value != reference:
                return False
        elif type(value) is not type(reference) or value != reference:
            return False
    return True


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("answers.json")
    document = json.loads(path.read_text(encoding="utf-8"))
    if document["format"] != "first-llm-studio/public-example-answers/v1":
        raise ValueError("unexpected input format")
    for run in document["runs"]:
        totals = []
        for side in ("baseline", "candidate"):
            passed = 0
            for row in run["rows"]:
                record = row[side]
                answer = record["answer"]
                checksum = hashlib.sha256(answer.encode("utf-8")).hexdigest()
                result = strict_pass(answer, row["expected"])
                if checksum != record["answerSha256"] or result is not record["strictPass"]:
                    raise ValueError(f"{run['run']}: mismatch for {row['source']} ({side})")
                passed += result
            totals.append(f"{passed}/{len(run['rows'])}")
        print(f"{run['run']:<20} baseline {totals[0]}   candidate {totals[1]}   recorded verdict {run['recordedVerdict']}")


if __name__ == "__main__":
    main()
