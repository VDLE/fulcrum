"""The workspace uses the public statistics API with explicit sample selections."""

from flask import Flask
import pytest
from scipy import stats

from app.routes.analytics_stats import bp


@pytest.fixture
def stats_client():
    app = Flask(__name__)
    app.config["TESTING"] = True
    app.register_blueprint(bp)
    return app.test_client()


@pytest.mark.parametrize("test", ["independent", "welch", "paired", "anova"])
def test_workspace_tests_match_scipy(stats_client, test):
    a, b = [2, 4, 6, 8], [1, 2, 3, 10]
    payload = {"test": test, "samples": [a, b]}
    if test == "paired":
        payload["pairs"] = list(zip(a, b))
        expected = stats.ttest_rel(a, b, alternative="two-sided")
    elif test == "anova":
        c = [5, 7, 12, 14]
        payload["samples"].append(c)
        expected = stats.f_oneway(a, b, c)
    else:
        expected = stats.ttest_ind(a, b, equal_var=test == "independent",
                                   alternative="two-sided")
    response = stats_client.post("/api/stats/describe", json=payload)
    assert response.status_code == 200
    body = response.json
    assert [sample["n"] for sample in body["summaries"]] == [4] * len(payload["samples"])
    assert [sample["mean"] for sample in body["summaries"]] == [
        sum(sample) / 4 for sample in payload["samples"]
    ]
    result = body["comparison"]
    assert result["p_value"] == pytest.approx(expected.pvalue)
    if test == "anova":
        assert result["f_stat"] == pytest.approx(expected.statistic)
        assert (result["df_between"], result["df_within"]) == (2, 9)
    else:
        assert result["t_stat"] == pytest.approx(expected.statistic)
        assert result["df"] == pytest.approx(expected.df)


@pytest.mark.parametrize("payload", [
    {"test": "paired", "samples": [[1, 2], [2, 3]], "pairs": [[1, 2], [2, None]]},
    {"test": "independent", "samples": [[1], [2, 3]]},
    {"test": "anova", "samples": [[1, 2]]},
    {"test": "welch", "samples": [[1, 2], [2, "NA"]]},
])
def test_invalid_samples_have_actionable_errors(stats_client, payload):
    response = stats_client.post("/api/stats/describe", json=payload)
    assert response.status_code == 400
    assert response.json["error"]
