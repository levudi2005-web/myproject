// Allow-lists for the SVG sanitizer (see sanitize.js).

export const ALLOWED_TAGS = new Set([
  "svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line",
  "polyline", "polygon", "text", "tspan", "textPath", "linearGradient",
  "radialGradient", "stop", "clipPath", "mask", "pattern", "marker", "filter",
  "feGaussianBlur", "feOffset", "feBlend", "feColorMatrix", "feFlood",
  "feComposite", "feMerge", "feMergeNode", "feDropShadow", "title", "desc",
  "image", "switch"
]);

export const DROP_SUBTREE_TAGS = new Set([
  "script", "style", "foreignobject", "iframe", "object", "embed", "audio",
  "video", "canvas", "animate", "animatemotion", "animatetransform", "set",
  "handler", "listener", "a"
]);

export const ALLOWED_ATTRS = new Set([
  "id", "class", "xmlns", "xmlns:xlink", "version", "viewBox", "width", "height",
  "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "dx", "dy",
  "d", "points", "transform", "rotate", "preserveAspectRatio", "fill", "fill-opacity",
  "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray",
  "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit",
  "opacity", "offset", "stop-color", "stop-opacity", "gradientUnits",
  "gradientTransform", "spreadMethod", "patternUnits", "patternContentUnits",
  "patternTransform", "clip-path", "clipPathUnits", "mask", "maskUnits",
  "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight",
  "markerUnits", "refX", "refY", "orient", "font-family", "font-size",
  "font-weight", "font-style", "text-anchor", "dominant-baseline",
  "letter-spacing", "word-spacing", "text-decoration", "lengthAdjust",
  "textLength", "startOffset", "method", "spacing", "href", "xlink:href",
  "filter", "flood-color", "flood-opacity", "stdDeviation", "result", "in",
  "in2", "mode", "type", "values", "baseFrequency", "color-interpolation-filters",
  "visibility", "display", "overflow", "shape-rendering"
]);

export const ALLOWED_ATTRS_LOWER = new Set([...ALLOWED_ATTRS].map((name) => name.toLowerCase()));

export const TAG_BY_LOWER = new Map([...ALLOWED_TAGS].map((name) => [name.toLowerCase(), name]));
