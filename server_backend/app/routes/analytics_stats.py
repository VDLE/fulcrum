from inspect import getsource
from io import BytesIO
from json import loads
from math import isfinite

import polars as pl
from flask import Blueprint, Response, jsonify, request, send_file

from app.utility.analytics import stats_engine
from app.utility.analytics.stats_engine import (
    describe, independent_ttest, linear_fit, one_way_anova, paired_ttest,
)


bp = Blueprint("analytics_stats", __name__)


@bp.get("/api/stats/python-methods")
def python_methods():
    """Supply the same calculation functions that power the live Stats Engine."""
    # Include the helpers these functions call. The browser adds the inputs
    # and script entry point, so the completed export runs without Fulcrum.
    methods = (
        stats_engine._numeric_values, stats_engine._modes, describe,
        stats_engine._sample, stats_engine._pairs, stats_engine._finite,
        stats_engine._t_result, independent_ttest, paired_ttest, one_way_anova,
    )
    imports = (
        "from collections import Counter\n"
        "from math import isfinite, isnan, sqrt\n"
        "from statistics import mean, median, quantiles, variance"
    )
    source = "\n\n\n".join([imports, *(getsource(method).strip() for method in methods)])
    return Response(source, mimetype="text/x-python")


@bp.post("/api/stats/export/parquet")
def export_parquet():
    """Encode the current analysis table without saving a dataset on the server."""
    max_bytes = 32 * 1024 * 1024
    if not request.is_json:
        return jsonify(error="Send the export table as JSON."), 415
    raw = request.stream.read(max_bytes + 1)
    if len(raw) > max_bytes:
        return jsonify(error="The export is too large for the Parquet service."), 413

    # The browser sends a schema so blank columns and sparse statistical results
    # retain their intended types, even when every value in a column is missing.
    types = {
        "text": pl.String,
        "number": pl.Float64,
        "count": pl.Int64,
        "numbers": pl.List(pl.Float64),
    }
    try:
        payload = loads(raw)
        fields = payload["fields"]
        rows = payload["rows"]
        if not isinstance(fields, list) or not fields or not isinstance(rows, list):
            raise ValueError
        schema = [(field["name"], types[field["type"]]) for field in fields]
        names = [name for name, _ in schema]
        if not all(isinstance(name, str) and name.strip() for name in names):
            raise ValueError
        if len(set(names)) != len(names) or not 1 <= len(rows) <= 50_001:
            raise ValueError
        if any(not isinstance(row, list) or len(row) != len(schema) for row in rows):
            raise ValueError
        frame = pl.DataFrame(rows, schema=schema, orient="row")
    except (
        KeyError, TypeError, ValueError, OverflowError, RecursionError,
        pl.exceptions.PolarsError,
    ):
        return jsonify(error="Invalid table or column types for Parquet export."), 400

    output = BytesIO()
    frame.write_parquet(output)
    output.seek(0)
    return send_file(output, mimetype="application/vnd.apache.parquet")


@bp.post("/api/stats/describe")
def describe_sample():
    """Summarize pasted numbers without reading or modifying study data."""
    payload = request.get_json(silent=True)
    if isinstance(payload, dict) and "samples" in payload:
        return describe_groups(payload)
    text = payload.get("values") if isinstance(payload, dict) else None
    if not isinstance(text, str):
        return jsonify(error="Enter numbers separated by commas or whitespace."), 400
    if len(text) > 100_000:
        return jsonify(error="Enter at most 100,000 characters."), 400

    try:
        # Splitting on whitespace also accepts lines and tab-separated values.
        values = [float(token) for token in text.replace(",", " ").split()]
        if not values or not all(map(isfinite, values)):
            raise ValueError("Expected finite values")
        result = describe(values)
    except ValueError:
        return jsonify(error="Enter at least one number and use only finite numbers."), 400
    except OverflowError:
        return jsonify(error="These numbers are too large to summarize."), 400
    if any(isinstance(value, float) and not isfinite(value) for value in result.values()):
        return jsonify(error="These numbers are too large to summarize."), 400

    return jsonify(result)


def describe_groups(payload):
    samples = payload["samples"]
    test = payload.get("test")
    if not isinstance(samples, list) or not 1 <= len(samples) <= 500:
        return jsonify(error="Provide between 1 and 500 samples."), 400
    if not all(isinstance(sample, list) and sample for sample in samples):
        return jsonify(error="Every sample must contain numeric values."), 400
    if sum(map(len, samples)) > 50_000:
        return jsonify(error="Provide at most 50,000 values."), 400
    if test not in (None, "independent", "welch", "anova", "paired"):
        return jsonify(error="Choose a supported comparison test."), 400
    if test in ("independent", "welch") and len(samples) != 2:
        return jsonify(error="An independent-samples t-test requires two groups."), 400
    if test == "anova" and len(samples) < 2:
        return jsonify(error="One-way ANOVA requires at least two groups."), 400
    try:
        if not all(_is_number(value) for sample in samples for value in sample):
            raise ValueError("Samples must contain only finite numbers.")
        summaries = [describe(sample) for sample in samples]
        if any(isinstance(value, float) and not isfinite(value)
               for summary in summaries for value in summary.values()):
            raise OverflowError
        comparison = None
        if test in ("independent", "welch"):
            comparison = independent_ttest(*samples, equal_var=test == "independent")
        if test == "paired":
            comparison = paired_ttest(*_paired_columns(payload.get("pairs"), minimum=2))
        if test == "anova":
            comparison = one_way_anova(*samples)
    except ValueError as error:
        return jsonify(error=str(error)), 400
    except OverflowError:
        return jsonify(error="These numbers are too large to summarize."), 400
    return jsonify(summaries=summaries, comparison=comparison)


def _is_number(value):
    return type(value) in (float, int) and isfinite(value)


def _paired_columns(pairs, minimum):
    if not isinstance(pairs, list) or not minimum <= len(pairs) <= 50_000:
        raise ValueError(f"Provide between {minimum} and 50,000 complete numeric pairs.")
    if not all(
        isinstance(pair, list) and len(pair) == 2 and all(map(_is_number, pair))
        for pair in pairs
    ):
        raise ValueError("Each pair must contain two finite numbers.")
    return zip(*pairs)


@bp.post("/api/stats/regression")
def fit_regression():
    payload = request.get_json(silent=True)
    try:
        pairs = payload.get("pairs") if isinstance(payload, dict) else None
        result = linear_fit(*_paired_columns(pairs, minimum=3))
        if result["slope"] is None or result["intercept"] is None:
            raise ValueError("The fit could not estimate a finite slope and intercept.")
    except ValueError as error:
        return jsonify(error=str(error)), 400
    except OverflowError:
        return jsonify(error="These values are too large to fit."), 400
    return jsonify(result)
