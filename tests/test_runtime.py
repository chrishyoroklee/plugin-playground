"""
The runtime plugin against the compiled one.

A device reaches a host two ways. patchc writes it as C++ (Effect.h), which is compiled
into a plugin of its own; or patchc writes it as a program (a .ppdevice), which the
runtime plugin, compiled once, reads and runs. The page can only offer the second, so
the second has to be the first: these tests render every preset both ways and require
the same samples. "The same" is to within rounding: a compiler works out the maths on a
device's constants ahead of time, correctly rounded, where the runtime calls the maths
library when it loads, and the two can differ in the last bit of a double. With clang on
macOS they do not differ at all; with gcc a reverb tail has differed by 7e-15.

They need a C++ compiler and numpy, and are skipped without them.
"""

import importlib.util
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MAXCHECK = ROOT / "scripts" / "maxcheck"


def _load(name, path):
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load("plugin_cli", ROOT / "scripts" / "plugin.py")
fxgen, patchc = plugin.fxgen, plugin.patchc
PRESETS, INSTRUMENTS = plugin.PRESETS, plugin.INSTRUMENTS
EVERYTHING = PRESETS + INSTRUMENTS

needs_compiler = pytest.mark.skipif(plugin.compiler() is None, reason="no C++ compiler")

# A chord, a note played over a held one, more keys than a small instrument has voices,
# and a key let go late: the note path, voice stealing and the release all get used.
# Far below anything a 24-bit file can hold (6e-8), far above a last-bit difference.
ROUNDING = 1e-9


def _same(compiled, runtime):
    import numpy as np
    worst = float(np.abs(compiled.astype("f8") - runtime.astype("f8")).max())
    assert worst <= ROUNDING, "they differ by up to %g" % worst


NOTES = "48@0.1+0.9:100,60@0.1+0.9:90,64@0.3+0.5:127,67@0.3+0.5:60,72@0.5+0.2:100,76@0.6+0.2:100,79@0.7+0.2:100,84@0.8+1.0:1"


def _samples(path):
    import numpy as np
    data = Path(path).read_bytes()
    return np.frombuffer(data[44:], dtype="<f4")


@pytest.fixture(scope="session")
def both(tmp_path_factory):
    """Every preset, as its own compiled renderer and as a device file for the runtime's."""
    pytest.importorskip("numpy")
    work = tmp_path_factory.mktemp("runtime")
    signal = work / "signal.wav"
    subprocess.run([sys.executable, str(MAXCHECK / "make_signal.py"), str(signal)], check=True, capture_output=True)
    runtime = plugin.build_runtime_renderer(work / ("runtime-render" + (".exe" if sys.platform == "win32" else "")))
    made = {p["id"]: plugin.generate(p["settings"], work / p["id"]) for p in EVERYTHING}
    with ThreadPoolExecutor() as pool:
        compiled = dict(pool.map(lambda item: (item[0], plugin.build_renderer(item[1]["dir"])), made.items()))
    return {"work": work, "signal": signal, "runtime": runtime, "made": made, "compiled": compiled}


def _render_both(both, entry, tag, **how):
    """Render one preset through its compiled renderer and through the runtime: two arrays."""
    made = both["made"][entry["id"]]
    outs = [both["work"] / ("%s-%s-%s.wav" % (entry["id"], tag, side)) for side in ("compiled", "runtime")]
    for out, renderer, device in ((outs[0], both["compiled"][entry["id"]], None), (outs[1], both["runtime"], made["device"])):
        if made["kind"] == "instrument":
            plugin.play(renderer, NOTES, 2.5, out, as_float=True, device=device, **how)
        else:
            plugin.render(renderer, both["signal"], out, as_float=True, device=device, **how)
    return _samples(outs[0]), _samples(outs[1])


@needs_compiler
@pytest.mark.parametrize("entry", EVERYTHING, ids=[p["id"] for p in EVERYTHING])
def test_the_runtime_is_the_compiled_plugin(both, entry):
    import numpy as np
    compiled, runtime = _render_both(both, entry, "plain")
    assert len(compiled) == len(runtime) and len(compiled) > 0
    assert np.abs(compiled).max() > 0, "the compiled plugin made no sound, so the comparison says nothing"
    _same(compiled, runtime)


@needs_compiler
@pytest.mark.parametrize("entry", EVERYTHING, ids=[p["id"] for p in EVERYTHING])
def test_every_dial_does_the_same_thing_in_both(both, entry):
    """Each dial moved to a third of the way up, which no preset starts at."""
    import numpy as np
    program = both["made"][entry["id"]]["device"].read_text()
    values = {}
    for index, line in enumerate(l for l in program.splitlines() if l.startswith("param ")):
        lo, hi = float(line.split()[2]), float(line.split()[3])
        values[index] = lo + (hi - lo) / 3
    assert values, "a preset with no dials"
    compiled, runtime = _render_both(both, entry, "moved", values=values, block=37)
    _same(compiled, runtime)


