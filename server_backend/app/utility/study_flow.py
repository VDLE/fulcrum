import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

BLOCK_ID = re.compile(r"[a-zA-Z0-9_-]{1,64}")
RATING_SURVEYS = {"ueqs": ("UEQ-S", 8, 7), "ueq": ("UEQ", 26, 7),
                  "sus": ("SUS", 10, 5), "likert": ("Likert", None, 5)}


def rating_spec(block):
    """Return the name, required item count, and maximum response for a survey."""
    spec = RATING_SURVEYS.get(block["format"])
    if block["format"] == "likert":
        return spec[0], len(block["likertItems"]), spec[2]
    return spec


def validate_flow(flow, task_count, consent_attached, factor_count=None):
    if not isinstance(flow, list) or len(flow) > 100 or not all(
        isinstance(block, dict) for block in flow
    ):
        raise ValueError("A study flow must contain up to 100 blocks.")
    ids = [block.get("id") for block in flow]
    if not all(
        isinstance(value, str) and BLOCK_ID.fullmatch(value) for value in ids
    ) or len(set(ids)) != len(ids):
        raise ValueError("Study blocks need unique identifiers.")
    kinds = [block.get("kind") for block in flow]
    if kinds.count("consent") > 1 or kinds.count("factors") != 1:
        raise ValueError("Study flow requires one factors block and allows one consent block.")
    if consent_attached and "consent" not in kinds:
        raise ValueError("Add a consent block to use an attached consent form.")
    tasks = []
    task_blocks = [block for block in flow if block.get("kind") == "task"]
    has_bindings = any("factorIndex" in block for block in task_blocks)
    for block in flow:
        kind = block.get("kind")
        if kind == "task":
            index = block.get("taskIndex")
            if type(index) is not int:
                raise ValueError("Task blocks must reference a configured task.")
            tasks.append(index)
            if has_bindings:
                factor = block.get("factorIndex")
                if (
                    type(factor) is not int
                    or factor_count is None
                    or not 0 <= factor < factor_count
                ):
                    raise ValueError("Assign a configured factor to each task.")
        elif kind == "survey":
            form_type = block.get("format")
            if form_type not in ("none", "custom", *RATING_SURVEYS):
                raise ValueError("Select a supported survey type.")
            title = block.get("title")
            if form_type != "none" and (
                not isinstance(title, str) or not title.strip() or len(title) > 100
            ):
                raise ValueError("Enabled surveys must have a title of up to 100 characters.")
            if form_type == "custom":
                form = block.get("definition")
                if not isinstance(form, dict) or not isinstance(form.get("elements"), list):
                    raise ValueError("Each custom survey requires a questionnaire JSON file.")
            if form_type == "likert":
                items = block.get("likertItems")
                if not isinstance(items, list) or not 1 <= len(items) <= 50 or any(
                    not isinstance(item, dict)
                    or not isinstance(item.get("text"), str)
                    or not 1 <= len(item["text"].strip()) <= 500
                    or type(item.get("reverse")) is not bool
                    for item in items
                ):
                    raise ValueError("Each Likert survey needs 1 to 50 statements of up to 500 characters.")
                composite = block.get("likertComposite", False)
                if type(composite) is not bool or (composite and len(items) < 2):
                    raise ValueError("A Likert composite requires at least two statements.")
        elif kind not in ("consent", "factors"):
            raise ValueError("Unknown study block.")
    if sorted(tasks) != list(range(task_count)):
        raise ValueError("Each configured task must appear exactly once in the study flow.")
    active = [
        block["kind"]
        for block in flow
        if block["kind"] != "factors"
        and (block["kind"] != "survey" or block["format"] != "none")
    ]
    if consent_attached and active[0] != "consent":
        raise ValueError("Consent must come before the first task or survey.")
    if len(json.dumps(flow).encode("utf-8")) > 1024 * 1024:
        raise ValueError("Study flow must be 1 MB or smaller.")
    return flow


def study_directory(base_dir, study_id):
    return Path(base_dir) / f"{int(study_id)}_study_id"


def flow_path(base_dir, study_id):
    return study_directory(base_dir, study_id) / "study_flow.json"


def read_flow(base_dir, study_id):
    try:
        return json.loads(flow_path(base_dir, study_id).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


def write_json(path, data):
    # Readers only see a complete response, including when a save is retried.
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as temporary:
        try:
            json.dump(data, temporary, ensure_ascii=False)
            temporary.close()
            os.replace(temporary.name, path)
        finally:
            Path(temporary.name).unlink(missing_ok=True)


def response_path(base_dir, study_id, session_id, block_id):
    return (
        study_directory(base_dir, study_id)
        / f"{int(session_id)}_participant_session_id"
        / "surveys"
        / f"{block_id}.json"
    )


def validate_trial_bindings(flow, session, cursor, study_id):
    task_blocks = [block for block in (flow or []) if block["kind"] == "task"]
    if not task_blocks or not all("factorIndex" in block for block in task_blocks):
        return
    # Study saves insert tasks and factors in array order, before their IDs exist.
    cursor.execute(
        "SELECT task_id FROM task WHERE study_id = %s ORDER BY task_id", (study_id,)
    )
    task_ids = [row[0] for row in cursor.fetchall()]
    cursor.execute(
        "SELECT factor_id FROM factor WHERE study_id = %s ORDER BY factor_id", (study_id,)
    )
    factor_ids = [row[0] for row in cursor.fetchall()]
    bindings = {
        task_ids[block["taskIndex"]]: factor_ids[block["factorIndex"]]
        for block in task_blocks
    }
    trials = session.get("trials", [])
    if not trials or any(
        not isinstance(trial, dict)
        or trial.get("taskID") not in bindings
        or bindings[trial["taskID"]] != trial.get("factorID")
        for trial in trials
    ):
        raise ValueError("Each trial must use the factor assigned to its task in the study flow.")
"""Validate and persist study blocks alongside existing survey and trial data."""

