// Editable Chart Studio templates: real sample tables, saved charts and
// pre-built dashboards. All values are deterministic (no Math.random).

import { createTable, createColumn, createChartSpec, createDashboard, createWidget, CHART_FORMAT } from "./model.js";

function makeColumn(id, name, type) {
  return createColumn(name, type, id);
}

function makeTable(id, name, defs, rows) {
  return createTable(name, defs.map(([cid, cname, type]) => makeColumn(cid, cname, type)), rows, id);
}

function makeChart(id, spec) {
  return createChartSpec({ id, ...spec });
}

function makeProject(name, tables, charts, widgets) {
  const dashboard = createDashboard("Overview", { id: "dash_main", widgets });
  return {
    format: CHART_FORMAT,
    meta: { name },
    tables,
    activeTableId: tables[0].id,
    charts,
    activeChartId: charts[0].id,
    dashboards: [dashboard],
    activeDashboardId: dashboard.id
  };
}

function salesTemplate() {
  const table = makeTable(
    "t_sales",
    "Sales by region",
    [["c_month", "Month", "category"], ["c_region", "Region", "category"], ["c_revenue", "Revenue", "currency"], ["c_cost", "Cost", "currency"], ["c_target", "Target", "currency"]],
    [
      ["Jan", "North", 42000, 26000, 40000], ["Jan", "South", 31000, 21000, 33000],
      ["Feb", "North", 46500, 28000, 42000], ["Feb", "South", 34000, 22500, 34000],
      ["Mar", "North", 51000, 30000, 47000], ["Mar", "South", 39500, 25000, 38000],
      ["Apr", "North", 48800, 29200, 50000], ["Apr", "South", 41800, 26200, 40000],
      ["May", "North", 54200, 31800, 52000], ["May", "South", 45200, 28000, 43000],
      ["Jun", "North", 58900, 34000, 55000], ["Jun", "South", 49100, 30000, 46000]
    ]
  );
  const revenueByMonth = makeChart("ch_sales_month", {
    title: "Revenue by month", type: "barStacked", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_month", y: [{ col: "c_revenue", kind: "bar", axis: "left" }], series: "c_region", size: null },
    options: { palette: "usad", legend: { show: true, position: "bottom" }, series: { stack: true } }
  });
  const revenueByRegion = makeChart("ch_sales_region", {
    title: "Revenue share", type: "doughnut", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_region", y: [{ col: "c_revenue", kind: "bar", axis: "left" }], series: null, size: null },
    options: { palette: "usad" }
  });
  const revenueVsTarget = makeChart("ch_sales_target", {
    title: "Revenue vs target", type: "line", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_month", y: [{ col: "c_revenue", kind: "line", axis: "left" }, { col: "c_target", kind: "line", axis: "left" }], series: null, size: null },
    options: { palette: "ocean", series: { smooth: true, lineWidth: 2 } }
  });
  return makeProject("Sales dashboard", [table], [revenueByMonth, revenueByRegion, revenueVsTarget], [
    createWidget("kpi", { id: "kpi_revenue", x: 0, y: 0, w: 4, h: 4, config: { title: "Total revenue", tableId: table.id, columnId: "c_revenue", aggregation: "sum", prefix: "$", decimals: 0, compareMode: "none", sparkCategoryCol: "c_month", sparkValueCol: "c_revenue" } }),
    createWidget("kpi", { id: "kpi_target", x: 4, y: 0, w: 4, h: 4, config: { title: "Target (sum)", tableId: table.id, columnId: "c_target", aggregation: "sum", prefix: "$", decimals: 0, compareMode: "none" } }),
    createWidget("kpi", { id: "kpi_cost", x: 8, y: 0, w: 4, h: 4, config: { title: "Total cost", tableId: table.id, columnId: "c_cost", aggregation: "sum", prefix: "$", decimals: 0, compareMode: "none" } }),
    createWidget("chart", { id: "w_chart1", x: 0, y: 4, w: 8, h: 8, config: { chartId: revenueByMonth.id } }),
    createWidget("chart", { id: "w_chart2", x: 8, y: 4, w: 4, h: 8, config: { chartId: revenueByRegion.id } }),
    createWidget("chart", { id: "w_chart3", x: 0, y: 12, w: 12, h: 7, config: { chartId: revenueVsTarget.id } })
  ]);
}

