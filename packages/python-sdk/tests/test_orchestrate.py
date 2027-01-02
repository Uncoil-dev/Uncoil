import contextvars
import os
import socket
import threading
import time
import json
import pytest
import uncoil
from unittest.mock import patch, MagicMock, PropertyMock
from uncoil import (
    UncoilClient,
    RuntimePolicy,
    CancellationToken,
    LatencyBudgetExceeded,
    CostCeilingExceeded,
    _is_retryable_error,
)

HTTP_TARGET = "uncoil.httpx.Client.post" if True else "uncoil._requests_fallback.post"

try:
    import httpx
    _HAS_HTTPX = True
except ImportError:
    _HAS_HTTPX = False

MOCK_TARGET = "uncoil.httpx.Client.post" if _HAS_HTTPX else "uncoil._requests_fallback.post"

REAL_POST = httpx.Client.post if _HAS_HTTPX else uncoil._requests_fallback.post


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    # Spans queued during a test can be sent after its own mock is removed; keep those off the network too.
    monkeypatch.setattr(MOCK_TARGET, MagicMock(return_value=MagicMock(status_code=202)))


class TestRuntimePolicy:
    def test_to_dict_minimal(self):
        p = RuntimePolicy(fallback_chain=["gpt-4o"])
        d = p.to_dict()
        assert d["enforcementMode"] == "observe"
        assert d["fallbackChain"] == ["gpt-4o"]
        assert d["maxCostPerRun"] is None
        assert d["maxCostPerDay"] is None
        assert d["retryPolicy"]["maxAttempts"] == 3
        assert d["retryPolicy"]["backoffMs"] == 1000
        assert d["retryPolicy"]["backoffMultiplier"] == 2.0
        assert d["retryPolicy"]["retryableErrors"] == ["timeout", "5xx"]
        assert d["latencyBudgetMs"] is None

    def test_to_dict_full(self):
        p = RuntimePolicy(
            enforcement_mode="enforce",
            max_attempts=5,
            backoff_ms=200,
            backoff_multiplier=1.5,
            fallback_chain=["gpt-4o", "claude-sonnet-4-20250514"],
            retryable_errors=["rate_limit"],
            max_cost_per_run=0.1,
            max_cost_per_day=5.0,
            max_cost_per_user_per_day=2.0,
            latency_budget_ms=10000,
        )
        d = p.to_dict()
        assert d["enforcementMode"] == "enforce"
        assert d["retryPolicy"]["maxAttempts"] == 5
        assert d["retryPolicy"]["backoffMs"] == 200
        assert d["retryPolicy"]["backoffMultiplier"] == 1.5
        assert d["fallbackChain"] == ["gpt-4o", "claude-sonnet-4-20250514"]
        assert d["retryPolicy"]["retryableErrors"] == ["rate_limit"]
        assert d["maxCostPerRun"] == 0.1
        assert d["maxCostPerDay"] == 5.0
        assert d["maxCostPerUserPerDay"] == 2.0
        assert d["latencyBudgetMs"] == 10000

    def test_to_dict_strips_non_serializable(self):
        p = RuntimePolicy(fallback_chain=["gpt-4o"])
        d = p.to_dict()
        assert "call" not in str(d)


class TestCancellationToken:
    def test_initial_state(self):
        t = CancellationToken()
        assert t.is_cancelled is False

    def test_cancel(self):
        t = CancellationToken()
        t.cancel()
        assert t.is_cancelled is True

    def test_check_raises_when_cancelled(self):
        t = CancellationToken()
        t.cancel()
        with pytest.raises(LatencyBudgetExceeded):
            t.check()

    def test_check_noop_when_not_cancelled(self):
        t = CancellationToken()
        t.check()


