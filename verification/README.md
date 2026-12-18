# Verification of the .spk reader

Checks that our readers return exactly what Axion's own software reads from a `.spk` file.

| Check | Reference | Script |
|---|---|---|
| Python reader vs Axion **Data Export Tool** | `.nex` exported by Axion from the same `.spk` | `compare_with_nex.py recording.spk recording.nex` |
| Browser parser vs Python reader | — | `node dump_browser_parser.js .. recording.spk /tmp/out` (runs `js/spk_reader.js`; `..` is the app folder) then `compare_browser_parser.py recording.spk /tmp/out` |
| Python reader vs Axion's **MATLAB loader** (AxionFileLoader) | `.mat` written by Axion's loader | in MATLAB: `export_with_axion_loader('<AxionFileLoader folder>', 'recording.spk', 'axion_ref.mat')`, then `compare_with_axion_loader.py recording.spk axion_ref.mat` |

`nexread.py` is a minimal reader of the documented NeuroExplorer (.nex) format, used by `compare_with_nex.py`.

## Results (2026-11-11)

**Against Axion's Data Export Tool (.nex)**:

| Recording | Spikes | Electrodes | Result |
|---|---|---|---|
| `2-3-22_SampleElec_15min` (SAMS sample, 96-well) | 181,548 | 47 | all spikes match |
| `hNEU_CYC_SAG_DIV98_PTX_APV_DNQX_031126` (CytoView MEA 6) | 151,980 | 55 | all spikes match |

For each recording:
- the electrodes with spikes and the spike count of every electrode are the same;
- the timestamps are identical, sample for sample. NEX stores the first sample of each waveform (`startingSample`).
- every waveform sample is the same within the export's own rounding. The `.nex` stores millivolts, rescaled per electrode, and its largest difference from our values is 0.0018 µV, 30 times smaller than the 0.055 µV resolution of the `.spk` file.

The export's scaling equals the file's `VoltageScale`, sign included, which confirms that voltage = sample × `VoltageScale`.

**Browser parser vs Python reader**, on 7 recordings: the SAMS sample and the six CytoView files. This was run on the parser of the former `spk_viewer.html`, from which `js/spk_reader.js` is taken.
- These fields are bit-identical for every spike: time, trigger offset, electrode, every waveform sample and the threshold multiplier.
- The detector noise SD differs only because the page keeps it in single precision (relative error ≈ 1e-7).
- The header values are also equal: n, sampling frequency, VoltageScale, duration, plate type and channel count.

**Against Axion's MATLAB loader**: not run yet, because MATLAB isn't installed on this Mac. The comparison script was tested on a reference built in the same layout: it passes correct data and catches a single changed sample. The MATLAB export script itself is untested.

On 2026-11-23 the check was re-run on `js/spk_reader.js` itself with the test file `DIV98_PTX` (154,934 spikes): identical in every field. The noise SD and threshold multiplier are now equal too, because this reader keeps them in double precision.

## Firing statistics (mea_pipeline.html vs firing_stats.py)

`node dump_page_stats.js .. recording.spk /tmp/page.json [t0 t1]`, then `python3 compare_firing_stats.py recording.spk /tmp/page.json [t0 t1]`. The Node script runs the page's own parser and statistics code (`js/spk_reader.js`, `js/analysis.js`); `..` is the app folder.

The two implementations were checked on 2026-11-11 against each other:

| Recording / period | Electrodes compared | Result |
|---|---|---|
| test file `DIV98_PTX`, whole recording | 52 | identical |
| test file `DIV98_PTX`, 120.5–250.25 s | 52 | identical |
| SAMS 96-well sample, whole recording | 47 | identical |

- Spike counts, rates, active flags, interval counts, medians and short-ISI percentages are exact.
- The Fano factor, mean ISI, CV, CV2 and LV agree to ≤ 2·10⁻¹⁴ relative, which is floating-point summation order.

