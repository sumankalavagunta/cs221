#!/usr/bin/env python3
"""Validate and summarize observed pilot data; a header-only CSV has zero records.

No dependencies, fabricated participants, inference tests, or automatic file writes.
Usage: python scripts/summarize-final-study.py INPUT.csv --format json
"""

import argparse
import csv
import json
import math
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path


FIELDS = [
    "participant_id", "sequence", "condition", "task_id", "task_order", "consent",
    "elapsed_seconds", "outcome", "response_text", "source_reference", "rubric_score",
    "usefulness", "evidence_note", "friction_note", "exact_quote", "quote_permission",
]
CONDITIONS = ("lecture_materials", "coursementor")
OUTCOMES = ("completed", "failed", "capped", "withdrawn")
SCHEDULES = {
    "A": (("lecture_materials", "rank"), ("coursementor", "shape")),
    "B": (("coursementor", "rank"), ("lecture_materials", "shape")),
    "C": (("lecture_materials", "shape"), ("coursementor", "rank")),
    "D": (("coursementor", "shape"), ("lecture_materials", "rank")),
}
CAP_SECONDS = 180


class StudyError(ValueError):
    """An input error that must be corrected before calculating summaries."""


def numeric(raw, field, line, low, high, integer=False, positive=False):
    if raw == "":
        return None
    try:
        value = float(raw)
    except ValueError as exc:
        raise StudyError(f"Line {line}: {field} must be numeric or blank.") from exc
    if not math.isfinite(value) or not low <= value <= high or (positive and value <= 0):
        interval = f"greater than 0 and at most {high}" if positive else f"{low} to {high}"
        raise StudyError(f"Line {line}: {field} must be {interval}.")
    if integer and not value.is_integer():
        raise StudyError(f"Line {line}: {field} must be an integer.")
    return int(value) if integer else value


def read_rows(path):
    rows = []
    seen_conditions = set()
    seen_orders = set()
    seen_tasks = set()
    participant_sequences = {}
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != FIELDS:
            raise StudyError("CSV header must exactly match study-results.template.csv (including order).")
        for raw in reader:
            line = reader.line_num
            if None in raw or any(value is None for value in raw.values()):
                raise StudyError(f"Line {line}: incorrect number of CSV columns.")
            row = {key: value.strip() for key, value in raw.items()}
            if not any(row.values()):
                continue
            participant = row["participant_id"]
            if not re.fullmatch(r"P[0-9]{2,3}", participant):
                raise StudyError(f"Line {line}: use an anonymous ID such as P01 (two or three digits).")
            sequence = row["sequence"]
            if sequence not in SCHEDULES:
                raise StudyError(f"Line {line}: sequence must be A, B, C, or D.")
            if row["condition"] not in CONDITIONS:
                raise StudyError(f"Line {line}: condition must be lecture_materials or coursementor.")
            if row["task_id"] not in ("rank", "shape"):
                raise StudyError(f"Line {line}: task_id must be rank or shape.")
            if row["task_order"] not in ("1", "2"):
                raise StudyError(f"Line {line}: task_order must be 1 or 2.")
            row["task_order"] = int(row["task_order"])
            if row["consent"] != "yes":
                raise StudyError(f"Line {line}: retain observations only with consent=yes.")
            if row["outcome"] not in OUTCOMES:
                raise StudyError(f"Line {line}: outcome must be completed, failed, capped, or withdrawn.")
            if row["quote_permission"] not in ("yes", "no"):
                raise StudyError(f"Line {line}: quote_permission must be yes or no.")
            if row["exact_quote"] and row["quote_permission"] != "yes":
                raise StudyError(f"Line {line}: remove exact_quote without explicit quotation permission.")
            if participant in participant_sequences and participant_sequences[participant] != sequence:
                raise StudyError(f"Line {line}: participant has inconsistent sequence assignments.")
            participant_sequences[participant] = sequence
            for seen, key, label in (
                (seen_conditions, (participant, row["condition"]), "participant/condition"),
                (seen_orders, (participant, row["task_order"]), "participant/task order"),
                (seen_tasks, (participant, row["task_id"]), "participant/task"),
            ):
                if key in seen:
                    raise StudyError(f"Line {line}: duplicate {label} observation.")
                seen.add(key)
            expected = SCHEDULES[sequence][row["task_order"] - 1]
            if (row["condition"], row["task_id"]) != expected:
                raise StudyError(f"Line {line}: condition/task order does not match sequence {sequence}.")
            row["elapsed_seconds"] = numeric(row["elapsed_seconds"], "elapsed_seconds", line,
                                               0, CAP_SECONDS, positive=True)
            row["rubric_score"] = numeric(row["rubric_score"], "rubric_score", line, 0, 2, integer=True)
            row["usefulness"] = numeric(row["usefulness"], "usefulness", line, 1, 5, integer=True)
            if row["outcome"] == "capped" and row["elapsed_seconds"] not in (None, CAP_SECONDS):
                raise StudyError(f"Line {line}: capped tasks must record {CAP_SECONDS} elapsed seconds or blank if missing.")
            row["valid_completion"] = row["outcome"] == "completed" and row["rubric_score"] == 2
            row["missing_fields"] = [field for field in FIELDS if row[field] in ("", None)]
            rows.append(row)
    return rows


