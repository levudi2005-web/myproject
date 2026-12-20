import { createBuilder, L } from "./templates-core.js";

function orgchart(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("ceo", "roundRect", 370, 30, L("Tổng giám đốc", "CEO"), { w: 170, h: 60 });
  b.add("cto", "roundRect", 130, 180, L("Giám đốc kỹ thuật", "CTO"), { w: 160 });
  b.add("cfo", "roundRect", 370, 180, L("Giám đốc tài chính", "CFO"), { w: 160 });
  b.add("coo", "roundRect", 610, 180, L("Giám đốc vận hành", "COO"), { w: 160 });
  b.add("dev", "rect", 40, 340, L("Lập trình viên", "Developer"), { w: 140, h: 54 });
  b.add("qa", "rect", 200, 340, L("Kiểm thử", "QA engineer"), { w: 140, h: 54 });
  b.add("accountant", "rect", 300, 340, L("Kế toán", "Accountant"), { w: 140, h: 54 });
  b.add("analyst", "rect", 460, 340, L("Phân tích tài chính", "Financial analyst"), { w: 150, h: 54 });
  b.add("support", "rect", 540, 340, L("Hỗ trợ khách hàng", "Support lead"), { w: 150, h: 54 });
  b.add("logistics", "rect", 700, 340, L("Điều phối", "Logistics"), { w: 140, h: 54 });
  b.link("ceo", "cto", { arrowEnd: false });
  b.link("ceo", "cfo", { arrowEnd: false });
  b.link("ceo", "coo", { arrowEnd: false });
  b.link("cto", "dev", { arrowEnd: false });
  b.link("cto", "qa", { arrowEnd: false });
  b.link("cfo", "accountant", { arrowEnd: false });
  b.link("cfo", "analyst", { arrowEnd: false });
  b.link("coo", "support", { arrowEnd: false });
  b.link("coo", "logistics", { arrowEnd: false });
  return {
    id: "orgchart",
    category: "general",
    name: L("Sơ đồ tổ chức", "Org chart"),
    desc: L("Cơ cấu phòng ban ba cấp.", "A three-level reporting structure."),
    build: () => b.model
  };
}

function network(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("internet", "cloud", 370, 24, L("Internet", "Internet"));
  b.add("firewall", "firewall", 383, 160, L("Tường lửa", "Firewall"));
  b.add("router", "router", 388, 270, L("Bộ định tuyến", "Router"));
  b.add("switch", "switchBox", 383, 380, L("Bộ chuyển mạch", "Switch"));
  b.add("web", "server", 130, 500, L("Máy chủ Web", "Web server"));
  b.add("db", "server", 370, 500, L("Máy chủ CSDL", "Database server"));
  b.add("files", "server", 610, 500, L("Máy chủ tệp", "File server"));
  b.add("ap", "router", 130, 640, L("Wi-Fi AP", "Wi-Fi AP"));
  b.add("printer", "rect", 370, 650, L("Máy in mạng", "Network printer"), { w: 130, h: 54 });
  b.add("laptop", "rect", 610, 650, L("Máy trạm", "Workstation"), { w: 140, h: 54 });
  const plain = { arrowEnd: false, routing: "orthogonal" };
  b.link("internet", "firewall", plain);
  b.link("firewall", "router", plain);
  b.link("router", "switch", plain);
  b.link("switch", "web", plain);
  b.link("switch", "db", plain);
  b.link("switch", "files", plain);
  b.link("switch", "ap", plain);
  b.link("switch", "printer", plain);
  b.link("switch", "laptop", plain);
  return {
    id: "network",
    category: "network",
    name: L("Sơ đồ mạng LAN", "LAN topology"),
    desc: L("Internet, tường lửa, router, switch và máy chủ.", "Internet, firewall, router, switch and servers."),
    build: () => b.model
  };
}

function usecase(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("customer", "actor", 70, 220, L("Khách hàng", "Customer"));
  b.add("admin", "actor", 830, 220, L("Quản trị viên", "Admin"));
  b.add("login", "usecase", 360, 50, L("Đăng nhập", "Log in"));
  b.add("browse", "usecase", 360, 150, L("Xem sản phẩm", "Browse products"));
  b.add("order", "usecase", 360, 250, L("Đặt hàng", "Place order"));
  b.add("manage", "usecase", 360, 350, L("Quản lý đơn hàng", "Manage orders"));
  const plain = { arrowEnd: false, routing: "straight" };
  b.link("customer", "login", plain);
  b.link("customer", "browse", plain);
  b.link("customer", "order", plain);
  b.link("admin", "login", plain);
  b.link("admin", "manage", plain);
  return {
    id: "usecase",
    category: "uml",
    name: L("UML Use Case", "UML use case"),
    desc: L("Tác nhân và các ca sử dụng chính.", "Actors and their main use cases."),
    build: () => b.model
  };
}

export function partTwo(lang) {
  return [orgchart(lang), network(lang), usecase(lang)];
}
