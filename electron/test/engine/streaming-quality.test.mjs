import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { installDom } from '../helpers/dom-stub.mjs';

const env = installDom();
const primitives = await import('../../src/engine/settings-ui-primitives.js');
const source = readFileSync(new URL('../../src/engine-playback.js', import.meta.url), 'utf8');
function body(name) {
    const start = source.indexOf(`    function ${name}(`);
    return source.slice(start, source.indexOf('\n    }', start) + 6);
}
function setup(prefs, ready = true) {
    const toggles = [], resets = [], writes = [], flags = [];
    env.window.adamBridge = { setTweak: (key, value) => writes.push([key, value]) };
    const context = vm.createContext({
        ...primitives, document: env.document, window: env.window,
        _svgReset: '', _streamingQuality: prefs['streaming-quality'] ?? 'lossless',
        _syncQualityFlags: () => flags.push(context._streamingQuality),
        _adamIOSToggle: (on, callback) => {
            const toggle = primitives._adamIOSToggle(on, callback);
            toggles.push(toggle);
            return toggle;
        },
        _adamMiniBtn: callback => {
            const button = primitives._adamMiniBtn(callback, '');
            resets.push(button);
            return button;
        },
    });
    vm.runInContext(body('_adamMakeQualityDropdown') + '\n' + body('_buildAudioSection'), context);
    const section = context._buildAudioSection(prefs, ready, ready);
    function choose(value) {
        const item = section.wrap.querySelectorAll('.adam-qdrop-item').find(item => item.dataset.value === value);
        assert(item);
        item.dispatch('mousedown');
    }
    return { context, section, toggle: toggles[0], reset: resets[0], choose, prefs, writes, flags };
}

test('enabling Lossless Audio replaces an AAC preference with a saved lossless selection', () => {
    const s = setup({ 'streaming-quality': 'high-quality' });
    assert.equal(s.toggle._cb.checked, false, 'AAC must not be presented as enabled lossless');
    s.toggle.click();
    assert.equal(s.context._streamingQuality, 'lossless');
    assert.equal(s.prefs['streaming-quality'], 'lossless');
    assert(s.writes.some(([key, value]) => key === 'streaming-quality' && value === 'lossless'));
    assert.equal(s.flags.at(-1), 'lossless');
});

test('off and on restore the latest dropdown choice instead of the settings-open snapshot', () => {
    const s = setup({ 'streaming-quality': 'lossless' });
    s.choose('hi-res-lossless');
    s.toggle.click();
    assert.equal(s.context._streamingQuality, 'high-quality');
    s.toggle.click();
    assert.equal(s.context._streamingQuality, 'hi-res-lossless');
    assert.equal(s.prefs['streaming-quality'], 'hi-res-lossless');
});

test('choosing AAC switches Lossless Audio off, and enabling it again selects ALAC', () => {
    const s = setup({ 'streaming-quality': 'hi-res-lossless' });
    s.choose('high-quality');
    assert.equal(s.toggle._cb.checked, false);
    assert(s.writes.some(([key, value]) => key === 'lossless-enabled' && value === false));
    s.toggle.click();
    assert.equal(s.context._streamingQuality, 'lossless');
});

test('reset becomes the remembered lossless choice for subsequent toggles', () => {
    const s = setup({ 'streaming-quality': 'hi-res-lossless' });
    s.reset.onclick();
    s.toggle.click();
    s.toggle.click();
    assert.equal(s.context._streamingQuality, 'lossless');
});

test('an unavailable DRM session leaves the saved hi-res preference intact', () => {
    const s = setup({ 'streaming-quality': 'hi-res-lossless' }, false);
    assert.equal(s.toggle._cb.checked, false);
    assert.equal(s.toggle.style.pointerEvents, 'none');
    assert.equal(s.prefs['streaming-quality'], 'hi-res-lossless');
    assert.deepEqual(s.writes, []);
});
