// Editable Vector templates. Each template returns a scene fragment with an
// artboard size and Fabric-compatible objects; instantiateTemplate() offsets them
// to an artboard's position so templates work on any existing artboard.

import { parsePathData, transformSegments, segmentsToPathData } from "./engine/path.js";

const GRADIENT_BLUE = {
  type: "linear",
  gradientUnits: "percentage",
  coords: { x1: 0, y1: 0, x2: 1, y2: 1 },
  colorStops: [
    { offset: 0, color: "#2877f5" },
    { offset: 1, color: "#12c99c" }
  ]
};

function txt(text, x, y, options = {}) {
  return {
    type: "textbox",
    text,
    left: x,
    top: y,
    width: options.w || 320,
    fontSize: options.size || 32,
    fontWeight: options.weight || 600,
    fontFamily: "Barlow Semi Condensed",
    fill: options.fill || "#101f68",
    textAlign: options.align || "left",
    lineHeight: 1.15,
    opacity: options.opacity ?? 1,
    styles: {}
  };
}

function rect(x, y, w, h, options = {}) {
  return {
    type: "rect",
    left: x,
    top: y,
    width: w,
    height: h,
    rx: options.rx || 0,
    ry: options.ry || 0,
    fill: options.fill === undefined ? "#2877f5" : options.fill,
    stroke: options.stroke || null,
    strokeWidth: options.sw || 0,
    opacity: options.opacity ?? 1,
    angle: options.angle || 0
  };
}

function ellipse(x, y, w, h, options = {}) {
  return {
    type: "ellipse",
    left: x,
    top: y,
    rx: w / 2,
    ry: h / 2,
    fill: options.fill === undefined ? "#2877f5" : options.fill,
    stroke: options.stroke || null,
    strokeWidth: options.sw || 0,
    opacity: options.opacity ?? 1
  };
}

function path(d, options = {}) {
  return {
    type: "path",
    path: d,
    fill: options.fill === undefined ? "#2877f5" : options.fill,
    stroke: options.stroke || null,
    strokeWidth: options.sw || 0,
    strokeLineCap: "round",
    strokeLineJoin: "round",
    opacity: options.opacity ?? 1
  };
}

function ring(cx, cy, r, sw, color, fill = null) {
  return ellipse(cx - r, cy - r, r * 2, r * 2, { fill, stroke: color, sw });
}

