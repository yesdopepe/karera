#!/usr/bin/env python3
"""Development runs only: profile seeds 401-403 and the development half of the pool. Never reads the test half."""
from argparse import ArgumentParser
from functools import partial
import itertools
import json
from pathlib import Path
import time

import numpy as np

from build_pool import split
from elicitation import Settings
from model_cache import ModelCache
from policies import Bank, FIXED_FORMS, Fixed, ModelProposes, ModelSelects
from simulate import Person, auc, generate, held_out, preference_model, run_policy

HERE = Path(__file__).parent
SEEDS = (401, 402, 403)


def development_jobs():
    """Two employer-disjoint halves of the development part: one the policies may see, one for scoring."""
    jobs = [job for job in json.loads((HERE / "pool.json").read_text(encoding="utf-8"))["jobs"] if job["part"] == "development"]
    side = split(jobs)
    return tuple([job for job in jobs if side[job["employer"]] == name] for name in ("development", "test"))


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--models", action="store_true", help="include the two model arms")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--budget", type=float, default=0.5)
    parser.add_argument("--people", type=int, default=50)
    parser.add_argument("--seeds", type=int, nargs="+", default=list(SEEDS))
    parser.add_argument("--noise", type=float, nargs="+", default=[0.0, 0.1])
    parser.add_argument("--effort", nargs="+", default=["low"])
    parser.add_argument("--all-gains", action="store_true", help="also run the model arm with the two information measures")
    parser.add_argument("--grid", action="store_true", help="compare model settings on the arms without a model")
    args = parser.parse_args()
    if not set(args.seeds) <= set(SEEDS):
        parser.error("development seeds only")
    reference, scoring = development_jobs()
    cache = ModelCache(HERE / "cache" / "development.jsonl.gz", live=args.live, budget_usd=args.budget)
    grid = [Settings()]
    if args.grid:
        grid = [Settings(choice_precision=b, slip=e) for b, e in itertools.product((8.0, 20.0, 40.0), (0.02, 0.05, 0.1))]
    try:
        for settings, noise in itertools.product(grid, args.noise):
            model = preference_model(settings, reference)
            arms = {f"fixed:{name}": Fixed(name) for name in FIXED_FORMS}
            gains = {"parameters": model.parameter_gain, "ranking_information": model.ranking_gain,
                     "ranking_accuracy": partial(model.ranking_gain, measure="accuracy")}
            arms |= {f"bank:{name}": Bank(gain) for name, gain in gains.items()}
            if args.grid:
                arms = {name: arms[name] for name in ("fixed:values_then_top", "bank:ranking_accuracy")}
            table = {}
            for seed in args.seeds:
                people = [Person(profile, seed, noise) for profile in generate(seed)["profiles"]]
                people = people[::50 // args.people] if args.people < 50 else people
                _, left, right = held_out(scoring, seed)
                live = dict(arms)
                if args.models:
                    for effort in args.effort:
                        live[f"model_selects:{effort}"] = ModelSelects(cache, reference, seed, effort)
                        for name, gain in gains.items() if args.all_gains else [("ranking_accuracy", gains["ranking_accuracy"])]:
                            live[f"model_proposes:{effort}:{name}"] = ModelProposes(cache, reference, seed, gain, effort)
                for name, policy in live.items():
                    started = time.monotonic()
                    curves, _ = run_policy(policy, people, model, left, right)
                    entry = table.setdefault(name, {"curves": [], "seconds": 0.0, "stats": {}})
                    entry["curves"] += curves
                    entry["seconds"] += time.monotonic() - started
                    for key, value in getattr(policy, "stats", {}).items():
                        entry["stats"][key] = entry["stats"].get(key, 0) + value
            print(f"\nprecision={settings.choice_precision} slip={settings.slip} noise={noise}")
            for name, entry in table.items():
                mean = np.mean(entry["curves"], axis=0)
                print(f"{name:42} auc {np.mean([auc(c) for c in entry['curves']]):.4f}  r10 {mean[-1]:.4f}  "
                      + " ".join(f"{x:.3f}" for x in mean) + f"  {entry['seconds']:.0f}s {entry['stats'] or ''}")
    finally:
        if args.models:
            cache.save()
            print(cache.usage(), "spent so far", round(cache.spent(), 4))


if __name__ == "__main__":
    main()
