# Disclosure
- Built fresh Dec 18–20, 2026 for Arbiter Hacks V1 (General Track), solo entry by Aaron Qin.
- AI assistance: Muse (Meta) wrote the DSP core, simulator, tests, demo page, and
  drafts under Aaron's direction Dec 18, 2026. Claude Code (Anthropic) wrote the Dec 20
  additions (scene/3D/bat-vision, CFAR, Kalman tracker, proof mode, coherent integration,
  super-resolution, coded waveforms, material/RT60, micro-motion, SLAM-lite, bistatic,
  Lab UI and their tests) under Aaron's direction. Aaron reviews, demos, and must be able
  to explain the FFT matched filter, chirp design, and d=c·τ/2 ranging before submitting.
- No prior project code reused. No third-party code or datasets; zero dependencies.
  Physics constants: speed of sound in dry air ≈ 331.3 + 0.606·T(°C) m/s; Sabine 0.161 s/m.
- All accuracy numbers are synthetic-simulation results with known ground truth.
  No live-device accuracy is claimed until Aaron measures it against a tape measure.
- Not a medical, navigation, accessibility, or safety device.
