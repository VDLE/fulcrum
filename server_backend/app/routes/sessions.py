import glob
import io
import os
import json
import tempfile
import shutil
import zipfile
from flask import Blueprint, current_app, request, jsonify, Response, send_file
from app.utility.sessions import (
    get_all_participant_csv_files,
    get_all_participant_session_csv_files,
    get_all_study_csv_files,
    get_file_name_for_folder,
    get_one_csv_file,
    get_one_trial,
    get_participant_name_for_folder,
    get_participant_session_name_for_folder,
    get_trial_order_for_folder,
    get_zip,
    process_trial_file,
)
from app.utility.db_connection import get_db_connection
from flask_security import auth_required, current_user
from app.utility.study_flow import rating_spec, read_flow, response_path, validate_trial_bindings, write_json

bp = Blueprint("sessions", __name__)


# Saving participant session results
# Expects a JSON and a zip file with PRECISE naming standards
@bp.route("/api/save_participant_session", methods=["POST"])
@auth_required()
def save_participant_session():
    temp_dir = None
    conn = None
    structured = False

    try:
        # Check file input
        if "file" not in request.files:
            return jsonify({"error": "No zip file received"}), 400

        file = request.files["file"]
        json_data = request.form.get("json")

        # Check JSON input
        if not json_data:
            return jsonify({"error": "No session data received"}), 400

        # Parse the JSON
        try:
            session_data = json.loads(json_data)
        except json.JSONDecodeError as e:
            return jsonify({"error": f"Invalid JSON: {str(e)}"}), 400

        # Get info from JSON
        participant_session_id = session_data.get("participantSessId")
        trials = session_data.get("trials", [])
        study_id = session_data.get("study_id")

        # Bad JSON info
        if not participant_session_id or not trials:
            return jsonify({"error": "Invalid session data or no trials found"}), 400

        step = session_data.get("studyFlowStep")
        structured = step is not None
        if structured:
            # Hold the session row until the block commits so upload retries
            # cannot create a second set of trials for the same tasks.
            try:
                study_id = int(study_id)
            except (TypeError, ValueError):
                return jsonify(error="Invalid study identifier."), 400
            if type(step) is not int or any(
                not isinstance(trial, dict) or type(trial.get("taskID")) is not int
                for trial in trials
            ):
                return jsonify(error="Invalid tracking block."), 400
            conn = get_db_connection()
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT ps.study_id, ps.current_step_index, ps.status
                    FROM participant_session ps
                    WHERE ps.participant_session_id = %s
                      AND EXISTS (SELECT 1 FROM study_user_role WHERE study_id = ps.study_id AND user_id = %s)
                    FOR UPDATE
                    """,
                    (participant_session_id, current_user.id),
                )
                session = cur.fetchone()
                if session is None or tuple(session) != (study_id, step, "in_progress"):
                    return jsonify(error="This tracking block is no longer active."), 409
                if not read_flow(current_app.config["RESULTS_BASE_DIR_PATH"], study_id):
                    return jsonify(error="This study does not have a configured flow."), 409
                task_ids = sorted({trial["taskID"] for trial in trials})
                placeholders = ", ".join(["%s"] * len(task_ids))
                cur.execute(
                    f"SELECT COUNT(*) FROM task WHERE study_id = %s AND task_id IN ({placeholders})",
                    (study_id, *task_ids),
                )
                if cur.fetchone()[0] != len(task_ids):
                    return jsonify(error="A trial refers to a task outside the study."), 400
                cur.execute(
                    f"SELECT COUNT(*) FROM trial WHERE participant_session_id = %s AND task_id IN ({placeholders})",
                    (participant_session_id, *task_ids),
                )
                if cur.fetchone()[0]:
                    return jsonify(message="Tracking block already saved."), 200

        temp_dir = tempfile.mkdtemp()
        zip_path = os.path.join(temp_dir, "session_results.zip")

        # Save the file to the zip path
        file.save(zip_path)
        print("zip_path", zip_path)

        with zipfile.ZipFile(zip_path, "r") as zip_ref:
            zip_ref.extractall(temp_dir)

        trial_counter = 1

        # Iterate over each trial folder (by iterating over each trial in JSON), processing files for that SPECIFIC trial
        for trial in trials:
            task_id = trial.get("taskID")
            factor_id = trial.get("factorID")
            started_at = trial.get("startedAt")

            if not (task_id and factor_id and started_at):
                return jsonify({"error": "Improper trial info from inputted JSON"}), 400

            try:
                # Connect to the database
                if conn is None:
                    conn = get_db_connection()
                with conn.cursor() as cur:
                    # Insert trial data into the database
                    insert_trial = """
                    INSERT INTO trial (participant_session_id, task_id, factor_id, started_at)
                    VALUES(%s, %s, %s, %s)
                    """
                    cur.execute(
                        insert_trial,
                        (participant_session_id, task_id, factor_id, started_at),
                    )
                    if not structured:
                        conn.commit()

                    # Get the inserted trial ID
                    cur.execute("SELECT LAST_INSERT_ID()")
                    trial_id = cur.fetchone()[0]

                    # Create the path for the trial-specific directory in the participant's results
                    base_dir = current_app.config.get("RESULTS_BASE_DIR_PATH")
                    participant_dir = f"{base_dir}/{study_id}_study_id/{participant_session_id}_participant_session_id/{trial_id}_trial_id"
                    os.makedirs(participant_dir, exist_ok=True)

                    # Find and process the files in the current trial folder
                    trial_folder = os.path.join(temp_dir, f"*trial_{trial_counter}")
                    trial_folders = glob.glob(trial_folder)

                    # Make sure there is an exact match for trial folder naming
                    if not trial_folders:
                        return (
                            jsonify(
                                {
                                    "error": f"No trial folder found for trial {trial_counter}"
                                }
                            ),
                            400,
                        )

                    trial_folder = trial_folders[0]

                    if os.path.exists(trial_folder):
                        # Process each file within 1 specific trial folder
                        for file_name in os.listdir(trial_folder):
                            # Accepted file types. Change this if we ever support more
                            if file_name.endswith((".csv", ".mp4", ".png")):
                                try:
                                    process_trial_file(
                                        cur,
                                        conn,
                                        trial_id,
                                        participant_dir,
                                        trial_folder,
                                        file_name,
                                        commit=not structured,
                                    )
                                except ValueError as e:
                                    # Skip unknown filenames (e.g. agent
                                    # intermediates) rather than rolling
                                    # back the entire session upload.
                                    print(
                                        f"[save_participant_session] skipping "
                                        f"unrecognized file '{file_name}': {e}"
                                    )

            except Exception as e:
                if conn:
                    conn.rollback()
                return (
                    jsonify(
                        {
                            "Note": "Rollback initiated. Database insertion failed",
                            "error_type": type(e).__name__,
                            "error_message": str(e),
                        }
                    ),
                    500,
                )

            trial_counter += 1
        if structured:
            conn.commit()
        return jsonify({"message": "Participant session saved successfully"}), 200

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500
    finally:
        if structured and conn:
            conn.rollback()
        if temp_dir:
            shutil.rmtree(temp_dir, ignore_errors=True)


# Saves tracked data to server file system, db will have a file path to the CSVs
@bp.route(
    "/api/save_session_data_instance/<int:participant_session_id>/<int:study_id>/<int:task_id>/<int:measurement_option_id>/<int:factor_id>",
    methods=["POST"],
)
@auth_required()
def save_session_data_instance(
    participant_session_id, study_id, task_id, measurement_option_id, factor_id
):

    # Check if the request contains the file part
    # pretty sure vue has to name is input_csv
    if "input_csv" not in request.files:
        return jsonify({"error": "No file part in the request"}), 400

    file = request.files["input_csv"]

    # Check if the file is a CSV by its MIME type
    if not file.content_type == "text/csv":
        return jsonify({"error": "Invalid file type. Only CSV files are allowed."}), 400

    try:

        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Base directory for participant results
        base_dir = current_app.config.get("RESULTS_BASE_DIR_PATH")
        # CSV path not included yet
        create_session_data_instance = """
        INSERT INTO session_data_instance(participant_session_id, task_id, measurement_option_id, factor_id)
        VALUES (%s, %s, %s, %s)
        """
        cur.execute(
            create_session_data_instance,
            (
                participant_session_id,
                task_id,
                measurement_option_id,
                factor_id,
            ),
        )

        # Get the session_data_instance_id of the newly inserted study
        session_data_instance_id = cur.lastrowid

        # Construct file path
        full_path = os.path.join(
            base_dir,
            f"{study_id}_study_id",
            f"{participant_session_id}_participant_session_id",
            f"{session_data_instance_id}_session_data_instance_id",
        )

        # Create directory (this will also create parts of the directory that don't exist)
        os.makedirs(full_path, exist_ok=True)

        # Full file path with CSV
        file_path = os.path.join(full_path, f"{session_data_instance_id}.csv")

        # Check if CSV already exists
        # Want to terminate early because we dont want to overwrite study data
        if os.path.exists(file_path):
            return (
                jsonify(
                    {
                        "error_type": "Duplicate session_data_instance",
                        "error_message": "CSV with same name already exists",
                    }
                ),
                500,
            )

        # Save the file to the system (overwrite if exists)
        file.save(file_path)

        # Add pathway for database
        update_path_session_data_instance = """
        UPDATE session_data_instance
        SET results_path = %s
        WHERE session_data_instance_id = %s
        """
        cur.execute(
            update_path_session_data_instance, (file_path, session_data_instance_id)
        )

        # Commit the transaction
        conn.commit()

        # Close cursor
        cur.close()

        return jsonify({"message": "CSV saved successfully"}), 200
    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# All session data from a participant
@bp.route(
    "/api/get_all_session_data_instance_from_participant_zip/<int:participant_id>",
    methods=["GET"],
)
@auth_required()
def get_all_session_data_instance_from_participant_zip(participant_id):
    try:
        conn = get_db_connection()
        cur = conn.cursor()

        study_id_query = """
        SELECT ps.study_id
        FROM participant_session AS ps
        INNER JOIN participant AS p
        ON p.participant_id = ps.participant_id
        WHERE p.participant_id = %s
        """
        cur.execute(study_id_query, (participant_id,))
        study_id = cur.fetchone()[0]

        results_with_size = get_all_participant_csv_files(participant_id, cur)
        cur.close()

        # # Fetch the required data for folder naming
        participant_names = get_participant_name_for_folder(study_id, conn.cursor())
        participant_name = participant_names.get(participant_id, "UnknownParticipant")

        # If no file data found, return an error
        # if not results_with_size:
        #     return jsonify({"error": "No data found for this participant"}), 404

        memory_file = get_zip(results_with_size, study_id, conn, mode="participant")

        return send_file(
            memory_file,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{participant_name}_participant.zip",
        )

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# All session data for a participant session
@bp.route(
    "/api/get_all_session_data_instance_from_participant_session_zip",
    methods=["POST"],
)
@auth_required()
def get_all_session_data_instance_from_participant_session_zip():
    try:
        data = request.get_json()

        # Check if participant_session_id is provided
        if not data or "participant_session_id" not in data:
            return (
                jsonify({"error": "Missing participant_session_id in request body"}),
                400,
            )

        participant_session_id = data["participant_session_id"]
        conn = get_db_connection()
        cur = conn.cursor()

        study_id_query = """
        SELECT s.study_id
        FROM study AS s
        INNER JOIN participant_session AS ps
        ON ps.study_id = s.study_id
        WHERE ps.participant_session_id = %s
        """
        cur.execute(study_id_query, (participant_session_id,))
        study_id = cur.fetchone()[0]

        results_with_size = get_all_participant_session_csv_files(
            participant_session_id, cur
        )
        cur.close()

        # Fetch the required data for folder naming
        participant_sessions = get_participant_session_name_for_folder(
            study_id, conn.cursor()
        )
        participant_session_name = participant_sessions.get(
            participant_session_id, "UnknownSession"
        )

        # If no file data found, return an error
        # if not results_with_size:
        #     return jsonify({"error": "No data found for this participant session"}), 404

        memory_file = get_zip(
            results_with_size, study_id, conn, mode="participant_session"
        )

        return send_file(
            memory_file,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{participant_session_name}_participant_session.zip",
        )

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# Only one specific file of data
@bp.route(
    "/api/get_one_session_data_instance_zip",
    methods=["POST"],
)
@auth_required()
def get_one_session_data_instance_zip():
    try:
        data = request.get_json()

        # Check if session_data_instance_id is provided
        if not data or "session_data_instance_id" not in data:
            return (
                jsonify({"error": "Missing session_data_instance_id in request body"}),
                400,
            )

        session_data_instance_id = data["session_data_instance_id"]
        conn = get_db_connection()
        cur = conn.cursor()

        study_id_query = """
        SELECT s.study_id
        FROM study AS s
        INNER JOIN participant_session AS ps
        ON ps.study_id = s.study_id
        INNER JOIN trial t
        ON t.participant_session_id = ps.participant_session_id
        INNER JOIN session_data_instance sdi
        ON sdi.trial_id = t.trial_id
        WHERE sdi.session_data_instance_id = %s
        """
        cur.execute(study_id_query, (session_data_instance_id,))
        study_id = cur.fetchone()[0]

        results_with_size = get_one_csv_file(session_data_instance_id, cur)
        cur.close()

        # Fetch the required data for folder naming
        file_names = get_file_name_for_folder(study_id, conn.cursor())
        file_name = file_names.get(session_data_instance_id, "UnknownSession")

        # If no file data found, return an error
        # if not results_with_size:
        #     return jsonify({"error": "No data found for this data instance file"}), 404

        memory_file = get_zip(results_with_size, study_id, conn, mode="one file")

        return send_file(
            memory_file,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{file_name}.zip",
        )

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# All session data for a trial
@bp.route("/api/get_all_session_data_instance_for_a_trial_zip", methods=["POST"])
@auth_required()
def get_all_session_data_instance_for_a_trial_zip():
    try:
        data = request.get_json()

        # Check if trial_id is provided
        if not data or "trial_id" not in data:
            return (
                jsonify({"error": "Missing trial_id in request body"}),
                400,
            )

        trial_id = data["trial_id"]
        conn = get_db_connection()
        cur = conn.cursor()

        query = """
        SELECT s.study_id, ps.participant_session_id, t.task_name, f.factor_name
        FROM study AS s
        INNER JOIN participant_session AS ps
        ON ps.study_id = s.study_id
        INNER JOIN trial tr
        ON tr.participant_session_id = ps.participant_session_id
        INNER JOIN task AS t
        ON t.task_id = tr.task_id
        INNER JOIN factor AS f
        ON f.factor_id = tr.factor_id
        WHERE tr.trial_id = %s
        """
        cur.execute(query, (trial_id,))
        query_result = cur.fetchone()
        study_id = query_result[0]
        participant_session_id = query_result[1]
        task_name = query_result[2]
        factor_name = query_result[3]

        results_with_size = get_one_trial(trial_id, cur)
        cur.close()

        # Fetch the required data for folder naming
        trial_order = get_trial_order_for_folder(
            participant_session_id, conn.cursor()
        ).get(trial_id, "UnknownTrialOrdering")

        # If no file data found, return an error
        # if not results_with_size:
        #     return jsonify({"error": "No data found for this trial"}), 404

        memory_file = get_zip(results_with_size, study_id, conn, mode="trial")

        return send_file(
            memory_file,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{task_name}_{factor_name}_{trial_order}.zip",
        )

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# All session data for a study
@bp.route("/api/get_all_session_data_instance_zip", methods=["POST"])
@auth_required()
def get_all_session_data_instance_zip():
    try:
        data = request.get_json()

        # Check if study_id is provided
        if not data or "study_id" not in data:
            return (
                jsonify({"error": "Missing study_id in request body"}),
                400,
            )

        study_id = data["study_id"]
        conn = get_db_connection()
        cur = conn.cursor()

        study_name_query = """
        SELECT s.study_name
        FROM study AS s
        WHERE s.study_id = %s
        """
        cur.execute(study_name_query, (study_id,))
        study_name_result = cur.fetchone()
        if not study_name_result:
            return jsonify({"error": "Study not found"}), 404

        study_name = study_name_result[0]
        results_with_size = get_all_study_csv_files(study_id, cur)
        cur.close()

        # If no file data found, return an error
        # if not results_with_size:
        #     return jsonify({"error": "No data found for this study"}), 404

        memory_file = get_zip(results_with_size, study_id, conn, mode="study")

        return send_file(
            memory_file,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{study_name}.zip",
        )

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# Reserve and return next participant session id for the session we are about to create
@bp.route("/api/get_next_participant_session_id", methods=["POST"])
@auth_required()
def get_next_participant_session_id():
    # Get request and convert to json
    data = request.get_json()

    # Check if study_id is provided
    if not data or "study_id" not in data:
        return (
            jsonify({"error": "Missing study_id in request body"}),
            400,
        )

    study_id = data["study_id"]

    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Reserve next participant session id by creating a mostly-empty participant session
        find_participant_session_id = """
        INSERT INTO participant_session (study_id, status, current_step_index)
        VALUES (%s, %s, %s)
        """
        cur.execute(find_participant_session_id, (study_id, "new", 0))

        # Get newly auto incremented participant session id
        participant_session_id = cur.lastrowid

        # Commit changes to the database
        conn.commit()
        cur.close()

        return jsonify({"participant_session_id": participant_session_id}), 201

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Creating a participant session, including setup details in the provided JSON
@bp.route("/api/create_participant_session", methods=["POST"])
@auth_required()
def create_participant_session():
    # Get request and convert to json
    data = request.get_json()

    # Check if needed params are provided
    if (
        not data
        or "participant_session_id" not in data
        or "session_setup_json" not in data
    ):
        return (
            jsonify({"error": "Missing necessary parameters in request body"}),
            400,
        )
    participant_session_id = data["participant_session_id"]
    session_setup_json = data["session_setup_json"]

    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Need to find the study_id first
        study_id_query = """
        SELECT study_id
        FROM participant_session
        WHERE participant_session_id = %s
        """
        cur.execute(study_id_query, (participant_session_id,))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Failed finding associated study id"}), 400
        study_id = result[0]

        # Insert JSON into filesystem
        base_dir = current_app.config.get("RESULTS_BASE_DIR_PATH")
        try:
            validate_trial_bindings(read_flow(base_dir, study_id), session_setup_json, cur, study_id)
        except ValueError as error:
            return jsonify(error=str(error)), 400
        study_dir_path = os.path.join(base_dir, f"{study_id}_study_id")
        session_dir_path = os.path.join(
            study_dir_path, f"{participant_session_id}_participant_session_id"
        )
        os.makedirs(session_dir_path, exist_ok=True)

        file_path = os.path.join(session_dir_path, f"session_setup.json")
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(session_setup_json, f, ensure_ascii=False, indent=2)

        update_session_setup_path_query = """
        UPDATE participant_session SET session_setup_json_path = %s WHERE participant_session_id = %s;
        """
        cur.execute(
            update_session_setup_path_query, (file_path, participant_session_id)
        )

        # Commit changes to the database
        conn.commit()
        cur.close()

        return jsonify({"message": "Successfully saved session setup JSON"}), 200

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Retrieve the JSON containing the parameters for conducting the session
@bp.route("/api/get_session_setup_json", methods=["POST"])
@auth_required()
def get_session_setup_json():
    try:
        data = request.get_json()

        # Check if participant_session_id is provided
        if not data or "participant_session_id" not in data:
            return (
                jsonify(
                    {
                        "error": "Missing participant_session_id needed for JSON retrieval"
                    }
                ),
                400,
            )

        participant_session_id = data["participant_session_id"]

        conn = get_db_connection()
        cur = conn.cursor()

        session_setup_path_query = """
        SELECT
            ps.session_setup_json_path, ps.study_id
        FROM participant_session ps
        JOIN study_user_role role ON role.study_id = ps.study_id
        WHERE ps.participant_session_id = %s AND role.user_id = %s
        """
        cur.execute(session_setup_path_query, (participant_session_id, current_user.id))
        result = cur.fetchone()
        cur.close()

        if not result:
            return jsonify({"error": "Session setup json path not found"}), 404

        file_path = result[0]
        if not os.path.exists(file_path):
            return (
                jsonify({"error": f"Session setup JSON not found at {file_path}"}),
                404,
            )
        with open(file_path, "r", encoding="utf-8") as f:
            session_setup_json = json.load(f)

        flow = read_flow(current_app.config["RESULTS_BASE_DIR_PATH"], result[1])
        if flow is not None:
            session_setup_json["studyFlow"] = flow
        return jsonify(session_setup_json), 200

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# Replacing session setup JSON with most recent version when user makes edits
@bp.route("/api/overwrite_session_setup_json", methods=["POST"])
@auth_required()
def overwrite_session_setup_json():
    # Get request and convert to json
    data = request.get_json()

    # Check if needed params are provided
    if (
        not data
        or "participant_session_id" not in data
        or "session_setup_json" not in data
    ):
        return (
            jsonify({"error": "Missing necessary parameters in request body"}),
            400,
        )
    participant_session_id = data["participant_session_id"]
    new_session_setup_json = data["session_setup_json"]

    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Need to find the filepath of the existing JSON
        session_setup_filepath_query = """
        SELECT session_setup_json_path, study_id
        FROM participant_session
        WHERE participant_session_id = %s
        """
        cur.execute(session_setup_filepath_query, (participant_session_id,))
        result = cur.fetchone()

        if result is None or result[0] is None:
            return jsonify({"error": "Session or JSON path not found"}), 400
        json_path, study_id = result
        base_dir = current_app.config["RESULTS_BASE_DIR_PATH"]
        try:
            validate_trial_bindings(read_flow(base_dir, study_id), new_session_setup_json, cur, study_id)
        except ValueError as error:
            return jsonify(error=str(error)), 400

        # Replacing JSON in filesystem with newest version
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(new_session_setup_json, f, ensure_ascii=False, indent=2)

        return jsonify({"message": "Successfully updated session setup JSON"}), 200

    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Only works for deleting sessions with status "new" for now, so in_progress and complete will be functionality later
@bp.route("/api/delete_participant_session", methods=["POST"])
@auth_required()
def delete_participant_session():
    # Get request and convert to json
    data = request.get_json()

    # Check participant_session_id for deletion are provided
    if not data or "participant_session_id" not in data:
        return (
            jsonify(
                {
                    "error": "Missing participant_session_id for session deletion in request body"
                }
            ),
            400,
        )
    participant_session_id = data["participant_session_id"]

    try:
        conn = get_db_connection()
        cur = conn.cursor()

        check_deletion_query = """
        SELECT session_setup_json_path, status
        FROM participant_session
        WHERE participant_session_id = %s
        """
        cur.execute(check_deletion_query, (participant_session_id,))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Session not found"}), 404

        json_path, session_status = result

        if session_status == "new":
            # Delete tbl entry
            delete_new_session_query = """
            DELETE FROM participant_session WHERE participant_session_id = %s
            """
            cur.execute(delete_new_session_query, (participant_session_id,))
            conn.commit()
            cur.close()

            # Remove JSON
            if json_path and os.path.exists(json_path):
                os.remove(json_path)

            return jsonify({"message": "Session deleted successfully"}), 200

        else:  # Do nothing for now for in_progress and completed sessions
            return (
                jsonify(
                    {
                        "error": "Session deletion not supported for in_progress or completed sessions"
                    }
                ),
                400,
            )

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Find position in session workflow
@bp.route("/api/get_current_session_step", methods=["POST"])
@auth_required()
def get_current_session_step():
    # Get request and convert to json
    data = request.get_json()

    # Check if participant_session_id is provided
    if not data or "participant_session_id" not in data:
        return (
            jsonify({"error": "Missing participant_session_id in request body"}),
            400,
        )

    participant_session_id = data["participant_session_id"]

    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Find current step
        find_step_query = """
        SELECT current_step_index
        FROM participant_session
        WHERE participant_session_id = %s;
        """
        cur.execute(find_step_query, (participant_session_id,))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Session not found"}), 404

        curr_step_index = result[0]

        # Commit changes to the database
        conn.commit()
        cur.close()

        return (
            jsonify(
                {
                    "message": "Session step updated",
                    "current_step_index": curr_step_index,
                }
            ),
            201,
        )

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Used to update & track where we are at within a session workflow
@bp.route("/api/update_current_session_step", methods=["POST"])
@auth_required()
def update_current_session_step():
    # Get request and convert to json
    data = request.get_json()

    # Check if study_id is provided
    if not data or "participant_session_id" not in data:
        return (
            jsonify({"error": "Missing participant_session_id in request body"}),
            400,
        )

    participant_session_id = data["participant_session_id"]

    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Find current step
        find_step_query = """
        SELECT ps.current_step_index
        FROM participant_session ps
        WHERE ps.participant_session_id = %s
          AND EXISTS (SELECT 1 FROM study_user_role WHERE study_id = ps.study_id AND user_id = %s)
        FOR UPDATE;
        """
        cur.execute(find_step_query, (participant_session_id, current_user.id))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Session not found"}), 404

        current_step_index = result[0]
        expected_step = data.get("expected_step")
        if expected_step is not None and expected_step != current_step_index:
            # A retried submission can arrive after this step already advanced.
            conn.rollback()
            cur.close()
            return jsonify(current_step_index=current_step_index), 200
        new_step_index = current_step_index + 1

        if current_step_index == 0:
            update_step_query = """
            UPDATE participant_session
            SET current_step_index = %s,
                started_at = CURRENT_TIMESTAMP,
                status = 'in_progress'
            WHERE participant_session_id = %s
            """
        else:
            update_step_query = """
            UPDATE participant_session
            SET current_step_index = %s,
                status = 'in_progress'
            WHERE participant_session_id = %s
            """

        cur.execute(update_step_query, (new_step_index, participant_session_id))

        # Commit changes to the database
        conn.commit()
        cur.close()

        return (
            jsonify(
                {
                    "message": "Session step updated",
                    "current_step_index": new_step_index,
                }
            ),
            201,
        )

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Saving the participant-entered demographic details from the DemographicForm.vue
@bp.route("/api/save_participant_demographics", methods=["POST"])
@auth_required()
def save_participant_demographics():
    # Get request and convert to json
    data = request.get_json()

    # Check if study_id is provided
    if not data or "participant_session_id" not in data:
        return (
            jsonify({"error": "Missing participant_session_id in request body"}),
            400,
        )
    participant_session_id = data["participant_session_id"]
    try:
        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        # Get gender_type
        cur.execute(
            "SELECT gender_type_id FROM gender_type WHERE gender_description = %s",
            (data["participantGender"],),
        )
        result = cur.fetchone()
        gender_type_id = result[0]

        # Get highest_education_type
        cur.execute(
            "SELECT highest_education_type_id FROM highest_education_type WHERE highest_education_description = %s",
            (data["participantEducationLv"],),
        )
        result = cur.fetchone()
        highest_education_type_id = result[0]

        # Insert participant data into the participant table
        insert_participant_query = """
        INSERT INTO participant (age, gender_type_id, highest_education_type_id, technology_competence)
        VALUES (%s, %s, %s, %s)
        """
        cur.execute(
            insert_participant_query,
            (
                data["participantAge"],
                gender_type_id,
                highest_education_type_id,
                data["participantTechCompetency"],
            ),
        )

        # id of the participant just created
        participant_id = cur.lastrowid

        race_ethnicities = data.get("participantRaceEthnicity", [])
        for ethnicity in race_ethnicities:
            # Get ethnicity_type
            cur.execute(
                "SELECT ethnicity_type_id FROM ethnicity_type WHERE ethnicity_description = %s",
                (ethnicity,),
            )
            result = cur.fetchone()
            ethnicity_type_id = result[0]

            # Update intersection table
            insert_participant_ethnicity_query = """
            INSERT INTO participant_ethnicity(participant_id, ethnicity_type_id)
            VALUES (%s, %s)
            """

            cur.execute(
                insert_participant_ethnicity_query,
                (
                    participant_id,
                    ethnicity_type_id,
                ),
            )

        # Update existing participant session row
        update_participant_session = """
        UPDATE participant_session SET participant_id = %s WHERE participant_session_id = %s;
        """
        cur.execute(
            update_participant_session, (participant_id, participant_session_id)
        )

        # Commit changes to the database
        conn.commit()
        cur.close()

        return jsonify({"participant_id": participant_id}), 200

    except Exception as e:
        conn.rollback()

        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Get session general info for study panel
@bp.route("/api/get_all_session_info", methods=["POST"])
@auth_required()
def get_all_session_info():
    try:
        data = request.get_json()

        # Check if study_id is provided
        if not data or "study_id" not in data:
            return (
                jsonify({"error": "Missing study_id in request body"}),
                400,
            )
        study_id = data["study_id"]

        # Connect to the database
        conn = get_db_connection()
        cur = conn.cursor()

        select_session_info_query = """
        SELECT
            participant_session_id,
            ROW_NUMBER() OVER (ORDER BY created_at) AS 'Session Number',
            created_at AS 'Date Created',
            status AS 'Status', 
            CASE
                WHEN is_valid = 1 THEN 'Valid'
                WHEN is_valid = 0 THEN 'Invalid'
            END AS 'Validity',
            IFNULL(comments, 'No comments') AS 'Comments'  -- If comments is null, return an empty string
        FROM participant_session
        WHERE study_id = %s
        """

        cur.execute(select_session_info_query, (study_id,))

        results = cur.fetchall()

        return jsonify(results), 200
    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


# Stores the participant's consent agreement for individual sessions
@bp.route(
    "/api/save_participant_consent",
    methods=["POST"],
)
@auth_required()
def save_participant_consent():
    try:
        data = request.get_json()

        # Check if study_id is provided
        if not data or "study_id" not in data or "participant_session_id" not in data:
            return (
                jsonify({"error": "Missing study_id in request body"}),
                400,
            )
        study_id = data["study_id"]
        participant_session_id = data["participant_session_id"]
        # Establish DB connection
        conn = get_db_connection()
        cur = conn.cursor()

        # Get consent form id
        consent_form_id_query = """
        SELECT consent_form_id
        FROM consent_form
        WHERE study_id = %s
        """
        cur.execute(consent_form_id_query, (study_id,))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Failed to find consent form id"}), 400

        consent_form_id = result[0]

        # Update consent ack tbl & prevent duplicates
        insert_consent_agreement_query = """
        INSERT IGNORE INTO consent_ack (consent_form_id, participant_session_id)
        VALUES (%s, %s)
        """
        cur.execute(
            insert_consent_agreement_query, (consent_form_id, participant_session_id)
        )

        # Commit changes to the database
        conn.commit()

        # Close cursor
        cur.close()
        return jsonify({"message": "Participant consent saved successfully"}), 200

    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


@bp.route(
    "/api/save_facilitator_session_notes",
    methods=["POST"],
)
@auth_required()
def save_facilitator_session_notes():
    try:
        data = request.get_json()
        # Both these are required, but comments is not required
        if not data or "is_valid" not in data or "participant_session_id" not in data:
            return (
                jsonify({"error": "Missing parameters for saving researcher notes"}),
                400,
            )
        participant_session_id = data["participant_session_id"]
        is_valid = data["is_valid"]
        comments = data.get("comments", "")

        # Establish DB connection
        conn = get_db_connection()
        cur = conn.cursor()

        # Get consent form id
        update_participant_session_query = """
        UPDATE participant_session
        SET ended_at=CURRENT_TIMESTAMP, comments=%s, is_valid=%s, status='complete'
        WHERE participant_session_id=%s;
        """
        cur.execute(
            update_participant_session_query,
            (comments, is_valid, participant_session_id),
        )

        # Commit changes to the database
        conn.commit()

        # Close cursor
        cur.close()
        return jsonify({"message": "Facilitator notes saved successfully"}), 200

    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500


@bp.post("/api/save_study_block_response")
@auth_required()
def save_study_block_response():
    data = request.get_json(silent=True) or {}
    session_id = data.get("participant_session_id")
    block_id = data.get("block_id")
    results = data.get("results")
    if not session_id or not isinstance(block_id, str) or not isinstance(results, dict):
        return jsonify(error="Provide a session, survey block, and survey answers."), 400
    if len(json.dumps(results).encode("utf-8")) > 1024 * 1024:
        return jsonify(error="Survey answers must be 1 MB or smaller."), 400

    conn = get_db_connection()
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT ps.study_id, ps.status
            FROM participant_session ps
            JOIN study_user_role sur ON sur.study_id = ps.study_id
            WHERE ps.participant_session_id = %s AND sur.user_id = %s
              AND sur.study_user_role_type_id IN (1, 3)
            FOR UPDATE
            """,
            (session_id, current_user.id),
        )
        session = cur.fetchone()
        if session is None or session[1] != "in_progress":
            conn.rollback()
            return jsonify(error="Survey answers can only be saved to an active session."), 409
        study_id = session[0]
        base_dir = current_app.config["RESULTS_BASE_DIR_PATH"]
        blocks = read_flow(base_dir, study_id) or []
        block = next((value for value in blocks if value["id"] == block_id and value["kind"] == "survey"), None)
        if block is None or block["format"] == "none":
            conn.rollback()
            return jsonify(error="This study has no matching survey block."), 404
        spec = rating_spec(block)
        if spec:
            _, item_count, maximum = spec
            if len(results) != item_count or any(
                type(results.get(str(number))) is not int
                or not 1 <= results[str(number)] <= maximum
                for number in range(1, item_count + 1)
            ):
                conn.rollback()
                return jsonify(error=f"Answer every item using whole numbers from 1 to {maximum}."), 400
        try:
            write_json(response_path(base_dir, study_id, session_id, block_id), results)
        finally:
            conn.rollback()
    return jsonify(message="Survey saved."), 200


