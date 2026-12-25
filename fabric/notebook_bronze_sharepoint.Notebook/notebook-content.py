# Fabric notebook source

# METADATA ********************

# META {
# META   "kernel_info": {
# META     "name": "jupyter",
# META     "jupyter_kernel_name": "python3.11"
# META   },
# META   "dependencies": {}
# META }

# MARKDOWN ********************

# # notebook_bronze_sharepoint
# Copies the files of the SharePoint folders in `FOLDERS` from the bronze shortcut `Files/sharepoint` to the bronze folder
# `Files/sharepoint_copy`, byte for byte, and keeps every version:
# - A file whose modification time and size match a version in `file_version` is not read again.
# - A new or changed file is copied to a path of its own; a copy is never overwritten and never deleted.
# - The table `file_version` of the bronze schema `sharepoint` holds one row per version: `is_current` marks the version to read,
#   and `missing_since` holds the time of the first run that no longer found the file in SharePoint.
# `notebook_silver_sharepoint` reads only the copies, never the shortcut.
# A folder or a file that fails keeps its earlier copy, and the run ends with an error.
# The workspace and the Lakehouse come from the Variable library `variables`.


# CELL ********************

# The SharePoint folders to copy; True when the files also sit in subfolders, one level deep.
# The list holds the folder of every SharePoint feed of notebook_silver_sharepoint; a unit test compares the two lists.
FOLDERS = {
    "Tailspin": False,
    "Litware": False,
    "Fabrikam": False,
    "Adatum": False,
    "Proseware": False,
    "Depot Stock": True,
    "TaxNoCorrections": False,
    "TailspinTaxNo": False,
    "Plan": False,
    "Promotions": False,
    "Customs": False,
}

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

import datetime as dt
import email.utils
import hashlib
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

import pyarrow as pa
from deltalake import DeltaTable, write_deltalake
from deltalake.exceptions import TableNotFoundError

import notebookutils

STARTED = time.perf_counter()
RUN_ID = str(uuid.uuid4())
RUN_TIME = dt.datetime.now(dt.timezone.utc)
THREADS = 4                   # small on purpose: SharePoint throttles many parallel requests of one account
TIMEOUT = 60                  # seconds per request
ATTEMPTS = 4
BACKOFF_SECONDS = (2, 4, 8)   # waits between attempts when OneLake sends no Retry-After
RETRY_AFTER_CAP = 60

variables = notebookutils.variableLibrary.getLibrary("variables")
WORKSPACE_ID = variables.workspace_id
BRONZE_ID = variables.bronze_lakehouse_id

DFS = f"https://onelake.dfs.fabric.microsoft.com/{WORKSPACE_ID}"
BLOB = f"https://onelake.blob.fabric.microsoft.com/{WORKSPACE_ID}"
SOURCE = "sharepoint"         # the shortcut under Files
COPY = "sharepoint_copy"      # the folder of the copies under Files
TABLE = f"abfss://{WORKSPACE_ID}@onelake.dfs.fabric.microsoft.com/{BRONZE_ID}/Tables/sharepoint/file_version"

FILE_VERSION_SCHEMA = pa.schema([
    ("folder", pa.string()), ("file_name", pa.string()), ("file_modified", pa.timestamp("us", tz="UTC")), ("file_size", pa.int64()),
    ("content_bytes", pa.int64()), ("content_sha256", pa.string()), ("copy_path", pa.string()),
    ("copied_at", pa.timestamp("us", tz="UTC")), ("run_id", pa.string()),
    ("is_current", pa.bool_()), ("missing_since", pa.timestamp("us", tz="UTC")),
])


class Token:
    """The storage token, shared by the threads; refreshed once when OneLake answers 401."""

    def __init__(self):
        self.lock = threading.Lock()
        self.value = notebookutils.credentials.getToken("storage")

    def refresh(self, stale):
        with self.lock:
            if self.value == stale:
                self.value = notebookutils.credentials.getToken("storage")


TOKEN = Token()

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# OneLake input and output

