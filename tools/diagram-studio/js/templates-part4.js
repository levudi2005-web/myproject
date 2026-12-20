import { createBuilder, L } from "./templates-core.js";

function swot(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("core", "hexagon", 370, 220, L("Phân tích SWOT", "SWOT analysis"), { w: 180, h: 76 });
  b.add("s", "roundRect", 60, 70, L("Điểm mạnh\nStrengths", "Strengths"), { w: 210, h: 84, fill: "#dcfce7", stroke: "#15803d" });
  b.add("w", "roundRect", 610, 70, L("Điểm yếu\nWeaknesses", "Weaknesses"), { w: 210, h: 84, fill: "#fee2e2", stroke: "#b91c1c" });
  b.add("o", "roundRect", 60, 380, L("Cơ hội\nOpportunities", "Opportunities"), { w: 210, h: 84, fill: "#e0f2fe", stroke: "#0369a1" });
  b.add("t", "roundRect", 610, 380, L("Thách thức\nThreats", "Threats"), { w: 210, h: 84, fill: "#fff7e6", stroke: "#b45309" });
  b.link("core", "s", { arrowEnd: false });
  b.link("core", "w", { arrowEnd: false });
  b.link("core", "o", { arrowEnd: false });
  b.link("core", "t", { arrowEnd: false });
  return {
    id: "swot",
    category: "general",
    name: L("Phân tích SWOT", "SWOT analysis"),
    desc: L("Bốn nhóm điểm mạnh, điểm yếu, cơ hội và thách thức.", "Four quadrants for strengths, weaknesses, opportunities and threats."),
    build: () => b.model
  };
}

function sequence(lang) {
  const b = createBuilder(lang, { layoutDirection: "LR" });
  b.add("user", "actor", 70, 60, L("Người dùng", "Customer"), { w: 110, h: 104 });
  b.add("web", "actor", 330, 60, L("Ứng dụng Web", "Web app"), { w: 120, h: 104 });
  b.add("api", "actor", 610, 60, L("API thanh toán", "Payment API"), { w: 124, h: 104 });
  b.add("db", "actor", 880, 60, L("Cơ sở dữ liệu", "Database"), { w: 120, h: 104 });
  b.add("m1", "note", 300, 240, L("1. Gửi yêu cầu thanh toán", "1. Submit payment"), { w: 220, h: 60 });
  b.add("m2", "note", 590, 330, L("2. Xác thực giao dịch", "2. Authorize charge"), { w: 220, h: 60 });
  b.add("m3", "note", 840, 420, L("3. Lưu biên nhận", "3. Save receipt"), { w: 210, h: 60 });
  b.link("user", "web", { label: L("1. Thanh toán", "1. Pay"), routing: "straight" });
  b.link("web", "api", { label: L("2. Xác thực", "2. Authorize"), routing: "straight" });
  b.link("api", "db", { label: L("3. Ghi nhận", "3. Persist"), routing: "straight" });
  b.link("api", "web", { label: L("4. Kết quả", "4. Result"), routing: "straight", style: "dashed" });
  return {
    id: "sequence",
    category: "uml",
    name: L("UML Sequence", "UML sequence diagram"),
    desc: L("Tương tác giữa người dùng, ứng dụng, API và CSDL.", "Interaction between user, web app, payment API and database."),
    build: () => b.model
  };
}

function fishbone(lang) {
  const b = createBuilder(lang, { layoutDirection: "LR" });
  b.add("problem", "hexagon", 760, 250, L("Giao hàng trễ", "Late delivery"), { w: 190, h: 82 });
  b.add("people", "roundRect", 80, 60, L("Con người", "People"), { w: 160, h: 56 });
  b.add("process", "roundRect", 80, 250, L("Quy trình", "Process"), { w: 160, h: 56 });
  b.add("system", "roundRect", 80, 440, L("Hệ thống", "Systems"), { w: 160, h: 56 });
  b.add("partner", "roundRect", 360, 60, L("Đối tác vận chuyển", "Carrier"), { w: 180, h: 56 });
  b.add("stock", "roundRect", 360, 440, L("Tồn kho", "Inventory"), { w: 180, h: 56 });
  b.link("people", "problem");
  b.link("process", "problem");
  b.link("system", "problem");
  b.link("partner", "problem", { style: "dashed" });
  b.link("stock", "problem", { style: "dashed" });
  return {
    id: "fishbone",
    category: "general",
    name: L("Biểu đồ xương cá", "Fishbone diagram"),
    desc: L("Phân tích nguyên nhân gốc theo nhóm yếu tố.", "Root-cause analysis grouped by contributing factors."),
    build: () => b.model
  };
}

function journey(lang) {
  const b = createBuilder(lang, { layoutDirection: "LR" });
  b.add("s1", "roundRect", 60, 260, L("Khám phá", "Discover"), { w: 150, h: 62 });
  b.add("s2", "roundRect", 270, 260, L("So sánh", "Compare"), { w: 150, h: 62 });
  b.add("s3", "roundRect", 480, 260, L("Dùng thử", "Trial"), { w: 150, h: 62 });
  b.add("s4", "roundRect", 690, 260, L("Mua", "Purchase"), { w: 150, h: 62 });
  b.add("s5", "roundRect", 900, 260, L("Giới thiệu", "Advocate"), { w: 150, h: 62 });
  b.add("e1", "note", 70, 110, L("Kênh: tìm kiếm, mạng xã hội", "Channels: search, social"), { w: 230, h: 60 });
  b.add("e2", "note", 500, 410, L("Điểm chạm: onboarding, email", "Touchpoints: onboarding, email"), { w: 250, h: 60 });
  b.link("s1", "s2");
  b.link("s2", "s3");
  b.link("s3", "s4");
  b.link("s4", "s5");
  b.link("e1", "s1", { style: "dashed", routing: "curved" });
  b.link("e2", "s4", { style: "dashed", routing: "curved" });
  return {
    id: "journey",
    category: "general",
    name: L("Hành trình khách hàng", "Customer journey map"),
    desc: L("Năm giai đoạn trải nghiệm cùng kênh và điểm chạm.", "Five experience stages with channels and touchpoints."),
    build: () => b.model
  };
}

function pyramid(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("p1", "roundRect", 350, 40, L("Tầm nhìn", "Vision"), { w: 180, h: 60, fill: "#fef3c7", stroke: "#b45309" });
  b.add("p2", "roundRect", 300, 150, L("Chiến lược", "Strategy"), { w: 280, h: 64, fill: "#e0f2fe", stroke: "#0369a1" });
  b.add("p3", "roundRect", 250, 264, L("Kế hoạch", "Plans"), { w: 380, h: 68, fill: "#eef2ff", stroke: "#4f46e5" });
  b.add("p4", "roundRect", 200, 382, L("Thực thi", "Execution"), { w: 480, h: 72, fill: "#dcfce7", stroke: "#15803d" });
  b.link("p1", "p2", { arrowEnd: false });
  b.link("p2", "p3", { arrowEnd: false });
  b.link("p3", "p4", { arrowEnd: false });
  return {
    id: "pyramid",
    category: "flowchart",
    name: L("Kim tự tháp chiến lược", "Strategy pyramid"),
    desc: L("Bốn tầng từ tầm nhìn tới thực thi.", "Four layers from vision down to execution."),
    build: () => b.model
  };
}

export function partFour(lang) {
  return [swot(lang), sequence(lang), fishbone(lang), journey(lang), pyramid(lang)];
}
