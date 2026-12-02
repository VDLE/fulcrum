def main():
    # These are the exact samples that Fulcrum passed to its statistics engine.
    # For a paired test, the inputs contain the matched participant means.
    inputs = ANALYSIS["inputs"]
    result = ANALYSIS["metadata"].copy()
    if "values" in inputs:
        sample = [float(token) for token in inputs["values"].replace(",", " ").split()]
        result["summaries"] = [describe(sample)]
    else:
        samples = inputs["samples"]
        result["summaries"] = [describe(sample) for sample in samples]
        test = inputs["test"]
        if test == "welch":
            result["comparison"] = independent_ttest(*samples)
        elif test == "anova":
            result["comparison"] = one_way_anova(*samples)
        elif test == "paired":
            result["comparison"] = paired_ttest(*zip(*inputs["pairs"]))
        else:
            result["comparison"] = None

    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