**Autocorrelogram and ISI histogram:** checked against brute-force counts in Python (all spike pairs within ±100 ms; whole-sample intervals), with zero difference. Intervals that fall exactly on a bin edge (e.g. 10 ms = 125 samples) are put in the bin that starts at that value, as the definition says. numpy's `histogram` on intervals computed in seconds can put them one bin lower, because of rounding.

**Electrode bursts** (added 2026-12-18): `dump_page_stats.js` passes the page defaults `burstIsi` 0.1 s and `burstMinSpikes` 5, so `electrodeStats` adds `electrodeBursts`. `firing_stats.py` computes the same keys with `electrode_bursts` (numpy run boundaries instead of the page's loop): number of bursts (maximal runs of ≥ 5 spikes with every ISI ≤ 100 ms, the single-electrode bursts of the burst-grouping network-burst method), bursts per minute, mean duration, mean start-to-start interval, mean spikes per burst and % of spikes outside bursts. The comparison checks them with the same 1e-9 relative tolerance.

Checked on 2026-12-18 (all quantities above, bursts included):

| Recording / period | Electrodes compared | Result |
|---|---|---|
| test file `DIV98_PTX`, whole recording | 52 | identical |
| test file `DIV98_PTX`, 120.5–250.25 s | 47 | identical |
| `hNEU_CYC_SAG_DIV98_031126` (no PTX), whole recording | 115 | identical |

Burst counts, rates, spikes per burst and random-spike % are exact; burst duration and interval agree to ≤ 3.2·10⁻¹⁶ relative; the other quantities as before (≤ 2.1·10⁻¹⁴).

Spike time convention: our spike time is `(startingSample + triggerSample) / SamplingFrequency`. This is the same formula as `SpikeDataSet.LoadAllSpikes` in Axion's loader. A waveform's `Start` in that loader is `startingSample / SamplingFrequency`, as in the `.nex` export.

## Network bursts (mea_pipeline.html vs network_bursts.py)

`node dump_page_nb.js .. recording.spk /tmp/nb.json [t0 t1]`, then `python3 compare_network_bursts.py recording.spk /tmp/nb.json [t0 t1]`. The Node script runs the page's own parser and the STATS and NB blocks of `js/analysis.js`, with the panel's default parameters; `..` is the app folder.

Checked on 2026-11-11:

| Recording / period | Wells | Network bursts compared (ISI_N / grouping / recruitment) | Result |
|---|---|---|---|
| test file `DIV98_PTX`, whole recording | 2 | 684 / 66 / 376 | identical |
| test file `DIV98_PTX`, 120.5–250.25 s | 2 | 125 / 16 / 57 | identical |
| SAMS 96-well sample, whole recording | 6 | 981 / 536 / 1052 | identical |

- Every network burst has the same start, end, spike count and electrode count (exact equality).
- The ISI_N histograms are identical, and the proposed valley threshold is the same.
- Summaries and agreement percentages agree to ≤ 5·10⁻¹⁶ relative.

**Average network-burst profile** (added 2026-12-18): `dump_page_nb.js` also runs `nbProfile` for each method of each well, as the page does (bin 10 ms, moving average over 5 bins, half window `nbProfileHalf` = 3 × the median network-burst duration, between 0.5 and 10 s). `network_bursts.py` adds `profile` per method to the well result (`sth`, `smooth`, `fit_exp`, `profile_half`, `profile`; defaults `profile_bin` 0.01 s, `profile_smooth` 5). Compared: number of aligned bursts, half window, level between bursts, peak rate, 10–90 % rise and 90–10 % decay times, the whole averaged rate and normalised profile (every bin), the crossing points, and the fitted exponentials (τ, A, r², t0) of rise and decay. Exact quantities use the 1e-9 relative tolerance; the fitted τ, A and r² use **1e-6 relative**, because the golden-section search can end a few ulps apart (`exp`, summation order).

Checked on 2026-12-18:

| Recording / period | Wells | Network bursts compared (ISI_N / grouping / recruitment) | Profiles / fitted exponentials | Result |
|---|---|---|---|---|
| test file `DIV98_PTX`, whole recording | 2 | 684 / 66 / 376 | 6 / 2 | identical |
| test file `DIV98_PTX`, 120.5–250.25 s | 2 | 125 / 16 / 57 | 6 / 2 | identical |
| `hNEU_CYC_SAG_DIV98_031126`, whole recording | 4 | 247 / 1 / 587 | 12 / 8 | identical |

- Bursts are exact; summaries, agreement and profiles (rates, normalised bins, base, peak, rise/decay times) agree to ≤ 3.6·10⁻¹⁶ relative.
- Fitted τ / A / r²: largest relative difference 9.2·10⁻¹¹ (PTX whole), 8.5·10⁻⁹ (PTX 120.5–250.25 s), 8.7·10⁻⁹ (no PTX).
- "Profiles" counts well × method (wells without network bursts included: both sides give no profile); "fitted" counts the fitted exponentials (rise and decay counted separately). In `DIV98_PTX` the ISI_N and recruitment bursts are short pieces (median 37 and 48 ms over the whole recording, 38 and 89 ms in 120.5–250.25 s) of seconds-long bursts, so the ±0.5 s window never falls below 10 % of the peak and both sides report no rise/decay.

## Correlation between electrodes (mea_pipeline.html vs correlation.py)

`node dump_page_corr.js .. recording.spk /tmp/corr.json [exclude]`, then `python3 compare_correlation.py recording.spk /tmp/corr.json [exclude]`. `exclude` is `all` (default) or `isin` / `group` / `recruit` to leave out the network bursts of that method. The Node script runs the page's own parser and the STATS, NB and CR blocks of `js/analysis.js` with the panel's default parameters (STTC ±10 ms, 19 surrogates jittered by ±50 ms, seed 1). `python/correlation.py` is written independently with numpy (`searchsorted` instead of the page's pointer walks) and draws the same random numbers (mulberry32), so the surrogates are identical too.

Checked on 2026-12-03:

| Recording / spikes | Pairs | Correlated pairs | Result |
|---|---|---|---|
| test file `DIV98_PTX`, all spikes | 903 (well B2; A2 has one active electrode) | 472 | identical |
| test file `DIV98_PTX`, outside recruitment network bursts | 903 | 82 | identical |

- Every pair has the same STTC, largest surrogate STTC and distance (largest absolute difference 1.8·10⁻¹⁵) and the same correlated / not correlated decision.
- The per-well summaries (median, mean, % correlated, neighbours, distant) agree to the same precision.
**Cross-correlation peak** (added 2026-12-18): `dump_page_corr.js` passes `ccW` 0.15 s and `ccB` 0.005 s (page defaults) and dumps `cpeak` and `cpeakLag` of every pair and `cpeakMean` / `cpeakMedian` of each well; `correlation.py` computes them with `cc_peak` (all lags at once with `searchsorted`, then `bincount`). The number of surrogates can be lowered for a quick check with `NSUR=5 node dump_page_corr.js …`; `compare_correlation.py` reads it from the dump.

Checked on 2026-12-18 with the default 19 surrogates:

| Recording / spikes | Pairs | Correlated pairs | Result |
|---|---|---|---|
| test file `DIV98_PTX`, all spikes | 903 | 472 | identical |
| test file `DIV98_PTX`, outside recruitment network bursts | 903 | 82 | identical |
| `hNEU_CYC_SAG_DIV98_031126`, all spikes | 1121 (B1 190, B2 741, B3 190) | 54 | identical |
| `hNEU_CYC_SAG_DIV98_031126`, outside recruitment network bursts | 1121 | 31 | identical |

STTC, surrogate maxima, distances, C_peak, C_peak lag and the summaries agree within 1.8·10⁻¹⁵ absolute; the correlated / not correlated decisions are the same.

- Separately, the STTC formula was checked against a brute-force version (coincidences by comparing every pair of spikes, tiling by sampling the period on a 200,000-point grid) on 15 random pairs of trains with and without left-out intervals: the differences, 3·10⁻⁵ at most, are the grid's resolution.

