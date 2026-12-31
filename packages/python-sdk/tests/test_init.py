from uncoil import init_cmd as init
from uncoil.__main__ import main


def test_pyproject_with_openai_and_fastapi(tmp_path):
    (tmp_path / "pyproject.toml").write_text('[project]\ndependencies = ["openai>=1.0", "FastAPI[standard]", "requests"]\n')
    (tmp_path / "uv.lock").write_text("")
    (tmp_path / "app.py").write_text("")
    project = init.detect_project(tmp_path)
    assert project["providers"] == ["openai"]
    assert project["frameworks"] == ["fastapi"]
    assert project["packageManager"] == "uv"
    assert project["startupFile"] == "app.py" and project["startupFileExists"]
    assert init.install_command(project) == "uv add 'uncoil-sdk[openai]'"


def test_requirements_and_poetry_keys(tmp_path):
    (tmp_path / "requirements.txt").write_text("# comment\nanthropic==0.40\n-r other.txt\nlangchain_core\n")
    (tmp_path / "pyproject.toml").write_text('[tool.poetry.dependencies]\nlanggraph = "^0.2"\n')
    project = init.detect_project(tmp_path)
    assert project["providers"] == ["anthropic", "langgraph"]
    assert project["packageManager"] == "pip" and not project["startupFileExists"]


def test_no_python_project_returns_none(tmp_path):
    assert init.detect_project(tmp_path) is None


def test_cli_prints_setup_line_and_writes_nothing(tmp_path, capsys):
    (tmp_path / "requirements.txt").write_text("openai\nuncoil-sdk\n")
    before = sorted(p.name for p in tmp_path.iterdir())
    assert main(["init", str(tmp_path)]) == 0
    out = capsys.readouterr().out
    assert "uncoil.init()" in out and "Install" not in out and "doctor" in out
    assert sorted(p.name for p in tmp_path.iterdir()) == before


def test_cli_fails_outside_a_project(tmp_path, capsys):
    assert main(["init", str(tmp_path)]) == 1
    assert "No pyproject.toml" in capsys.readouterr().err


def test_env_file_hint_depends_on_gitignore(tmp_path, capsys):
    (tmp_path / "requirements.txt").write_text("flask\n")
    main(["init", str(tmp_path)])
    assert "add .env.local to .gitignore" in capsys.readouterr().out
    (tmp_path / ".gitignore").write_text("__pycache__/\n.env*\n")
    main(["init", str(tmp_path)])
    out = capsys.readouterr().out
    assert "put it in .env.local" in out and "add .env.local to .gitignore" not in out


def test_gitignore_in_a_parent_folder_up_to_the_git_root_counts(tmp_path, capsys):
    root = tmp_path / "mono"
    app = root / "services" / "agent"
    app.mkdir(parents=True)
    (root / ".git").mkdir()
    (app / "requirements.txt").write_text("flask\n")
    (tmp_path / ".gitignore").write_text(".env*\n")  # above the git root: must not count
    main(["init", str(app)])
    assert "add .env.local to .gitignore" in capsys.readouterr().out
    (root / ".gitignore").write_text(".env*\n/.env\n")
    main(["init", str(app)])
    assert "put it in .env.local" in capsys.readouterr().out
    (app / ".gitignore").write_text("!.env*\n")  # a nearer file can un-ignore
    main(["init", str(app)])
    assert "add .env.local to .gitignore" in capsys.readouterr().out


def test_cli_prints_the_key_line_for_the_shell_of_the_computer(tmp_path, capsys, monkeypatch):
    (tmp_path / "requirements.txt").write_text("openai\n")
    for platform, line in (("win32", '$env:UNCOIL_API_KEY="uncoil_sk_live_..."'), ("linux", "export UNCOIL_API_KEY=uncoil_sk_live_...")):
        monkeypatch.setattr(init.sys, "platform", platform)
        assert main(["init", str(tmp_path)]) == 0
        assert line in capsys.readouterr().out
