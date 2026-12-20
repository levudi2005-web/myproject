import { createBuilder, L } from "./templates-core.js";

function flowchart(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("start", "terminator", 300, 30, L("Bắt đầu", "Start"));
  b.add("receive", "process", 290, 120, L("Tiếp nhận đơn hàng", "Receive order"));
  b.add("check", "decision", 295, 215, L("Còn hàng?", "In stock?"), { h: 96 });
  b.add("supplier", "process", 560, 232, L("Đặt nhà cung cấp", "Order from supplier"));
  b.add("stock", "database", 50, 130, L("Kho hàng", "Inventory"));
  b.add("pack", "process", 290, 360, L("Đóng gói", "Pack order"));
  b.add("notify", "document", 290, 460, L("Gửi xác nhận", "Send confirmation"));
  b.add("end", "terminator", 300, 570, L("Kết thúc", "End"));
  b.link("start", "receive");
  b.link("receive", "check");
  b.link("check", "pack", { label: L("Có", "Yes") });
  b.link("check", "supplier", { label: L("Không", "No") });
  b.link("supplier", "pack", { style: "dashed" });
  b.link("receive", "stock", { style: "dashed", arrowEnd: false });
  b.link("pack", "notify");
  b.link("notify", "end");
  return {
    id: "flowchart",
    category: "flowchart",
    name: L("Quy trình xử lý đơn hàng", "Order processing flowchart"),
    desc: L("Luồng xử lý đơn hàng có bước kiểm tra tồn kho.", "Order flow with a stock check decision."),
    build: () => b.model
  };
}

function decisionTree(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("root", "decision", 360, 30, L("Ngân sách lớn?", "Big budget?"), { h: 92 });
  b.add("urgent", "decision", 120, 200, L("Cần triển khai gấp?", "Urgent?"), { h: 92 });
  b.add("standard", "process", 610, 216, L("Phương án tiết kiệm", "Lean plan"));
  b.add("premium", "terminator", 30, 390, L("Gói cao cấp", "Premium plan"), { w: 150 });
  b.add("balanced", "terminator", 200, 390, L("Gói tiêu chuẩn", "Standard plan"), { w: 150 });
  b.add("basic", "terminator", 600, 390, L("Gói cơ bản", "Basic plan"), { w: 150 });
  b.link("root", "urgent", { label: L("Có", "Yes") });
  b.link("root", "standard", { label: L("Không", "No") });
  b.link("urgent", "premium", { label: L("Có", "Yes") });
  b.link("urgent", "balanced", { label: L("Không", "No") });
  b.link("standard", "basic");
  return {
    id: "decisionTree",
    category: "flowchart",
    name: L("Cây quyết định", "Decision tree"),
    desc: L("Phân nhánh lựa chọn theo điều kiện.", "Branching choices based on conditions."),
    build: () => b.model
  };
}

function mindmap(lang) {
  const b = createBuilder(lang, { layoutDirection: "LR" });
  b.add("central", "circle", 400, 280, L("Ý tưởng trung tâm", "Central idea"), { w: 150, h: 150, fontSize: 15 });
  b.add("mkt", "roundRect", 90, 100, L("Tiếp thị", "Marketing"));
  b.add("product", "roundRect", 440, 60, L("Sản phẩm", "Product"));
  b.add("customer", "roundRect", 800, 140, L("Khách hàng", "Customers"));
  b.add("ops", "roundRect", 820, 440, L("Vận hành", "Operations"));
  b.add("finance", "roundRect", 450, 560, L("Tài chính", "Finance"));
  b.add("team", "roundRect", 80, 450, L("Đội ngũ", "Team"));
  b.add("features", "note", 640, 40, L("Tính năng mới", "New features"));
  b.add("survey", "note", 980, 240, L("Khảo sát người dùng", "User survey"));
  b.add("budget", "note", 650, 630, L("Ngân sách Q4", "Q4 budget"));
  for (const id of ["mkt", "product", "customer", "ops", "finance", "team"]) {
    b.link("central", id, { routing: "curved", arrowEnd: false });
  }
  b.link("product", "features", { routing: "curved", arrowEnd: false, style: "dashed" });
  b.link("customer", "survey", { routing: "curved", arrowEnd: false, style: "dashed" });
  b.link("finance", "budget", { routing: "curved", arrowEnd: false, style: "dashed" });
  return {
    id: "mindmap",
    category: "general",
    name: L("Sơ đồ tư duy", "Mind map"),
    desc: L("Ý tưởng trung tâm với các nhánh vệ tinh.", "A central idea with radiating branches."),
    build: () => b.model
  };
}

export function partOne(lang) {
  return [flowchart(lang), decisionTree(lang), mindmap(lang)];
}
