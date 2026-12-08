import { getContext, getSettings } from './core.js';

let listeners;
let audio;
let unlocked = false;
let playing = 0;

// Unlock once on a user gesture, then keep audio asleep until a chime plays.
function unlockAudio(event) {
    if (!event.isTrusted || unlocked) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    const ctx = audio ??= new Audio();
    ctx.resume().then(() => {
        if (audio !== ctx || unlocked) return;
        unlocked = true;
        if (!playing) return ctx.suspend();
    }).catch(() => {});
}

function playTone() {
    const ctx = audio;
    if (!unlocked || !ctx) return;
    playing++;
    ctx.resume().then(() => {
        if (audio !== ctx) return;
        const now = ctx.currentTime;
        for (const [offset, hz, peak, last] of [[0, 659.25, 0.22, false], [0.14, 493.88, 0.20, true]]) {
            const tone = ctx.createOscillator();
            const gain = ctx.createGain();
            const start = now + offset;
            tone.type = 'triangle';
            tone.frequency.value = hz;
            gain.gain.setValueAtTime(0, start);
            gain.gain.linearRampToValueAtTime(peak, start + 0.012);
            gain.gain.exponentialRampToValueAtTime(peak * 0.1, start + 0.20);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
            tone.connect(gain).connect(ctx.destination);
            tone.onended = () => {
                tone.disconnect();
                gain.disconnect();
                if (last && --playing === 0 && audio === ctx) ctx.suspend().catch(() => {});
            };
            tone.start(start);
            tone.stop(start + 0.345);
        }
    }).catch(() => { playing--; });
}

export function syncFailureSound() {
    if (!getContext()?.extensionSettings || !getSettings().failureSound) {
        cleanupFailureSound();
        return;
    }
    if (listeners) return;
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    for (const event of ['pointerup', 'keydown', 'click']) {
        document.addEventListener(event, unlockAudio, { ...options, capture: true, passive: true });
    }
    window.addEventListener('adu:draft-upgrade-failed', playTone, options);
    window.addEventListener('iig:image-generation-failed', playTone, options);
}

export function cleanupFailureSound() {
    listeners?.abort();
    listeners = undefined;
    audio?.close().catch(() => {});
    audio = undefined;
    unlocked = false;
    playing = 0;
}