# Stores the participant's survey results
@bp.route(
    "/api/save_survey_results",
    methods=["POST"],
)
@auth_required()
def save_survey_results():
    try:
        data = request.get_json()

        # Check if needed params for proper placement and saving are present
        if (
            not data
            or "participant_session_id" not in data
            or "survey_type" not in data
            or "results" not in data
        ):
            return (
                jsonify(
                    {"error": "Missing necessary parameters for saving survey results"}
                ),
                400,
            )
        participant_session_id = data["participant_session_id"]
        survey_type = data["survey_type"]
        resultsJson = data["results"]

        # Establish DB connection
        conn = get_db_connection()
        cur = conn.cursor()

        # Need to find the study_id first
        study_id_query = """
        SELECT study_id
        FROM participant_session
        WHERE participant_session_id = %s
        """
        cur.execute(study_id_query, (participant_session_id,))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Failed finding associated study id"}), 400
        study_id = result[0]

        # Get survey form id
        survey_form_id_query = """
        SELECT survey_form_id
        FROM survey_form
        WHERE study_id = %s AND form_type = %s
        """
        cur.execute(survey_form_id_query, (study_id, survey_type))
        result = cur.fetchone()

        if result is None:
            return jsonify({"error": "Failed to find survey form id"}), 400

        survey_form_id = result[0]

        # Insert JSON results into filesystem
        base_dir = current_app.config.get("RESULTS_BASE_DIR_PATH")
        study_dir_path = os.path.join(base_dir, f"{study_id}_study_id")
        session_dir_path = os.path.join(
            study_dir_path, f"{participant_session_id}_participant_session_id"
        )
        os.makedirs(session_dir_path, exist_ok=True)

        file_path = os.path.join(session_dir_path, f"{survey_type}_survey_results.json")
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(resultsJson, f, ensure_ascii=False, indent=2)

        # Update survey results tbl
        insert_survey_results_query = """
        INSERT IGNORE INTO survey_results (survey_form_id, participant_session_id, file_path)
        VALUES (%s, %s, %s)
        """
        cur.execute(
            insert_survey_results_query,
            (survey_form_id, participant_session_id, file_path),
        )

        # Commit changes to the database
        conn.commit()

        # Close cursor
        cur.close()
        return jsonify({"message": f"{survey_type} survey saved successfully"}), 200

    except Exception as e:
        # Error message
        error_type = type(e).__name__
        error_message = str(e)

        # 500 means internal error, AKA the database probably broke
        return jsonify({"error_type": error_type, "error_message": error_message}), 500
        
        
