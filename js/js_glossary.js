"use strict";
/* =====================================================================
 * Tutorial: what the built-in JavaScript functions used in the analysis code do.
 * Shown as popups on the code boxes of tutorial.html and listed in its glossary.
 *
 * JS_GLOSSARY[key] = [signature, explanation (html), MDN path]
 *   key "Math.floor": a static function;  "Float64Array": a constructor or value;
 *   key ".sort": a method or property, written after a dot (the same name can belong to
 *   several types; the text says which ones appear in this code).
 * MDN path is appended to https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/
 * ===================================================================== */
const JS_GLOSSARY = {
  // ---- Math ----
  "Math.abs":   ["Math.abs(x)", "Absolute value: <i>x</i> without its sign.", "Global_Objects/Math/abs"],
  "Math.ceil":  ["Math.ceil(x)", "Rounds up: the smallest integer ≥ <i>x</i> (2.1 → 3, 3 → 3).", "Global_Objects/Math/ceil"],
  "Math.floor": ["Math.floor(x)", "Rounds down: the largest integer ≤ <i>x</i> (2.9 → 2, −0.5 → −1). Used to find the bin of a time: <code>Math.floor((t − a) / bin)</code>; a time before <i>a</i> gives a negative bin, which the code then rejects.", "Global_Objects/Math/floor"],
  "Math.log10": ["Math.log10(x)", "Base-10 logarithm (100 → 2, 0.001 → −3). Gives the position on the log axes of the interval histograms.", "Global_Objects/Math/log10"],
  "Math.max":   ["Math.max(a, b, …)", "The largest of its arguments. <code>Math.max(...arr)</code> passes the elements of an array as arguments (the <code>...</code> “spread”). With no arguments it returns −Infinity; if any argument is NaN, the result is NaN.", "Global_Objects/Math/max"],
  "Math.min":   ["Math.min(a, b, …)", "The smallest of its arguments. With no arguments it returns Infinity; if any argument is NaN, the result is NaN.", "Global_Objects/Math/min"],
  "Math.round": ["Math.round(x)", "Rounds to the nearest integer; halves go up (2.5 → 3, −2.5 → −2).", "Global_Objects/Math/round"],
  "Math.hypot": ["Math.hypot(x, y)", "The length √(x² + y²): here the distance between two electrodes from their row and column differences.", "Global_Objects/Math/hypot"],
  "Math.imul":  ["Math.imul(a, b)", "Multiplies two numbers as 32-bit integers, keeping the low 32 bits of the product, as C would. Used by the random-number generator <code>crRng</code> so that it gives the same sequence everywhere.", "Global_Objects/Math/imul"],
  "Math.sqrt":  ["Math.sqrt(x)", "Square root (NaN for negative <i>x</i>, which is why the SD code clamps the variance at 0 first).", "Global_Objects/Math/sqrt"],
  "Math.exp":   ["Math.exp(x)", "e to the power <i>x</i> (e ≈ 2.718): the exponential used in the fitted rise and decay of the network-burst shape.", "Global_Objects/Math/exp"],
  "Math.log":   ["Math.log(x)", "Natural logarithm (base e); used to space the trial time constants evenly on a log scale.", "Global_Objects/Math/log"],
  // ---- static helpers ----
  "Array.from":   ["Array.from(source, mapFn?)", "Builds a new ordinary array from anything with a length or that can be iterated (a typed array, a Set, <code>{length: n}</code>). The optional <code>mapFn(value, index)</code> transforms each element on the way.", "Global_Objects/Array/from"],
  "TypedArray.from": ["Float64Array.from(source, mapFn?) · Int32Array.from · Uint32Array.from", "Like <code>Array.from</code>, but builds a typed array: every value is converted to that type (a Float64Array keeps doubles; an Int32Array keeps whole numbers, dropping fractions).", "Global_Objects/TypedArray/from"],
  "Object.assign": ["Object.assign(target, source, …)", "Copies every property of the sources into <code>target</code> and returns <code>target</code>. Here it adds the spike arrays to the recording object in one step.", "Global_Objects/Object/assign"],
  "Object.keys":   ["Object.keys(obj)", "An array of the object's own property names.", "Global_Objects/Object/keys"],
  "String.fromCharCode": ["String.fromCharCode(code)", "The character with that code: 65 → \"A\", 66 → \"B\"… <code>String.fromCharCode(64 + row)</code> turns well row 1, 2, … into the letters A, B, … of the well names.", "Global_Objects/String/fromCharCode"],
  // ---- constructors and values ----
  "Float64Array": ["new Float64Array(n)", "A <b>typed array</b>: a fixed-length block of <i>n</i> 64-bit floating-point numbers (the same precision as ordinary JS numbers), filled with 0. Faster and smaller than an ordinary array; its <code>sort()</code> is numeric.", "Global_Objects/Float64Array"],
  "Float32Array": ["new Float32Array(n)", "A typed array of 32-bit floats: half the memory of Float64Array, about 7 significant digits. Used for the peak-to-peak amplitude of every spike, where that precision is plenty.", "Global_Objects/Float32Array"],
  "Int32Array":   ["new Int32Array(n)", "A typed array of 32-bit signed integers (−2,147,483,648 … 2,147,483,647), filled with 0. Values stored in it lose any fraction. Used for counts and spike indices.", "Global_Objects/Int32Array"],
  "Uint32Array":  ["new Uint32Array(n)", "A typed array of 32-bit unsigned integers (0 … 4,294,967,295).", "Global_Objects/Uint32Array"],
  "Uint8Array":   ["new Uint8Array(buffer)", "A typed array of bytes (0 … 255). Over the file's buffer it gives access to the raw bytes, e.g. for the checksum.", "Global_Objects/Uint8Array"],
  "DataView":     ["new DataView(buffer)", "Reads (and writes) numbers of any type at any byte offset of a binary buffer, with the byte order chosen per read. The whole .spk file is read through one DataView.", "Global_Objects/DataView"],
  "TextDecoder":  ["new TextDecoder(\"utf-8\")", "Turns bytes into text. <code>.decode(bytes)</code> reads the file's text fields (names, settings).", "Global_Objects/TextDecoder"],
  "Map":   ["new Map(pairs?)", "A dictionary from keys to values. Keys can be any value (here numbers and well names); entries keep the order they were added. <code>new Map([[k, v], …])</code> fills it from pairs.", "Global_Objects/Map"],
  "Set":   ["new Set(values?)", "A collection of <b>distinct</b> values: adding a value twice keeps one. <code>new Set(list).size</code> is the number of different values, e.g. the distinct electrodes in a network burst.", "Global_Objects/Set"],
  "Error": ["new Error(message)", "An error object. <code>throw new Error(…)</code> stops the function at once; the page catches it and shows the message.", "Global_Objects/Error"],
  "Date":  ["new Date(y, m, d, h, min, s, ms)", "A date and time, in local time. Months count from 0 (January = 0), hence the <code>a[1] − 1</code> when reading the file's dates.", "Global_Objects/Date"],
  "NaN":   ["NaN", "“Not a number”: the value of a result that is not defined (0 / 0, the mean of nothing). Any arithmetic with NaN gives NaN, and every comparison with NaN is false, so <code>!(x &lt;= thr)</code> is true when <code>thr</code> is NaN. The page shows NaN as “–”.", "Global_Objects/NaN"],
  "Infinity": ["Infinity", "A number larger than any other. Used as the starting value when searching for a minimum (any real value is smaller); <code>-Infinity</code> for a maximum.", "Global_Objects/Infinity"],
  // ---- methods and properties (after a dot) ----
  ".length": [".length", "The number of elements of an array or typed array, or of characters of a string.", "Global_Objects/Array/length"],
  ".size":   [".size", "The number of entries of a Set or Map; for a Set, the number of distinct values.", "Global_Objects/Set/size"],
  ".push":   ["array.push(x, …)", "Adds elements at the end of an array (which grows by one each time).", "Global_Objects/Array/push"],
  ".fill":   ["array.fill(value)", "Sets every element to <code>value</code>. <code>new Int32Array(65536).fill(-1)</code> makes a table where −1 means “no electrode”.", "Global_Objects/TypedArray/fill"],
  ".map":    ["array.map(fn)", "A new array with <code>fn(element, index)</code> applied to every element.", "Global_Objects/Array/map"],
  ".flatMap": ["array.flatMap(fn)", "Like <code>map</code>, but each call may return an array and the results are joined into one flat array: here, the durations of the network bursts of every well in one list.", "Global_Objects/Array/flatMap"],
  ".filter": ["array.filter(fn)", "A new array with only the elements for which <code>fn(element)</code> is true.", "Global_Objects/Array/filter"],
  ".forEach": ["array.forEach(fn)", "Calls <code>fn(element, index)</code> for every element; returns nothing.", "Global_Objects/Array/forEach"],
  ".reduce": ["array.reduce(fn, start)", "Combines all elements into one value: <code>acc = fn(acc, x)</code> for each element, starting from <code>start</code>. <code>reduce((s, x) =&gt; s + x, 0)</code> is the sum.", "Global_Objects/Array/reduce"],
  ".sort":   ["array.sort(compare?)", "Sorts <b>in place</b> and returns the same array. <code>compare(p, q)</code> returns a negative number when <i>p</i> goes first: <code>(p, q) =&gt; p − q</code> is ascending, and <code>a − b || c − d</code> breaks ties by a second key. Without <code>compare</code>, a <b>typed array</b> sorts numerically, but an ordinary array sorts as text (10 before 9): this code only sorts typed arrays without a compare function.", "Global_Objects/Array/sort"],
  ".slice":  ["array.slice(start?, end?)", "A copy of part of an array or string, from <code>start</code> up to, not including, <code>end</code>; <code>slice()</code> copies all of it (so sorting the copy leaves the original alone).", "Global_Objects/Array/slice"],
  ".subarray": ["typed.subarray(start, end)", "A <b>view</b> on part of a typed array: no copy is made, it shares the same memory. Cheap even for millions of spikes.", "Global_Objects/TypedArray/subarray"],
  ".join":   ["array.join(sep)", "One string made of the elements, separated by <code>sep</code>.", "Global_Objects/Array/join"],
  ".add":    ["set.add(value)", "Adds a value to a Set (nothing happens if it is already there).", "Global_Objects/Set/add"],
  ".has":    ["map.has(key) · set.has(value)", "True when the Map has that key, or the Set has that value.", "Global_Objects/Map/has"],
  ".set":    ["map.set(key, value)", "Stores <code>value</code> under <code>key</code> in a Map, replacing what was there.", "Global_Objects/Map/set"],
  ".next":   ["generator.next()", "Runs a generator function (<code>function*</code>) up to its next <code>yield</code> and returns <code>{ value, done }</code>: the yielded value with <code>done: false</code>, or, once the function has returned, its return value with <code>done: true</code>. The page uses it to compute the correlation a step at a time, between which the browser can redraw.", "Global_Objects/Generator/next"],
  ".get":    ["map.get(key)", "The value stored under <code>key</code> in a Map, or <code>undefined</code> if there is none.", "Global_Objects/Map/get"],
  ".values": ["map.values()", "The values of a Map, in the order they were added; <code>[...m.values()]</code> turns them into an array.", "Global_Objects/Map/values"],
  ".keys":   ["map.keys()", "The keys of a Map, in the order they were added.", "Global_Objects/Map/keys"],
  ".constructor": ["value.constructor", "The function that created the value. <code>new a.constructor(n)</code> makes a new array of the same type as <code>a</code> (Float64Array, Int32Array…).", "Global_Objects/Object/constructor"],
  ".toString": ["x.toString(base?)", "Converts to text; for a number, <code>toString(16)</code> writes it in hexadecimal. (On a function it returns its source code: that is how this tutorial shows the code.)", "Global_Objects/Number/toString"],
  ".padStart": ["str.padStart(n, fill)", "Pads a string on the left to length <i>n</i>: <code>\"7\".padStart(2, \"0\")</code> → \"07\".", "Global_Objects/String/padStart"],
  ".split":  ["str.split(separator)", "Cuts a string into an array of pieces at each separator (text or a regular expression such as <code>/\\r?\\n/</code>, any line break).", "Global_Objects/String/split"],
  ".trim":   ["str.trim()", "The string without spaces and line breaks at both ends.", "Global_Objects/String/trim"],
  ".indexOf": ["str.indexOf(text)", "The position of the first occurrence of <code>text</code>, or −1 if it is absent.", "Global_Objects/String/indexOf"],
  ".replace": ["str.replace(pattern, replacement)", "A new string with the matches of <code>pattern</code> replaced; with a regular expression ending in <code>g</code>, every match.", "Global_Objects/String/replace"],
  ".decode": ["decoder.decode(bytes)", "TextDecoder: turns a range of bytes into text.", "Global_Objects/TextDecoder/decode"],
  ".getUint8":   ["view.getUint8(offset)", "DataView: reads one byte (0 … 255) at that byte offset.", "Global_Objects/DataView/getUint8"],
  ".getUint16":  ["view.getUint16(offset, true)", "DataView: reads a 2-byte unsigned integer. The second argument <code>true</code> means little-endian, the byte order of Axion files.", "Global_Objects/DataView/getUint16"],
  ".getInt16":   ["view.getInt16(offset, true)", "DataView: reads a 2-byte signed integer (−32,768 … 32,767), little-endian. Each waveform sample is stored this way; multiplied by the voltage scale it gives volts.", "Global_Objects/DataView/getInt16"],
  ".getUint32":  ["view.getUint32(offset, true)", "DataView: reads a 4-byte unsigned integer, little-endian.", "Global_Objects/DataView/getUint32"],
  ".getInt32":   ["view.getInt32(offset, true)", "DataView: reads a 4-byte signed integer, little-endian. A 64-bit integer is read as two halves: low (unsigned) + high (signed) × 2³².", "Global_Objects/DataView/getInt32"],
  ".getFloat64": ["view.getFloat64(offset, true)", "DataView: reads an 8-byte floating-point number (double), little-endian: the sampling rate, voltage scale, noise SD and threshold.", "Global_Objects/DataView/getFloat64"],
};
const JS_GLOSSARY_ALIAS = { "Float64Array.from": "TypedArray.from", "Int32Array.from": "TypedArray.from", "Uint32Array.from": "TypedArray.from" };
