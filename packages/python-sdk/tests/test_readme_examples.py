import ast
import inspect
import re
from pathlib import Path

import uncoil

REPO = Path(__file__).resolve().parents[3]
README = Path(__file__).resolve().parents[1] / "README.md"
FENCE = re.compile(r"```python\n(.*?)```", re.S)
BLOCKS = FENCE.findall(README.read_text(encoding="utf-8"))
# Root README and the docs submodule (empty when it is not checked out).
EXTRA_SOURCES = [REPO / "README.md", *sorted((REPO / "content" / "docs").glob("*.md*"))]
EXTRA_BLOCKS = [
    (path.name, block)
    for path in EXTRA_SOURCES
    for block in FENCE.findall(path.read_text(encoding="utf-8"))
]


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


def _is_uncoil_import(node):
    return isinstance(node, ast.ImportFrom) and node.module == "uncoil"


def test_from_uncoil_imports_exist_in_every_source():
    missing = []
    sources = [("sdk README", block) for block in BLOCKS] + EXTRA_BLOCKS
    for name, block in sources:
        try:
            tree = ast.parse(block)
        except SyntaxError:
            continue  # shell or pseudo-code fences are not checked here
        for node in ast.walk(tree):
            if _is_uncoil_import(node):
                missing += [f"{name}: {a.name}" for a in node.names if not hasattr(uncoil, a.name)]
    assert not missing


def test_type_checkers_see_every_documented_name_as_exported():
    """Pyright reports `from .auto import init` as private to the package; `init as init` marks it as public."""
    source = ast.parse(Path(uncoil.__file__).read_text(encoding="utf-8"))
    private = {a.name for node in source.body if isinstance(node, ast.ImportFrom) for a in node.names if a.asname is None}
    documented = set()
    for block in BLOCKS + [block for _, block in EXTRA_BLOCKS]:
        documented |= set(re.findall(r"\buncoil\.(\w+)", block))
        for names in re.findall(r"from uncoil import \(?([^)\n#]+)", block):
            documented |= {name.split()[0] for name in names.split(",") if name.strip()}
    assert "init" in documented
    assert not documented & private
