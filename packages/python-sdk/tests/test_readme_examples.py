import ast
import inspect
import re
from pathlib import Path

import uncoil

README = Path(__file__).resolve().parents[1] / "README.md"
BLOCKS = re.findall(r"```python\n(.*?)```", README.read_text(encoding="utf-8"), re.S)


def _trees():
    return [ast.parse(block) for block in BLOCKS]


def test_readme_blocks_parse():
    assert len(BLOCKS) > 5


def test_readme_uses_only_exported_names():
    missing = set()
    for tree in _trees():
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "uncoil":
                if not hasattr(uncoil, node.attr):
                    missing.add(node.attr)
    assert not missing


def test_readme_client_arguments_exist():
    allowed = set(inspect.signature(uncoil.UncoilClient.__init__).parameters)
    for tree in _trees():
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "UncoilClient":
                assert {keyword.arg for keyword in node.keywords} <= allowed


def test_readme_blocks_import_re_when_they_use_it():
    for block, tree in zip(BLOCKS, _trees()):
        imported = {alias.asname or alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, (ast.Import, ast.ImportFrom)) for alias in node.names}
        used = {node.value.id for node in ast.walk(tree) if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name)}
        assert not ({"re"} & used) - imported, block


def test_readme_mentions_every_public_name():
    text = README.read_text(encoding="utf-8")
    missing = [
        name
        for name, obj in vars(uncoil).items()
        if not name.startswith("_")
        and getattr(obj, "__module__", None) == "uncoil"
        and not re.search(rf"\b{name}\b", text)
    ]
    assert missing == []