function revenueTemplate() {
  const table = makeTable(
    "t_revenue",
    "Revenue analysis",
    [["c_month", "Month", "category"], ["c_revenue", "Revenue", "currency"], ["c_expense", "Expense", "currency"], ["c_profit", "Profit", "currency"]],
    [
      ["Jan", 78000, 52000, 26000], ["Feb", 82500, 54000, 28500], ["Mar", 91000, 57500, 33500],
      ["Apr", 88800, 56000, 32800], ["May", 96400, 60200, 36200], ["Jun", 103500, 63100, 40400]
    ]
  );
  const trend = makeChart("ch_rev_trend", {
    title: "Revenue and profit trend", type: "lineSmooth", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_month", y: [{ col: "c_revenue", kind: "line" }, { col: "c_profit", kind: "line" }], series: null, size: null },
    options: { palette: "ocean", series: { smooth: true, lineWidth: 3, symbolSize: 7 } }
  });
  const area = makeChart("ch_rev_area", {
    title: "Revenue composition", type: "areaStacked", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_month", y: [{ col: "c_profit", kind: "area" }, { col: "c_expense", kind: "area" }], series: null, size: null },
    options: { palette: "pastel", series: { stack: true } }
  });
  return makeProject("Revenue analysis", [table], [trend, area], [
    createWidget("kpi", { id: "kpi_rev", x: 0, y: 0, w: 4, h: 4, config: { title: "Total revenue", tableId: table.id, columnId: "c_revenue", aggregation: "sum", prefix: "$", compareMode: "target", target: 500000 } }),
    createWidget("kpi", { id: "kpi_profit", x: 4, y: 0, w: 4, h: 4, config: { title: "Total profit", tableId: table.id, columnId: "c_profit", aggregation: "sum", prefix: "$" } }),
    createWidget("kpi", { id: "kpi_margin", x: 8, y: 0, w: 4, h: 4, config: { title: "Average profit", tableId: table.id, columnId: "c_profit", aggregation: "avg", prefix: "$" } }),
    createWidget("chart", { id: "w_rev1", x: 0, y: 4, w: 12, h: 8, config: { chartId: trend.id } }),
    createWidget("chart", { id: "w_rev2", x: 0, y: 12, w: 12, h: 7, config: { chartId: area.id } })
  ]);
}