class TestUncoilClient:
    def test_selects_requested_region(self):
        client = UncoilClient(api_key="test-key", region="us")
        assert client.host == "https://us.cloud.uncoil.dev"

    def test_rejects_wrong_region_key(self):
        seen = []
        UncoilClient(api_key="uncoil_sk_live_eu_example", region="us", on_error=seen.append)
        assert [error.code for error in seen] == ["region_mismatch"] and "belongs to EU" in str(seen[0])

    def test_legacy_keys_belong_to_eu(self):
        seen = []
        UncoilClient(api_key="uncoil_sk_live_legacy", region="us", on_error=seen.append)
        assert [error.code for error in seen] == ["region_mismatch"] and "belongs to EU" in str(seen[0])

    @patch(MOCK_TARGET)
    def test_ingest_sends_correct_payload(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)

        client = UncoilClient(api_key="test-key")
        client.ingest(
            runId="run-1",
            spanType="llm_call",
            input="hello",
            output="world",
            modelId="gpt-4o",
            costUsd=0.001,
            latencyMs=100,
        )
        client.flush()

        mock_http.assert_called_once()
        payload = mock_http.call_args.kwargs.get("json") or mock_http.call_args[1].get("json")
        assert payload["runId"] == "run-1"
        assert payload["spanType"] == "llm_call"
        assert payload["modelId"] == "gpt-4o"
        assert payload["costUsd"] == 0.001
        assert payload["latencyMs"] == 100

    @patch(MOCK_TARGET)
    def test_exit_flush_skips_clients_that_turned_it_off(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        kept = UncoilClient(api_key="test-key")
        manual = UncoilClient(api_key="test-key", flush_on_exit=False)
        with patch.object(kept, "flush", wraps=kept.flush) as kept_flush, patch.object(manual, "flush", wraps=manual.flush) as manual_flush:
            kept.ingest(runId="run-1", spanType="llm_call")
            manual.ingest(runId="run-2", spanType="llm_call")
            uncoil._flush_at_exit(5)
        kept_flush.assert_called_once()
        manual_flush.assert_not_called()
        manual.flush()

    @patch(MOCK_TARGET)
    def test_ingest_does_not_wait_for_a_slow_network(self, mock_http):
        mock_http.side_effect = lambda *args, **kwargs: (time.sleep(1), MagicMock(status_code=202))[1]
        client = UncoilClient(api_key="test-key")

        started = time.perf_counter()
        client.ingest(runId="run-1", spanType="llm_call", input="hello")
        assert time.perf_counter() - started < 0.05

        assert uncoil.flush(timeout=5) is True
        mock_http.assert_called_once()

    @patch(MOCK_TARGET)
    def test_flush_without_a_timeout_waits_for_queued_spans(self, mock_http):
        mock_http.side_effect = lambda *args, **kwargs: (time.sleep(0.2), MagicMock(status_code=202))[1]
        client = UncoilClient(api_key="test-key")
        client.ingest(runId="run-1", spanType="llm_call", input="hello")

        assert uncoil.flush(timeout=None) is True
        mock_http.assert_called_once()
        client.ingest(runId="run-2", spanType="llm_call", input="again")
        assert client.flush(timeout=None) is True
        assert mock_http.call_count == 2

    @patch(MOCK_TARGET)
    def test_sender_keeps_sending_when_reporting_an_error_fails(self, mock_http):
        mock_http.side_effect = [RuntimeError("down"), MagicMock(status_code=202)]
        client = UncoilClient(api_key="test-key")

        with patch("builtins.print", side_effect=ValueError("I/O operation on closed file")):
            client.ingest(runId="run-1", spanType="llm_call", input="a")
            client.ingest(runId="run-2", spanType="llm_call", input="b")
            assert client.flush(timeout=5) is True

        assert mock_http.call_count == 2

    def test_sender_keeps_sending_after_a_non_exception_error(self):
        client = UncoilClient(api_key="uncoil_sk_live_test")
        sent = []

        def post(span):
            sent.append(span["input"])
            if len(sent) == 1:
                raise SystemExit

        with patch.object(client, "_post_span", side_effect=post):
            client.ingest(runId="run-1", spanType="llm_call", input="a")
            client.ingest(runId="run-1", spanType="llm_call", input="b")
            assert client.flush(timeout=5) is True

        assert sent == ["a", "b"]

    @patch(MOCK_TARGET)
    def test_ingest_preserves_custom_metadata(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)

        client = UncoilClient(api_key="test-key")
        client.ingest(
            runId="run-1",
            spanType="llm_call",
            input="hello",
            output="world",
            modelId="gpt-4o",
            costUsd=0.001,
            latencyMs=100,
            metadata={"customKey": "customValue"},
        )
        client.flush()

        mock_http.assert_called_once()
        payload = mock_http.call_args.kwargs.get("json") or mock_http.call_args[1].get("json")
        assert payload["metadata"]["customKey"] == "customValue"

    @patch(MOCK_TARGET)
    def test_client_default_metadata_sits_under_span_metadata(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key", metadata={"service": "checkout", "customer_tier": "pro"})

        client.ingest(runId="run-1", spanType="llm_call", metadata={"customer_tier": "free", "step": 1})
        client.ingest(runId="run-1", spanType="llm_call")
        client.flush()

        sent = [(c.kwargs.get("json") or c[1].get("json"))["metadata"] for c in mock_http.call_args_list]
        assert {"service": "checkout", "customer_tier": "free", "step": 1} in sent
        assert {"service": "checkout", "customer_tier": "pro"} in sent

    @patch(MOCK_TARGET)
    def test_client_context_is_added_to_ingested_payload(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(
            api_key="test-key",
            release="release-42",
            environment="production",
            session_id="session-1",
            tags=["checkout"],
        )

        client.ingest(runId="run-1", spanType="llm_call")
        client.flush()

        payload = mock_http.call_args.kwargs.get("json") or mock_http.call_args[1].get("json")
        assert payload["release"] == "release-42"
        assert payload["environment"] == "production"
        assert payload["sessionId"] == "session-1"
        assert payload["tags"] == ["checkout"]

    @patch(MOCK_TARGET)
    def test_orchestrate_success_on_first_model(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")

        def mock_call(model, token):
            return {"result": "ok", "model": model}

        policy = RuntimePolicy(fallback_chain=["gpt-4o", "claude-sonnet-4-20250514"])
        result = client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=mock_call,
            model="gpt-4o",
        )
        assert result == {"result": "ok", "model": "gpt-4o"}

    @patch(MOCK_TARGET)
    def test_orchestrate_fallback_on_error(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")

        def mock_call(model, token):
            if model == "gpt-4o":
                raise Exception("rate limit exceeded")
            return {"result": "ok", "model": model}

        policy = RuntimePolicy(
            fallback_chain=["gpt-4o", "claude-sonnet-4-20250514"],
            retryable_errors=["rate_limit"],
            max_attempts=1,
        )
        result = client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=mock_call,
            model="gpt-4o",
        )
        assert result == {"result": "ok", "model": "claude-sonnet-4-20250514"}

    @patch(MOCK_TARGET)
    def test_orchestrate_terminal_error_when_all_fail(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")

        def mock_call(model, token):
            raise Exception(f"{model} failed")

        policy = RuntimePolicy(
            fallback_chain=["gpt-4o", "claude-sonnet-4-20250514"],
            max_attempts=1,
        )
        with pytest.raises(Exception, match="failed"):
            client.orchestrate(
                input_data={"prompt": "hello"},
                policy=policy,
                call=mock_call,
                model="gpt-4o",
            )

    @patch(MOCK_TARGET)
    def test_orchestrate_typed_error_when_no_attempt_ran(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")
        policy = RuntimePolicy(fallback_chain=["gpt-4o"], max_attempts=-1)
        with pytest.raises(uncoil.UncoilError) as exc:
            client.orchestrate(
                input_data={"prompt": "hello"},
                policy=policy,
                call=lambda model, token: "ok",
                model="gpt-4o",
            )
        assert exc.value.code == "fallbacks_exhausted"
        assert "retry policy" in exc.value.hint

    @patch(MOCK_TARGET)
    def test_orchestrate_passes_cancellation_token(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")
        received_tokens = []

        def mock_call(model, token):
            received_tokens.append(token)
            return "ok"

        policy = RuntimePolicy(fallback_chain=["gpt-4o"])
        client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=mock_call,
            model="gpt-4o",
        )
        assert len(received_tokens) == 1
        assert isinstance(received_tokens[0], CancellationToken)
        assert received_tokens[0].is_cancelled is False

    @patch(MOCK_TARGET)
    def test_orchestrate_latency_abort_falls_back(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")

        def mock_call(model, token):
            if model == "gpt-4o":
                raise LatencyBudgetExceeded("timeout")
            return {"result": "fallback-ok", "model": model}

        policy = RuntimePolicy(
            fallback_chain=["gpt-4o", "claude-sonnet-4-20250514"],
            latency_budget_ms=1,
        )
        result = client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=mock_call,
            model="gpt-4o",
        )
        assert result == {"result": "fallback-ok", "model": "claude-sonnet-4-20250514"}

    @patch(MOCK_TARGET)
    def test_orchestrate_failopen_on_check_cost_failure(self, mock_http):
        mock_http.return_value = MagicMock(status_code=500)
        client = UncoilClient(api_key="test-key")
        policy = RuntimePolicy(
            enforcement_mode="enforce",
            fallback_chain=["gpt-4o"],
            max_cost_per_run=0.01,
        )
        result = client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=lambda m, t: {"result": "ok"},
            model="gpt-4o",
        )
        assert result == {"result": "ok"}
        assert client._last_fail_open is True

    @pytest.mark.parametrize(
        "reason,policy_kwargs,daily,message",
        [
            ("maxCostPerRun", {"max_cost_per_run": 0.5}, False, "Cost ceiling reached: $0.6000 >= $0.5"),
            ("maxCostPerDay", {"max_cost_per_day": 0.5}, True, "Daily cost ceiling reached: $0.6000 >= $0.5"),
            ("maxCostPerUserPerDay", {"max_cost_per_user_per_day": 0.5}, True, "Per-user daily cost ceiling reached: $0.6000 >= $0.5"),
        ],
    )
    @patch(MOCK_TARGET)
    def test_orchestrate_raises_cost_ceiling_exceeded(self, mock_http, reason, policy_kwargs, daily, message):
        def side_effect(url, *args, **kwargs):
            if not url.endswith("/check-cost"):
                return MagicMock(status_code=202)
            blocked = MagicMock()
            blocked.status_code = 200
            blocked.json.return_value = {
                "allowed": False,
                "reason": reason,
                "currentCost": 0.6,
                "ceiling": 0.5,
            }
            return blocked

        mock_http.side_effect = side_effect
        client = UncoilClient(api_key="test-key", end_user_id="alice")
        policy = RuntimePolicy(enforcement_mode="enforce", **policy_kwargs)
        with pytest.raises(CostCeilingExceeded) as exc_info:
            client.orchestrate(
                input_data={"prompt": "hello"},
                policy=policy,
                call=lambda m, t: {"result": "ok"},
                model="gpt-4o",
            )
        assert exc_info.value.ceiling == 0.5
        assert exc_info.value.current_cost == 0.6
        assert exc_info.value.daily is daily
        assert str(exc_info.value) == message

    @patch(MOCK_TARGET)
    def test_orchestrate_sends_end_user_to_the_cost_check(self, mock_http):
        bodies = []

        def side_effect(url, *args, **kwargs):
            if not url.endswith("/check-cost"):
                return MagicMock(status_code=202)
            bodies.append(kwargs["json"])
            ok = MagicMock(status_code=200)
            ok.json.return_value = {"allowed": True}
            return ok

        mock_http.side_effect = side_effect
        client = UncoilClient(api_key="test-key", end_user_id="alice")
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_user_per_day=1.0)
        client.orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", calculate_cost=lambda r, m: 0.2)
        client.orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", end_user_id="bob")
        assert [b["endUserId"] for b in bodies] == ["alice", "alice", "bob"]
        assert bodies[1]["incrementUsd"] == 0.2

    @staticmethod
    def _older_server(caps):
        """Adds to the user, run and day counters in that order and stops at the first one that would pass its cap."""
        spent = {}

        def server(url, *args, **kwargs):
            ok = MagicMock(status_code=200)
            ok.json.return_value = {"allowed": True}
            if url.endswith("/check-cost"):
                body = kwargs["json"]
                keys = {"maxCostPerUserPerDay": body.get("endUserId"), "maxCostPerRun": body["runId"], "maxCostPerDay": "day"}
                for reason, key in keys.items():
                    if key is None or reason not in caps: continue
                    total = spent.get((reason, key), 0.0) + body["incrementUsd"]
                    if total > caps[reason]:
                        ok.json.return_value = {"allowed": False, "reason": reason, "currentCost": spent.get((reason, key), 0.0), "ceiling": caps[reason]}
                        break
                    spent[(reason, key)] = total
            return ok
        return server, spent

    @patch(MOCK_TARGET)
    def test_a_shared_day_cap_holds_on_an_older_server_when_calls_take_most_of_the_run_cap(self, mock_http):
        mock_http.side_effect, _ = self._older_server({"maxCostPerRun": 0.05, "maxCostPerDay": 0.1})
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=0.05)
        def one_run(run_id):
            UncoilClient(api_key="test-key").orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", calculate_cost=lambda r, m: 0.04, run_id=run_id)
        for i in range(3): one_run(f"r{i}")
        with pytest.raises(CostCeilingExceeded): one_run("r3")

    @patch(MOCK_TARGET)
    def test_filling_a_run_cap_on_an_older_server_does_not_charge_the_user_again(self, mock_http):
        mock_http.side_effect, spent = self._older_server({"maxCostPerUserPerDay": 1.0, "maxCostPerRun": 0.05})
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=0.05)
        for cost in (0.02, 0.04):
            UncoilClient(api_key="test-key").orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", calculate_cost=lambda r, m, cost=cost: cost, run_id="r1", end_user_id="alice")
        assert spent[("maxCostPerUserPerDay", "alice")] == pytest.approx(0.06, abs=1e-6)
        assert spent[("maxCostPerRun", "r1")] == pytest.approx(0.05, abs=1e-6)

    @patch(MOCK_TARGET)
    def test_a_shared_cap_holds_on_an_older_server_that_adds_every_amount_it_allows(self, mock_http):
        spent = [0.0]

        def older_server(url, *args, **kwargs):
            ok = MagicMock(status_code=200)
            ok.json.return_value = {"allowed": True}
            if url.endswith("/check-cost"):
                total = spent[0] + kwargs["json"]["incrementUsd"]
                if total > 0.05: ok.json.return_value = {"allowed": False, "reason": "maxCostPerRun", "currentCost": spent[0], "ceiling": 0.05}
                else: spent[0] = total
            return ok

        mock_http.side_effect = older_server
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=0.05)
        def one_call():  # each from a new client, like separate servers
            UncoilClient(api_key="test-key").orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", calculate_cost=lambda r, m: 0.02, run_id="r1")
        for _ in range(3): one_call()
        with pytest.raises(CostCeilingExceeded): one_call()

    @patch(MOCK_TARGET)
    def test_orchestrate_checks_once_without_an_estimate_then_records_the_real_cost(self, mock_http):
        bodies = []

        def side_effect(url, *args, **kwargs):
            if url.endswith("/check-cost"):
                bodies.append(kwargs["json"])
            ok = MagicMock(status_code=200)
            ok.json.return_value = {"allowed": True}
            return ok

        mock_http.side_effect = side_effect
        client = UncoilClient(api_key="test-key")
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=1, max_cost_per_day=1, max_cost_per_user_per_day=1)
        client.orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o", calculate_cost=lambda r, m: 0.002, run_id="r1", end_user_id="alice")
        assert bodies == [
            {"phase": "check", "runId": "r1", "incrementUsd": 1e-9, "endUserId": "alice", "maxCostPerRun": 1, "maxCostPerDay": 1, "maxCostPerUserPerDay": 1},
            {"phase": "record", "runId": "r1", "incrementUsd": 0.002, "endUserId": "alice"},
        ]

    @pytest.mark.parametrize("answer", ["down", 500, "older server that never refuses"])
    @patch(MOCK_TARGET)
    def test_orchestrate_stops_at_the_cap_in_code_when_uncoil_cannot_answer(self, mock_http, answer):
        if answer == "down":
            mock_http.side_effect = OSError("offline")
        else:
            mock_http.return_value = MagicMock(status_code=500 if answer == 500 else 200)
            mock_http.return_value.json.return_value = {"allowed": True}
        errors = []
        client = UncoilClient(api_key="test-key", on_error=errors.append, spool=False)
        calls = []
        with pytest.raises(CostCeilingExceeded):
            for _ in range(10):
                client.orchestrate(policy=RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=1), call=lambda m, t: calls.append(m), model="m", calculate_cost=lambda r, m: 0.4, run_id="r1")
        assert len(calls) == 3
        assert len([e for e in errors if e.code == "cost_check_failed"]) == (0 if answer == "older server that never refuses" else 1)

    @patch(MOCK_TARGET)
    def test_orchestrate_warns_about_a_lost_cost_even_when_an_earlier_check_already_failed(self, mock_http):
        statuses = iter([500, 200, 200, 500])  # check, record, check, record

        def side_effect(url, *args, **kwargs):
            answer = MagicMock(status_code=next(statuses) if url.endswith("/check-cost") else 202)
            answer.json.return_value = {"allowed": True}
            return answer

        mock_http.side_effect = side_effect
        errors = []
        client = UncoilClient(api_key="test-key", on_error=errors.append, spool=False)
        for _ in range(2):
            client.orchestrate(policy=RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=1), call=lambda m, t: "ok", model="m", calculate_cost=lambda r, m: 0.1, run_id="r1")
        assert [e.code for e in errors if e.code.startswith("cost_")] == ["cost_check_failed", "cost_record_failed"]

    @pytest.mark.parametrize("server", ["never answers", "drips bytes without finishing"])
    def test_orchestrate_does_not_wait_for_a_server_that_hangs(self, server, monkeypatch):
        monkeypatch.setattr(MOCK_TARGET, REAL_POST)
        monkeypatch.setattr(uncoil, "COST_CHECK_TIMEOUT_SECONDS", 0.5)
        listener = socket.create_server(("127.0.0.1", 0))
        connections = []

        def serve():
            while True:
                try:
                    connection, _ = listener.accept()
                except OSError:
                    return
                connections.append(connection)
                if server != "never answers":
                    threading.Thread(target=drip, args=(connection,), daemon=True).start()

        def drip(connection):
            try:
                connection.sendall(b"HTTP/1.1 200 OK\r\n")
                for _ in range(40):
                    connection.sendall(b"X-Slow: 1\r\n")
                    time.sleep(0.1)
            except OSError:
                pass

        threading.Thread(target=serve, daemon=True).start()
        errors = []
        client = UncoilClient(api_key="test-key", host=f"http://127.0.0.1:{listener.getsockname()[1]}", on_error=errors.append, spool=False)
        monkeypatch.setattr(client, "ingest", lambda **span: None)
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=1)
        run = lambda: client.orchestrate(policy=policy, call=lambda m, t: "ok", model="m", calculate_cost=lambda r, m: 1, run_id="r1")
        try:
            started = time.monotonic()
            assert run() == "ok"
            assert time.monotonic() - started < 2  # half a second for the check and half for the record
            with pytest.raises(CostCeilingExceeded):
                run()
        finally:
            listener.close()
            for connection in connections:
                connection.close()
        assert [e.code for e in errors if e.code.startswith("cost_")] == ["cost_check_failed", "cost_record_failed"]

    @patch(MOCK_TARGET)
    def test_orchestrate_says_so_when_a_cap_has_no_cost_function(self, mock_http):
        mock_http.return_value = MagicMock(status_code=200)
        mock_http.return_value.json.return_value = {"allowed": True}
        errors = []
        client = UncoilClient(api_key="test-key", on_error=errors.append, spool=False)
        client.orchestrate(policy=RuntimePolicy(enforcement_mode="enforce", max_cost_per_run=1), call=lambda m, t: "ok", model="m")
        assert "no_cost_function" in [e.code for e in errors]

    @patch(MOCK_TARGET)
    def test_orchestrate_user_cap_stop_is_recorded_as_user_cap(self, mock_http):
        def side_effect(url, *args, **kwargs):
            if not url.endswith("/check-cost"):
                return MagicMock(status_code=202)
            blocked = MagicMock(status_code=200)
            blocked.json.return_value = {"allowed": False, "reason": "maxCostPerUserPerDay", "currentCost": 1.2, "ceiling": 1}
            return blocked

        mock_http.side_effect = side_effect
        client = UncoilClient(api_key="test-key", end_user_id="alice")
        spans = []
        client.ingest = lambda **span: spans.append(span)
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_user_per_day=1.0)
        with pytest.raises(CostCeilingExceeded):
            client.orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o")
        assert spans[0]["metadata"]["orchestrationReason"] == "user_cap"
        assert json.loads(spans[0]["output"]) == {"blocked": True, "reason": "user_cap"}

    @patch(MOCK_TARGET)
    def test_orchestrate_skips_user_cap_without_an_end_user(self, mock_http):
        mock_http.return_value = MagicMock(status_code=202)
        client = UncoilClient(api_key="test-key")
        policy = RuntimePolicy(enforcement_mode="enforce", max_cost_per_user_per_day=1.0)
        assert client.orchestrate(policy=policy, call=lambda m, t: "ok", model="gpt-4o") == "ok"
        assert not [c for c in mock_http.call_args_list if c.args[0].endswith("/check-cost")]

    @patch(MOCK_TARGET)
    def test_orchestrate_success_resets_failopen_flag(self, mock_http):
        call_count = {"n": 0}

        def side_effect(url, *args, **kwargs):
            # Spans are posted from a background thread, so only check-cost calls are counted.
            if not url.endswith("/check-cost"):
                return MagicMock(status_code=202)
            call_count["n"] += 1
            if call_count["n"] <= 1:
                fail_resp = MagicMock()
                fail_resp.status_code = 500
                return fail_resp
            ok = MagicMock()
            ok.status_code = 200
            ok.json.return_value = {"allowed": True}
            return ok

        mock_http.side_effect = side_effect
        client = UncoilClient(api_key="test-key")
        policy = RuntimePolicy(
            enforcement_mode="enforce",
            fallback_chain=["gpt-4o"],
            max_cost_per_run=0.01,
            max_cost_per_day=0.01,
        )

        client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=lambda m, t: {"result": "ok"},
            model="gpt-4o",
        )
        assert client._last_fail_open is True

        client.orchestrate(
            input_data={"prompt": "hello"},
            policy=policy,
            call=lambda m, t: {"result": "ok"},
            model="gpt-4o",
        )
        assert client._last_fail_open is False


