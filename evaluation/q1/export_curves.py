#!/usr/bin/env python3
"""Run one Q1 evaluation offline and export its JSON, round CSV and SVG together."""
from argparse import ArgumentParser
import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape

import multiseed
import paired_report
from paired_readiness import digest
from public_labels import serialize
from scoring import ROUNDS, need, score
from selector_replay import unique_keys

# Only internal labels, never input filenames, job IDs or operator text, reach the chart/CSV.
PILOT = "karera-q1-key-free-grid/v1"
TRACE = "karera-q1-scored-trace/v1"
MODES = {
    PILOT: ("Key-free rehearsal", "Synthetic profiles, partial public labels. No CV or LLM. Not the proposal benchmark.",
            "deterministic_information_gain", "deterministic_information_gain_minus_baseline_auc"),
    paired_report.SCHEMA: ("Restricted paired replay", "Synthetic profiles, partial labels. Model use unverified. Not the proposal benchmark.",
                           paired_report.CANDIDATES, "restricted_candidates_eig_minus_comparator_auc"),
    TRACE: ("Four-arm trace scoring", "Submitted predictions only. Corpus, model use and method identities are unverified.",
            "eig_llm", "eig_paired_profile_auc_delta"),
}
LABELS = {
    "static_prior": "Static prior", "fixed_questions": "Fixed questions",
    "deterministic_information_gain": "Deterministic EIG",
    paired_report.SELECTOR: "Restricted selector", paired_report.CANDIDATES: "Candidate EIG",
    "static_cv": "Static / CV", "fixed_form": "Fixed form",
    "freeform_llm": "LLM selection", "eig_llm": "LLM + EIG",
}
STYLES = (("#5e697b", "3 5"), ("#2157b9", "none"), ("#9c4905", "10 4"),
          ("#743fac", "8 4 2 4"), ("#007863", "14 4"))


def evaluate(args):
    if args.mode == "pilot":
        report = multiseed.run_grid()
        need(serialize(report) == multiseed.REPORT.read_bytes(), "pilot differs from frozen report")
        return report
    if args.mode == "paired":
        return paired_report.report(args.manifest.read_bytes(), args.selector.read_bytes(),
                                    args.candidates.read_bytes())
    raw = args.trace.read_bytes()
    result = score(json.loads(raw, object_pairs_hook=unique_keys))
    return {"schema": TRACE, "trace_sha256": digest(raw), **result}


def counts(report):
    if report["schema"] == TRACE:
        return report["profile_count"], report["untied_pairs_scored"], report["oracle_pair_ties_excluded"]
    return report["profiles_scored"], report["scored_observations_per_round"], report["oracle_ties_excluded"]


def round_csv(report, sha):
    _, _, comparator, key = MODES[report["schema"]]
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["schema", "evidence", "report_sha256", "profiles", "observations_per_round",
                     "oracle_ties_excluded", "policy", "round", "accuracy", "normalized_auc",
                     "comparator", "comparator_minus_policy_auc", "delta_ci95_low", "delta_ci95_high"])
    for policy, summary in report["policies"].items():
        diff = report[key].get(policy)
        interval = [diff["delta"], *diff["ci95"]] if diff else ["", "", ""]
        for i, accuracy in enumerate(summary["rounds"], start=1):
            writer.writerow([report["schema"], report["evidence"], sha, *counts(report),
                             policy, i, accuracy, summary["auc"], comparator, *interval])
    return buf.getvalue().encode()


def chart(report, sha):
    title, scope, comparator, key = MODES[report["schema"]]
    profiles, eligible, ties = counts(report)
    policies = report["policies"]
    height = 510 + 34 * len(policies)
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="{height}" '
           f'viewBox="0 0 1024 {height}" role="img" aria-labelledby="title desc">',
           f'<title id="title">Q1 pairwise accuracy: {title}</title>',
           f'<desc id="desc">{scope} Source report SHA-256: {sha}</desc>',
           '<rect width="100%" height="100%" fill="#ffffff"/>',
           '<g font-family="DejaVu Sans, sans-serif" fill="#15273c">']

    def label(x, y, text, size=15, anchor="start", bold=False):
        svg.append(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" '
                   f'font-weight="{700 if bold else 400}">{escape(text)}</text>')

    label(40, 42, "Q1   /   " + title, 24, bold=True)
    label(40, 74, scope, 16)
    label(40, 103, f"{profiles:,} profiles     ·     {eligible:,} scored observations per round"
                   f"     ·     {ties:,} oracle ties excluded")
    label(40, 142, "Mean pairwise accuracy", bold=True)
    label(968, 142, "Round", anchor="end")
    for tick in range(5):
        y = 364 - tick * 50
        label(89, y + 5, f"{25 * tick}%", 14, "end")
        svg.append(f'<path d="M102 {y} H968" stroke="#d6dfe7"/>')
    xs = [102 + i * 866 / (ROUNDS - 1) for i in range(ROUNDS)]
    for i, x in enumerate(xs, start=1):
        label(round(x), 389, str(i), 14, "middle")
    label(40, 425, "Policy", bold=True)
    label(412, 425, "Round 10", anchor="end", bold=True)
    label(525, 425, "AUC", anchor="end", bold=True)
    label(568, 425, f"{LABELS[comparator]} minus policy · AUC [95% CI]", 14, bold=True)
    for i, (policy, values) in enumerate(policies.items()):
        y = 457 + 34 * i
        color, dash = STYLES[i]
        stroke = f'stroke="{color}" stroke-dasharray="{dash}" stroke-width="3"'
        points = " ".join(f"{x:.2f},{364 - 200 * a:.2f}"
                          for x, a in zip(xs, values["rounds"], strict=True))
        svg.append(f'<polyline fill="none" {stroke} points="{points}"/>')
        svg.append(f'<path d="M40 {y - 5} h44" {stroke}/>')
        label(96, y, LABELS[policy])
        label(412, y, f'{values["rounds"][-1]:.2%}', anchor="end")
        label(525, y, f'{values["auc"]:.4f}', anchor="end")
        diff = report[key].get(policy)
        if diff:
            lo, hi = diff["ci95"]
            label(568, y, f'{diff["delta"]:+.4f}   [{lo:+.4f},  {hi:+.4f}]')
        else:
            label(568, y, "Comparator")
    label(40, height - 34, "AUC: normalized area, rounds 1–10. Intervals: paired profile bootstrap, conditional on these data.", 14)
    label(40, height - 13, f"Report SHA-256: {sha}", 12)
    return ("\n".join(svg + ["</g></svg>"]) + "\n").encode()


def export(report, out):
    # Publish only complete bundles. Never mix old and new results on a failed replay.
    need(not out.exists() and not out.is_symlink(), "choose a new output directory")
    raw = serialize(report)
    sha = digest(raw)
    with TemporaryDirectory(dir=out.parent) as temp:
        folder = Path(temp) / "bundle"
        folder.mkdir()
        (folder / "report.json").write_bytes(raw)
        (folder / "curves.csv").write_bytes(round_csv(report, sha))
        (folder / "curves.svg").write_bytes(chart(report, sha))
        folder.rename(out)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="new directory under an existing parent")
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("pilot", help="reproduce and verify the frozen key-free grid")
    paired = modes.add_parser("paired", help="preflight and replay both restricted trace imports")
    for name in ("manifest", "selector", "candidates"):
        paired.add_argument("--" + name, type=Path, required=True)
    modes.add_parser("trace", help="score a complete four-arm trace").add_argument("trace", type=Path)
    args = parser.parse_args()
    try:
        export(evaluate(args), args.out)
    except (OSError, ValueError, TypeError, KeyError, IndexError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