const DEFINITIONS = {
  minimalLogo: {
    nameKey: "template.minimalLogo",
    artboard: { w: 800, h: 800, background: "#ffffff" },
    build: () => [
      ellipse(250, 250, 300, 300, { fill: GRADIENT_BLUE }),
      ellipse(330, 330, 140, 140, { fill: "#ffffff" }),
      txt("vector", 290, 590, { w: 340, size: 64, weight: 700, align: "center", fill: "#101f68" })
    ]
  },
  geometricLogo: {
    nameKey: "template.geometricLogo",
    artboard: { w: 900, h: 600, background: "#f5f7ff" },
    build: () => [
      path("M300 160 L470 250 V430 L300 520 L130 430 V250 Z", { fill: "#2877f5" }),
      path("M300 230 L410 290 V410 L300 470 L190 410 V290 Z", { fill: "#ffffff" }),
      path("M300 300 L350 330 V390 L300 420 L250 390 V330 Z", { fill: "#12c99c" }),
      txt("GEOMETRIC", 520, 260, { w: 300, size: 44, weight: 800, fill: "#101f68" }),
      txt("studio mark", 522, 320, { w: 260, size: 24, weight: 500, fill: "#596b9e" })
    ]
  },
  lettermark: {
    nameKey: "template.lettermark",
    artboard: { w: 800, h: 800, background: "#101f68" },
    build: () => [
      rect(150, 150, 500, 500, { rx: 96, ry: 96, fill: "#2877f5" }),
      txt("U", 265, 235, { w: 320, size: 300, weight: 800, align: "center", fill: "#ffffff" }),
      txt("USAD", 290, 690, { w: 260, size: 30, weight: 600, align: "center", fill: "#9cc8ff" })
    ]
  },
  wordmark: {
    nameKey: "template.wordmark",
    artboard: { w: 1200, h: 420, background: "#ffffff" },
    build: () => [
      txt("USaD", 150, 100, { w: 900, size: 190, weight: 800, align: "center", fill: "#101f68" }),
      rect(320, 320, 560, 12, { rx: 6, ry: 6, fill: "#2877f5" }),
      txt("design ecosystem", 360, 344, { w: 480, size: 26, weight: 500, align: "center", fill: "#596b9e" })
    ]
  },
  appIcon: {
    nameKey: "template.appIcon",
    artboard: { w: 512, h: 512, background: "transparent" },
    build: () => [
      rect(40, 40, 432, 432, { rx: 104, ry: 104, fill: GRADIENT_BLUE }),
      ellipse(196, 186, 120, 120, { fill: "#ffffff" }),
      path("M160 326 C220 280 292 280 352 326 L352 372 H160 Z", { fill: "#ffffff", opacity: 0.92 })
    ]
  },
  sticker: {
    nameKey: "template.sticker",
    artboard: { w: 700, h: 700, background: "transparent" },
    build: () => [
      ring(350, 350, 300, 18, "#2877f5", "#ffffff"),
      ring(350, 350, 246, 8, "#9cc8ff", null),
      path("M350 170 L394 288 L520 292 L420 368 L456 488 L350 418 L244 488 L280 368 L180 292 L306 288 Z", { fill: "#ffc142" }),
      txt("STICKER", 230, 520, { w: 240, size: 44, weight: 800, align: "center", fill: "#101f68" })
    ]
  },
  socialPost: {
    nameKey: "template.socialPost",
    artboard: { w: 1080, h: 1080, background: "#f5f7ff" },
    build: () => [
      rect(0, 0, 1080, 470, { fill: "#2877f5" }),
      ellipse(700, 60, 420, 420, { fill: "#5b9bff", opacity: 0.55 }),
      ellipse(860, 220, 260, 260, { fill: "#9cc8ff", opacity: 0.6 }),
      txt("DESIGN\nBETTER", 90, 130, { w: 620, size: 112, weight: 800, fill: "#ffffff" }),
      txt("Tips, tools and templates for your next project", 92, 540, { w: 780, size: 38, weight: 500, fill: "#101f68" }),
      rect(92, 680, 280, 72, { rx: 36, ry: 36, fill: "#12c99c" }),
      txt("Learn more", 128, 696, { w: 220, size: 30, weight: 700, align: "center", fill: "#ffffff" }),
      rect(92, 880, 896, 8, { rx: 4, ry: 4, fill: "#dbe5f8" })
    ]
  },
  poster: {
    nameKey: "template.poster",
    artboard: { w: 800, h: 1120, background: "#101f68" },
    build: () => [
      ellipse(420, 180, 520, 520, { fill: "#2877f5" }),
      ellipse(260, 480, 280, 280, { fill: "#12c99c", opacity: 0.85 }),
      path("M0 860 L800 640 V1120 H0 Z", { fill: "#1e3a8a" }),
      txt("ART\nFEST", 80, 90, { w: 560, size: 150, weight: 800, fill: "#ffffff" }),
      txt("24 — 28 June · USaD Gallery", 84, 920, { w: 620, size: 36, weight: 600, fill: "#9cc8ff" }),
      rect(84, 1000, 200, 10, { rx: 5, ry: 5, fill: "#ffc142" })
    ]
  },
  businessCard: {
    nameKey: "template.businessCard",
    artboard: { w: 1050, h: 600, background: "#ffffff" },
    build: () => [
      rect(0, 0, 70, 600, { fill: "#2877f5" }),
      txt("Nguyen Minh Anh", 140, 150, { w: 520, size: 52, weight: 750, fill: "#101f68" }),
      txt("Product Designer", 142, 222, { w: 420, size: 28, weight: 500, fill: "#596b9e" }),
      rect(142, 290, 120, 8, { rx: 4, ry: 4, fill: "#12c99c" }),
      txt("minhanh@usad.example", 142, 350, { w: 420, size: 24, weight: 500, fill: "#101f68" }),
      txt("+84 000 000 000", 142, 390, { w: 420, size: 24, weight: 500, fill: "#101f68" }),
      ellipse(760, 170, 190, 190, { fill: "#e9f0ff" }),
      txt("USaD", 778, 240, { w: 154, size: 48, weight: 800, align: "center", fill: "#2877f5" })
    ]
  },
  badge: {
    nameKey: "template.badge",
    artboard: { w: 700, h: 800, background: "transparent" },
    build: () => [
      path("M350 40 L620 140 V420 C620 580 500 700 350 760 200 700 80 580 80 420 V140 Z", { fill: "#2877f5" }),
      path("M350 110 L560 188 V420 C560 544 468 640 350 692 232 640 140 544 140 420 V188 Z", { fill: "#101f68" }),
      path("M350 240 L380 320 L466 322 L398 374 L422 460 L350 408 L278 460 L302 374 L234 322 L320 320 Z", { fill: "#ffc142" }),
      txt("PREMIUM", 210, 520, { w: 280, size: 56, weight: 800, align: "center", fill: "#ffffff" })
    ]
  },
  infographic: {
    nameKey: "template.infographic",
    artboard: { w: 1080, h: 720, background: "#ffffff" },
    build: () => [
      txt("Key numbers", 70, 54, { w: 560, size: 52, weight: 750, fill: "#101f68" }),
      rect(70, 140, 940, 4, { fill: "#e4ebff" }),
      rect(100, 380, 120, 240, { rx: 16, ry: 16, fill: "#9cc8ff" }),
      rect(280, 300, 120, 320, { rx: 16, ry: 16, fill: "#5b9bff" }),
      rect(460, 220, 120, 400, { rx: 16, ry: 16, fill: "#2877f5" }),
      rect(640, 330, 120, 290, { rx: 16, ry: 16, fill: "#12c99c" }),
      rect(820, 250, 120, 370, { rx: 16, ry: 16, fill: "#ffc142" }),
      txt("24%", 112, 640, { w: 120, size: 22, weight: 650, align: "center", fill: "#596b9e" }),
      txt("38%", 292, 640, { w: 120, size: 22, weight: 650, align: "center", fill: "#596b9e" }),
      txt("52%", 472, 640, { w: 120, size: 22, weight: 650, align: "center", fill: "#596b9e" }),
      txt("41%", 652, 640, { w: 120, size: 22, weight: 650, align: "center", fill: "#596b9e" }),
      txt("67%", 832, 640, { w: 120, size: 22, weight: 650, align: "center", fill: "#596b9e" })
    ]
  },
  illustration: {
    nameKey: "template.illustration",
    artboard: { w: 1000, h: 700, background: "#e9f0ff" },
    build: () => [
      ellipse(700, 80, 180, 180, { fill: "#ffc142" }),
      path("M0 520 C180 420 320 470 480 520 C640 570 800 500 1000 540 V700 H0 Z", { fill: "#5b9bff" }),
      path("M0 600 C200 520 420 580 620 610 C780 634 900 610 1000 600 V700 H0 Z", { fill: "#2877f5" }),
      path("M150 470 L250 350 L350 470 Z", { fill: "#12c99c" }),
      path("M300 470 L380 380 L460 470 Z", { fill: "#0f766e" }),
      ellipse(620, 250, 90, 32, { fill: "#ffffff", opacity: 0.85 }),
      ellipse(700, 220, 120, 38, { fill: "#ffffff", opacity: 0.7 }),
      ellipse(240, 190, 130, 40, { fill: "#ffffff", opacity: 0.75 })
    ]
  },
  presentationCover: {
    nameKey: "template.presentationCover",
    artboard: { w: 1280, h: 720, background: "#101f68" },
    build: () => [
      ellipse(820, 120, 520, 520, { fill: "#2877f5" }),
      ellipse(960, 420, 320, 320, { fill: "#12c99c", opacity: 0.85 }),
      rect(90, 120, 90, 10, { rx: 5, ry: 5, fill: "#ffc142" }),
      txt("Project\nproposal", 90, 160, { w: 720, size: 96, weight: 800, fill: "#ffffff" }),
      txt("Prepared with USaD Vector Studio", 92, 420, { w: 620, size: 32, weight: 500, fill: "#9cc8ff" })
    ]
  },
  eventTicket: {
    nameKey: "template.eventTicket",
    artboard: { w: 1000, h: 400, background: "#f5f7ff" },
    build: () => [
      rect(50, 50, 900, 300, { rx: 28, ry: 28, fill: "#101f68" }),
      rect(50, 50, 280, 300, { rx: 28, ry: 28, fill: "#2877f5" }),
      rect(288, 50, 42, 300, { fill: "#2877f5" }),
      ellipse(300, 42, 18, 16, { fill: "#f5f7ff" }),
      ellipse(300, 342, 18, 16, { fill: "#f5f7ff" }),
      txt("USaD\nLIVE", 86, 110, { w: 210, size: 58, weight: 800, align: "center", fill: "#ffffff" }),
      txt("ADMIT ONE", 88, 270, { w: 210, size: 22, weight: 700, align: "center", fill: "#bfe0ff" }),
      txt("Design Summit 2026", 370, 100, { w: 520, size: 48, weight: 800, fill: "#ffffff" }),
      txt("Keynote · Workshops · Portfolio review", 372, 170, { w: 520, size: 24, weight: 500, fill: "#9cc8ff" }),
      rect(372, 226, 500, 2, { fill: "#31458c" }),
      txt("24 JUN 2026 · 09:00", 372, 250, { w: 260, size: 24, weight: 700, fill: "#ffc142" }),
      txt("Hall A · USaD Campus", 630, 250, { w: 260, size: 22, weight: 500, align: "right", fill: "#dbe5f8" }),
      rect(372, 300, 150, 8, { rx: 4, ry: 4, fill: "#12c99c" })
    ]
  },
  mobileApp: {
    nameKey: "template.mobileApp",
    artboard: { w: 720, h: 1280, background: "#e9f0ff" },
    build: () => [
      rect(100, 70, 520, 1140, { rx: 68, ry: 68, fill: "#101f68" }),
      rect(124, 94, 472, 1092, { rx: 48, ry: 48, fill: "#ffffff" }),
      rect(300, 112, 120, 14, { rx: 7, ry: 7, fill: "#101f68" }),
      txt("Good morning", 164, 180, { w: 300, size: 30, weight: 600, fill: "#596b9e" }),
      txt("Minh Anh", 164, 222, { w: 300, size: 44, weight: 800, fill: "#101f68" }),
      ellipse(500, 178, 64, 64, { fill: "#2877f5" }),
      rect(164, 310, 392, 190, { rx: 28, ry: 28, fill: "#2877f5" }),
      txt("Balance", 192, 340, { w: 220, size: 24, weight: 600, fill: "#bfe0ff" }),
      txt("$ 12,480", 192, 388, { w: 300, size: 54, weight: 800, fill: "#ffffff" }),
      txt("+ 8.4% this month", 192, 456, { w: 260, size: 20, weight: 600, fill: "#9cc8ff" }),
      rect(164, 530, 184, 150, { rx: 24, ry: 24, fill: "#f5f7ff" }),
      rect(372, 530, 184, 150, { rx: 24, ry: 24, fill: "#f5f7ff" }),
      txt("Send", 188, 560, { w: 120, size: 24, weight: 700, fill: "#101f68" }),
      txt("Request", 396, 560, { w: 130, size: 24, weight: 700, fill: "#101f68" }),
      rect(188, 606, 74, 8, { rx: 4, ry: 4, fill: "#2877f5" }),
      rect(396, 606, 74, 8, { rx: 4, ry: 4, fill: "#12c99c" }),
      txt("Recent activity", 164, 726, { w: 320, size: 30, weight: 700, fill: "#101f68" }),
      rect(164, 784, 392, 86, { rx: 20, ry: 20, fill: "#f5f7ff" }),
      ellipse(188, 804, 46, 46, { fill: "#9cc8ff" }),
      txt("Coffee shop", 250, 804, { w: 220, size: 24, weight: 700, fill: "#101f68" }),
      txt("-$ 4.80", 460, 808, { w: 80, size: 20, weight: 600, align: "right", fill: "#596b9e" }),
      rect(164, 886, 392, 86, { rx: 20, ry: 20, fill: "#f5f7ff" }),
      ellipse(188, 906, 46, 46, { fill: "#8ff2d7" }),
      txt("Salary", 250, 906, { w: 220, size: 24, weight: 700, fill: "#101f68" }),
      txt("+$ 2,400", 452, 910, { w: 88, size: 20, weight: 600, align: "right", fill: "#0f766e" }),
      rect(150, 1088, 420, 76, { rx: 38, ry: 38, fill: "#101f68" }),
      ellipse(190, 1108, 36, 36, { fill: "#2877f5" }),
      ellipse(294, 1108, 36, 36, { fill: "#12c99c" }),
      ellipse(398, 1108, 36, 36, { fill: "#ffc142" }),
      ellipse(502, 1108, 36, 36, { fill: "#ffffff" })
    ]
  },
  invoice: {
    nameKey: "template.invoice",
    artboard: { w: 794, h: 1123, background: "#ffffff" },
    build: () => [
      rect(0, 0, 794, 150, { fill: "#101f68" }),
      ellipse(64, 42, 64, 64, { fill: "#2877f5" }),
      txt("USaD", 150, 46, { w: 220, size: 48, weight: 800, fill: "#ffffff" }),
      txt("INVOICE", 540, 56, { w: 190, size: 40, weight: 700, align: "right", fill: "#9cc8ff" }),
      txt("Billed to", 60, 210, { w: 260, size: 22, weight: 600, fill: "#596b9e" }),
      txt("Acme Studio\n12 Nguyen Du, Hanoi", 60, 244, { w: 320, size: 26, weight: 600, fill: "#101f68" }),
      txt("Invoice #INV-2026-041", 470, 214, { w: 264, size: 22, weight: 600, align: "right", fill: "#101f68" }),
      txt("Issued 24 Jun 2026\nDue 08 Jul 2026", 470, 250, { w: 264, size: 22, weight: 500, align: "right", fill: "#596b9e" }),
      rect(60, 350, 674, 54, { rx: 10, ry: 10, fill: "#e9f0ff" }),
      txt("Description", 80, 364, { w: 300, size: 22, weight: 700, fill: "#101f68" }),
      txt("Qty", 500, 364, { w: 60, size: 22, weight: 700, align: "right", fill: "#101f68" }),
      txt("Amount", 590, 364, { w: 120, size: 22, weight: 700, align: "right", fill: "#101f68" }),
      txt("Brand identity design", 80, 438, { w: 360, size: 24, weight: 600, fill: "#101f68" }),
      txt("1", 500, 438, { w: 60, size: 24, align: "right", fill: "#101f68" }),
      txt("$ 1,800", 590, 438, { w: 120, size: 24, align: "right", fill: "#101f68" }),
      txt("Landing page vector kit", 80, 500, { w: 360, size: 24, weight: 600, fill: "#101f68" }),
      txt("2", 500, 500, { w: 60, size: 24, align: "right", fill: "#101f68" }),
      txt("$ 480", 590, 500, { w: 120, size: 24, align: "right", fill: "#101f68" }),
      txt("Social media template pack", 80, 562, { w: 360, size: 24, weight: 600, fill: "#101f68" }),
      txt("1", 500, 562, { w: 60, size: 24, align: "right", fill: "#101f68" }),
      txt("$ 320", 590, 562, { w: 120, size: 24, align: "right", fill: "#101f68" }),
      rect(60, 632, 674, 2, { fill: "#dbe5f8" }),
      txt("Subtotal", 400, 674, { w: 150, size: 24, weight: 600, align: "right", fill: "#596b9e" }),
      txt("$ 2,600", 590, 674, { w: 120, size: 24, weight: 600, align: "right", fill: "#101f68" }),
      txt("Tax (10%)", 400, 726, { w: 150, size: 24, weight: 600, align: "right", fill: "#596b9e" }),
      txt("$ 260", 590, 726, { w: 120, size: 24, weight: 600, align: "right", fill: "#101f68" }),
      rect(380, 786, 354, 74, { rx: 16, ry: 16, fill: "#101f68" }),
      txt("Total due", 404, 806, { w: 160, size: 28, weight: 700, fill: "#ffffff" }),
      txt("$ 2,860", 570, 802, { w: 140, size: 34, weight: 800, align: "right", fill: "#ffc142" }),
      txt("Thank you for your business.", 60, 1000, { w: 420, size: 24, weight: 600, fill: "#101f68" }),
      txt("Payment: transfer to USaD Studio · hello@usad.example", 60, 1044, { w: 620, size: 20, weight: 500, fill: "#596b9e" })
    ]
  },
  certificate: {
    nameKey: "template.certificate",
    artboard: { w: 1123, h: 794, background: "#f5f7ff" },
    build: () => [
      rect(46, 46, 1031, 702, { rx: 18, ry: 18, fill: "#ffffff", stroke: "#2877f5", sw: 4 }),
      rect(76, 76, 971, 642, { rx: 10, ry: 10, fill: null, stroke: "#9cc8ff", sw: 2 }),
      ellipse(451, 124, 220, 72, { rx: 36, ry: 36, fill: "#2877f5" }),
      txt("USaD ACADEMY", 491, 146, { w: 140, size: 22, weight: 800, align: "center", fill: "#ffffff" }),
      txt("CERTIFICATE OF COMPLETION", 161, 246, { w: 800, size: 50, weight: 800, align: "center", fill: "#101f68" }),
      txt("This certifies that", 361, 342, { w: 400, size: 26, weight: 500, align: "center", fill: "#596b9e" }),
      txt("Nguyen Minh Anh", 211, 396, { w: 700, size: 66, weight: 800, align: "center", fill: "#2877f5" }),
      rect(361, 486, 400, 2, { fill: "#dbe5f8" }),
      txt("has successfully completed the programme", 311, 518, { w: 500, size: 24, weight: 500, align: "center", fill: "#596b9e" }),
      txt("Vector Design Fundamentals", 261, 566, { w: 600, size: 38, weight: 700, align: "center", fill: "#101f68" }),
      ellipse(226, 650, 120, 120, { fill: "#12c99c", opacity: 0.18 }),
      ellipse(266, 676, 40, 40, { fill: "#12c99c" }),
      txt("Minh Tran", 206, 720, { w: 160, size: 18, weight: 600, align: "center", fill: "#101f68" }),
      ellipse(776, 650, 120, 120, { fill: "#ffc142", opacity: 0.2 }),
      ellipse(816, 676, 40, 40, { fill: "#ffc142" }),
      txt("24 June 2026", 756, 720, { w: 160, size: 18, weight: 600, align: "center", fill: "#101f68" })
    ]
  },
  webHero: {
    nameKey: "template.webHero",
    artboard: { w: 1440, h: 900, background: "#ffffff" },
    build: () => [
      ellipse(1050, 80, 520, 520, { fill: "#e9f0ff" }),
      ellipse(1190, 340, 320, 320, { fill: "#2877f5", opacity: 0.18 }),
      ellipse(90, 730, 280, 280, { fill: "#e3fbf4" }),
      rect(80, 48, 1280, 76, { rx: 38, ry: 38, fill: "#f5f7ff" }),
      ellipse(112, 68, 36, 36, { fill: "#2877f5" }),
      txt("USaD", 160, 76, { w: 100, size: 26, weight: 800, fill: "#101f68" }),
      txt("Product", 760, 78, { w: 100, size: 20, weight: 600, fill: "#596b9e" }),
      txt("Templates", 870, 78, { w: 120, size: 20, weight: 600, fill: "#596b9e" }),
      txt("Pricing", 1000, 78, { w: 90, size: 20, weight: 600, fill: "#596b9e" }),
      rect(1160, 62, 170, 48, { rx: 24, ry: 24, fill: "#101f68" }),
      txt("Get started", 1178, 76, { w: 134, size: 20, weight: 700, align: "center", fill: "#ffffff" }),
      txt("Design teams ship\nfaster with USaD", 96, 226, { w: 700, size: 78, weight: 800, fill: "#101f68" }),
      txt("Plan diagrams, model databases, craft vector artwork and build dashboards in one secure browser workspace.", 100, 452, { w: 620, size: 26, weight: 500, fill: "#596b9e" }),
      rect(100, 574, 230, 66, { rx: 33, ry: 33, fill: "#2877f5" }),
      txt("Start free", 142, 590, { w: 146, size: 24, weight: 700, align: "center", fill: "#ffffff" }),
      rect(352, 574, 200, 66, { rx: 33, ry: 33, fill: null, stroke: "#2877f5", sw: 2 }),
      txt("See templates", 368, 590, { w: 168, size: 24, weight: 700, align: "center", fill: "#2877f5" }),
      txt("4 Studios · 60+ templates · Offline-first", 100, 710, { w: 520, size: 22, weight: 600, fill: "#596b9e" }),
      rect(880, 196, 430, 360, { rx: 28, ry: 28, fill: "#ffffff", stroke: "#dbe5f8", sw: 2 }),
      rect(912, 228, 180, 14, { rx: 7, ry: 7, fill: "#e9f0ff" }),
      rect(912, 270, 366, 54, { rx: 14, ry: 14, fill: "#2877f5" }),
      rect(912, 344, 170, 160, { rx: 18, ry: 18, fill: "#e9f0ff" }),
      rect(1102, 344, 176, 72, { rx: 18, ry: 18, fill: "#e3fbf4" }),
      rect(1102, 432, 176, 72, { rx: 18, ry: 18, fill: "#fff4d6" }),
      ellipse(1082, 492, 120, 120, { fill: "#ffc142", opacity: 0.85 })
    ]
  }
};

