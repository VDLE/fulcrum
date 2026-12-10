"""Recreate a Fulcrum chart from chart-data.csv.

Install dependencies with python -m pip install pandas matplotlib
Then run python plot.py in any directory. Edit CONFIG to change the chart.
"""
import json
import math
import re
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd

CONFIG = json.loads(CONFIG_PLACEHOLDER)
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?", re.I)


def numeric(series):
    """Accept the same finite decimal syntax as the workspace."""
    values = series.map(lambda text: float(text) if DECIMAL.fullmatch(text) else math.nan)
    return values.where(values.map(math.isfinite))


def draw_chart(config, csv_path):
    # Keep identifiers, whitespace, and literal labels such as NA intact.
    table = pd.read_csv(csv_path, dtype=str, keep_default_na=False, skip_blank_lines=False)
    columns = config["columns"]
    kind = config["type"]
    frame = pd.DataFrame({"y": numeric(table.iloc[:, columns["y"]])})
    if columns["group"] is not None:
        frame["group"] = table.iloc[:, columns["group"]]
        frame = frame[frame["group"] != ""]
    else:
        frame["group"] = ""
    if kind in ("scatter", "line"):
        frame["x"] = numeric(table.iloc[:, columns["x"]])
    frame = frame.dropna()
    fig, ax = plt.subplots(figsize=(10, 5.4), layout="constrained")
    colors = config["colors"]
    grouped = frame.groupby("group", sort=False)["y"]

    if kind == "box":
        # Fulcrum uses linear quartiles and whiskers at the minimum and maximum.
        boxes = [
            dict(label=label or "All rows", whislo=values.min(), whishi=values.max(),
                 q1=values.quantile(.25), med=values.median(), q3=values.quantile(.75))
            for label, values in grouped
        ]
        ax.bxp(boxes, showfliers=False, boxprops={"color": colors[0]},
               whiskerprops={"color": colors[0]}, capprops={"color": colors[0]},
               medianprops={"color": colors[0]})
    elif kind == "bar":
        heights = grouped.mean()
        ax.bar([label or "All rows" for label in heights.index], heights, color=colors[0])
    else:
        for index, (label, rows) in enumerate(frame.groupby("group", sort=False)):
            style = {"color": colors[index % len(colors)], "label": label or None}
            if kind == "scatter":
                ax.scatter(rows["x"], rows["y"], alpha=.65, s=18, **style)
            elif kind == "line":
                averages = rows.groupby("x")["y"].mean()
                ax.plot(averages.index, averages, marker="o", markersize=4, **style)
            else:
                edges = config["binEdges"]
                if edges[0] == edges[-1]:
                    center = edges[0]
                    padding = abs(center) * .01 or .5
                    edges = [center - padding, center + padding]
                ax.hist(rows["y"], bins=edges, alpha=.4 if len(colors) > 1 else 1, **style)
        if config["legend"] and frame["group"].nunique() > 1:
            ax.legend()
    ax.set(title=config["title"], xlabel=config["xLabel"], ylabel=config["yLabel"])
    ax.set_axisbelow(True)
    ax.grid(axis="y", color="#dbe3eb")
    return fig


if __name__ == "__main__":
    directory = Path(__file__).resolve().parent
    figure = draw_chart(CONFIG, directory / CONFIG["input"])
    figure.savefig(directory / "fulcrum-chart.png", dpi=160)
