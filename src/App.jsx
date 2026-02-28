import { useState, useCallback, useMemo } from "react";
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from "recharts";

// ─── CATEGORY RULES ────────────────────────────────────────────────────────────
const CATEGORY_RULES = [
  { category: "Food & Dining", keywords: ["ya kun","deliveroo","grab food","foodpanda","salad stop","tori-q","kopitiam","koufu","ibu sarah","cheerfulgoat","wokman","collin","mcdonald","mcd","macs","chengdu bowl","kebab","kebuke","breadtalk","bakery","edith patisserie","folkyard","rubicon","geylang","shiok burger","fairprice group hawker","fairprice hawker","starbucks","toastbox","bengawan","old chang kee","mr bean","subway","kfc","burger king","pizza","sushi","ramen","noodle","cafe","coffee","hawker","eatery","restaurant","diner","bistro","grb*","softpay*kebuke","bakerycuisinexasq","wokman","kopitiam fp","ijooz","grb*"], color: "#F97316" },
  { category: "Groceries", keywords: ["fairprice","cold storage","giant","sheng siong","scoop wholefoods","little farms","ntuc","don don donki","meidi-ya"], color: "#22C55E" },
  { category: "Transport", keywords: ["grab","gojek","comfort","smrt","ez-link","transit","bus","mrt","taxi","uber","tada","ryde","cdg","bluecab","prime taxi"], color: "#3B82F6" },
  { category: "Shopping", keywords: ["shopee","lazada","amazon","zalora","uniqlo","zara","h&m","charles & keith","pedro","muji","ikea","courts","harvey norman","challenger","apple store","samsung","mercimarcel","scoop wholefoods"], color: "#A855F7" },
  { category: "Subscriptions", keywords: ["apple.com/bill","google*youtube","google*google one","netflix","spotify","disney","amazon prime","microsoft","adobe","dropbox","buymeacoffee","chatgpt","openai","github","canva","notion"], color: "#EC4899" },
  { category: "Health & Beauty", keywords: ["guardian","watsons","unity","clinic","hospital","pharmacy","gym","fitness","yoga","spa","salon","hair","nails"], color: "#14B8A6" },
  { category: "Travel", keywords: ["airasia","singapore airlines","sia","scoot","jetstar","expedia","agoda","booking.com","airbnb","klook","changi","airport","hotel","resort"], color: "#F59E0B" },
  { category: "Education", keywords: ["sit_uni","coursera","udemy","skillsfuture","tuition","school","university","college"], color: "#6366F1" },
  { category: "Bills & Utilities", keywords: ["singtel","starhub","m1","myrepublic","sp group","sp services","plu","insurance","income","prudential","aia","great eastern","ntuc income"], color: "#64748B" },
  { category: "Entertainment", keywords: ["shaw","cathay","golden village","gv","netflix","cinema","concert","event","ticketmaster","sistic","steam","playstation","xbox","nintendo","spotify"], color: "#8B5CF6" },
  { category: "Payment / Refund", keywords: ["paymt thru","payment","refund","cashback","credit","reversal","ep10"], color: "#94A3B8" },
];

function categorize(description) {
  const lower = (description || "").toLowerCase();
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some(k => lower.includes(k))) return rule.category;
  }
  return "Others";
}

function getCategoryColor(cat) {
  return CATEGORY_RULES.find(r => r.category === cat)?.color ?? "#CBD5E1";
}

// ─── PARSERS ───────────────────────────────────────────────────────────────────
function parseDate(str) {
  if (!str) return null;
  const s = str.trim();
  // "25 Feb 2026" or "28 Feb 2026"
  const m = s.match(/(\d{1,2})\s+(\w+)\s+(\d{4})/);
  if (m) return new Date(`${m[2]} ${m[1]}, ${m[3]}`);
  // fallback
  const d = new Date(s);
  return isNaN(d) ? null : d;
}

function parseCSVLine(line) {
  const result = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { inQ = !inQ; }
    else if (c === ',' && !inQ) { result.push(cur.trim()); cur = ""; }
    else { cur += c; }
  }
  result.push(cur.trim());
  return result;
}

function detectBank(text) {
  if (text.includes("DBS") || text.includes("Debit Amount")) return "DBS";
  if (text.includes("United Overseas Bank") || text.includes("LADY'S CARD") || text.includes("Transaction Amount(Local)")) return "UOB";
  if (text.includes("HSBC")) return "HSBC";
  return "Unknown";
}

