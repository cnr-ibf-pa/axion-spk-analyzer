# Axion SPK Analyzer

Browser analysis of Axion BioSystems spike files (`.spk`, written by AxIS / AxIS Navigator on Maestro systems), with Python twins of every analysis.

The parser is a re-implementation of Axion's official MATLAB **AxionFileLoader**
(`AxisFile.m`, `CombinedBlockVectorHeaderEntry.m`, `DiscontinuousBlockVectorHeaderEntry.m`,
`SpikeDataSet.m`, `ChannelArray.m`, the tag classes…). The SAMS repository ships a copy
under `src/AxionFileLoader`. All header CRC32 checksums are verified, as in the original loader.

## `mea_pipeline.html` (new, in progress)

This is a new page for our own analysis pipeline, independent of SAMS, built one panel at a time. Its styles are in `css/style.css`, which all the pages share. Its code is in five files in `js/`, loaded in this order:
- `js/spk_reader.js`: the `.spk` reader (`parseSpk`);
- `js/analysis.js`: every function that computes a result, with an index at the top. These are the recording preparation, activity counts, waveform measures, firing statistics, network bursts, correlation between electrodes and comparison values. They take the recording and the parameters as arguments and never read the page or draw. The verification scripts run this file in Node;
- `js/info.js`: the definitions shown by the info buttons (`INFO`), shared with the tutorial;
- `js/mea_pipeline.js`: the page itself (state, drawing, controls, tabs);
- `js/figures.js` (not loaded for now): the Figures tab (the **＋ Figure** menus, the raster of all open recordings, figure images, PNG and ZIP downloads).

`tutorial.html` explains the page: how to use each panel, every info-box definition (read from `js/info.js`) and the analysis code step by step. Its code boxes show the source of the functions in `js/spk_reader.js` and `js/analysis.js` as loaded, so they always match the code that runs; the explanations around them are written by hand and need updating when a function changes. The built-in JavaScript functions in the code boxes (`Math.floor`, `new Set`, `.sort`…) open a popup with a short explanation and a link to MDN, and are all listed at the end of the page; their texts are in `js/js_glossary.js`. It is linked from the **Documentation** button of `index.html` and from the **Tutorial** button in the pipeline's header.

They are plain scripts, not ES modules, so the page still works when opened straight from disk. Its `.spk` reader is the verified one (see [verification/](verification/README.md)): the page's parser is bit-identical to the Python reader on 7 recordings.

Tabs:
- **Open .spk…** accepts several files at once (drag and drop too). Each recording opens in its own tab, labelled with the file name, analysed with the default parameters. Opening a file that is already open (the same file again, or a copy with identical contents) does not read it again: its tab is shown and a short note says so; each tab keeps its own parameters, view and selection. The header stays the same for all tabs. The tab bar is split in two: two thirds of the width for the recordings, on the left (blue, scrolling sideways when there are many, with a menu beside the caption that lists every open recording and goes to the one chosen) and one third for the Multi-recording analysis, on the right (magenta); on phones the two parts are stacked.
- **Multi-recording analysis** sets selected recordings side by side (up to 8). **Add .spk files…** there analyses files that aren't open yet with the default parameters, each in a new tab; a file already open is not read again. Each recording uses the parameters of its own tab, and any that differ from the defaults are listed. When a selected recording was analysed with parameters other than the defaults, a warning says so (and whether the recordings differ from each other), and offers to re-analyse all open recordings with the default Firing statistics, Network bursts and Correlation parameters, after a confirmation. It compares network bursts per method, for one well or all wells: count, rate (60 · count / period, per min) and median duration (end − start; all wells' bursts pooled). These appear in a spider plot (one axis per ticked measure and ticked method, up to 9, and one outline per recording; checkboxes show or hide each method; each axis scaled to its own maximum or shared within a measure) and in a table. A second spider plot and table compare the firing of each recording: network firing rate (all spikes of the recorded electrodes / period, spikes/s), mean electrode firing rate (mean ± SD over the active electrodes, Hz) and the number of active electrodes (`firingCompare` in `js/analysis.js`). A third compares the correlation between electrodes: median STTC, % of correlated pairs and median STTC of neighbouring electrodes, with the pairs of all wells pooled or one well (`corrCompare`). **Change from a baseline recording, well by well** divides each measure of each well (firing, single-electrode bursts, network bursts and their shape for a chosen method, STTC, correlated pairs, C_peak) by the same well in a chosen baseline recording: one dot per well on a log scale, a table of values and ratios, and CSV export. It warns when the analysis periods differ in length. All four comparison plots can be zoomed (pinch or Ctrl/⌘ + scroll, or the ＋ / － buttons), moved by dragging and reset with a double-click.
- **Figures** (switched off for now: set `FIGURES_ON = true` in `js/mea_pipeline.js` and restore the `js/figures.js` script tag in `mea_pipeline.html`) collects charts added with the **＋ Figure** menu in the title bar of each panel (and of the Multi-recording analysis). Each chart is drawn again on a white background at 3× screen resolution, with its title, the recording and date, its legend and the results shown in the panel when it was added. The tab also makes a **raster of all open recordings**: the same time window of each one, with start and end chosen by the user (0 to 1:00 by default), stacked on a shared time axis, for all wells or one well. Titles and notes can be edited, and figures reordered or removed. **Download PNG** saves one; **Download all (ZIP)** saves every image plus `figures.txt` with titles, results and notes. Figures stay in the page only: closing or reloading it loses them (the browser asks first).

