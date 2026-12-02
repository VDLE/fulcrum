import matplotlib.pyplot as plt
from matplotlib.patches import Patch


def main():
    # Fulcrum already prepared the plotted values, including any aggregation,
    # histogram bins, or box-plot summaries. These are embedded above.
    points = CHART["points"]
    chart_type = CHART["type"]
    labels = [point["x"] for point in points]
    colors = [point["color"] for point in points]
    use_numeric_x = chart_type in ("line", "scatter")
    x = labels if use_numeric_x else list(range(len(points)))
    fig, ax = plt.subplots(figsize=(10, 6), layout="constrained")

    if chart_type == "box":
        # Fulcrum uses the full minimum-to-maximum range for the whiskers.
        boxes = [
            dict(whislo=p["min"], q1=p["q1"], med=p["median"],
                 q3=p["q3"], whishi=p["max"], fliers=[])
            for p in points
        ]
        artists = ax.bxp(boxes, positions=x, widths=0.7, patch_artist=True,
                         manage_ticks=False, medianprops={"color": "#34465a"})
        for patch, color in zip(artists["boxes"], colors):
            patch.set_facecolor(color)
    else:
        y = [point["y"] for point in points]
        if chart_type == "scatter":
            ax.scatter(x, y, c=colors, label=CHART["yLabel"])
        elif chart_type == "line":
            ax.plot(x, y, color=CHART["lineColor"], label=CHART["yLabel"])
            ax.scatter(x, y, c=colors, zorder=3)
        else:
            ax.bar(x, y, color=colors, width=1 if chart_type == "histogram" else 0.8,
                   label=CHART["yLabel"])
            errors = [(i, p["y"], p["std"]) for i, p in enumerate(points)
                      if p.get("std") is not None]
            if errors:
                positions, means, deviations = zip(*errors)
                ax.errorbar(positions, means, yerr=deviations, fmt="none",
                            color="#34465a", capsize=4)

    fit = CHART.get("regression")
    if fit:
        ends = [min(x), max(x)]
        ax.plot(ends, [fit["intercept"] + fit["slope"] * value for value in ends],
                color=CHART["regressionColor"], label="Linear regression")

    if not use_numeric_x:
        # Keep category positions distinct even when display labels repeat.
        ax.set_xticks(x, [str(label) for label in labels], rotation=25, ha="right")
    ax.set_title(CHART["title"])
    if CHART["axes"]:
        ax.set_xlabel(CHART["xLabel"])
        ax.set_ylabel(CHART["yLabel"])
    if CHART["legend"]:
        if CHART["groupLegend"]:
            ax.legend(handles=[
                Patch(facecolor=p["color"], label=f'{p["x"]} (n={p["count"]})')
                for p in points
            ])
        elif chart_type == "box":
            ax.legend(handles=[Patch(facecolor=colors[0], label="Interquartile range")])
        else:
            ax.legend()

    fig.savefig("fulcrum-chart.png", dpi=150)
    print("Saved fulcrum-chart.png")


if __name__ == "__main__":
    main()