function parseDBS(text) {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const headerIdx = lines.findIndex(l => l.includes("Transaction Date") && l.includes("Debit Amount"));
  if (headerIdx === -1) return [];
  const txns = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    if (cols.length < 7) continue;
    const date = parseDate(cols[0]);
    const desc = cols[2]?.replace(/\n/g, " ").trim();
    const debit = parseFloat(cols[6]) || 0;
    const credit = parseFloat(cols[7]) || 0;
    if (!date || !desc) continue;
    const amount = debit - credit;
    txns.push({ date, description: desc, amount, bank: "DBS", category: categorize(desc) });
  }
  return txns;
}

function parseUOB(text) {
  const lines = text.split("\n").map(l => l.trim());
  const headerIdx = lines.findIndex(l => l.includes("Transaction Date") && l.includes("Transaction Amount(Local)"));
  if (headerIdx === -1) return [];
  const txns = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    if (cols.length < 7) continue;
    const date = parseDate(cols[0]);
    // Clean description: remove ref no lines
    let desc = cols[2]?.split(/\n|Ref No:/)[0].replace(/\s+/g, " ").trim();
    const amount = parseFloat(cols[6]) || 0;
    if (!date || !desc || amount === 0) continue;
    txns.push({ date, description: desc, amount, bank: "UOB", category: categorize(desc) });
  }
  return txns;
}

function parseFile(text, bank) {
  if (bank === "DBS") return parseDBS(text);
  if (bank === "UOB") return parseUOB(text);
  return [];
}

// ─── COMPONENTS ────────────────────────────────────────────────────────────────
const fmt = (n) => `S$${Math.abs(n).toFixed(2)}`;
const fmtDate = (d) => d?.toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric" });

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0F172A", border: "1px solid #1E293B", borderRadius: 8, padding: "10px 14px" }}>
      <p style={{ color: "#94A3B8", fontSize: 12, margin: 0 }}>{payload[0].name}</p>
      <p style={{ color: "#F1F5F9", fontSize: 16, fontWeight: 700, margin: "4px 0 0" }}>{fmt(payload[0].value)}</p>
    </div>
  );
}