# ── the device file ─────────────────────────────────────────────────────────────

def _program(preset_id="tube"):
    settings = next(p for p in EVERYTHING if p["id"] == preset_id)["settings"]
    result = fxgen.run(settings, want_amxd=False)
    return patchc.compile_program(result["json"], result["settings"]["name"], result["settings"])


def test_a_device_file_carries_its_name_its_dials_and_its_settings():
    import base64
    import json
    text = _program("tube")
    lines = text.splitlines()
    assert lines[0] == "ppdevice %d" % patchc.PROGRAM_FORMAT
    assert "name Warm%20Tube" in lines and "kind effect" in lines
    params = [l.split() for l in lines if l.startswith("param ")]
    assert [p[-1] for p in params] == ["Drive", "Tone", "Gain"]
    # the settings come back as the page saved them, so the device can be opened again
    packed = next(l for l in lines if l.startswith("settings ")).split()[1]
    assert json.loads(base64.b64decode(packed))["name"] == "Warm Tube"
    assert lines.index("@end") < len(lines) - 1


def test_a_device_file_says_what_the_device_looks_like():
    """The plugin's window is drawn from this: every dial, where the patch put it."""
    import base64
    import json
    lines = _program("shoegaze").splitlines()
    face = json.loads(base64.b64decode(next(l for l in lines if l.startswith("face ")).split()[1]))
    dials = [i for i in face["items"] if i["type"] == "dial"]
    params = [l.split() for l in lines if l.startswith("param ")]
    assert sorted(d["index"] for d in dials) == list(range(len(params)))
    for d in dials:
        row = params[d["index"]]
        assert (d["param"]["min"], d["param"]["max"], d["param"]["initial"]) == tuple(float(v) for v in row[2:5])
        assert d["rect"][2:] == [44.0, 48.0]
    labels = [i["text"] for i in face["items"] if i["type"] == "label"]
    assert "Shoegaze Wall" in labels and "REVERB" in labels
    assert face["height"] == 169.0 and face["width"] >= max(i["rect"][0] + i["rect"][2] for i in face["items"])
    # after the program, where a runtime from before there was a window has stopped reading
    assert lines.index("@end") < next(i for i, l in enumerate(lines) if l.startswith("face "))


@needs_compiler
def test_the_compiled_plugin_carries_the_same_face(both):
    made = both["made"]["shoegaze"]
    in_file = next(l for l in made["device"].read_text().splitlines() if l.startswith("face ")).split()[1]
    source = made["effect"].read_text()
    pieces = source[source.index("kFace ="):source.index("// id, name, short name")]
    assert "".join(part for part in pieces.split('"')[1::2]) == in_file


def test_an_instrument_says_how_many_voices_it_has():
    lines = _program(INSTRUMENTS[0]["id"]).splitlines()
    assert "kind instrument" in lines
    voices = int(next(l for l in lines if l.startswith("poly ")).split()[1])
    assert sum(1 for l in lines if l.startswith("@voice ")) == voices


def test_a_name_with_anything_in_it_is_still_one_word():
    result = fxgen.run(PRESETS[0]["settings"], want_amxd=False)
    text = patchc.compile_program(result["json"], "Caf\u00e9 / 100% \"wet\"")
    name = next(l for l in text.splitlines() if l.startswith("name "))
    assert len(name.split()) == 2 and "%C3%A9" in name and "%25" in name


@needs_compiler
@pytest.mark.parametrize("damage, says", [
    (lambda t: t.replace("ppdevice 1", "ppdevice 99"), "newer"),
    (lambda t: t.replace("runtime 1", "runtime 99"), "newer"),
    (lambda t: t.replace("f tanh", "f sorcery"), "newer"),
    (lambda t: t.replace("k 0 OnePole", "k 0 Wormhole"), "newer"),
    (lambda t: t[:t.index("@process")], "cut short"),
    (lambda t: "hello\n" + t, "not a Plugins Playground device"),
    (lambda t: t.replace("@process\n", "@process\n* 999999 4 8\n"), "cannot be read"),
])
def test_a_device_the_runtime_cannot_run_is_refused_with_a_reason(both, tmp_path, damage, says):
    """Never half a device: a file from a newer page, or a broken one, loads nothing and says why."""
    bad = tmp_path / "bad.ppdevice"
    bad.write_text(damage(_program("tube")))
    done = subprocess.run([str(both["runtime"]), "--device", str(bad), "--params"], capture_output=True, text=True)
    assert done.returncode != 0
    assert says in done.stderr, done.stderr


