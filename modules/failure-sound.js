import { getContext, getSettings } from './core.js';

let listeners;
let audio;

function unlockAudio(event) {
    if (!event.isTrusted || audio?.state === 'running') return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    audio ??= new Audio();
    if (audio.state !== 'running') audio.resume().catch(() => {});
}

function playTone() {
    if (audio?.state !== 'running') return;
    const now = audio.currentTime;
    for (const [offset, hz, peak] of [[0, 659.25, 0.22], [0.14, 493.88, 0.20]]) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        const start = now + offset;
        tone.type = 'triangle';
        tone.frequency.value = hz;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(peak, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(peak * 0.1, start + 0.20);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
        tone.connect(gain).connect(audio.destination);
        tone.onended = () => { tone.disconnect(); gain.disconnect(); };
        tone.start(start);
        tone.stop(start + 0.345);
    }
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
    window.addEventListener('st:chat-reply-failed', playTone, options);
    window.addEventListener('adu:draft-upgrade-failed', playTone, options);
    window.addEventListener('iig:image-generation-failed', playTone, options);
}

export function cleanupFailureSound() {
    listeners?.abort();
    listeners = undefined;
    audio?.close().catch(() => {});
    audio = undefined;
}