Current panels in each recording's tab:
- summary tiles, with a **Sections** menu beside Collapse all / Expand all that scrolls to any panel (or to the replay, plate map or raster), opening it first if it is folded;
- one panel holding the activity replay (top strip), the plate map and the spike raster; folding the panel pauses the replay and turns off its keys. The replay drives the plate map:
  - controls: play/pause (Space), stop, speeds from 0.1× to 60×, and ← → to step one activity window (Shift: ten);
  - the timeline shows spikes/s over the whole recording; click or drag it to move the playhead;
  - at the playhead, each electrode shows the number of spikes it fired in the preceding activity window (10 ms – 1 s, default 100 ms). This is a plain count in the causal window (t − Δ, t], with no smoothing kernel.
  - the colour scale is fixed for the whole replay, saturating at the 99th percentile of non-zero counts;
  - the raster shows the playhead, and its window follows it;
- below the replay, the plate map and the spike raster side by side (the plate takes only the width it needs, the raster the rest; stacked on windows narrower than 1000 px):
- a plate map coloured by firing rate (linear or log scale), spike count or median peak-to-peak amplitude, showing AxIS well treatments, with hover details and electrode selection by click or arrow keys;
- a spike raster with a population-rate strip:
  - zoom by dragging, ◀ ▶ to move, "Zoom out", "Whole recording", or typed start and end times (seconds or m:ss);
  - filter by well, and show electrodes with spikes or all recorded electrodes;
  - hover for per-electrode and per-bin details; click a row to select its electrode, linked with the plate map;
- waveforms per electrode, for the spikes in the raster window:
  - samples are drawn exactly as recorded, as straight lines between samples with no interpolation or smoothing;
  - alignment on the stored threshold crossing, or on the negative peak, positive peak or largest absolute sample. Alignment only shifts by whole samples.
  - the selected electrode is shown as individual spikes or as a density of all spikes, normalised per time column;
  - mean ± SD, with dots on the recorded samples, and the detector's ± threshold;
  - measures of the mean waveform: trough, peak, peak-to-peak, trough-to-next-peak time, noise SD and signal-to-noise;
  - a grid of every electrode of the well, laid out as on the plate, with a shared or per-electrode amplitude scale; click to select;