# Saving participant session results
# Expects a JSON and a zip file with PRECISE naming standards
@bp.route("/api/save_third_party_participant_session", methods=["POST"])
def save_third_party_participant_session():
    temp_dir = None
    conn = None

    try:
        # Check file input
        if "file" not in request.files:
            return jsonify({"error": "No zip file received"}), 400

        file = request.files["file"]
        json_data = request.form.get("json")

        # Check JSON input
        if not json_data:
            return jsonify({"error": "No session data received"}), 400

        # Parse the JSON
        try:
            session_data = json.loads(json_data)
        except json.JSONDecodeError as e:
            return jsonify({"error": f"Invalid JSON: {str(e)}"}), 400

        # Get info from JSON
        participant_session_id = session_data.get("participantSessId")
        trials = session_data.get("trials", [])
        study_id = session_data.get("study_id")

        # Bad JSON info
        if not participant_session_id or not trials:
            return jsonify({"error": "Invalid session data or no trials found"}), 400

        # Get the original filename (e.g., "1_participant_session.zip")
        filename = file.filename

        # Extract the base name
        base_name = "_".join(filename.split("_"))

        # Create a temporary directory
        temp_dir = tempfile.mkdtemp()

        # Generate the path for the zip file using the extracted base name
        zip_path = os.path.join(temp_dir, f"{base_name}.zip")

        # Save the file to the zip path
        file.save(zip_path)
        print("zip_path", zip_path)

        with zipfile.ZipFile(zip_path, "r") as zip_ref:
            zip_ref.extractall(temp_dir)

        trial_counter = 1

        # Iterate over each trial folder (by iterating over each trial in JSON), processing files for that SPECIFIC trial
        for trial in trials:
            task_id = trial.get("taskID")
            factor_id = trial.get("factorID")
            started_at = trial.get("startedAt")

            if not (task_id and factor_id and started_at):
                return jsonify({"error": "Improper trial info from inputted JSON"}), 400

            try:
                # Connect to the database
                conn = get_db_connection()
                with conn.cursor() as cur:
                    # Insert trial data into the database
                    insert_trial = """
                    INSERT INTO trial (participant_session_id, task_id, factor_id, started_at)
                    VALUES(%s, %s, %s, %s)
                    """
                    cur.execute(
                        insert_trial,
                        (participant_session_id, task_id, factor_id, started_at),
                    )
                    conn.commit()

                    # Get the inserted trial ID
                    cur.execute("SELECT LAST_INSERT_ID()")
                    trial_id = cur.fetchone()[0]

                    # Create the path for the trial-specific directory in the participant's results
                    base_dir = current_app.config.get("RESULTS_BASE_DIR_PATH")
                    participant_dir = f"{base_dir}/{study_id}_study_id/{participant_session_id}_participant_session_id/{trial_id}_trial_id"
                    os.makedirs(participant_dir, exist_ok=True)

                    # Find and process the files in the current trial folder
                    trial_folder = os.path.join(temp_dir, f"*trial_{trial_counter}")
                    trial_folders = glob.glob(trial_folder)

                    # Make sure there is an exact match for trial folder naming
                    if not trial_folders:
                        return (
                            jsonify(
                                {
                                    "error": f"No trial folder found for trial {trial_counter}"
                                }
                            ),
                            400,
                        )

                    trial_folder = trial_folders[0]

                    if os.path.exists(trial_folder):
                        # Process each file within 1 specific trial folder
                        for file_name in os.listdir(trial_folder):
                            # Accepted file types. Change this if we ever support more
                            if file_name.endswith((".csv", ".mp4", ".png")):
                                try:
                                    process_trial_file(
                                        cur,
                                        conn,
                                        trial_id,
                                        participant_dir,
                                        trial_folder,
                                        file_name,
                                    )
                                except ValueError as e:
                                    # Skip unknown filenames (e.g. agent
                                    # intermediates) rather than rolling
                                    # back the entire session upload.
                                    print(
                                        f"[save_participant_session] skipping "
                                        f"unrecognized file '{file_name}': {e}"
                                    )

            except Exception as e:
                if conn:
                    conn.rollback()
                return (
                    jsonify(
                        {
                            "Note": "Rollback initiated. Database insertion failed",
                            "error_type": type(e).__name__,
                            "error_message": str(e),
                        }
                    ),
                    500,
                )

            trial_counter += 1
        os.system(f"rm -rf {temp_dir}")
        return jsonify({"message": "Participant session saved successfully"}), 200

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