export default function SpendingDashboard() {
  const [transactions, setTransactions] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [activeCategory, setActiveCategory] = useState(null);
  const [editingTxn, setEditingTxn] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortField, setSortField] = useState("date");
  const [sortDir, setSortDir] = useState("desc");
  const [selectedBank, setSelectedBank] = useState("All");
  const [uploadedFiles, setUploadedFiles] = useState([]);

  const processFile = useCallback((file) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      const bank = detectBank(text);
      const parsed = parseFile(text, bank);
      if (parsed.length === 0) {
        alert(`Could not parse "${file.name}". Detected bank: ${bank}. Please check the file format.`);
        return;
      }
      setTransactions(prev => {
        const existing = new Set(prev.map(t => `${t.date}|${t.description}|${t.amount}`));
        const newTxns = parsed.filter(t => !existing.has(`${t.date}|${t.description}|${t.amount}`));
        return [...prev, ...newTxns];
      });
      setUploadedFiles(prev => [...prev, { name: file.name, bank, count: parsed.length }]);
    };
    reader.readAsText(file);
  }, []);

  const onDrop = useCallback((e) => {
    e.preventDefault();
    setDragging(false);
    Array.from(e.dataTransfer.files).forEach(processFile);
  }, [processFile]);

  const onFileInput = (e) => Array.from(e.target.files).forEach(processFile);

  // Filtered transactions
  const filtered = useMemo(() => {
    let txns = transactions.filter(t => t.amount > 0 && t.category !== "Payment / Refund");
    if (selectedBank !== "All") txns = txns.filter(t => t.bank === selectedBank);
    if (activeCategory) txns = txns.filter(t => t.category === activeCategory);
    if (searchTerm) txns = txns.filter(t => t.description.toLowerCase().includes(searchTerm.toLowerCase()));
    return txns.sort((a, b) => {
      let va = sortField === "date" ? a.date : sortField === "amount" ? a.amount : a[sortField];
      let vb = sortField === "date" ? b.date : sortField === "amount" ? b.amount : b[sortField];
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [transactions, activeCategory, searchTerm, sortField, sortDir, selectedBank]);

  // Category breakdown
  const categoryData = useMemo(() => {
    const map = {};
    filtered.forEach(t => { map[t.category] = (map[t.category] || 0) + t.amount; });
    return Object.entries(map)
      .map(([name, value]) => ({ name, value: parseFloat(value.toFixed(2)) }))
      .sort((a, b) => b.value - a.value);
  }, [filtered]);

  const totalSpend = categoryData.reduce((s, c) => s + c.value, 0);

  // Monthly trend
  const monthlyData = useMemo(() => {
    const map = {};
    transactions.filter(t => t.amount > 0 && t.category !== "Payment / Refund").forEach(t => {
      const key = `${MONTHS[t.date.getMonth()]} ${t.date.getFullYear()}`;
      map[key] = (map[key] || 0) + t.amount;
    });
    return Object.entries(map)
      .map(([month, amount]) => ({ month, amount: parseFloat(amount.toFixed(2)) }))
      .sort((a, b) => new Date(`01 ${a.month}`) - new Date(`01 ${b.month}`));
  }, [transactions]);

  const banks = ["All", ...new Set(transactions.map(t => t.bank))];

  const toggleSort = (field) => {
    if (sortField === field) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortField(field); setSortDir("desc"); }
  };

  const allCategories = CATEGORY_RULES.map(r => r.category).concat(["Others"]);

  return (
    <div style={{ minHeight: "100vh", background: "#080E1A", color: "#E2E8F0", fontFamily: "'DM Mono', 'Courier New', monospace" }}>
      {/* Header */}
      <div style={{ borderBottom: "1px solid #1E293B", padding: "24px 32px", display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ width: 8, height: 40, background: "linear-gradient(180deg, #38BDF8, #818CF8)", borderRadius: 4 }} />
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: "-0.5px", color: "#F8FAFC" }}>
            SPEND<span style={{ color: "#38BDF8" }}>LENS</span>
          </h1>
          <p style={{ margin: 0, fontSize: 11, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase" }}>
            Credit Card Spending Analyser · SG
          </p>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {banks.map(b => (
            <button key={b} onClick={() => setSelectedBank(b)} style={{
              background: selectedBank === b ? "#38BDF8" : "transparent",
              color: selectedBank === b ? "#080E1A" : "#64748B",
              border: `1px solid ${selectedBank === b ? "#38BDF8" : "#1E293B"}`,
              borderRadius: 6, padding: "6px 14px", cursor: "pointer",
              fontSize: 11, fontFamily: "inherit", fontWeight: 600, letterSpacing: "0.05em"
            }}>{b}</button>
          ))}
        </div>
      </div>

      <div style={{ padding: "28px 32px", display: "grid", gap: 24 }}>

        {/* Upload Zone */}
        <div
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          style={{
            border: `2px dashed ${dragging ? "#38BDF8" : "#1E293B"}`,
            borderRadius: 12, padding: "28px 24px", textAlign: "center",
            background: dragging ? "rgba(56,189,248,0.05)" : "rgba(15,23,42,0.5)",
            transition: "all 0.2s", cursor: "pointer",
            display: transactions.length > 0 ? "none" : "block"
          }}
        >
          <label style={{ cursor: "pointer", display: "block" }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>📂</div>
            <p style={{ margin: 0, color: "#94A3B8", fontSize: 14 }}>
              Drop your bank CSV/XLS files here, or <span style={{ color: "#38BDF8", textDecoration: "underline" }}>browse</span>
            </p>
            <p style={{ margin: "8px 0 0", color: "#475569", fontSize: 11 }}>
              Supports DBS · UOB · HSBC · (more banks coming)
            </p>
            <input type="file" multiple accept=".csv,.xls,.xlsx,.txt" onChange={onFileInput} style={{ display: "none" }} />
          </label>
        </div>

        {/* Upload button when transactions exist */}
        {transactions.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <label style={{
              background: "#0F172A", border: "1px solid #1E293B", borderRadius: 8,
              padding: "8px 16px", cursor: "pointer", fontSize: 12, color: "#38BDF8",
              display: "inline-flex", alignItems: "center", gap: 6
            }}>
              + Add More Files
              <input type="file" multiple accept=".csv,.xls,.txt" onChange={onFileInput} style={{ display: "none" }} />
            </label>
            {uploadedFiles.map((f, i) => (
              <span key={i} style={{ fontSize: 11, color: "#64748B", background: "#0F172A", border: "1px solid #1E293B", borderRadius: 6, padding: "4px 10px" }}>
                {f.name} · <span style={{ color: "#38BDF8" }}>{f.bank}</span> · {f.count} txns
              </span>
            ))}
            <span style={{ marginLeft: "auto", fontSize: 11, color: "#475569" }}>
              {transactions.filter(t => t.amount > 0 && t.category !== "Payment / Refund").length} transactions loaded
            </span>
          </div>
        )}

        {transactions.length > 0 && (
          <>
            {/* Summary Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
              <SummaryCard label="Total Spend" value={fmt(totalSpend)} accent="#38BDF8" />
              <SummaryCard label="Transactions" value={filtered.length} accent="#818CF8" />
              <SummaryCard label="Avg per Transaction" value={filtered.length ? fmt(totalSpend / filtered.length) : "S$0"} accent="#F472B6" />
              <SummaryCard label="Top Category" value={categoryData[0]?.name ?? "—"} accent="#34D399" sub={categoryData[0] ? fmt(categoryData[0].value) : ""} />
            </div>

            {/* Charts Row */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
              {/* Pie */}
              <div style={{ background: "#0C1525", border: "1px solid #1E293B", borderRadius: 12, padding: 20 }}>
                <p style={{ margin: "0 0 16px", fontSize: 11, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                  Spending by Category
                </p>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie data={categoryData} dataKey="value" nameKey="name" cx="50%" cy="50%"
                      innerRadius={55} outerRadius={95} paddingAngle={2}
                      onClick={(d) => setActiveCategory(activeCategory === d.name ? null : d.name)}
                    >
                      {categoryData.map((entry) => (
                        <Cell key={entry.name} fill={getCategoryColor(entry.name)}
                          opacity={!activeCategory || activeCategory === entry.name ? 1 : 0.3}
                          style={{ cursor: "pointer" }} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                {/* Legend */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: 8 }}>
                  {categoryData.map(c => (
                    <div key={c.name} onClick={() => setActiveCategory(activeCategory === c.name ? null : c.name)}
                      style={{ display: "flex", alignItems: "center", gap: 5, cursor: "pointer",
                        opacity: !activeCategory || activeCategory === c.name ? 1 : 0.4 }}>
                      <div style={{ width: 8, height: 8, borderRadius: "50%", background: getCategoryColor(c.name), flexShrink: 0 }} />
                      <span style={{ fontSize: 10, color: "#94A3B8" }}>{c.name}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bar chart monthly */}
              <div style={{ background: "#0C1525", border: "1px solid #1E293B", borderRadius: 12, padding: 20 }}>
                <p style={{ margin: "0 0 16px", fontSize: 11, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                  Monthly Spending Trend
                </p>
                {monthlyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={monthlyData} barSize={28}>
                      <XAxis dataKey="month" tick={{ fill: "#475569", fontSize: 10, fontFamily: "inherit" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "#475569", fontSize: 10, fontFamily: "inherit" }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: "rgba(56,189,248,0.05)" }} />
                      <Bar dataKey="amount" name="Spend" fill="#38BDF8" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div style={{ height: 240, display: "flex", alignItems: "center", justifyContent: "center", color: "#334155", fontSize: 13 }}>
                    Upload more months to see trend
                  </div>
                )}
              </div>
            </div>

            {/* Category breakdown table */}
            <div style={{ background: "#0C1525", border: "1px solid #1E293B", borderRadius: 12, padding: 20 }}>
              <p style={{ margin: "0 0 16px", fontSize: 11, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                Category Breakdown
              </p>
              <div style={{ display: "grid", gap: 8 }}>
                {categoryData.map(c => {
                  const pct = ((c.value / totalSpend) * 100).toFixed(1);
                  return (
                    <div key={c.name} onClick={() => setActiveCategory(activeCategory === c.name ? null : c.name)}
                      style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer",
                        opacity: !activeCategory || activeCategory === c.name ? 1 : 0.5 }}>
                      <div style={{ width: 10, height: 10, borderRadius: "50%", background: getCategoryColor(c.name), flexShrink: 0 }} />
                      <span style={{ fontSize: 12, color: "#CBD5E1", width: 160, flexShrink: 0 }}>{c.name}</span>
                      <div style={{ flex: 1, height: 6, background: "#1E293B", borderRadius: 3, overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: getCategoryColor(c.name), borderRadius: 3, transition: "width 0.5s" }} />
                      </div>
                      <span style={{ fontSize: 12, color: "#94A3B8", width: 40, textAlign: "right" }}>{pct}%</span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: "#F1F5F9", width: 80, textAlign: "right" }}>{fmt(c.value)}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Transaction Table */}
            <div style={{ background: "#0C1525", border: "1px solid #1E293B", borderRadius: 12, padding: 20 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                <p style={{ margin: 0, fontSize: 11, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase", flex: 1 }}>
                  Transactions {activeCategory && <span style={{ color: "#38BDF8" }}>· {activeCategory}</span>}
                </p>
                {activeCategory && (
                  <button onClick={() => setActiveCategory(null)} style={{
                    background: "transparent", border: "1px solid #334155", borderRadius: 6,
                    color: "#64748B", padding: "4px 10px", cursor: "pointer", fontSize: 11, fontFamily: "inherit"
                  }}>Clear filter ×</button>
                )}
                <input value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Search description…"
                  style={{ background: "#080E1A", border: "1px solid #1E293B", borderRadius: 8, padding: "6px 12px",
                    color: "#CBD5E1", fontSize: 12, fontFamily: "inherit", width: 200, outline: "none" }} />
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #1E293B" }}>
                      {[["date", "Date"], ["description", "Description"], ["bank", "Bank"], ["category", "Category"], ["amount", "Amount"]].map(([f, l]) => (
                        <th key={f} onClick={() => toggleSort(f)} style={{
                          padding: "8px 12px", textAlign: f === "amount" ? "right" : "left",
                          color: sortField === f ? "#38BDF8" : "#475569", cursor: "pointer",
                          fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", userSelect: "none",
                          whiteSpace: "nowrap"
                        }}>
                          {l} {sortField === f ? (sortDir === "asc" ? "↑" : "↓") : ""}
                        </th>
                      ))}
                      <th style={{ padding: "8px 12px", color: "#475569", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" }}>Edit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((t, i) => (
                      <tr key={i} style={{ borderBottom: "1px solid #0F172A", transition: "background 0.1s" }}
                        onMouseEnter={e => e.currentTarget.style.background = "#0F172A"}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                        <td style={{ padding: "10px 12px", color: "#64748B", whiteSpace: "nowrap" }}>{fmtDate(t.date)}</td>
                        <td style={{ padding: "10px 12px", color: "#CBD5E1", maxWidth: 280 }}>
                          <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.description}>
                            {t.description}
                          </span>
                        </td>
                        <td style={{ padding: "10px 12px" }}>
                          <span style={{ background: "#1E293B", borderRadius: 4, padding: "2px 8px", fontSize: 10, color: "#94A3B8", fontWeight: 600 }}>{t.bank}</span>
                        </td>
                        <td style={{ padding: "10px 12px" }}>
                          {editingTxn === i ? (
                            <select defaultValue={t.category}
                              onChange={e => {
                                setTransactions(prev => prev.map((tx, idx) => idx === transactions.indexOf(t) ? { ...tx, category: e.target.value } : tx));
                                setEditingTxn(null);
                              }}
                              style={{ background: "#080E1A", border: `1px solid ${getCategoryColor(t.category)}`, borderRadius: 6, color: "#E2E8F0", padding: "4px 8px", fontSize: 11, fontFamily: "inherit" }}>
                              {allCategories.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, background: `${getCategoryColor(t.category)}18`, borderRadius: 4, padding: "3px 8px" }}>
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: getCategoryColor(t.category), flexShrink: 0 }} />
                              <span style={{ fontSize: 10, color: getCategoryColor(t.category), fontWeight: 600 }}>{t.category}</span>
                            </span>
                          )}
                        </td>
                        <td style={{ padding: "10px 12px", textAlign: "right", color: "#F1F5F9", fontWeight: 600, whiteSpace: "nowrap" }}>{fmt(t.amount)}</td>
                        <td style={{ padding: "10px 12px", textAlign: "center" }}>
                          <button onClick={() => setEditingTxn(editingTxn === i ? null : i)} style={{
                            background: "transparent", border: "none", cursor: "pointer", color: "#334155", fontSize: 13, padding: 0
                          }}>✎</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filtered.length === 0 && (
                  <p style={{ textAlign: "center", color: "#334155", padding: "32px 0", fontSize: 13 }}>No transactions match your filters.</p>
                )}
              </div>
            </div>
          </>
        )}

        {/* Empty State */}
        {transactions.length === 0 && (
          <div style={{ textAlign: "center", padding: "48px 0", color: "#334155" }}>
            <p style={{ fontSize: 13 }}>Upload your DBS or UOB CSV/XLS exports to get started.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, accent, sub }) {
  return (
    <div style={{ background: "#0C1525", border: "1px solid #1E293B", borderRadius: 12, padding: "18px 20px" }}>
      <p style={{ margin: 0, fontSize: 10, color: "#475569", letterSpacing: "0.1em", textTransform: "uppercase" }}>{label}</p>
      <p style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 700, color: accent, letterSpacing: "-0.5px" }}>{value}</p>
      {sub && <p style={{ margin: "4px 0 0", fontSize: 11, color: "#64748B" }}>{sub}</p>}
    </div>
  );
}