function productTemplate() {
  const table = makeTable(
    "t_products",
    "Product performance",
    [["c_product", "Product", "category"], ["c_category", "Category", "category"], ["c_units", "Units", "integer"], ["c_revenue", "Revenue", "currency"], ["c_rating", "Rating", "decimal"]],
    [
      ["Aurora", "Lighting", 320, 19200, 4.6], ["Beacon", "Lighting", 210, 14700, 4.2],
      ["Cloud", "Storage", 145, 21750, 4.4], ["Delta", "Audio", 260, 18200, 4.1],
      ["Echo", "Audio", 180, 14400, 3.9], ["Fjord", "Storage", 120, 21600, 4.7]
    ]
  );
  const bar = makeChart("ch_prod_units", {
    title: "Units sold by product", type: "barH", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_product", y: [{ col: "c_units", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  const treemap = makeChart("ch_prod_tree", {
    title: "Revenue by product", type: "treemap", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_product", y: [{ col: "c_revenue", kind: "bar" }], series: null, size: null },
    options: { palette: "ocean" }
  });
  const scatter = makeChart("ch_prod_scatter", {
    title: "Units vs revenue", type: "scatter", tableId: table.id, aggregation: "none",
    mapping: { x: "c_units", y: [{ col: "c_revenue", kind: "scatter" }], series: "c_category", size: null },
    options: { palette: "warm" }
  });
  return makeProject("Product performance", [table], [bar, treemap, scatter], [
    createWidget("kpi", { id: "kpi_units", x: 0, y: 0, w: 6, h: 4, config: { title: "Total units", tableId: table.id, columnId: "c_units", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_rating", x: 6, y: 0, w: 6, h: 4, config: { title: "Average rating", tableId: table.id, columnId: "c_rating", aggregation: "avg", decimals: 2 } }),
    createWidget("chart", { id: "w_p1", x: 0, y: 4, w: 6, h: 8, config: { chartId: bar.id } }),
    createWidget("chart", { id: "w_p2", x: 6, y: 4, w: 6, h: 8, config: { chartId: treemap.id } }),
    createWidget("chart", { id: "w_p3", x: 0, y: 12, w: 12, h: 7, config: { chartId: scatter.id } })
  ]);
}

function studentTemplate() {
  const table = makeTable(
    "t_students",
    "Student statistics",
    [["c_class", "Class", "category"], ["c_math", "Math", "decimal"], ["c_physics", "Physics", "decimal"], ["c_chem", "Chemistry", "decimal"], ["c_lit", "Literature", "decimal"]],
    [
      ["10A", 8.2, 7.9, 8.5, 7.4], ["10B", 7.6, 8.1, 7.8, 8.0], ["11A", 8.8, 8.4, 8.9, 7.9],
      ["11B", 7.9, 7.5, 8.0, 8.3], ["12A", 8.5, 8.9, 8.3, 8.1]
    ]
  );
  const bar = makeChart("ch_stu_bar", {
    title: "Average score by class", type: "bar", tableId: table.id, aggregation: "avg",
    mapping: { x: "c_class", y: [{ col: "c_math", kind: "bar" }, { col: "c_physics", kind: "bar" }, { col: "c_lit", kind: "bar" }], series: null, size: null },
    options: { palette: "nature" }
  });
  return makeProject("Student statistics", [table], [bar], [
    createWidget("kpi", { id: "kpi_math", x: 0, y: 0, w: 3, h: 4, config: { title: "Average Math", tableId: table.id, columnId: "c_math", aggregation: "avg", decimals: 2 } }),
    createWidget("kpi", { id: "kpi_physics", x: 3, y: 0, w: 3, h: 4, config: { title: "Average Physics", tableId: table.id, columnId: "c_physics", aggregation: "avg", decimals: 2 } }),
    createWidget("kpi", { id: "kpi_chem", x: 6, y: 0, w: 3, h: 4, config: { title: "Average Chemistry", tableId: table.id, columnId: "c_chem", aggregation: "avg", decimals: 2 } }),
    createWidget("kpi", { id: "kpi_lit", x: 9, y: 0, w: 3, h: 4, config: { title: "Average Literature", tableId: table.id, columnId: "c_lit", aggregation: "avg", decimals: 2 } }),
    createWidget("chart", { id: "w_stu1", x: 0, y: 4, w: 12, h: 8, config: { chartId: bar.id } })
  ]);
}

function surveyTemplate() {
  const table = makeTable(
    "t_survey",
    "Survey responses",
    [["c_dept", "Department", "category"], ["c_question", "Question", "category"], ["c_score", "Score", "integer"], ["c_responses", "Responses", "integer"]],
    [
      ["Sales", "Satisfaction", 4, 48], ["Sales", "Workload", 3, 48],
      ["Marketing", "Satisfaction", 4, 32], ["Marketing", "Workload", 4, 32],
      ["Engineering", "Satisfaction", 5, 64], ["Engineering", "Workload", 3, 64],
      ["Support", "Satisfaction", 4, 40], ["Support", "Workload", 5, 40]
    ]
  );
  const bar = makeChart("ch_survey_bar", {
    title: "Average score by department", type: "bar", tableId: table.id, aggregation: "avg",
    mapping: { x: "c_dept", y: [{ col: "c_score", kind: "bar" }], series: "c_question", size: null },
    options: { palette: "pastel" }
  });
  const pie = makeChart("ch_survey_pie", {
    title: "Responses by department", type: "pie", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_dept", y: [{ col: "c_responses", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  return makeProject("Survey analysis", [table], [bar, pie], [
    createWidget("chart", { id: "w_s1", x: 0, y: 0, w: 8, h: 8, config: { chartId: bar.id } }),
    createWidget("chart", { id: "w_s2", x: 8, y: 0, w: 4, h: 8, config: { chartId: pie.id } })
  ]);
}

function websiteTemplate() {
  const dates = ["2024-03-01", "2024-03-02", "2024-03-03", "2024-03-04", "2024-03-05", "2024-03-06", "2024-03-07"];
  const visits = [820, 940, 1120, 1050, 1320, 1180, 1460];
  const signups = [42, 55, 61, 58, 74, 66, 88];
  const pageViews = [2100, 2450, 2890, 2760, 3320, 3040, 3680];
  const table = makeTable(
    "t_web",
    "Website analytics",
    [["c_date", "Date", "date"], ["c_visits", "Visits", "integer"], ["c_signups", "Signups", "integer"], ["c_views", "Page views", "integer"]],
    dates.map((date, i) => [date, visits[i], signups[i], pageViews[i]])
  );
  const line = makeChart("ch_web_line", {
    title: "Traffic trend", type: "lineSmooth", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_date", y: [{ col: "c_visits", kind: "line" }, { col: "c_signups", kind: "line" }], series: null, size: null },
    options: { palette: "usad", series: { smooth: true, lineWidth: 2 } }
  });
  const calendar = makeChart("ch_web_cal", {
    title: "Visits calendar", type: "calendar", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_date", y: [{ col: "c_views", kind: "bar" }], series: null, size: null },
    options: { palette: "ocean" }
  });
  return makeProject("Website analytics", [table], [line, calendar], [
    createWidget("kpi", { id: "kpi_visits", x: 0, y: 0, w: 4, h: 4, config: { title: "Total visits", tableId: table.id, columnId: "c_visits", aggregation: "sum", sparkCategoryCol: "c_date", sparkValueCol: "c_visits" } }),
    createWidget("kpi", { id: "kpi_signups", x: 4, y: 0, w: 4, h: 4, config: { title: "Total signups", tableId: table.id, columnId: "c_signups", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_views", x: 8, y: 0, w: 4, h: 4, config: { title: "Page views", tableId: table.id, columnId: "c_views", aggregation: "sum" } }),
    createWidget("chart", { id: "w_w1", x: 0, y: 4, w: 6, h: 8, config: { chartId: line.id } }),
    createWidget("chart", { id: "w_w2", x: 6, y: 4, w: 6, h: 8, config: { chartId: calendar.id } })
  ]);
}

function financialTemplate() {
  const table = makeTable(
    "t_finance",
    "Financial overview",
    [["c_day", "Date", "date"], ["c_open", "Open", "decimal"], ["c_high", "High", "decimal"], ["c_low", "Low", "decimal"], ["c_close", "Close", "decimal"], ["c_volume", "Volume", "integer"]],
    [
      ["2024-01-02", 102.5, 106.2, 101.3, 105.1, 12000], ["2024-01-03", 105.2, 108.0, 104.0, 106.8, 13500],
      ["2024-01-04", 106.9, 108.4, 103.8, 104.6, 15000], ["2024-01-05", 104.5, 109.2, 104.1, 108.6, 17200],
      ["2024-01-08", 108.8, 112.5, 108.0, 111.7, 19500], ["2024-01-09", 111.6, 113.1, 109.4, 110.2, 16800]
    ]
  );
  const candle = makeChart("ch_fin_candle", {
    title: "Price candles", type: "candlestick", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_day", y: [{ col: "c_open", kind: "bar" }, { col: "c_high", kind: "bar" }, { col: "c_low", kind: "bar" }, { col: "c_close", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  const volume = makeChart("ch_fin_vol", {
    title: "Trading volume", type: "bar", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_day", y: [{ col: "c_volume", kind: "bar" }], series: null, size: null },
    options: { palette: "mono" }
  });
  return makeProject("Financial overview", [table], [candle, volume], [
    createWidget("kpi", { id: "kpi_close", x: 0, y: 0, w: 4, h: 4, config: { title: "Last close", tableId: table.id, columnId: "c_close", aggregation: "avg", decimals: 2 } }),
    createWidget("kpi", { id: "kpi_high", x: 4, y: 0, w: 4, h: 4, config: { title: "Highest price", tableId: table.id, columnId: "c_high", aggregation: "max", decimals: 2 } }),
    createWidget("kpi", { id: "kpi_volume", x: 8, y: 0, w: 4, h: 4, config: { title: "Total volume", tableId: table.id, columnId: "c_volume", aggregation: "sum" } }),
    createWidget("chart", { id: "w_f1", x: 0, y: 4, w: 12, h: 8, config: { chartId: candle.id } }),
    createWidget("chart", { id: "w_f2", x: 0, y: 12, w: 12, h: 6, config: { chartId: volume.id } })
  ]);
}

function expenseTemplate() {
  const table = makeTable(
    "t_expenses",
    "Expense dashboard",
    [["c_category", "Category", "category"], ["c_budget", "Budget", "currency"], ["c_actual", "Actual", "currency"]],
    [
      ["Salaries", 120000, 118500], ["Marketing", 40000, 46300], ["Cloud", 32000, 28700],
      ["Office", 18000, 19100], ["Travel", 15000, 9800], ["Software", 12000, 13400]
    ]
  );
  const bullet = makeChart("ch_exp_bullet", {
    title: "Budget vs actual", type: "bullet", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_category", y: [{ col: "c_actual", kind: "bar" }, { col: "c_budget", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  const pie = makeChart("ch_exp_pie", {
    title: "Actual expenses", type: "doughnut", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_category", y: [{ col: "c_actual", kind: "bar" }], series: null, size: null },
    options: { palette: "warm" }
  });
  return makeProject("Expense dashboard", [table], [bullet, pie], [
    createWidget("kpi", { id: "kpi_budget", x: 0, y: 0, w: 6, h: 4, config: { title: "Total budget", tableId: table.id, columnId: "c_budget", aggregation: "sum", prefix: "$", compareMode: "target", target: 220000 } }),
    createWidget("kpi", { id: "kpi_actual", x: 6, y: 0, w: 6, h: 4, config: { title: "Total actual", tableId: table.id, columnId: "c_actual", aggregation: "sum", prefix: "$" } }),
    createWidget("chart", { id: "w_e1", x: 0, y: 4, w: 7, h: 8, config: { chartId: bullet.id } }),
    createWidget("chart", { id: "w_e2", x: 7, y: 4, w: 5, h: 8, config: { chartId: pie.id } })
  ]);
}

function inventoryTemplate() {
  const table = makeTable(
    "t_inventory",
    "Inventory overview",
    [["c_product", "Product", "category"], ["c_warehouse", "Warehouse", "category"], ["c_stock", "Stock", "integer"], ["c_reorder", "Reorder level", "integer"]],
    [
      ["Aurora", "North", 480, 300], ["Beacon", "North", 120, 250], ["Cloud", "South", 310, 200],
      ["Delta", "South", 90, 180], ["Echo", "West", 260, 200], ["Fjord", "West", 520, 300]
    ]
  );
  const bar = makeChart("ch_inv_bar", {
    title: "Stock by product", type: "bar", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_product", y: [{ col: "c_stock", kind: "bar" }, { col: "c_reorder", kind: "bar" }], series: null, size: null },
    options: { palette: "nature" }
  });
  const pie = makeChart("ch_inv_pie", {
    title: "Stock by warehouse", type: "pie", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_warehouse", y: [{ col: "c_stock", kind: "bar" }], series: null, size: null },
    options: { palette: "pastel" }
  });
  return makeProject("Inventory overview", [table], [bar, pie], [
    createWidget("kpi", { id: "kpi_stock", x: 0, y: 0, w: 4, h: 4, config: { title: "Total stock", tableId: table.id, columnId: "c_stock", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_min", x: 4, y: 0, w: 4, h: 4, config: { title: "Lowest stock", tableId: table.id, columnId: "c_stock", aggregation: "min" } }),
    createWidget("kpi", { id: "kpi_reorder", x: 8, y: 0, w: 4, h: 4, config: { title: "Total reorder level", tableId: table.id, columnId: "c_reorder", aggregation: "sum" } }),
    createWidget("chart", { id: "w_i1", x: 0, y: 4, w: 8, h: 8, config: { chartId: bar.id } }),
    createWidget("chart", { id: "w_i2", x: 8, y: 4, w: 4, h: 8, config: { chartId: pie.id } }),
    createWidget("table", { id: "w_i3", x: 0, y: 12, w: 12, h: 6, config: { tableId: table.id } })
  ]);
}

function projectTemplate() {
  const table = makeTable(
    "t_project",
    "Project progress",
    [["c_task", "Task", "category"], ["c_owner", "Owner", "category"], ["c_start", "Start", "date"], ["c_end", "End", "date"], ["c_progress", "Progress", "percentage"]],
    [
      ["Research", "Ana", "2024-03-01", "2024-03-08", 100], ["Design", "Binh", "2024-03-06", "2024-03-16", 80],
      ["Backend", "Chi", "2024-03-12", "2024-03-28", 55], ["Frontend", "Dung", "2024-03-18", "2024-04-02", 30],
      ["Testing", "Em", "2024-03-28", "2024-04-08", 10], ["Launch", "Ana", "2024-04-08", "2024-04-10", 0]
    ]
  );
  const gantt = makeChart("ch_proj_gantt", {
    title: "Project timeline", type: "gantt", tableId: table.id, aggregation: "none",
    mapping: { x: "c_task", y: [{ col: "c_start", kind: "bar" }, { col: "c_end", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  const progress = makeChart("ch_proj_progress", {
    title: "Task progress", type: "progress", tableId: table.id, aggregation: "avg",
    mapping: { x: "c_task", y: [{ col: "c_progress", kind: "bar" }], series: null, size: null },
    options: { palette: "ocean" }
  });
  return makeProject("Project progress", [table], [gantt, progress], [
    createWidget("kpi", { id: "kpi_progress", x: 0, y: 0, w: 4, h: 4, config: { title: "Average progress", tableId: table.id, columnId: "c_progress", aggregation: "avg", percentage: true, decimals: 1 } }),
    createWidget("kpi", { id: "kpi_tasks", x: 4, y: 0, w: 4, h: 4, config: { title: "Tasks", tableId: table.id, columnId: "", aggregation: "count" } }),
    createWidget("chart", { id: "w_pr1", x: 0, y: 4, w: 12, h: 8, config: { chartId: gantt.id } }),
    createWidget("chart", { id: "w_pr2", x: 0, y: 12, w: 12, h: 7, config: { chartId: progress.id } })
  ]);
}

function marketingTemplate() {
  const table = makeTable(
    "t_marketing",
    "Marketing analytics",
    [["c_channel", "Channel", "category"], ["c_month", "Month", "category"], ["c_spend", "Spend", "currency"], ["c_leads", "Leads", "integer"], ["c_conversions", "Conversions", "integer"]],
    [
      ["Search", "Jan", 12000, 420, 96], ["Search", "Feb", 13500, 455, 108], ["Search", "Mar", 15000, 502, 121],
      ["Social", "Jan", 9000, 310, 54], ["Social", "Feb", 9800, 342, 63], ["Social", "Mar", 11200, 388, 72],
      ["Email", "Jan", 3000, 190, 48], ["Email", "Feb", 3200, 204, 56], ["Email", "Mar", 3500, 221, 61],
      ["Referral", "Jan", 2000, 120, 36], ["Referral", "Feb", 2200, 132, 41], ["Referral", "Mar", 2400, 148, 49]
    ]
  );
  const combo = makeChart("ch_mkt_combo", {
    title: "Spend and leads by channel", type: "combo", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_channel", y: [{ col: "c_spend", kind: "bar", axis: "left" }, { col: "c_leads", kind: "line", axis: "right" }], series: null, size: null },
    options: { palette: "usad", series: { lineWidth: 2 } }
  });
  const bubble = makeChart("ch_mkt_bubble", {
    title: "Leads vs conversions", type: "bubble", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_leads", y: [{ col: "c_conversions", kind: "scatter" }], series: "c_channel", size: "c_spend" },
    options: { palette: "warm" }
  });
  const funnel = makeChart("ch_mkt_funnel", {
    title: "Leads by channel", type: "funnel", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_channel", y: [{ col: "c_leads", kind: "bar" }], series: null, size: null },
    options: { palette: "ocean" }
  });
  return makeProject("Marketing analytics", [table], [combo, bubble, funnel], [
    createWidget("kpi", { id: "kpi_spend", x: 0, y: 0, w: 4, h: 4, config: { title: "Total spend", tableId: table.id, columnId: "c_spend", aggregation: "sum", prefix: "$" } }),
    createWidget("kpi", { id: "kpi_leads", x: 4, y: 0, w: 4, h: 4, config: { title: "Total leads", tableId: table.id, columnId: "c_leads", aggregation: "sum", sparkCategoryCol: "c_month", sparkValueCol: "c_leads" } }),
    createWidget("kpi", { id: "kpi_conv", x: 8, y: 0, w: 4, h: 4, config: { title: "Conversions", tableId: table.id, columnId: "c_conversions", aggregation: "sum" } }),
    createWidget("chart", { id: "w_m1", x: 0, y: 4, w: 8, h: 8, config: { chartId: combo.id } }),
    createWidget("chart", { id: "w_m2", x: 8, y: 4, w: 4, h: 8, config: { chartId: funnel.id } }),
    createWidget("chart", { id: "w_m3", x: 0, y: 12, w: 12, h: 8, config: { chartId: bubble.id } })
  ]);
}

function clinicTemplate() {
  const table = makeTable(
    "t_clinic",
    "Clinic operations",
    [["c_department", "Department", "category"], ["c_month", "Month", "category"], ["c_patients", "Patients", "integer"], ["c_revenue", "Revenue", "currency"], ["c_satisfaction", "Satisfaction", "decimal"]],
    [
      ["Cardiology", "Jan", 420, 82000, 4.6], ["Cardiology", "Feb", 445, 86500, 4.7], ["Cardiology", "Mar", 468, 91200, 4.7],
      ["Pediatrics", "Jan", 510, 54000, 4.8], ["Pediatrics", "Feb", 532, 56800, 4.8], ["Pediatrics", "Mar", 548, 58900, 4.9],
      ["Orthopedics", "Jan", 310, 74000, 4.4], ["Orthopedics", "Feb", 328, 78200, 4.5], ["Orthopedics", "Mar", 342, 81400, 4.5],
      ["Dermatology", "Jan", 260, 41000, 4.6], ["Dermatology", "Feb", 274, 43200, 4.6], ["Dermatology", "Mar", 289, 45600, 4.7]
    ]
  );
  const patients = makeChart("ch_clinic_patients", {
    title: "Patients by department", type: "barStacked", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_department", y: [{ col: "c_patients", kind: "bar" }], series: "c_month", size: null },
    options: { palette: "corporate", legend: { show: true, position: "bottom" }, series: { stack: true } }
  });
  const revenue = makeChart("ch_clinic_revenue", {
    title: "Revenue share", type: "doughnut", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_department", y: [{ col: "c_revenue", kind: "bar" }], series: null, size: null },
    options: { palette: "candy" }
  });
  const satisfaction = makeChart("ch_clinic_sat", {
    title: "Satisfaction trend", type: "lineSmooth", tableId: table.id, aggregation: "avg",
    mapping: { x: "c_month", y: [{ col: "c_satisfaction", kind: "line" }], series: null, size: null },
    options: { palette: "ocean", series: { smooth: true, lineWidth: 2 } }
  });
  return makeProject("Clinic operations", [table], [patients, revenue, satisfaction], [
    createWidget("kpi", { id: "kpi_clinic_patients", x: 0, y: 0, w: 4, h: 4, config: { title: "Total patients", tableId: table.id, columnId: "c_patients", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_clinic_revenue", x: 4, y: 0, w: 4, h: 4, config: { title: "Total revenue", tableId: table.id, columnId: "c_revenue", aggregation: "sum", prefix: "$" } }),
    createWidget("kpi", { id: "kpi_clinic_sat", x: 8, y: 0, w: 4, h: 4, config: { title: "Average satisfaction", tableId: table.id, columnId: "c_satisfaction", aggregation: "avg", decimals: 2 } }),
    createWidget("chart", { id: "w_clinic1", x: 0, y: 4, w: 8, h: 8, config: { chartId: patients.id } }),
    createWidget("chart", { id: "w_clinic2", x: 8, y: 4, w: 4, h: 8, config: { chartId: revenue.id } }),
    createWidget("chart", { id: "w_clinic3", x: 0, y: 12, w: 12, h: 6, config: { chartId: satisfaction.id } })
  ]);
}

function energyTemplate() {
  const table = makeTable(
    "t_energy",
    "Energy generation",
    [["c_quarter", "Quarter", "category"], ["c_source", "Source", "category"], ["c_generation", "Generation (GWh)", "decimal"], ["c_capacity", "Capacity (GW)", "decimal"]],
    [
      ["Q1", "Solar", 420, 12.5], ["Q1", "Wind", 610, 18.2], ["Q1", "Hydro", 880, 22.4], ["Q1", "Gas", 1250, 26.0],
      ["Q2", "Solar", 680, 13.1], ["Q2", "Wind", 540, 18.6], ["Q2", "Hydro", 940, 22.4], ["Q2", "Gas", 1180, 26.0],
      ["Q3", "Solar", 810, 13.8], ["Q3", "Wind", 590, 19.0], ["Q3", "Hydro", 1020, 22.4], ["Q3", "Gas", 1120, 25.8],
      ["Q4", "Solar", 510, 14.2], ["Q4", "Wind", 720, 19.8], ["Q4", "Hydro", 860, 22.4], ["Q4", "Gas", 1310, 25.8]
    ]
  );
  const mix = makeChart("ch_energy_mix", {
    title: "Generation mix by quarter", type: "areaStacked", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_quarter", y: [{ col: "c_generation", kind: "area" }], series: "c_source", size: null },
    options: { palette: "forest", legend: { show: true, position: "bottom" }, series: { stack: true } }
  });
  const share = makeChart("ch_energy_share", {
    title: "Source share", type: "sunburst", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_source", y: [{ col: "c_generation", kind: "bar" }], series: null, size: null },
    options: { palette: "nature" }
  });
  const heat = makeChart("ch_energy_heat", {
    title: "Quarter × source heatmap", type: "heatmap", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_quarter", y: [{ col: "c_generation", kind: "bar" }], series: "c_source", size: null },
    options: { palette: "ocean" }
  });
  return makeProject("Energy mix overview", [table], [mix, share, heat], [
    createWidget("kpi", { id: "kpi_energy_total", x: 0, y: 0, w: 4, h: 4, config: { title: "Total generation", tableId: table.id, columnId: "c_generation", aggregation: "sum", suffix: " GWh" } }),
    createWidget("kpi", { id: "kpi_energy_cap", x: 4, y: 0, w: 4, h: 4, config: { title: "Average capacity", tableId: table.id, columnId: "c_capacity", aggregation: "avg", decimals: 1, suffix: " GW" } }),
    createWidget("kpi", { id: "kpi_energy_max", x: 8, y: 0, w: 4, h: 4, config: { title: "Peak generation", tableId: table.id, columnId: "c_generation", aggregation: "max", suffix: " GWh" } }),
    createWidget("chart", { id: "w_energy1", x: 0, y: 4, w: 8, h: 8, config: { chartId: mix.id } }),
    createWidget("chart", { id: "w_energy2", x: 8, y: 4, w: 4, h: 8, config: { chartId: share.id } }),
    createWidget("chart", { id: "w_energy3", x: 0, y: 12, w: 12, h: 7, config: { chartId: heat.id } })
  ]);
}

function logisticsTemplate() {
  const table = makeTable(
    "t_logistics",
    "Logistics performance",
    [["c_carrier", "Carrier", "category"], ["c_region", "Region", "category"], ["c_month", "Month", "category"], ["c_shipments", "Shipments", "integer"], ["c_onTime", "On-time %", "percentage"], ["c_cost", "Cost", "currency"]],
    [
      ["SwiftLine", "North", "Jan", 1240, 96, 18200], ["SwiftLine", "North", "Feb", 1310, 97, 18900],
      ["SwiftLine", "South", "Jan", 980, 94, 15400], ["SwiftLine", "South", "Feb", 1040, 95, 16100],
      ["BlueRoute", "North", "Jan", 880, 92, 14800], ["BlueRoute", "North", "Feb", 940, 93, 15200],
      ["BlueRoute", "South", "Jan", 1120, 91, 17600], ["BlueRoute", "South", "Feb", 1180, 93, 18100],
      ["MetroExpress", "West", "Jan", 760, 98, 13500], ["MetroExpress", "West", "Feb", 820, 98, 14100],
      ["MetroExpress", "East", "Jan", 690, 97, 12900], ["MetroExpress", "East", "Feb", 740, 98, 13300]
    ]
  );
  const trend = makeChart("ch_log_trend", {
    title: "Shipments by month", type: "line", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_month", y: [{ col: "c_shipments", kind: "line" }], series: "c_carrier", size: null },
    options: { palette: "corporate", series: { lineWidth: 3, symbolSize: 7 } }
  });
  const cost = makeChart("ch_log_cost", {
    title: "Cost by region", type: "barH", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_region", y: [{ col: "c_cost", kind: "bar" }], series: null, size: null },
    options: { palette: "warm" }
  });
  const scatter = makeChart("ch_log_scatter", {
    title: "On-time vs cost", type: "scatter", tableId: table.id, aggregation: "none",
    mapping: { x: "c_onTime", y: [{ col: "c_cost", kind: "scatter" }], series: "c_carrier", size: null },
    options: { palette: "neon" }
  });
  return makeProject("Logistics performance", [table], [trend, cost, scatter], [
    createWidget("kpi", { id: "kpi_log_ship", x: 0, y: 0, w: 4, h: 4, config: { title: "Total shipments", tableId: table.id, columnId: "c_shipments", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_log_ontime", x: 4, y: 0, w: 4, h: 4, config: { title: "Average on-time", tableId: table.id, columnId: "c_onTime", aggregation: "avg", decimals: 1, suffix: "%" } }),
    createWidget("kpi", { id: "kpi_log_cost", x: 8, y: 0, w: 4, h: 4, config: { title: "Total cost", tableId: table.id, columnId: "c_cost", aggregation: "sum", prefix: "$" } }),
    createWidget("chart", { id: "w_log1", x: 0, y: 4, w: 8, h: 8, config: { chartId: trend.id } }),
    createWidget("chart", { id: "w_log2", x: 8, y: 4, w: 4, h: 8, config: { chartId: cost.id } }),
    createWidget("chart", { id: "w_log3", x: 0, y: 12, w: 12, h: 7, config: { chartId: scatter.id } })
  ]);
}

function hrTemplate() {
  const table = makeTable(
    "t_hr",
    "People metrics",
    [["c_team", "Team", "category"], ["c_quarter", "Quarter", "category"], ["c_headcount", "Headcount", "integer"], ["c_hires", "New hires", "integer"], ["c_attrition", "Attrition %", "percentage"]],
    [
      ["Engineering", "Q1", 84, 12, 4.8], ["Engineering", "Q2", 92, 14, 5.2], ["Engineering", "Q3", 99, 11, 4.6],
      ["Design", "Q1", 24, 4, 4.2], ["Design", "Q2", 26, 3, 3.8], ["Design", "Q3", 28, 5, 3.5],
      ["Sales", "Q1", 58, 9, 9.1], ["Sales", "Q2", 61, 7, 8.4], ["Sales", "Q3", 66, 10, 7.9],
      ["Support", "Q1", 42, 6, 7.6], ["Support", "Q2", 45, 5, 7.1], ["Support", "Q3", 47, 6, 6.8]
    ]
  );
  const headcount = makeChart("ch_hr_head", {
    title: "Headcount by team", type: "bar", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_team", y: [{ col: "c_headcount", kind: "bar" }], series: "c_quarter", size: null },
    options: { palette: "candy", legend: { show: true, position: "bottom" } }
  });
  const attrition = makeChart("ch_hr_attr", {
    title: "Attrition by quarter", type: "lineSmooth", tableId: table.id, aggregation: "avg",
    mapping: { x: "c_quarter", y: [{ col: "c_attrition", kind: "line" }], series: null, size: null },
    options: { palette: "sunset", series: { smooth: true, lineWidth: 3 } }
  });
  const hires = makeChart("ch_hr_hires", {
    title: "New hires by team", type: "pie", tableId: table.id, aggregation: "sum",
    mapping: { x: "c_team", y: [{ col: "c_hires", kind: "bar" }], series: null, size: null },
    options: { palette: "usad" }
  });
  return makeProject("People & HR dashboard", [table], [headcount, attrition, hires], [
    createWidget("kpi", { id: "kpi_hr_head", x: 0, y: 0, w: 4, h: 4, config: { title: "Total headcount", tableId: table.id, columnId: "c_headcount", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_hr_hires", x: 4, y: 0, w: 4, h: 4, config: { title: "Total hires", tableId: table.id, columnId: "c_hires", aggregation: "sum" } }),
    createWidget("kpi", { id: "kpi_hr_attr", x: 8, y: 0, w: 4, h: 4, config: { title: "Average attrition", tableId: table.id, columnId: "c_attrition", aggregation: "avg", decimals: 1, suffix: "%" } }),
    createWidget("chart", { id: "w_hr1", x: 0, y: 4, w: 8, h: 8, config: { chartId: headcount.id } }),
    createWidget("chart", { id: "w_hr2", x: 8, y: 4, w: 4, h: 8, config: { chartId: hires.id } }),
    createWidget("chart", { id: "w_hr3", x: 0, y: 12, w: 12, h: 6, config: { chartId: attrition.id } })
  ]);
}

const TEMPLATES = [
  { id: "salesDashboard", nameKey: "template.salesDashboard", build: salesTemplate },
  { id: "revenueAnalysis", nameKey: "template.revenueAnalysis", build: revenueTemplate },
  { id: "productPerformance", nameKey: "template.productPerformance", build: productTemplate },
  { id: "studentStatistics", nameKey: "template.studentStatistics", build: studentTemplate },
  { id: "surveyAnalysis", nameKey: "template.surveyAnalysis", build: surveyTemplate },
  { id: "websiteAnalytics", nameKey: "template.websiteAnalytics", build: websiteTemplate },
  { id: "financialOverview", nameKey: "template.financialOverview", build: financialTemplate },
  { id: "expenseDashboard", nameKey: "template.expenseDashboard", build: expenseTemplate },
  { id: "inventoryOverview", nameKey: "template.inventoryOverview", build: inventoryTemplate },
  { id: "projectProgress", nameKey: "template.projectProgress", build: projectTemplate },
  { id: "marketingAnalytics", nameKey: "template.marketingAnalytics", build: marketingTemplate },
  { id: "clinicDashboard", nameKey: "template.clinicDashboard", build: clinicTemplate },
  { id: "energyOverview", nameKey: "template.energyOverview", build: energyTemplate },
  { id: "logisticsDashboard", nameKey: "template.logisticsDashboard", build: logisticsTemplate },
  { id: "hrDashboard", nameKey: "template.hrDashboard", build: hrTemplate }
];

export function getTemplateList() {
  return TEMPLATES.map((template) => ({ id: template.id, nameKey: template.nameKey }));
}

export function buildChartTemplate(id) {
  const template = TEMPLATES.find((item) => item.id === id);
  return template ? template.build() : null;
}




