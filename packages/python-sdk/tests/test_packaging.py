import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROJECT = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]


def classified_minors():
    found = []
    for classifier in PROJECT["classifiers"]:
        match = re.fullmatch(r"Programming Language :: Python :: 3\.(\d+)", classifier)
        if match:
            found.append(int(match.group(1)))
    return sorted(found)


def test_python_classifiers_start_at_the_minimum_and_have_no_gaps():
    minimum = int(re.fullmatch(r">=3\.(\d+)", PROJECT["requires-python"]).group(1))
    minors = classified_minors()
    assert minors[0] == minimum
    assert minors == list(range(minimum, minors[-1] + 1))


def test_running_interpreter_is_a_listed_python_version():
    assert sys.version_info[:1] == (3,)
    assert sys.version_info[1] in classified_minors()


def test_provider_extras_and_typing_marker_ship():
    assert {"openai", "anthropic"} <= set(PROJECT["optional-dependencies"])
    assert (ROOT / "src" / "uncoil" / "py.typed").is_file()


def test_license_is_bundled_and_build_backend_understands_spdx_license():
    assert (ROOT / "LICENSE").is_file()
    requires = " ".join(tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["build-system"]["requires"])
    minimum = int(re.search(r"setuptools>=(\d+)", requires).group(1))
    assert minimum >= 77  # SPDX `license = "MIT"` needs setuptools 77+


def test_readme_has_no_relative_links_that_break_on_pypi():
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    links = re.findall(r"\]\(([^)\s]+)\)", text)
    relative = [l for l in links if not re.match(r"(https?:|mailto:|#)", l)]
    assert relative == []