def median_or_none(values):
    return statistics.median(values) if values else None


def summarize(rows, path):
    participants = defaultdict(dict)
    for row in rows:
        participants[row["participant_id"]][row["condition"]] = row
    pairs = []
    excluded = []
    complete_observation_pairs = 0
    both_valid_pairs = 0
    for participant, observations in sorted(participants.items()):
        missing_conditions = [condition for condition in CONDITIONS if condition not in observations]
        if missing_conditions:
            excluded.append({"participant_id": participant, "reason": "missing_condition_observation",
                             "conditions": missing_conditions})
            continue
        complete_observation_pairs += 1
        unsuccessful = [condition for condition in CONDITIONS if not observations[condition]["valid_completion"]]
        if unsuccessful:
            excluded.append({"participant_id": participant, "reason": "not_both_valid_completions",
                             "conditions": unsuccessful})
            continue
        both_valid_pairs += 1
        missing_times = [condition for condition in CONDITIONS if observations[condition]["elapsed_seconds"] is None]
        if missing_times:
            excluded.append({"participant_id": participant, "reason": "missing_elapsed_seconds",
                             "conditions": missing_times})
            continue
        lecture = observations["lecture_materials"]["elapsed_seconds"]
        mentor = observations["coursementor"]["elapsed_seconds"]
        pairs.append({"participant_id": participant,
                      "lecture_materials_seconds": lecture,
                      "coursementor_seconds": mentor,
                      "seconds_saved": lecture - mentor,
                      "paired_improvement_percent": (lecture - mentor) / lecture * 100})
    by_condition = {}
    for condition in CONDITIONS:
        observations = [row for row in rows if row["condition"] == condition]
        outcomes = Counter(row["outcome"] for row in observations)
        by_condition[condition] = {
            "attempts": len(observations),
            "outcomes": {outcome: outcomes[outcome] for outcome in OUTCOMES},
            "valid_completed": sum(row["valid_completion"] for row in observations),
            "invalid_completed": sum(row["outcome"] == "completed" and row["rubric_score"] in (0, 1)
                                     for row in observations),
            "completed_missing_score": sum(row["outcome"] == "completed" and row["rubric_score"] is None
                                           for row in observations),
            "failure_outcomes": outcomes["failed"],
            "censored_capped": outcomes["capped"],
            "censored_withdrawn": outcomes["withdrawn"],
            "missing_elapsed_seconds": sum(row["elapsed_seconds"] is None for row in observations),
            "missing_rubric_score": sum(row["rubric_score"] is None for row in observations),
            "missing_usefulness": sum(row["usefulness"] is None for row in observations),
            "paired_timing_n": len(pairs),
            "median_seconds_valid_completed_pairs_only": median_or_none(
                [pair[f"{condition}_seconds"] for pair in pairs]),
            "usefulness_observed_n": sum(row["usefulness"] is not None for row in observations),
            "usefulness_individual_ratings": [
                {"participant_id": row["participant_id"], "rating": row["usefulness"]}
                for row in observations],
        }
    return {
        "input_file": str(path),
        "status": "no_observations" if not rows else "observed_data",
        "participant_count": len(participants),
        "attempt_count": len(rows),
        "participants_with_both_condition_observations": complete_observation_pairs,
        "participants_with_both_valid_completions": both_valid_pairs,
        "timing_pair_denominator": len(pairs),
        "excluded_pair_count": len(excluded),
        "by_condition": by_condition,
        "paired_improvement": {
            "definition": "(lecture_materials_seconds - coursementor_seconds) / lecture_materials_seconds * 100",
            "eligible_participant_denominator": len(pairs),
            "total_observed_participants": len(participants),
            "median_percent": median_or_none([pair["paired_improvement_percent"] for pair in pairs]),
            "individual_pairs": pairs,
        },
        "excluded_pairs": excluded,
        "individual_outcomes": sorted(rows, key=lambda row: (row["participant_id"], row["task_order"])),
        "interpretation_limits": [
            "Only entered observations are counted; consent and external-volunteer status require human verification.",
            "Condition timing medians exclude any pair without two valid completions and two recorded times.",
            "All attempted-task elapsed times, including failures/caps/withdrawals, remain in individual_outcomes.",
            "Missing values are null or empty; no zero imputation is used.",
            "This compares official lecture materials with CourseMentor, not a basic-RAG baseline.",
            "Different task difficulty, incomplete counterbalancing, carryover, and a convenience sample limit comparisons.",
            "No causal adaptive-benefit claim, learning-gain estimate, p95, or significance test is supported.",
        ],
    }