# Retrieve the JSON containing the parameters for conducting the session
@bp.route("/api/get_session_setup_json_by_id/<int:participant_session_id>", methods=["GET"])
@auth_required()
def get_session_setup_json_by_id(participant_session_id):
    try:

        #participant_session_id = data["participant_session_id"]

        conn = get_db_connection()
        cur = conn.cursor()

        session_setup_path_query = """
        SELECT
            session_setup_json_path
        FROM participant_session
        WHERE participant_session_id = %s
        """
        cur.execute(session_setup_path_query, (participant_session_id,))
        result = cur.fetchone()
        cur.close()

        if not result:
            return jsonify({"error": "Session setup json path not found"}), 404

        file_path = result[0]
        if not os.path.exists(file_path):
            return (
                jsonify({"error": f"Session setup JSON not found at {file_path}"}),
                404,
            )
        with open(file_path, "r", encoding="utf-8") as f:
            session_setup_json = json.load(f)

        return jsonify(session_setup_json), 200

    except Exception as e:
        return jsonify({"error_type": type(e).__name__, "error_message": str(e)}), 500


@bp.route("/api/get_latest_participant_session_id/<int:study_id>", methods=["GET"])
def get_latest_participant_session_id(study_id):
    try:
        conn = get_db_connection()
        cur = conn.cursor()

        latest_session_query = """
        SELECT 
            participant_session_id
        FROM participant_session
        WHERE study_id = %s
        ORDER BY participant_session_id DESC
        LIMIT 1
        """

        cur.execute(latest_session_query, (study_id,))
        result = cur.fetchone()
        cur.close()

        if not result:
            return jsonify({"error": "No participant sessions found for this study"}), 404

        latest_session_id = result[0]

        return jsonify({
            "latest_session_id": latest_session_id
        }), 200

    except Exception as e:
        return jsonify({
            "error_type": type(e).__name__,
            "error_message": str(e)
        }), 500