class TestLatencyBudgetExceeded:
    def test_is_exception(self):
        e = LatencyBudgetExceeded("timeout")
        assert isinstance(e, Exception)
        assert str(e) == "timeout"

    def test_not_retryable(self):
        assert _is_retryable_error(LatencyBudgetExceeded("timeout"), ["timeout"]) is False


class TestRunWithTimeout:
    def test_timed_call_sees_the_callers_run_context(self):
        token = uncoil._current_run.set("run-from-caller")
        try:
            seen = uncoil._run_with_timeout(lambda _t: uncoil._current_run.get(), 1000)
        finally:
            uncoil._current_run.reset(token)
        assert seen == "run-from-caller"


BOTH = ("gpt-4o", "claude-sonnet-4-20250514")


class TestHowTheRunEnds:
    @pytest.fixture
    def sent(self, monkeypatch):
        """Runs `body` with a real client and returns every span it sent. `caps` are the answers of the cost check."""
        monkeypatch.delenv("UNCOIL_CURRENT_RUN_ID", raising=False)

        def run(body, caps=(), **config):
            spans, answers = [], list(caps)

            def post(*args, **kwargs):
                # Clients of earlier tests may still be sending from their own threads.
                if kwargs["headers"]["Authorization"] != "Bearer run-end-key":
                    return MagicMock(status_code=202)
                if any(str(arg).endswith("/check-cost") for arg in args):
                    return MagicMock(status_code=200, json=lambda: answers.pop(0) if answers else {"allowed": True})
                spans.append(kwargs["json"])
                return MagicMock(status_code=202)

            with patch(MOCK_TARGET, post):
                client = UncoilClient(api_key="run-end-key", **config)
                try:
                    body(client)
                except Exception:
                    pass
                assert client.flush()
            return spans

        return run

    @staticmethod
    def call(*failing):
        def call(model, token):
            if model in failing:
                raise RuntimeError(f"{model} overloaded")
            return f"{model} answered"
        return call

    @staticmethod
    def policy(**options):
        return RuntimePolicy(**{"fallback_chain": list(BOTH), "retryable_errors": ["rate_limit"], "max_attempts": 1, "backoff_ms": 0, **options})

    @staticmethod
    def types(spans):
        return [s["spanType"] for s in spans]

    def test_a_run_of_its_own_completes_when_the_fallback_answers(self, sent):
        failed, answered, root = sent(lambda c: c.orchestrate(self.policy(), self.call("gpt-4o"), "gpt-4o", calculate_cost=lambda r, m: 0.02))
        assert [failed["spanType"], answered["spanType"], root["spanType"]] == ["llm_call", "llm_call", "run_end"]
        assert failed["runId"] == answered["runId"] == root["runId"]
        assert failed["parentSpanId"] == answered["parentSpanId"] == root["spanId"]
        assert "parentSpanId" not in root
        assert (failed["modelId"], failed["errorType"], failed["errorMessage"]) == ("gpt-4o", "RuntimeError", "gpt-4o overloaded")
        assert "errorType" not in answered and answered["costUsd"] == 0.02

    def test_a_retry_that_answers_completes_the_run(self, sent):
        answers = iter([RuntimeError("rate limit exceeded"), None])

        def flaky(model, token):
            error = next(answers)
            if error:
                raise error
            return "ok"

        spans = sent(lambda c: c.orchestrate(self.policy(fallback_chain=[]), flaky, "gpt-4o"))
        assert [(s["spanType"], s.get("errorType")) for s in spans] == [("llm_call", "RuntimeError"), ("llm_call", None), ("run_end", None)]

    def test_the_run_fails_once_when_every_model_fails(self, sent):
        spans = sent(lambda c: c.orchestrate(self.policy(), self.call(*BOTH), "gpt-4o"))
        assert self.types(spans) == ["llm_call", "llm_call", "error"]
        assert spans[2]["errorMessage"] == "claude-sonnet-4-20250514 overloaded"

    @pytest.mark.parametrize("failing, caught, end", [(BOTH[:1], False, "run_end"), (BOTH, True, "run_end"), (BOTH, False, "error")])
    def test_an_agent_ends_its_own_run(self, sent, failing, caught, end):
        def body(client):
            @uncoil.trace_agent(client=client)
            def agent():
                try:
                    return client.orchestrate(self.policy(), self.call(*failing), "gpt-4o")
                except RuntimeError:
                    if not caught:
                        raise
                    return "sorry"
            agent()

        assert [t for t in self.types(sent(body)) if t in ("run_end", "error")] == [end]

    def test_a_run_with_a_given_id_ends_only_when_no_model_is_left(self, sent):
        def run(*failing):
            return self.types(sent(lambda c: c.orchestrate(self.policy(), self.call(*failing), "gpt-4o", run_id="mine")))

        assert run("gpt-4o") == ["llm_call", "llm_call"]
        assert run(*BOTH) == ["llm_call", "error"]

        def in_a_bare_step(client):
            with uncoil.span("step", client=client):
                client.orchestrate(self.policy(), self.call(*BOTH), "gpt-4o")

        assert self.types(sent(in_a_bare_step)) == ["llm_call", "llm_call", "error"]

    def test_a_cap_after_a_failure_fails_a_run_with_a_given_id(self, sent):
        policy = self.policy(enforcement_mode="enforce", max_cost_per_run=0.1)
        blocked = {"allowed": False, "reason": "maxCostPerRun", "currentCost": 0.2, "ceiling": 0.1}

        def run(*caps):
            return sent(lambda c: c.orchestrate(policy, self.call(*BOTH), "gpt-4o", run_id="mine", calculate_cost=lambda r, m: 0), caps=caps)

        failed_then_capped = run({"allowed": True}, blocked)
        assert self.types(failed_then_capped) == ["llm_call", "error"]
        assert failed_then_capped[1]["errorType"] == "CostCeilingExceeded"
        assert self.types(run(blocked, blocked)) == ["llm_call", "llm_call"]

    def test_a_slow_failed_try_does_not_seem_to_end_after_the_answer(self, sent):
        from datetime import datetime

        def slow(model, token):
            time.sleep(0.08 if model == "gpt-4o" else 0.005)
            if model == "gpt-4o":
                raise RuntimeError("down")
            return "ok"

        spans = sent(lambda c: c.orchestrate(self.policy(), slow, "gpt-4o"))
        ends = [datetime.fromisoformat(s["createdAt"].replace("Z", "+00:00")).timestamp() + s["latencyMs"] / 1000 for s in spans]
        assert ends[0] <= ends[1] + 0.002 and ends[1] <= ends[2] + 0.002

    def test_an_answer_that_is_not_plain_json_is_not_a_failed_try(self, sent):
        class Completion:
            def __str__(self):
                return "a completion object"

        calls = []

        def call(model, token):
            calls.append(model)
            return Completion()

        spans = sent(lambda c: c.orchestrate(self.policy(), call, "gpt-4o", input_data={"when": Completion()}))
        assert calls == ["gpt-4o"]
        assert self.types(spans) == ["llm_call", "run_end"]
        assert "a completion object" in spans[0]["output"]

    def test_sampling_drops_a_failed_try_with_its_run_but_keeps_a_failed_run(self, sent):
        def run(*failing):
            return self.types(sent(lambda c: c.orchestrate(self.policy(), self.call(*failing), "gpt-4o"), sample_rate=0))

        assert run("gpt-4o") == []
        assert run(*BOTH) == ["error"]

    def test_many_calls_at_once_each_get_their_whole_latency_budget(self):
        client = UncoilClient(api_key="", on_error=lambda error: None)
        policy = RuntimePolicy(enforcement_mode="enforce", latency_budget_ms=800, max_attempts=0)
        place = contextvars.ContextVar("place", default="")
        answers = []

        def agent(number):
            place.set(number)
            answers.append(client.orchestrate(policy, lambda model, token: time.sleep(0.4) or (place.get(), threading.current_thread().daemon), "m"))

        agents = [threading.Thread(target=agent, args=(number,)) for number in range(16)]
        for thread in agents: thread.start()
        for thread in agents: thread.join()
        assert sorted(answers) == [(number, True) for number in range(16)]

    @pytest.mark.skipif(not hasattr(os, "fork"), reason="needs fork")
    @pytest.mark.filterwarnings("ignore::DeprecationWarning")
    def test_a_latency_budget_works_in_a_forked_child(self):
        client = UncoilClient(api_key="", on_error=lambda error: None)
        ask = lambda: client.orchestrate(RuntimePolicy(enforcement_mode="enforce", latency_budget_ms=500, max_attempts=0), lambda model, token: "ok", "m")
        assert ask() == "ok"
        child = os.fork()
        if child == 0:
            try:
                os._exit(0 if ask() == "ok" else 1)
            except BaseException:
                os._exit(2)
        assert os.waitpid(child, 0)[1] == 0
