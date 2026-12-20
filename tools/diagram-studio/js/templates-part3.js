import { createBuilder, L } from "./templates-core.js";

function classDiagram(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("user", "classBox", 70, 40, L("Người dùng", "User"), { h: 112 });
  b.add("order", "classBox", 360, 40, L("Đơn hàng", "Order"), { h: 112 });
  b.add("product", "classBox", 650, 40, L("Sản phẩm", "Product"), { h: 112 });
  b.add("payment", "classBox", 360, 250, L("Thanh toán", "Payment"), { h: 112 });
  b.add("category", "classBox", 650, 250, L("Danh mục", "Category"), { h: 112 });
  b.link("order", "user");
  b.link("order", "product");
  b.link("payment", "order");
  b.link("product", "category");
  return {
    id: "classDiagram",
    category: "uml",
    name: L("UML Class", "UML class diagram"),
    desc: L("Các lớp thực thể và quan hệ giữa chúng.", "Entity classes and their relationships."),
    build: () => b.model
  };
}

function bpmn(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("start", "bpmnStart", 340, 30, L("Bắt đầu", "Start"));
  b.add("submit", "bpmnTask", 320, 130, L("Gửi yêu cầu", "Submit request"));
  b.add("gateway", "bpmnGateway", 353, 240, L("Duyệt?", "Approved?"));
  b.add("revise", "bpmnTask", 590, 240, L("Bổ sung hồ sơ", "Revise request"));
  b.add("approve", "bpmnTask", 320, 380, L("Phê duyệt", "Approve"));
  b.add("update", "bpmnSubprocess", 315, 490, L("Cập nhật hệ thống", "Update system"));
  b.add("end", "bpmnEnd", 340, 600, L("Kết thúc", "End"));
  b.link("start", "submit");
  b.link("submit", "gateway");
  b.link("gateway", "approve", { label: L("Có", "Yes") });
  b.link("gateway", "revise", { label: L("Không", "No") });
  b.link("revise", "submit", { routing: "curved", style: "dashed" });
  b.link("approve", "update");
  b.link("update", "end");
  return {
    id: "bpmn",
    category: "bpmn",
    name: L("BPMN phê duyệt", "BPMN approval process"),
    desc: L("Quy trình phê duyệt có cổng rẽ nhánh.", "An approval flow with an exclusive gateway."),
    build: () => b.model
  };
}

function cloud(lang) {
  const b = createBuilder(lang, { layoutDirection: "TB" });
  b.add("users", "cloud", 370, 20, L("Người dùng", "Users"));
  b.add("firewall", "firewall", 383, 160, L("Tường lửa", "Firewall"));
  b.add("lb", "rect", 363, 270, L("Cân bằng tải", "Load balancer"), { w: 170, h: 58 });
  b.add("web1", "server", 150, 410, L("Web 1", "Web node 1"));
  b.add("web2", "server", 380, 410, L("Web 2", "Web node 2"));
  b.add("db", "database", 380, 550, L("Cơ sở dữ liệu", "Database"));
  b.add("storage", "rect", 150, 560, L("Lưu trữ tệp", "Object storage"), { w: 150, h: 60 });
  const plain = { arrowEnd: false, routing: "orthogonal" };
  b.link("users", "firewall", plain);
  b.link("firewall", "lb", { ...plain, label: "HTTPS" });
  b.link("lb", "web1", plain);
  b.link("lb", "web2", plain);
  b.link("web1", "db", plain);
  b.link("web2", "db", plain);
  b.link("web1", "storage", plain);
  return {
    id: "cloud",
    category: "network",
    name: L("Kiến trúc đám mây", "Cloud architecture"),
    desc: L("Cân bằng tải, cụm Web, CSDL và lưu trữ.", "Load balancer, web tier, database and storage."),
    build: () => b.model
  };
}

function roadmap(lang) {
  const b = createBuilder(lang, { layoutDirection: "LR" });
  b.add("m1", "circle", 70, 160, L("Khởi động", "Kickoff"), { w: 96, h: 96 });
  b.add("p1", "roundRect", 40, 320, L("Khảo sát", "Research"));
  b.add("p2", "roundRect", 240, 320, L("Thiết kế", "Design"));
  b.add("p3", "roundRect", 440, 320, L("Phát triển", "Develop"));
  b.add("p4", "roundRect", 640, 320, L("Kiểm thử", "Test"));
  b.add("p5", "roundRect", 840, 320, L("Phát hành", "Launch"));
  b.add("m2", "circle", 864, 160, L("Hoàn thành", "Release"), { w: 96, h: 96 });
  b.link("m1", "p1", { routing: "orthogonal", arrowEnd: false });
  b.link("p1", "p2");
  b.link("p2", "p3");
  b.link("p3", "p4");
  b.link("p4", "p5");
  b.link("p5", "m2", { routing: "orthogonal", arrowEnd: false });
  return {
    id: "roadmap",
    category: "general",
    name: L("Lộ trình dự án", "Project roadmap"),
    desc: L("Các giai đoạn chính từ khởi động đến phát hành.", "Key phases from kickoff to release."),
    build: () => b.model
  };
}

export function partThree(lang) {
  return [classDiagram(lang), bpmn(lang), cloud(lang), roadmap(lang)];
}
