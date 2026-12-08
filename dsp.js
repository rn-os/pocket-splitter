/* MDX-Net (UVR) signal processing: STFT/iSTFT matching torch.stft/istft
   with center=True, reflect padding and a periodic Hann window, plus the
   chunked demix loop UVR uses. MDX.create({nfft, dimF}) gives one instance per model's settings. */
(function (g) {
  'use strict';
function create(opts) {
  const N = opts.nfft, HOP = 1024, DIMF = opts.dimF, DIMT = 256;
  const CHUNK = HOP * (DIMT - 1), TRIM = N / 2, GEN = CHUNK - 2 * TRIM;
  const R = N % 3 === 0 ? 3 : 5, M = N / R, LOG = Math.round(Math.log2(M));
  if ((1 << LOG) !== M) throw new Error('unsupported n_fft ' + N);

  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);

  const rev = new Uint32Array(M);
  for (let i = 0; i < M; i++) {
    let r = 0;
    for (let b = 0; b < LOG; b++) if (i & (1 << b)) r |= 1 << (LOG - 1 - b);
    rev[i] = r;
  }
  const cM = new Float64Array(M / 2), sM = new Float64Array(M / 2);
  for (let k = 0; k < M / 2; k++) { cM[k] = Math.cos(2 * Math.PI * k / M); sM[k] = Math.sin(2 * Math.PI * k / M); }
  const cN = new Float64Array(N), sN = new Float64Array(N);
  for (let k = 0; k < N; k++) { cN[k] = Math.cos(2 * Math.PI * k / N); sN[k] = Math.sin(2 * Math.PI * k / N); }

  // in-place radix-2 forward FFT (exp(-i...)) of length 2048
  function fft2048(re, im) {
    for (let i = 0; i < M; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= M; size <<= 1) {
      const half = size >> 1, step = M / size;
      for (let s = 0; s < M; s += size) {
        for (let k = 0; k < half; k++) {
          const wr = cM[k * step], wi = -sM[k * step];
          const a = s + k, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  // forward complex FFT of length N = R x M (R = 3 or 5, M a power of two)
  const sr = [], si = [];
  for (let r = 0; r < R; r++) { sr.push(new Float64Array(M)); si.push(new Float64Array(M)); }
  function fft6144(xr, xi, outR, outI, nOut) {
    for (let r = 0; r < R; r++) {
      const a = sr[r], b = si[r];
      for (let n = 0; n < M; n++) { a[n] = xr[R * n + r]; b[n] = xi ? xi[R * n + r] : 0; }
      fft2048(a, b);
    }
    for (let k = 0; k < nOut; k++) {
      const km = k & (M - 1);
      let re = sr[0][km], im = si[0][km];
      for (let r = 1; r < R; r++) {
        const idx = (r * k) % N, wr = cN[idx], wi = -sN[idx];
        const ar = sr[r][km], ai = si[r][km];
        re += ar * wr - ai * wi; im += ar * wi + ai * wr;
      }
      outR[k] = re; outI[k] = im;
    }
  }

  const fr = new Float64Array(N), fi = new Float64Array(N), oR = new Float64Array(N), oI = new Float64Array(N);

  // x: Float32Array channel chunk of length CHUNK. Writes into spec (Float32Array 4*DIMF*DIMT) at channel c.
  function stftChannel(x, spec, c) {
    const L = CHUNK, P = TRIM;
    const at = (j) => { // padded index -> sample (reflect)
      const i = j - P;
      if (i < 0) return x[-i];
      if (i >= L) return x[2 * L - 2 - i];
      return x[i];
    };
    const baseR = (c * 2) * DIMF * DIMT, baseI = (c * 2 + 1) * DIMF * DIMT;
    for (let t = 0; t < DIMT; t++) {
      const off = t * HOP;
      for (let n = 0; n < N; n++) fr[n] = at(off + n) * win[n];
      fft6144(fr, null, oR, oI, DIMF);
      for (let f = 3; f < DIMF; f++) { // UVR zeroes the lowest 3 bins
        spec[baseR + f * DIMT + t] = oR[f];
        spec[baseI + f * DIMT + t] = oI[f];
      }
      for (let f = 0; f < 3; f++) { spec[baseR + f * DIMT + t] = 0; spec[baseI + f * DIMT + t] = 0; }
    }
  }

  const ola = new Float64Array(CHUNK + N), env = new Float64Array(CHUNK + N);
  // inverse STFT of channel c from spec; returns Float32Array of length CHUNK
  function istftChannel(spec, c, out) {
    ola.fill(0); env.fill(0);
    const baseR = (c * 2) * DIMF * DIMT, baseI = (c * 2 + 1) * DIMF * DIMT;
    for (let t = 0; t < DIMT; t++) {
      // ifft(Y) = conj(fft(conj(Y)))/N ; real part only
      fr[0] = spec[baseR + t]; fi[0] = -spec[baseI + t];
      for (let k = 1; k < DIMF; k++) {
        const re = spec[baseR + k * DIMT + t], im = spec[baseI + k * DIMT + t];
        fr[k] = re; fi[k] = -im;
        fr[N - k] = re; fi[N - k] = im;
      }
      fr[DIMF] = 0; fi[DIMF] = 0;
      fi[0] = 0; // imaginary part of DC is dropped by a real inverse
      fft6144(fr, fi, oR, oI, N);
      const off = t * HOP;
      for (let n = 0; n < N; n++) {
        const w = win[n];
        ola[off + n] += (oR[n] / N) * w;
        env[off + n] += w * w;
      }
    }
    for (let i = 0; i < CHUNK; i++) {
      const e = env[i + TRIM];
      out[i] = e > 1e-11 ? ola[i + TRIM] / e : 0;
    }
    return out;
  }

  /* Demix a stereo track. mix: [Float32Array L, Float32Array R].
     runModel(Float32Array spec) -> Promise<Float32Array spec>
     onProgress(done, total). Returns [L, R] of the model's target stem. */
  async function demix(mix, runModel, onProgress, shouldStop) {
    const n = mix[0].length;
    const pad = GEN - (n % GEN);
    const total = n + pad;
    const plen = TRIM + total + TRIM;
    const mp = [new Float32Array(plen), new Float32Array(plen)];
    mp[0].set(mix[0], TRIM); mp[1].set(mix[1], TRIM);
    const out = [new Float32Array(total), new Float32Array(total)];
    const chunks = Math.ceil(total / GEN);
    const spec = new Float32Array(4 * DIMF * DIMT);
    const tmp = new Float32Array(CHUNK);
    let done = 0;
    for (let i = 0; i < total; i += GEN) {
      if (shouldStop && shouldStop()) throw new Error('stopped');
      for (let c = 0; c < 2; c++) stftChannel(mp[c].subarray(i, i + CHUNK), spec, c);
      const pred = await runModel(spec);
      for (let c = 0; c < 2; c++) {
        istftChannel(pred, c, tmp);
        out[c].set(tmp.subarray(TRIM, CHUNK - TRIM), i);
      }
      done++;
      if (onProgress) await onProgress(done, chunks);
    }
    return [out[0].subarray(0, n), out[1].subarray(0, n)];
  }

  return { N, HOP, DIMF, DIMT, CHUNK, TRIM, GEN, stftChannel, istftChannel, demix,
    chunksFor: (n) => Math.ceil((n + GEN - (n % GEN)) / GEN) };
}
  g.MDX = { create };
})(typeof window !== 'undefined' ? window : globalThis);