- an analysis period shared by every panel of a recording: the whole recording, the first or last *m* minutes, a typed from – to, or the raster window. **Apply to all open recordings** copies the rule to every tab, so recordings are compared on periods of the same length;
- firing statistics, over the analysis period:
  - per electrode: mean rate, active (≥ 5 spikes/min), Fano factor (1 s bins), mean and median ISI, CV, CV2, LV, and the % of ISIs below a limit;
  - single-electrode bursts ([Chiappalone 2006](https://doi.org/10.1016/j.brainres.2006.03.049)), with the burst-grouping settings (ISI ≤ 100 ms, ≥ 5 spikes): bursts per minute, mean burst duration, mean interval between bursts and % of random spikes (outside bursts);
  - charts of the selected electrode: rate over time, log-ISI histogram and autocorrelogram;
  - per-well summaries (median, or mean ± SD over active electrodes), grouped by treatment;
  - CSV export, and plate-map colours by statistic;
  - an **i** button next to every statistic opens its definition, with equations and references;
  - a "detector limit" note: the shortest interval in the file, below which the ISI histogram and autocorrelogram are empty because of the detector's dead time, not the neurons;
  - `python/firing_stats.py` computes the same statistics in Python, and `verification/compare_firing_stats.py` checks they match;
- network bursts per well, on the pooled train of the well's active electrodes, over the period of Firing statistics, with three methods side by side:
  1. ISI<sub>N</sub> ([Bakkum et al. 2014](https://doi.org/10.3389/fncom.2013.00193)): N spikes within θ<sub>N</sub>. The defaults are N = 10 and θ<sub>N</sub> = 25 ms, with ≥ 10 spikes on ≥ 3 electrodes (MEA-NAP's rule). **Valley** sets θ<sub>N</sub> from the ISI<sub>N</sub> histogram;
  2. burst grouping (after [Chiappalone 2006](https://doi.org/10.1016/j.brainres.2006.03.049) / [Pasquale 2010](https://doi.org/10.1007/s10827-009-0175-1)): single-electrode bursts (ISI ≤ 100 ms, ≥ 5 spikes) whose onsets are ≤ 100 ms apart, on ≥ 20 % of active electrodes;
  3. recruitment: runs of 50 ms bins in which ≥ 25 % of active electrodes fire. This is an active-electrode-count detector of the kind reviewed by [Välkki et al. 2017](https://doi.org/10.3389/fncom.2017.00040) (Front Comput Neurosci 11:40); the exact rule and the 50 ms / 25 % defaults are this pipeline's own, with no published reference;
  - every parameter is editable, and every method requires ≥ 3 electrodes;
  - a timeline shows electrodes firing per bin, the raster of the well and one lane per method. Navigate with an overview strip (drag), typed times, or by clicking a network burst to zoom on it;
  - ISI<sub>N</sub> histogram, agreement matrix between the methods, a per-well/per-method statistics table, and CSV export (all network bursts, summary);
  - the average network-burst shape (after [Zanini et al. 2026](https://doi.org/10.1038/s41598-026-78889-1)): the network bursts of one method aligned on their peak (10 ms bins, 5-bin smoothing), averaged and scaled from the level between bursts (0) to the peak (1), with rise 10 → 90 % and decay 90 → 10 % times and exponential time constants (one exponential, no offset, with r²);
  - `python/network_bursts.py` is the Python twin, and `verification/compare_network_bursts.py` checks they match;
- correlation between electrodes, for every pair of active electrodes within a well, over the period of Firing statistics:
  - measure: the spike time tiling coefficient (STTC, [Cutts & Eglen 2014](https://doi.org/10.1523/JNEUROSCI.2767-14.2014)), with a window of ±10 ms. Unlike cross-correlogram peaks (the correlation index), it does not grow with the firing rate, so recordings with different rates can be compared;
  - all spikes, or only the spikes (and time) outside the network bursts of one method, to separate fine synchrony from the bursts themselves;
  - significance: 19 surrogates with every spike jittered by up to ±50 ms (fixed seed); a pair is correlated when its STTC beats all of them (p ≤ 0.05);
  - the cross-correlation peak C_peak of every pair (±150 ms, 5 ms bins, normalised by √(N<sub>a</sub>N<sub>b</sub>), as in [Chiappalone 2006](https://doi.org/10.1016/j.brainres.2006.03.049) and Zanini et al. 2026), with its lag, mean and median per well; it grows with the firing rate, so read it with the STTC;
  - a matrix of the pairs (STTC or C_peak above the diagonal, correlated pairs below), STTC against inter-electrode distance (in electrode spacings, with the median per distance), a per-well table (median and mean STTC, % correlated pairs, median STTC of neighbours and of pairs ≥ 4 spacings apart) and CSV export of every pair;
  - computed in the background, a slice at a time, only while the panel is open or the recording is compared;
  - the design of following pairwise correlation over development in culture follows [Chiappalone 2006](https://doi.org/10.1016/j.brainres.2006.03.049);
  - `python/correlation.py` is the Python twin, and `verification/compare_correlation.py` checks they match;
- recording details.

## HTML only: no installation

`mea_pipeline.html` needs the shared stylesheet `css/style.css` and the `js` folder next to it. It has no external scripts, libraries, fonts or server, and it works offline.
Double-click it to open it in any modern browser (Chrome, Edge, Firefox, Safari), then drag `.spk` files onto the page or use **Open .spk…**.
Files are parsed locally in the browser and nothing is uploaded. To copy the app elsewhere or send it to colleagues, include the `css` and `js` folders with it.

The former `spk_viewer.html` (file viewer with SAMS-style spike sorting) was removed on 2026-11-23. Its PCA and spike sorting, the next analysis step of the pipeline, are documented in [docs/pca_spike_sorting.md](docs/pca_spike_sorting.md), with the code kept for reference in `docs/pca_sorting_reference.js`.

## Optional Python tools

They are in the `python/` folder. To import them from a script in another folder, add `python/` to `PYTHONPATH` (or to `sys.path`).

| File | What it does |
|---|---|
| `python/axion_spk.py` | Python/numpy reader for scripted analysis, plus a CLI (summary, CSV and NPZ export). |
| `python/axion_sort.py` | SAMS-style spike sorting (PCA, clustering, template merge) in Python/numpy, for scripts and batch runs. It is the twin of the former viewer's sorter; see [docs/pca_spike_sorting.md](docs/pca_spike_sorting.md). |
| `python/firing_stats.py` | Python twin of the pipeline's firing statistics (checked by `verification/compare_firing_stats.py`). |
| `python/network_bursts.py` | Python twin of the pipeline's network bursts (checked by `verification/compare_network_bursts.py`). |
| `python/correlation.py` | Python twin of the pipeline's correlation between electrodes, STTC (checked by `verification/compare_correlation.py`). |

```bash
python3 python/axion_spk.py path/to/file.spk --csv spikes.csv --npz spikes.npz
python3 python/axion_sort.py path/to/file.spk --units units.csv --csv spikes_with_units.csv
python3 python/axion_sort.py path/to/file.spk --electrodes A6_11 B4_12 --merge-thr 1.2   # subset, custom parameters
```

```python
from axion_spk import read_spk
f = read_spk("file.spk")
f.summary()
f.spike_times_s        # trigger time of each spike (s)
f.electrode_labels()   # e.g. 'C3_33' (well C3, electrode column 3, row 3)
f.waveforms_uv         # (n_spikes, n_samples) in µV
f.channels, f.header, f.metadata, f.tags

res = f.sort()               # or f.sort(electrodes=["A6_11"], merge_thr=1.2)
res.unit                     # unit of every spike: -1 not sorted, 0 unsorted, 1.. unit
res.electrodes["A6_11"].units[0].mean_uV   # template, plus n, rate_hz, snr, isi_cv, …
res.write_units_csv("units.csv")           # one row per unit
```

## Plates and electrode grids

The plate layout comes from each file's channel map, so any Axion plate works. Tested on:
- the 96-well SAMS sample: CytoView MEA 96, 3×3 electrodes per well;
- six recordings on CytoView MEA 6: 6 wells, 8×8 = 64 electrodes per well, 384 channels.

For dense grids the views adapt:
- the raster lists only electrodes with spikes, with a switch to show every recorded electrode;
- the raster grows taller with the number of rows, and when rows are thin it labels wells;
- the waveform grid widens each well block to fit 8×8 panels;

The plate is named as in AxIS (the "Plate Type" recording setting). `SpikeFile.plate_name` gives the same name in Python.

## Format notes (Spike_v1)

Each spike is one block of `BlockHeaderSize + 2*NumSamplesPerBlock` bytes, starting at `DataRegionStart`:
`int64 startingSample, uint8 channel, uint8 chip, int32 triggerSample, float64 noiseSD (V), float64 thresholdMultiplier, [reserved], int16 data[n]`.
Spike time = `(startingSample + triggerSample) / SamplingFrequency`, and voltage = `data * VoltageScale` (V).
The pair `(chip, channel)` is looked up in the ChannelArray to get the well and electrode position.

Only header version 1.x files are supported, which covers all modern AxIS files. Legacy v0.x files are not.