export const TEMPLATE_IDS = Object.keys(DEFINITIONS);

export function getTemplateList() {
  return TEMPLATE_IDS.map((id) => ({ id, nameKey: DEFINITIONS[id].nameKey, artboard: DEFINITIONS[id].artboard }));
}

export function getTemplate(id) {
  const def = DEFINITIONS[id];
  if (!def) return null;
  return { id, nameKey: def.nameKey, artboard: { ...def.artboard }, objects: def.build() };
}

// Offsets a template so it lands on the given artboard without moving the artboard.
export function instantiateTemplate(template, artboard) {
  const dx = Number(artboard?.x) || 0;
  const dy = Number(artboard?.y) || 0;
  const objects = [];
  for (const spec of template.objects) {
    const copy = JSON.parse(JSON.stringify(spec));
    if (copy.type === "path") {
      if (typeof copy.path === "string") {
        const shifted = transformSegments(parsePathData(copy.path), [1, 0, 0, 1, dx, dy]);
        copy.path = segmentsToPathData(shifted, 3);
      }
      delete copy.left;
      delete copy.top;
    } else {
      copy.left = (Number(copy.left) || 0) + dx;
      copy.top = (Number(copy.top) || 0) + dy;
    }
    objects.push(copy);
  }
  return objects;
}
