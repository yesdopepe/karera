#!/usr/bin/env python3
"""The scored Q1 run described in PROTOCOL.md.

  python run_benchmark.py --check          repeat everything offline and compare with results/
  python run_benchmark.py --write          repeat everything offline and rewrite results/
  node --env-file=... live.mjs run_benchmark.py --live --write   first run, calls the model
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
from functools import partial
import gzip
import io
import json
from pathlib import Path

import numpy as np

import cv_baseline
from chart import curves_svg
from elicitation import VALUE, Settings
from model_cache import ModelCache, digest
from policies import MODEL, PROPOSE, ROUNDS, SELECT, Bank, Fixed, ModelProposes, ModelSelects
from simulate import Person, accuracy, auc, generate, held_out, preference_model, run_policy

HERE = Path(__file__).parent
RESULTS = HERE / "results"
CACHE = HERE / "cache" / "benchmark.jsonl.gz"
SEEDS = (5101, 5102, 5103, 5104, 5105)
SENSITIVITY_SEEDS = SEEDS[:2]
MAIN = ("static_cv", "fixed_form", "freeform_llm", "eig_llm")
EXTRA = ("eig_llm_parameters", "eig_bank", "fixed_product_form")
CONDITIONS = {
    "main": {"seeds": SEEDS, "arms": MAIN + EXTRA, "person": {}},
    "noisy_answers": {"seeds": SENSITIVITY_SEEDS, "arms": MAIN, "person": {"noise": 0.1}},
    "flat_weights": {"seeds": SENSITIVITY_SEEDS, "arms": MAIN, "person": {"flat": True}},
}
BOOTSTRAP_DRAWS, BOOTSTRAP_SEED, TARGET = 10_000, 20261224, 0.75


def policy(arm, cache, reference, seed, model):
    ranking = partial(model.ranking_gain, measure="accuracy")
    return {
        "fixed_form": lambda: Fixed("values_then_top"),
        "fixed_product_form": lambda: Fixed("values_then_pairs"),
        "freeform_llm": lambda: ModelSelects(cache, reference, seed),
        "eig_llm": lambda: ModelProposes(cache, reference, seed, ranking),
        "eig_llm_parameters": lambda: ModelProposes(cache, reference, seed, model.parameter_gain),
        "eig_bank": lambda: Bank(ranking),
    }[arm]()


def run_condition(name, spec, cache, pool, model):
    parts = {part: [job for job in pool["jobs"] if job["part"] == part] for part in ("development", "test")}
    people_rows, turns, stats = [], [], defaultdict(Counter)
    for seed in spec["seeds"]:
        profiles = generate(seed)["profiles"]
        people = [Person(profile, seed, **spec["person"]) for profile in profiles]
        _, left, right = held_out(parts["test"], seed)
        curves = {}
        for arm in spec["arms"]:
            if arm == "static_cv":
                curves[arm] = [[accuracy(cv_baseline.predict(cv_baseline.cv_facts(profile, seed), left, right), person.gold(left, right))]
                               * ROUNDS for profile, person in zip(profiles, people)]
                continue
            chooser = policy(arm, cache, parts["development"], seed, model)
            curves[arm], histories = run_policy(chooser, people, model, left, right)
            stats[arm].update(getattr(chooser, "stats", {}))
            turns += [{"condition": name, "seed": seed, "person": person.key, "arm": arm,
                       "turns": [[question.as_json() if question else None, answer] for question, answer in history]}
                      for person, history in zip(people, histories)]
        for i, person in enumerate(people):
            gold = person.gold(left, right)
            people_rows.append({"condition": name, "seed": seed, "person": person.key, "archetype": person.archetype,
                                "decided_pairs": int((gold != 0).sum()), "tied_pairs": int((gold == 0).sum()),
                                "curves": {arm: curves[arm][i] for arm in spec["arms"]}})
        print(name, seed, {arm: round(float(np.mean([auc(c) for c in curves[arm]])), 4) for arm in spec["arms"]}, flush=True)
    return people_rows, turns, {arm: dict(count) for arm, count in stats.items()}


class Bootstrap:
    """Whole people are resampled inside seed and preference group; one set of draws serves every statistic."""
    def __init__(self, rows):
        groups = defaultdict(list)
        for i, row in enumerate(rows):
            groups[row["seed"], row["archetype"]].append(i)
        rng = np.random.default_rng(BOOTSTRAP_SEED)
        self.picks = np.concatenate([np.array(members)[rng.integers(0, len(members), (BOOTSTRAP_DRAWS, len(members)))]
                                     for _, members in sorted(groups.items())], axis=1)

    def interval(self, values, level=0.95):
        means = np.asarray(values)[self.picks].mean(1)
        tail = (1 - level) / 2
        return [round(float(x), 5) for x in np.quantile(means, (tail, 1 - tail))]


def summarise(rows, arms):
    boot = Bootstrap(rows)
    curves = {arm: np.array([row["curves"][arm] for row in rows]) for arm in arms}
    areas = {arm: np.array([auc(curve) for curve in curves[arm]]) for arm in arms}
    summary = {"people": len(rows), "decided_pairs": sum(row["decided_pairs"] for row in rows),
               "tied_pairs_left_out": sum(row["tied_pairs"] for row in rows), "arms": {}, "eig_llm_minus": {}}
    for arm in arms:
        summary["arms"][arm] = {
            "rounds": [round(float(x), 5) for x in curves[arm].mean(0)],
            "rounds_ci95": [boot.interval(curves[arm][:, i]) for i in range(ROUNDS)],
            "round_10": round(float(curves[arm][:, -1].mean()), 5), "round_10_ci95": boot.interval(curves[arm][:, -1]),
            "area": round(float(areas[arm].mean()), 5), "area_ci95": boot.interval(areas[arm]),
        }
    for arm in arms:
        if arm != "eig_llm":
            gap = areas["eig_llm"] - areas[arm]
            summary["eig_llm_minus"][arm] = {
                "area_difference": round(float(gap.mean()), 5), "ci95": boot.interval(gap), "ci97_5": boot.interval(gap, 0.975),
                "people_better": int((gap > 1e-12).sum()), "people_worse": int((gap < -1e-12).sum()),
                "rounds": [round(float(x), 5) for x in (curves["eig_llm"] - curves[arm]).mean(0)],
                "rounds_ci95": [boot.interval((curves["eig_llm"] - curves[arm])[:, i]) for i in range(ROUNDS)]}
    return summary


def verdict(main):
    proposed, gaps = main["arms"]["eig_llm"], main["eig_llm_minus"]
    beats = {arm: gaps[arm]["ci97_5"][0] > 0 for arm in ("fixed_form", "freeform_llm")}
    reached = proposed["round_10"] >= TARGET and proposed["round_10_ci95"][0] >= TARGET
    return {"round_10_target": TARGET, "round_10_target_met": bool(reached), "beats": beats,
            "beats_at_least_one": any(beats.values()), "beats_both": all(beats.values()),
            "q1_met": bool(reached and any(beats.values()))}


def error_analysis(rows, turns):
    """Where the proposed method gains and loses against each strong baseline."""
    by_group = defaultdict(list)
    for row in rows:
        by_group[row["archetype"]].append(row)
    groups = {group: {arm: round(float(np.mean([auc(row["curves"][arm]) for row in members])), 5) for arm in MAIN + ("eig_bank",)}
              for group, members in sorted(by_group.items())}
    kinds = {arm: [dict(Counter("wasted" if turn["turns"][i][0] is None else turn["turns"][i][0]["type"]
                                for turn in turns if turn["arm"] == arm)) for i in range(ROUNDS)]
             for arm in ("freeform_llm", "eig_llm", "eig_llm_parameters", "eig_bank")}
    covered = {}
    for arm in ("fixed_form", "freeform_llm", "eig_llm", "eig_llm_parameters", "eig_bank"):
        counts = [[len({turn[0]["dimensions"][0] for turn in entry["turns"][:i + 1] if turn[0] and turn[0]["type"] == VALUE})
                   for i in range(ROUNDS)] for entry in turns if entry["arm"] == arm]
        covered[arm] = [round(float(x), 3) for x in np.mean(counts, axis=0)]
    return {"area_by_most_important_dimension": groups, "question_types_by_round": kinds,
            "mean_dimensions_with_known_preference_by_round": covered}


def table(rows):
    buffer = io.StringIO()
    csv.writer(buffer, lineterminator="\n").writerows(rows)
    return buffer.getvalue().encode("utf-8")


def outputs(cache):
    pool_bytes = (HERE / "pool.json").read_bytes()
    pool = json.loads(pool_bytes)
    settings = Settings()
    model = preference_model(settings, [job for job in pool["jobs"] if job["part"] == "development"])
    rows, turns, stats, summaries = [], [], {}, {}
    for name, spec in CONDITIONS.items():
        found, asked, counts = run_condition(name, spec, cache, pool, model)
        summaries[name] = summarise(found, spec["arms"])
        rows, turns, stats[name] = rows + found, turns + asked, counts
    main_rows = [row for row in rows if row["condition"] == "main"]
    usage = cache.usage()
    report = {
        "schema": "karera-q1-benchmark/v2",
        "scope": "Invented people, real postings, model-made labels that no person has reviewed. Not evidence about real users.",
        "protocol_sha256": digest((HERE / "PROTOCOL.md").read_bytes()), "pool_sha256": digest(pool_bytes),
        "profile_seeds": list(SEEDS), "model": MODEL, "settings": vars(settings),
        "prompt_sha256": {"freeform_llm": digest(SELECT), "eig_llm": digest(PROPOSE)},
        "model_usage": {key: usage[key] for key in ("distinct_calls", "tokens_in", "tokens_out", "cost_usd", "latency_ms_median", "latency_ms_p95")},
        "bootstrap": {"draws": BOOTSTRAP_DRAWS, "seed": BOOTSTRAP_SEED, "unit": "person within seed and preference group"},
        "verdict": verdict(summaries["main"]), "conditions": summaries, "model_reply_counts": stats,
        "error_analysis": error_analysis(main_rows, [turn for turn in turns if turn["condition"] == "main"]),
    }
    curve_rows = [["condition", "method", "round", "accuracy", "ci95_low", "ci95_high"]]
    table_rows = [["condition", "method", "round_10_accuracy", "ci95_low", "ci95_high", "reaches_0.75", "area", "area_ci95_low",
                   "area_ci95_high", "eig_llm_minus_this", "difference_ci95_low", "difference_ci95_high"]]
    for name, summary in summaries.items():
        for arm, entry in summary["arms"].items():
            curve_rows += [[name, arm, i + 1, entry["rounds"][i], *entry["rounds_ci95"][i]] for i in range(ROUNDS)]
            gap = summary["eig_llm_minus"].get(arm)
            table_rows.append([name, arm, entry["round_10"], *entry["round_10_ci95"], "yes" if entry["round_10_ci95"][0] >= TARGET else "no",
                               entry["area"], *entry["area_ci95"], *([gap["area_difference"], *gap["ci95"]] if gap else ["", "", ""])])
    person_rows = [["condition", "seed", "person", "most_important", "decided_pairs", "tied_pairs", "method", *[f"round_{i + 1}" for i in range(ROUNDS)], "area"]]
    for row in rows:
        for arm, curve in row["curves"].items():
            person_rows.append([row["condition"], row["seed"], row["person"], row["archetype"], row["decided_pairs"], row["tied_pairs"], arm,
                                *[round(x, 5) for x in curve], round(auc(curve), 5)])
    asked = "".join(json.dumps(turn, sort_keys=True) + "\n" for turn in turns).encode("utf-8")
    return {
        "results.json": (json.dumps(report, indent=1) + "\n").encode("utf-8"),
        "curves.csv": table(curve_rows), "summary.csv": table(table_rows), "people.csv": table(person_rows),
        "questions.jsonl.gz": gzip.compress(asked, 9, mtime=0),
        "learning-curves.svg": curves_svg(summaries["main"], MAIN).encode("utf-8"),
    }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="call the model for anything not cached")
    parser.add_argument("--budget", type=float, default=1.9)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    cache = ModelCache(CACHE, live=args.live, budget_usd=args.budget)
    try:
        files = outputs(cache)
    finally:
        if args.live:
            cache.save()
            print(cache.usage())
    if args.check:
        # The gzip container can differ between zlib builds, so compare what is inside.
        plain = {name: gzip.decompress(data) if name.endswith(".gz") else data for name, data in files.items()}
        for name, data in plain.items():
            saved = (RESULTS / name).read_bytes()
            if (gzip.decompress(saved) if name.endswith(".gz") else saved) != data:
                raise SystemExit(f"results/{name} differs from this run")
        print("All results verified offline:", ", ".join(files))
        return
    RESULTS.mkdir(exist_ok=True)
    for name, data in files.items():
        (RESULTS / name).write_bytes(data)
    print(json.dumps(json.loads(files["results.json"])["verdict"], indent=1))


if __name__ == "__main__":
    main()
