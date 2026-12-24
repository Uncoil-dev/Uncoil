"""What `wrap_google_genai` says when it is given something it cannot record."""
import warnings
from types import SimpleNamespace

import pytest

import uncoil


class _GenerativeModel:
    """Shaped like google-generativeai's model: generate_content sits on the object itself."""

    def generate_content(self, contents):
        return f"reply to {contents}"


def test_warns_when_the_object_is_not_a_google_genai_client():
    with pytest.warns(UserWarning, match="records nothing for this object"):
        model = uncoil.wrap_google_genai(_GenerativeModel())
    assert model.generate_content("hi") == "reply to hi"


def test_stays_quiet_for_sync_and_async_clients():
    models = SimpleNamespace(generate_content=lambda **params: None)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        client = uncoil.wrap_google_genai(SimpleNamespace(models=models))
        uncoil.wrap_google_genai(client)
        uncoil.wrap_google_genai(SimpleNamespace(models=None, aio=SimpleNamespace(models=models)))