def http(method, url, token, data=None, headers=None):
    """(status, headers in lowercase, body) of one request; a timeout or a network error raises OSError."""
    request = urllib.request.Request(url, data=data, method=method,
                                     headers={"Authorization": f"Bearer {token}", "x-ms-version": "2023-11-03", **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
    except urllib.error.HTTPError as error:
        return error.code, {k.lower(): v for k, v in (error.headers or {}).items()}, b""


def call(method, url, accept=(200,), data=None, headers=None):
    """(status, headers, body) with a status of accept. Retries a throttled, failing or timed-out request; refreshes the token once
    on 401; raises RuntimeError on every other answer."""
    attempts, refreshed = 0, False
    while True:
        attempts += 1
        token = TOKEN.value
        try:
            status, answer, body = http(method, url, token, data, headers)
            problem = f"HTTP {status}"
        except OSError as error:
            status, answer, body, problem = None, {}, b"", f"{type(error).__name__}: {error}"
        if status in accept:
            return status, answer, body
        if status == 401 and not refreshed:
            TOKEN.refresh(token)
            refreshed = True
            continue
        if not (status is None or status == 429 or status >= 500) or attempts >= ATTEMPTS:
            raise RuntimeError(f"{problem} after {attempts} attempt(s)")
        wait = answer.get("retry-after", "")
        time.sleep(min(int(wait), RETRY_AFTER_CAP) if wait.isdigit() else BACKOFF_SECONDS[min(attempts, len(BACKOFF_SECONDS)) - 1])


def list_folder(folder):
    """(subfolder names, files) of one folder under the shortcut, one level, with every page. A folder is a folder only when the call
    marks it isDirectory. Each file is a dict with folder, file_name, file_modified (None when the listing gives none) and file_size."""
    subfolders, files, continuation = [], [], None
    while True:
        query = {"resource": "filesystem", "recursive": "false", "directory": f"{BRONZE_ID}/Files/{SOURCE}/{folder}"}
        if continuation:
            query["continuation"] = continuation
        _, headers, body = call("GET", f"{DFS}?{urllib.parse.urlencode(query)}")
        for path in json.loads(body or b"{}").get("paths", []):
            name = path["name"].rstrip("/").rsplit("/", 1)[-1]
            if str(path.get("isDirectory", "false")).lower() == "true":
                subfolders.append(name)
            elif not name.startswith("~$"):
                files.append({"folder": folder, "file_name": name, "file_size": int(path.get("contentLength") or 0),
                              "file_modified": email.utils.parsedate_to_datetime(path["lastModified"]) if path.get("lastModified") else None})
        continuation = headers.get("x-ms-continuation")
        if not continuation:
            return subfolders, files


def read_source(file):
    """The bytes of one file behind the shortcut."""
    return call("GET", f"{DFS}/{BRONZE_ID}/Files/{SOURCE}/{urllib.parse.quote(file['folder'])}/{urllib.parse.quote(file['file_name'])}")[2]


def write_copy(copy_path, content):
    """Writes one copy in one request. If-None-Match keeps a copy that exists: OneLake then answers 409, and the path holds the hash
    of the bytes, so the copy that exists holds the same bytes."""
    call("PUT", f"{BLOB}/{BRONZE_ID}/Files/{urllib.parse.quote(copy_path)}", accept=(201, 409), data=content,
         headers={"x-ms-blob-type": "BlockBlob", "If-None-Match": "*", "Content-Type": "application/octet-stream"})


def read_versions():
    """The rows of file_version, or None before the first run."""
    try:
        return DeltaTable(TABLE, storage_options=storage_options()).to_pyarrow_table().to_pylist()
    except TableNotFoundError:
        return None


def storage_options():
    return {"bearer_token": TOKEN.value, "use_fabric_endpoint": "true"}

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# RULES: which version of each file is held, which one is current, and which file is missing

def key(row):
    return row["folder"], row["file_name"]


def path_of(file, sha256):
    """The path of a copy under Files: the folder and the name of the file, then the modification time and the hash of the bytes."""
    extension = "." + file["file_name"].rsplit(".", 1)[1] if "." in file["file_name"] else ""
    modified = file["file_modified"].strftime("%Y%m%dT%H%M%SZ") if file["file_modified"] else "undated"
    return f"{COPY}/{file['folder']}/{file['file_name']}/{modified}_{sha256[:16]}{extension}"


def held_version(file, versions):
    """The version with the modification time and the size of the listed file; None when the file is new, changed or undated."""
    return next((v for v in versions if key(v) == key(file) and file["file_modified"] is not None
                 and v["file_modified"] == file["file_modified"] and v["file_size"] == file["file_size"]), None)


def add_version(file, content, versions, run_id, run_time):
    """(version, is new) for the bytes just read. The same bytes under a new modification time stay one version with the new time."""
    sha256 = hashlib.sha256(content).hexdigest()
    version = next((v for v in versions if key(v) == key(file) and v["content_sha256"] == sha256), None)
    if version is not None:
        version.update(file_modified=file["file_modified"], file_size=file["file_size"])
        return version, False
    version = {**file, "content_bytes": len(content), "content_sha256": sha256, "copy_path": path_of(file, sha256),
               "copied_at": run_time, "run_id": run_id, "is_current": False, "missing_since": None}
    versions.append(version)
    return version, True


def set_current(version, versions):
    """Marks one version of a file as current and the file as found."""
    for v in versions:
        if key(v) == key(version):
            v["is_current"], v["missing_since"] = v is version, None


def mark_missing(listed, failed_folders, versions, run_time):
    """Marks the files that SharePoint no longer holds, and returns the current version of each. A file of a folder that failed stays as it is."""
    found = {key(f) for f in listed}
    missing = []
    for v in versions:
        if key(v) in found or v["folder"] in failed_folders or v["folder"].split("/")[0] in failed_folders:
            continue
        v["missing_since"] = v["missing_since"] or run_time
        if v["is_current"]:
            missing.append(v)
    return missing

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }

# CELL ********************

# RUN: list, copy the new and changed files, then write the table, so the table never names a copy that does not exist
held = read_versions()
versions = held or []
before = pa.Table.from_pylist(versions, schema=FILE_VERSION_SCHEMA)
listed, failed_folders, problems = [], set(), []

for folder, has_subfolders in FOLDERS.items():
    todo = [folder]
    while todo:
        current = todo.pop(0)
        try:
            subfolders, files = list_folder(current)
        except RuntimeError as error:
            failed_folders.add(current)
            problems.append(f"folder {current}: {error}")
            continue
        listed += files
        if has_subfolders and current == folder:
            todo += [f"{folder}/{s}" for s in subfolders]

to_copy = []
for file in listed:
    version = held_version(file, versions)
    if version is None:
        to_copy.append(file)
    else:
        set_current(version, versions)


def fetch(file):
    """The bytes of the file, or the problem."""
    try:
        return read_source(file), None
    except RuntimeError as error:
        return None, str(error)


new_files = 0
for start in range(0, len(to_copy), THREADS):  # a few files at a time, so the bytes of the whole library never sit in memory
    batch = to_copy[start:start + THREADS]
    with ThreadPoolExecutor(max_workers=THREADS) as pool:
        contents = list(pool.map(fetch, batch))
    for file, (content, problem) in zip(batch, contents):
        name = f"{file['folder']}/{file['file_name']}"
        if problem is None:
            sha256 = hashlib.sha256(content).hexdigest()
            try:
                if not any(key(v) == key(file) and v["content_sha256"] == sha256 for v in versions):
                    write_copy(path_of(file, sha256), content)
            except RuntimeError as error:
                problem = f"copy: {error}"
        if problem is not None:
            problems.append(f"file {name}: {problem}")
            continue
        version, is_new = add_version(file, content, versions, RUN_ID, RUN_TIME)
        set_current(version, versions)
        new_files += is_new
        print(f"{'copied' if is_new else 'same bytes, new time'}: {name}")

missing = mark_missing(listed, failed_folders, versions, RUN_TIME)

# The first run writes the table only when every file is copied, so silver never reads a part of the files
if held is None and problems:
    raise RuntimeError(f"First run, no table written. Not copied: {'; '.join(problems)}")

after = pa.Table.from_pylist(versions, schema=FILE_VERSION_SCHEMA)
if held is None or not after.equals(before):
    write_deltalake(TABLE, after, mode="overwrite", schema_mode="overwrite", storage_options=storage_options())

for v in missing:
    print(f"MISSING in SharePoint since {v['missing_since']:%Y-%m-%d %H:%M} UTC, copy kept: {v['folder']}/{v['file_name']}")
print(f"files listed {len(listed)} | versions copied {new_files} | versions held {len(versions)} | files missing {len(missing)} | "
      f"problems {len(problems)} | seconds {time.perf_counter() - STARTED:.1f}")
if problems:
    raise RuntimeError(f"{len(problems)} problem(s), the earlier copies stay in use: {'; '.join(problems)}")

# METADATA ********************

# META {
# META   "language": "python",
# META   "language_group": "jupyter_python"
# META }
