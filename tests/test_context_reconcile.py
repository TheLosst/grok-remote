"""Context meter must follow compaction, not the stale signals snapshot."""
import json, os, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server

def test_pre_compact_signals_lose_to_the_compact_result():
    used, at, source = server.reconcile_context_used(179006, 100.0, None, None, 100.0, 179244, 22323)
    assert used == 22323
    assert source == "compact"
    assert at == 100.0

def test_live_tokens_after_compact_win():
    used, at, source = server.reconcile_context_used(179006, 100.0, 110.0, 24181, 100.0, 179244, 22323)
    assert used == 24181
    assert source == "stream"
    assert at == 110.0

def test_later_signals_win_when_the_window_fills_again():
    used, at, source = server.reconcile_context_used(180000, 500.0, 110.0, 24181, 100.0, 179244, 22323)
    assert used == 180000
    assert source == "signals"

def test_tail_reader_keeps_the_newest_sample():
    d = Path(tempfile.mkdtemp())
    p = d / "updates.jsonl"
    rows = [
        {"timestamp": 100, "params": {"_meta": {"totalTokens": 179006, "modelId": "grok-4.6"}, "update": {"sessionUpdate": "agent_message_chunk"}}},
        {"timestamp": 100, "params": {"update": {"sessionUpdate": "auto_compact_completed", "tokens_before": 179244, "tokens_after": 22323}}},
        {"timestamp": 110, "params": {"_meta": {"totalTokens": 24181, "modelId": "grok-4.7"}, "update": {"sessionUpdate": "agent_thought_chunk"}}},
    ]
    p.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    token_ts, token_used, compact_ts, before, after, model = server.latest_context_markers(p)
    assert token_ts == 110
    assert token_used == 24181
    assert compact_ts == 100
    assert before == 179244
    assert after == 22323
    assert model == "grok-4.7"

def test_snapshot_reports_current_model_and_shrunk_context():
    d = Path(tempfile.mkdtemp())
    (d / "signals.json").write_text(json.dumps({
        "contextTokensUsed": 179006,
        "contextWindowTokens": 256000,
        "contextWindowUsage": 69,
        "primaryModelId": "grok-4.6",
        "modelsUsed": ["grok-4.6", "grok-4.7"],
        "turnCount": 24,
    }), encoding="utf-8")
    (d / "summary.json").write_text(json.dumps({
        "current_model_id": "grok-4.7",
        "reasoning_effort": "high",
        "context_window": 256000,
    }), encoding="utf-8")
    (d / "updates.jsonl").write_text(json.dumps({
        "timestamp": 100,
        "params": {"update": {"sessionUpdate": "auto_compact_completed", "tokens_before": 179244, "tokens_after": 22323}},
    }) + "\n", encoding="utf-8")
    os.utime(d / "signals.json", (100, 100))
    snap = server.session_context_snapshot(d)
    assert snap["contextTokensUsed"] == 22323
    assert snap["contextSource"] == "compact"
    assert snap["currentModelId"] == "grok-4.7"
    assert snap["primaryModelId"] == "grok-4.6"
    assert snap["contextWindowUsage"] == round(100.0 * 22323 / 256000, 1)
