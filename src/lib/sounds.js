// Move / capture / mate cues, synthesized with the Web Audio API. No audio
// files, so there's nothing to license — and it works offline. The AudioContext
// is created lazily inside a user gesture (a move/click), which satisfies
// browser autoplay rules.

let ctx = null
let muted = false

function audio() {
  if (muted || typeof window === 'undefined') return null
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null
    ctx = new AudioCtx()
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

export function setMuted(value) {
  muted = value
}

// One short enveloped tone. `freqEnd` sweeps the pitch for a percussive feel.
function tone({ freq, freqEnd, type = 'triangle', duration = 0.08, gain = 0.18, at = 0 }) {
  const ac = audio()
  if (!ac) return
  const start = ac.currentTime + at
  const osc = ac.createOscillator()
  const amp = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, start + duration)
  amp.gain.setValueAtTime(gain, start)
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(amp).connect(ac.destination)
  osc.start(start)
  osc.stop(start + duration)
}

export function playMove() {
  tone({ freq: 260, freqEnd: 180, duration: 0.06, gain: 0.14 })
}

export function playCapture() {
  // Heavier, lower "thunk" with a little grit.
  tone({ freq: 180, freqEnd: 70, type: 'sawtooth', duration: 0.11, gain: 0.2 })
}

export function playMate() {
  // Short ascending major triad — a conclusive flourish.
  tone({ freq: 523.25, duration: 0.12, gain: 0.16, at: 0 })
  tone({ freq: 659.25, duration: 0.12, gain: 0.16, at: 0.1 })
  tone({ freq: 783.99, duration: 0.2, gain: 0.18, at: 0.2 })
}

// Pick a cue from a move's SAN: "#" = mate, "x" = capture, else a plain move.
export function soundForMove(san) {
  if (!san) return
  if (san.includes('#')) playMate()
  else if (san.includes('x')) playCapture()
  else playMove()
}