# ── motion: a dial moved by an LFO, by the input's volume, or by a knob ──────────
#
# The presets filed under Motion are among EVERYTHING above, so the runtime is already
# held to the compiled plugin for them. These hold the motion itself to what it should do.

def _rendered(both, settings, tag, **how):
    made = plugin.generate(settings, both["work"] / tag)
    out = both["work"] / (tag + ".wav")
    plugin.render(plugin.build_renderer(made["dir"]), both["signal"], out, as_float=True, **how)
    return _samples(out).reshape(-1, 2), made


def _level(x, start, end, rate=44100):
    import numpy as np
    return float(np.sqrt((x[int(start * rate):int(end * rate)] ** 2).mean()))


@needs_compiler
def test_an_lfo_on_the_output_gain_makes_the_level_rise_and_fall_at_its_rate(both):
    import numpy as np
    plain, _ = _rendered(both, {"name": "Plain", "chain": []}, "motion-plain")
    moved, _ = _rendered(both, {"name": "Tremble", "chain": [], "motion": {
        "lfo1": {"options": {"shape": "sine"}, "values": {"rate": 4}},
        "routes": [{"source": "lfo1", "target": "output.gain", "amount": 30}]}}, "motion-lfo")
    # the level in 10 ms steps, relative to the same signal with nothing moving
    step = 441
    frames = min(len(plain), len(moved)) // step
    ratio = []
    for k in range(frames):
        a, b = plain[k * step:(k + 1) * step, 0], moved[k * step:(k + 1) * step, 0]
        if np.abs(a).max() > 0.05:
            ratio.append((k, np.sqrt((b ** 2).mean()) / np.sqrt((a ** 2).mean())))
    values = np.array([r for _, r in ratio])
    # +-30 % of a 36 dB dial is +-10.8 dB: the level swings by about that either way
    assert values.max() > 2.5 and values.min() < 0.4
    # and it comes round four times a second: neighbouring 250 ms stretches look alike
    by_step = dict(ratio)
    pairs = [(by_step[k], by_step[k + 25]) for k in by_step if k + 25 in by_step]
    assert len(pairs) > 20 and np.median([abs(np.log(a / b)) for a, b in pairs]) < 0.15


@needs_compiler
def test_a_knob_turns_the_dial_it_is_routed_to(both):
    """A knob at 100 % with an amount of 50 moves a linear dial half its travel: the same as setting it there."""
    import numpy as np
    chain = [{"module": "delay", "on": True, "values": {"time": 200, "feedback": 30, "mix": 20}}]
    knob = {"name": "Knobbed", "chain": chain, "motion": {
        "knobs": [{"id": "k1", "name": "More"}], "knobValues": {"k1": 100},
        "routes": [{"source": "k1", "target": "delay.mix", "amount": 50}]}}
    by_knob, made = _rendered(both, knob, "motion-knob")
    chain_set = [{"module": "delay", "on": True, "values": {"time": 200, "feedback": 30, "mix": 70}}]
    by_hand, _ = _rendered(both, {"name": "Set", "chain": chain_set}, "motion-set")
    # the knob's reading reaches the dial 5 ms in; after that the two are the same device
    assert np.abs(by_knob[4410:] - by_hand[4410:]).max() < 1e-4
    # and the knob at rest leaves the dial where it is
    index = [l.split()[-1] for l in made["device"].read_text().splitlines() if l.startswith("param ")].index("More")
    at_rest, _ = _rendered(both, knob, "motion-knob", values={index: 0})
    resting, _ = _rendered(both, {"name": "Rest", "chain": chain}, "motion-rest")
    assert np.abs(at_rest[4410:] - resting[4410:]).max() < 1e-4


@needs_compiler
def test_the_follower_opens_the_filter_when_the_input_is_loud(both):
    import numpy as np
    closed = {"name": "Closed", "chain": [{"module": "filter", "on": True, "options": {"mode": "lowpass"}, "values": {"cutoff": 150, "res": 0}}]}
    follow = dict(closed, name="Follows", motion={"follow": {"values": {"sens": 20}},
                                                    "routes": [{"source": "follow", "target": "filter.cutoff", "amount": 80}]})
    shut, _ = _rendered(both, closed, "motion-closed")
    opened, _ = _rendered(both, follow, "motion-follow")
    # with the filter held at 150 Hz most of the signal is gone; following the volume lets it through
    # (the test signal is mostly low notes, so even the shut filter passes a good deal of it)
    assert _level(opened, 0, len(opened) / 44100) > 1.5 * _level(shut, 0, len(shut) / 44100)


def test_a_device_with_motion_asks_for_the_runtime_that_has_it():
    plain = _program("tube").splitlines()
    moving = _program("autowah").splitlines()
    assert "runtime 1" in plain and "runtime 2" in moving
    assert sum(l.startswith("every ") for l in moving) == sum(l.startswith("@every ") for l in moving) == 1