def display(value):
    return "missing / not estimable" if value is None else f"{value:.2f}"


def text_summary(result):
    lines = [f"Input: {result['input_file']}", f"Status: {result['status']}",
             f"Observed participants: {result['participant_count']}; attempted tasks: {result['attempt_count']}",
             f"Timing pairs: {result['timing_pair_denominator']} / {result['participant_count']} observed participants"]
    if not result["attempt_count"]:
        lines.append("No participant records. No study result or timing estimate is available.")
    for condition, values in result["by_condition"].items():
        lines.append(f"{condition}: attempts={values['attempts']}; valid={values['valid_completed']}; "
                     f"invalid completed={values['invalid_completed']}; completed/unscored={values['completed_missing_score']}; "
                     f"failed={values['failure_outcomes']}; capped={values['censored_capped']}; withdrawn={values['censored_withdrawn']}")
        lines.append(f"  Paired-success median seconds: {display(values['median_seconds_valid_completed_pairs_only'])}; "
                     f"n={values['paired_timing_n']}; missing time={values['missing_elapsed_seconds']}; "
                     f"missing rubric={values['missing_rubric_score']}; missing usefulness={values['missing_usefulness']}")
    improvement = result["paired_improvement"]
    lines.append(f"Median paired improvement (%): {display(improvement['median_percent'])}; "
                 f"denominator={improvement['eligible_participant_denominator']} participants")
    for pair in improvement["individual_pairs"]:
        lines.append(f"  {pair['participant_id']}: lecture={pair['lecture_materials_seconds']:.2f}s; "
                     f"CourseMentor={pair['coursementor_seconds']:.2f}s; improvement={pair['paired_improvement_percent']:.2f}%")
    for exclusion in result["excluded_pairs"]:
        lines.append(f"Excluded pair {exclusion['participant_id']}: {exclusion['reason']} ({', '.join(exclusion['conditions'])})")
    for row in result["individual_outcomes"]:
        lines.append(f"Outcome {row['participant_id']} #{row['task_order']} {row['condition']}/{row['task_id']}: "
                     f"{row['outcome']}; seconds={display(row['elapsed_seconds'])}; score={row['rubric_score']}; "
                     f"valid={row['valid_completion']}; usefulness={row['usefulness']}; "
                     f"missing={','.join(row['missing_fields']) or 'none'}")
    lines.extend(f"Limit: {limit}" for limit in result["interpretation_limits"])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_path", type=Path, help="CSV containing actual observations, or the empty template")
    parser.add_argument("--format", choices=("text", "json"), default="text")
    args = parser.parse_args()
    try:
        result = summarize(read_rows(args.csv_path), args.csv_path)
    except (OSError, UnicodeError, csv.Error, StudyError) as exc:
        print(f"Study data error: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, ensure_ascii=False, allow_nan=False)
          if args.format == "json" else text_summary(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
